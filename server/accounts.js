import {randomUUID} from 'node:crypto'
import {generateRegistrationOptions,generateAuthenticationOptions,
  verifyRegistrationResponse,verifyAuthenticationResponse} from '@simplewebauthn/server'
import {transaction} from './db.js'
import {fields,requireValue,RequestError,nicknameFor} from './requests.js'

export async function challenge(db, session, request, origin) {
  requireValue(!session.player_id,'Already signed in',409)
  const rpID = new URL(origin).hostname
  const registration = request.action === 'register'
  fields(request,registration ? ['action','nickname'] : ['action'])
  const id = randomUUID()
  let nickname, options
  if (registration) {
    nickname = nicknameFor(request.nickname)
    const existing = await db.query("SELECT 1 FROM players WHERE platform='web' AND lower(nickname)=lower($1)",[nickname])
    requireValue(!existing.rowCount,'Nickname taken. Sign in or choose another.',409)
    options = await generateRegistrationOptions({
      rpID,rpName:'Tramped',userName:nickname,userID:Buffer.from(id),
      authenticatorSelection:{residentKey:'required',userVerification:'required'},
      attestationType:'none'
    })
  } else {
    options = await generateAuthenticationOptions({rpID,userVerification:'required'})
  }
  await db.query(`UPDATE sessions SET challenge=$2,challenge_until=now()+interval '3 minutes'
    WHERE id=$1 AND player_id IS NULL`,[session.id,{id,nickname,value:options.challenge}])
  return options
}

async function verify(fn,options) {
  try {
    const result = await fn(options)
    if (result.verified) return result
  } catch { /* Never expose credential parsing details to clients. */ }
  throw new RequestError(401,'Could not verify your passkey. Try again.')
}

export async function authenticate(pool, session, response, origin, nextTokenHash) {
  // Commit the consumption before verification so even a failed response
  // cannot be tried again with the same challenge.
  const {rows:[pending]} = await pool.query(`WITH pending AS (
      SELECT id,challenge FROM sessions WHERE id=$1 AND player_id IS NULL
        AND challenge_until>now() AND challenge IS NOT NULL FOR UPDATE
    ) UPDATE sessions s SET challenge=NULL,challenge_until=NULL FROM pending p
      WHERE s.id=p.id RETURNING p.challenge`,[session.id])
  requireValue(pending,'Sign-in expired. Try again.',401)
  const {id,nickname,value} = pending.challenge
  const options = {expectedChallenge:value,expectedOrigin:origin,expectedRPID:new URL(origin).hostname,
    requireUserVerification:true,response}
  if (nickname) {
    const {registrationInfo:{credential}} = await verify(verifyRegistrationResponse,options)
    return transaction(pool,async db => {
      await db.query(`INSERT INTO players(id,nickname,credential_id,public_key,counter)
        VALUES ($1,$2,$3,$4,$5)`,[id,nickname,credential.id,Buffer.from(credential.publicKey),credential.counter])
        .catch(error => {
          requireValue(error.code!=='23505','Nickname or passkey already registered. Try signing in.',409)
          throw error
        })
      return signIn(db,session.id,{id,nickname},nextTokenHash)
    })
  }
  requireValue(typeof response?.id === 'string')
  const {rows:[player]} = await pool.query("SELECT * FROM players WHERE platform='web' AND credential_id=$1",[response.id])
  requireValue(player,'Use a passkey registered on this site.',401)
  const {authenticationInfo:{newCounter}} = await verify(verifyAuthenticationResponse,{...options,
    credential:{id:player.credential_id,publicKey:player.public_key,counter:Number(player.counter)}})
  return transaction(pool,async db => {
    const {rowCount} = await db.query('UPDATE players SET counter=$2 WHERE id=$1 AND counter=$3',
      [player.id,newCounter,player.counter])
    requireValue(rowCount,'Sign in again',409)
    return signIn(db,session.id,player,nextTokenHash)
  })
}

async function signIn(db,session,player,token) {
  const {rowCount} = await db.query(`UPDATE sessions SET token_hash=$2,player_id=$3,
    expires_at=now()+interval '30 days',challenge=NULL,challenge_until=NULL
    WHERE id=$1 AND player_id IS NULL AND expires_at>now()`,[session,token,player.id])
  requireValue(rowCount,'Session expired',401)
  // Another tab can still have a guest attempt open. Only completed
  // results transfer to the account when the session's identity changes.
  await endOpenAttempts(db,session)
  await db.query(`UPDATE runs SET player_id=$2 WHERE session_id=$1 AND player_id IS NULL
    AND state='verified' AND expires_at>now()`,[session,player.id])
  return {nickname:player.nickname}
}

function endOpenAttempts(db,session) {
  return db.query(`UPDATE runs SET state='incomplete',reason='Session changed',finished_at=now()
    WHERE session_id=$1 AND state IN ('ready','live')`,[session])
}

export async function signOut(pool,session) {
  return transaction(pool,async db => {
    const deleted = await db.query('DELETE FROM sessions WHERE id=$1 AND player_id IS NOT DISTINCT FROM $2',
      [session.id,session.player_id])
    if (deleted.rowCount) await endOpenAttempts(db,session.id)
  })
}
