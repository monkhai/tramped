import {randomBytes} from 'node:crypto'
import {verifyAttestation,verifyAssertion} from 'node-app-attest'
import {address,appTokenHash,checkId,checkTicket,fields,hash,jsonHandler,nicknameFor,rate,readRequest,
  RequestError,requireValue} from './requests.js'
import {standings,boardId,writes,begin,publish,discard,cancelStart,scheduleExpiry} from './standings.js'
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

async function verifyApp(db,installation,keyId,nonce,proof) {
  let result
  try {
    if (!installation) {
      result = verifyAttestation({...app,attestation:proof,challenge:nonce,keyId,allowDevelopmentEnvironment:false})
      requireValue(result.environment==='production' && result.keyId===keyId)
    } else {
      result = verifyAssertion({...app,assertion:proof,payload:nonce,
        publicKey:installation.public_key.toString('utf8'),signCount:Number(installation.counter)})
    }
  } catch {
    throw new RequestError(401,'Could not verify this installation of Tramped.')
  }
  if (installation) {
    const {rowCount} = await db.query(`UPDATE app_installations SET counter=$2
      WHERE id=$1 AND counter=$3 AND counter<$2`,[installation.id,result.signCount,installation.counter])
    requireValue(rowCount,'Try again with a new challenge',409)
    return installation
  }
  const {rows:[added]} = await db.query(`INSERT INTO app_installations (key_id,public_key)
    VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING id`,[keyId,Buffer.from(result.publicKey)])
  requireValue(added,'This installation is registered. Try again.',409)
  return added
}

// A retry nonce lives on one idle, previously attested socket only. Verify
// the next assertion against that installation and advance its counter
// exactly as for an HTTP challenge. Enrollment is never allowed here.
export async function verifyRetry(db,installationId,nonce,proof) {
  requireValue(typeof proof==='string' && /^[\w+/]{20,768}={0,2}$/.test(proof))
  const {rows:[installation]} = await db.query(
    'SELECT id,public_key,counter FROM app_installations WHERE id=$1',[installationId])
  requireValue(installation,'Attempt expired',401)
  await verifyApp(db,installation,null,nonce,Buffer.from(proof,'base64'))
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
  await rate(db,'ios-'+action,address(req),30)
  const {rows:[record]} = await db.query(`SELECT a.id,a.public_key,a.counter,b.enabled FROM boards b
    LEFT JOIN app_installations a ON a.key_id=$1 WHERE b.id=$2`,[keyId,boardId(event,'ios')])
  const existing = record?.id ? record : null
  const session = intent==='publish' ? await current(db,req) : null
  if (session) requireValue(session.installation_id===existing?.id,'Attempt unavailable',401)
  // Bind each short-lived proof to this operation, live attempt and label.
  const digest = nonce => hash(JSON.stringify([nonce,keyId,intent,id,nickname,ticket,session?.id]))
  if (action==='challenge') {
    requireValue(writes() && record?.enabled,'iOS posting is paused. You can still practice.',503)
    await scheduleExpiry(db)
    const nonce = randomBytes(32).toString('base64url')
    await db.query('INSERT INTO app_challenges(digest) VALUES ($1)',[digest(nonce)])
    return {nonce,enroll:!existing}
  }
  requireValue(typeof data.nonce==='string' && /^[\w-]{43}$/.test(data.nonce))
  requireValue(typeof data.proof==='string' && /^[\w+/]{20,15000}={0,2}$/.test(data.proof))
  const spent = await db.query('DELETE FROM app_challenges WHERE digest=$1 AND expires_at>now()',
    [digest(data.nonce)])
  requireValue(spent.rowCount===1,'Device challenge expired',401)
  const installation = await verifyApp(db,existing,keyId,data.nonce,Buffer.from(data.proof,'base64'))
  if (intent==='publish') return publish(db,id,session,ticket,nickname)
  const token = randomBytes(32).toString('base64url')
  const {rows:[created]} = await db.query(`INSERT INTO sessions(token_hash,installation_id,expires_at)
    VALUES ($1,$2,now()+interval '10 minutes') RETURNING id,installation_id`,[hash(token),installation.id])
  return {...await begin(db,event,created,build),token}
}

export const iosHandler = db => jsonHandler(db,handle)
