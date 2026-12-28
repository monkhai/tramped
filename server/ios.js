import {randomBytes,randomUUID} from 'node:crypto'
import {verifyAttestation,verifyAssertion} from 'node-app-attest'
import {address,appTokenHash,checkId,checkTicket,fields,hash,jsonHandler,nicknameFor,rate,readRequest,
  RequestError,requireValue} from './requests.js'
import {standings,boardId,writes,reserveApp,publish,discard,cancelStart} from './standings.js'
import {build} from './build.js'

// Matches mobile/app.json. The client never selects a team, bundle or environment.
const app = {teamIdentifier:'GLLM38Y5T6',bundleIdentifier:'com.monkhai.tramped.metal'}
const event = 'trampoline'
async function current(db,req) {
  const token = appTokenHash(req)
  requireValue(token,'Attempt expired',401)
  const {rows:[session]} = await db.query(`SELECT id,installation_id FROM sessions
    WHERE token_hash=$1 AND expires_at>now() AND installation_id IS NOT NULL`,[token])
  requireValue(session,'Attempt expired',401)
  return session
}

function verifyApp(installation,keyId,nonce,proof) {
  try {
    if (!installation) {
      const result = verifyAttestation({...app,attestation:proof,challenge:nonce,keyId,allowDevelopmentEnvironment:false})
      requireValue(result.environment==='production' && result.keyId===keyId)
      return {id:randomUUID(),keyId,publicKey:Buffer.from(result.publicKey)}
    }
    const {signCount} = verifyAssertion({...app,assertion:proof,payload:nonce,
      publicKey:installation.public_key.toString('utf8'),signCount:Number(installation.counter)})
    return {id:installation.id,publicKey:installation.public_key,signCount}
  } catch {
    throw new RequestError(401,'Could not verify this installation of Tramped.')
  }
}

// A retry nonce lives on one idle, previously attested socket only.
// The key comes from the original claim. Admission must still advance
// the current database counter, even if the socket's snapshot is older.
export function verifyRetry(owner,nonce,proof) {
  requireValue(typeof proof==='string' && /^[\w+/]{20,768}={0,2}$/.test(proof))
  requireValue(owner.public_key && nonce,'Attempt expired',401)
  return verifyApp({id:owner.entrant_id,public_key:owner.public_key,counter:owner.counter},
    null,nonce,Buffer.from(proof,'base64'))
}

// Each half of App Attest gets one trip to Postgres before verification.
// A challenge belongs to an operation and, when publishing, the specific
// installation session, scorecard and nickname. Spend it even on bad proof.
async function challenge(db,req,{action,keyId,intent,nonce,id,nickname,ticket}) {
  const issue = action==='challenge'
  const token = intent==='publish' ? appTokenHash(req) : null
  requireValue(intent==='begin' || token,'Attempt expired',401)
  const digest = hash(JSON.stringify([nonce,keyId,intent,id,nickname,ticket,token?.toString('hex')]))
  const {rows:[record]} = await db.query(`
    WITH quota AS (
      INSERT INTO rate_limits(subject) VALUES ($1)
      ON CONFLICT (minute,subject) DO UPDATE SET hits=rate_limits.hits+1 RETURNING hits<=30 AS allowed
    ), context AS (
      SELECT q.allowed,b.enabled,a.id,a.public_key,a.counter,s.id AS session_id FROM quota q
      LEFT JOIN boards b ON b.id=$2
      LEFT JOIN app_installations a ON a.key_id=$3
      LEFT JOIN sessions s ON s.token_hash=$4 AND s.installation_id=a.id AND s.expires_at>now()
    ), permitted AS (
      SELECT 1 FROM context WHERE allowed AND enabled AND ($4::bytea IS NULL OR session_id IS NOT NULL)
    ), challenge AS (
      ${issue ? 'INSERT INTO app_challenges(digest) SELECT $5 FROM permitted'
        : 'DELETE FROM app_challenges WHERE digest=$5 AND expires_at>now() AND EXISTS(SELECT FROM permitted)'}
      RETURNING digest
    )
    SELECT *,EXISTS(SELECT FROM challenge) AS accepted FROM context`,
    [hash('ios-'+action+'/'+address(req)),boardId(event,'ios'),keyId,token,digest])
  requireValue(record.allowed,'Too many requests. Try again in a minute.',429)
  requireValue(!token || record.session_id,'Attempt expired',401)
  requireValue(record.enabled,'iOS posting is paused. You can still practice.',503)
  requireValue(record.accepted,'Device challenge expired',401)
  return record
}

async function handle(db,req) {
  const params = new URL(req.url,'http://localhost').searchParams
  if (req.method==='GET') {
    requireValue(params.size===1 && params.get('event')===event)
    return standings(db,event,'ios')
  }
  requireValue(req.method==='POST','Method not allowed',405)
  requireValue(!params.size && !req.headers.origin,'Use the iOS app',403)
  const data = await readRequest(req)
  const {action,intent,keyId} = data || {}
  if (action==='cancel') {
    fields(data,['action','id'])
    await rate(db,'ios-cancel',address(req),30)
    return cancelStart(db,checkId(data.id),await current(db,req))
  }
  if (action==='discard') {
    fields(data,['action','id','ticket'])
    await rate(db,'ios-discard',address(req),30)
    return discard(db,checkId(data.id),await current(db,req),checkTicket(data.ticket))
  }
  requireValue(action==='challenge' || action==='authorize')
  requireValue(['begin','publish'].includes(intent))
  fields(data,['action','intent','keyId',...intent==='publish'?['id','nickname','ticket']:[],
    ...action==='authorize'?['nonce','proof']:[]])
  requireValue(typeof keyId==='string' && /^[A-Za-z0-9+/]{43}=$/.test(keyId))
  const id = intent==='publish' ? checkId(data.id) : null
  const nickname = intent==='publish' ? nicknameFor(data.nickname) : null
  const ticket = intent==='publish' ? checkTicket(data.ticket) : null
  requireValue(writes(),'iOS posting is paused. You can still practice.',503)
  const nonce = action==='challenge' ? randomBytes(32).toString('base64url') : data.nonce
  if (action==='authorize') {
    requireValue(typeof nonce==='string' && /^[\w-]{43}$/.test(nonce))
    requireValue(typeof data.proof==='string' && /^[\w+/]{20,15000}={0,2}$/.test(data.proof))
  }
  const record = await challenge(db,req,{action,keyId,intent,nonce,id,nickname,ticket})
  if (action==='challenge') return {nonce,enroll:!record.id}
  const device = verifyApp(record.id ? record : null,keyId,nonce,Buffer.from(data.proof,'base64'))
  if (intent==='begin') return reserveApp(db,event,device,build)
  const {rowCount} = await db.query(`UPDATE app_installations SET counter=$2
    WHERE id=$1 AND counter=$3 AND counter<$2`,[device.id,device.signCount,record.counter])
  requireValue(rowCount,'Try again with a new challenge',409)
  return publish(db,id,{id:record.session_id},ticket,nickname)
}

export const iosHandler = (db,enabled) => jsonHandler(db,handle,enabled)
