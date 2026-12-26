import {randomBytes,randomUUID} from 'node:crypto'
import {verifyAttestation,verifyAssertion} from 'node-app-attest'
import {address,appTokenHash,checkId,fields,hash,jsonHandler,nicknameFor,rate,readRequest,
  RequestError,requireValue} from './requests.js'
import {standings,begin,publish,status,expire} from './standings.js'
import {build} from './simulation.js'

// Matches mobile/app.json. The client never selects a team, bundle or environment.
const app = {teamIdentifier:'GLLM38Y5T6',bundleIdentifier:'com.monkhai.tramped.metal'}
const event = 'trampoline'
async function current(db,req) {
  const token = appTokenHash(req)
  if (!token) return null
  const {rows:[session]} = await db.query(`SELECT s.id,s.player_id,p.nickname,p.platform
    FROM sessions s JOIN players p ON p.id=s.player_id WHERE s.token_hash=$1 AND s.expires_at>now()
      AND p.platform='ios'`,[token])
  return session
}

async function identify(db,player,keyId,nonce,proof) {
  let result
  try {
    if (!player) {
      result = verifyAttestation({...app,attestation:proof,challenge:nonce,keyId,allowDevelopmentEnvironment:false})
      requireValue(result.environment==='production' && result.keyId===keyId)
    } else {
      result = verifyAssertion({...app,assertion:proof,payload:nonce,
        publicKey:player.public_key.toString('utf8'),signCount:Number(player.counter)})
    }
  } catch {
    throw new RequestError(401,'Could not verify this installation of Tramped.')
  }
  if (player) {
    const {rowCount} = await db.query(`UPDATE players SET counter=$2
      WHERE id=$1 AND counter=$3 AND counter<$2 AND platform='ios'`,[player.id,result.signCount,player.counter])
    requireValue(rowCount,'Try again with a new challenge',409)
    return player
  }
  const {rows:[added]} = await db.query(`INSERT INTO players (id,platform,credential_id,public_key,counter)
    VALUES ($1,'ios',$2,$3,0) ON CONFLICT DO NOTHING RETURNING id,nickname`,
    [randomUUID(),'ios:'+keyId,Buffer.from(result.publicKey)])
  requireValue(added,'This installation is registered. Try again.',409)
  return added
}

async function handle(db,req) {
  const params = new URL(req.url,'http://localhost').searchParams
  if (req.method==='GET') {
    requireValue(params.size===1)
    const session = await current(db,req)
    if (params.get('event')===event) return standings(db,event,session || {platform:'ios'})
    requireValue(session,'Start a routine to connect your device',401)
    return status(db,checkId(params.get('run')),session)
  }
  requireValue(req.method==='POST','Method not allowed',405)
  requireValue(!params.size && !req.headers.origin,'Use the iOS app',403)
  const data = await readRequest(req)
  const {action,intent,keyId} = data || {}
  requireValue(action==='challenge' || action==='authorize')
  requireValue(['begin','resume','publish'].includes(intent))
  fields(data,['action','intent','keyId',...intent==='publish'?['id','nickname']:[],
    ...action==='authorize'?['nonce','proof']:[]])
  requireValue(typeof keyId==='string' && /^[A-Za-z0-9+/]{43}=$/.test(keyId))
  const id = intent==='publish' ? checkId(data.id) : null
  const nickname = intent==='publish' ? nicknameFor(data.nickname) : null
  await rate(db,'ios-'+action,address(req),30)
  const {rows:[existing]} = await db.query(`SELECT id,nickname,public_key,counter FROM players
    WHERE platform='ios' AND credential_id=$1`,['ios:'+keyId])
  // Each nonce is valid only for its issuing installation, operation and
  // exact public name and run. The device signs the opaque nonce Apple hashes.
  const digest = nonce => hash(JSON.stringify([nonce,keyId,intent,id,nickname]))
  if (action==='challenge') {
    if (intent!=='resume') {
      const board = await standings(db,event,{platform:'ios'})
      requireValue(board.enabled,'iOS posting is paused. You can still practice.',503)
    }
    requireValue(existing || intent==='begin','Start a routine to register this installation.',401)
    if (Math.random()<.02) await expire(db)
    const nonce = randomBytes(32).toString('base64url')
    await db.query('INSERT INTO app_challenges(digest) VALUES ($1)',[digest(nonce)])
    return {nonce,enroll:!existing}
  }
  requireValue(typeof data.nonce==='string' && /^[\w-]{43}$/.test(data.nonce))
  requireValue(typeof data.proof==='string' && /^[\w+/]{20,15000}={0,2}$/.test(data.proof))
  const spent = await db.query('DELETE FROM app_challenges WHERE digest=$1 AND expires_at>now()',
    [digest(data.nonce)])
  requireValue(spent.rowCount===1,'Device challenge expired',401)
  const player = await identify(db,existing,keyId,data.nonce,Buffer.from(data.proof,'base64'))
  let session = await current(db,req)
  let token
  if (session?.player_id!==player.id) {
    token = randomBytes(32).toString('base64url')
    const {rows:[created]} = await db.query(`INSERT INTO sessions(token_hash,player_id,expires_at)
      VALUES ($1,$2,now()+interval '1 day') RETURNING id,player_id`,[hash(token),player.id])
    session = {...created,platform:'ios',nickname:player.nickname}
  }
  if (intent==='begin') return {...await begin(db,event,session,build),token}
  if (intent==='publish') return {...await publish(db,id,session,nickname),nickname,token}
  return {token,nickname:player.nickname}
}

export const iosHandler = db => jsonHandler(db,handle)
