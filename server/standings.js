import {randomBytes,randomUUID} from 'node:crypto'
import {waitUntil} from '@vercel/functions'
import {rulesVersion} from '../web/ranked/version.js'
import {saltoName} from '../web/skills.js'
import {scoreElement} from '../web/score.js'
import {stepLabel} from '../web/dmt/skills.js'
import {transaction} from './db.js'
import {hash,nicknameFor,requireValue} from './requests.js'

export const boardId = (event,platform='web') => platform + '-' + event + '-' + rulesVersion
export const writes = () => process.env.LEADERBOARD_PAUSED !== '1'

// Render only names and the points actually awarded. Never return control
// timing, raw observations or internal IDs on the public leaderboard.
export function skillList(event,landings) {
  if (!Array.isArray(landings) || landings.length!==(event==='dmt'?2:10) ||
      landings.some(item=>!item?.raw)) return undefined
  return landings.map(({raw,judgedShape,difficulty,repeat}) => {
    const landing = {...raw,ok:true,shape:judgedShape ?? raw.shape,skill:saltoName(raw,raw.somersaultTwists)}
    const label = event==='dmt' ? stepLabel(landing) : scoreElement(landing).label
    return {label,difficulty,repeat}
  })
}

export async function standings(db, event, platform='web') {
  const id = boardId(event,platform)
  // One snapshot for both the switch and the ordered scores. Preserve
  // the board row even when nobody has posted yet.
  const {rows} = await db.query(`SELECT b.enabled,t.nickname,t.points,r.replay->'landings' AS landings
    FROM boards b
    LEFT JOIN LATERAL (SELECT run_id,nickname,points,finished_at,entrant_id FROM active_bests
      WHERE board_id=b.id ORDER BY points DESC,finished_at,entrant_id LIMIT 10) t ON true
    LEFT JOIN runs r ON r.id=t.run_id
    WHERE b.id=$1
    ORDER BY t.points DESC,t.finished_at,t.entrant_id`,[id])
  requireValue(rows.length, 'Board unavailable',503)
  const entries = rows.filter(r=>r.points!==null).map(({nickname,points,landings},i)=>{
    const skills = skillList(event,landings)
    return {nickname,points,rank:i+1,...skills && {skills}}
  })
  return {event,enabled:writes() && rows[0].enabled,entries}
}

export function begin(db,event,session,build) {
  return admit(db,event,session,build)
}

// The Web upgrade is the start. Only this path can mint a guest session.
// An unrecognized cookie never becomes a credential chosen by the client.
export async function startWeb(db,event,token,source,build,{browser=null}={}) {
  const secret = randomBytes(32).toString('base64url')
  const player = randomBytes(32).toString('base64url')
  const fresh = hash(secret)
  const {id,session_id,entrant_id,created,remember} = await admit(db,event,{id:randomUUID()},build,
    {token,source,fresh,live:true,browser:browser && hash(browser),newBrowser:hash(player)})
  return {id,token:created ? fresh : token,cookie:created ? secret : null,
    playerCookie:remember ? browser : created || !browser ? player : null,remember,
    owner:{event,board_id:boardId(event),session_id,entrant_id}}
}

// Only the App Attest handler supplies the installation. Create its
// ten-minute session and reserve its first run in the same statement.
export async function reserveApp(db,event,device,build) {
  requireValue(device?.id && device.publicKey,'Missing installation',401)
  const token = randomBytes(32).toString('base64url')
  const {id} = await admit(db,event,{id:randomUUID(),installation_id:device.id},build,{fresh:hash(token),device})
  return {id,event,token}
}

// Only called on an idle socket that already proved ownership. Do not
// take an event, previous ID, build or credential from the retry message.
export function restart(db,{owner,token,source,platform},build,device) {
  const {event,board_id,entrant_id,session_id} = owner
  requireValue(boardId(event,platform)===board_id && token,'Attempt unavailable',409)
  const session = {id:session_id,installation_id:platform==='ios'?entrant_id:null,
    guest_id:platform==='web'?entrant_id:null}
  if (platform==='ios')
    requireValue(device?.id===entrant_id && !device.keyId && device.publicKey,'Device proof required',401)
  return admit(db,event,session,build,{token,source,live:true,device})
}

// SQL fragments are fixed here. The two parameters are supplied only by
// the App Attest verifier. Advancing the counter in Postgres prevents two
// workers from spending the same assertion, including on a reused socket.
function deviceCheck(device) {
  if (!device) return {sql:'SELECT 1',args:[]}
  if (device.keyId) return {
    sql:`INSERT INTO app_installations(id,key_id,public_key) SELECT $5,$16,$17 FROM eligible
      ON CONFLICT DO NOTHING RETURNING id`,
    args:[device.keyId,device.publicKey]
  }
  requireValue(Number.isSafeInteger(device.signCount) && device.signCount>0,'Invalid counter',401)
  return {
    sql:`UPDATE app_installations SET counter=$16 WHERE id=$5 AND public_key=$17 AND counter<$16 RETURNING id`,
    args:[device.signCount,device.publicKey]
  }
}

async function admit(db,event,session,build,{token,source,fresh,live=false,device,browser,newBrowser}={}) {
  requireValue(writes(),'Ranked play is paused',503)
  const platform = session.installation_id ? 'ios' : 'web'
  const limits = []
  if (source) limits.push([hash('write/'+source),60])
  if (live) limits.push([hash('connect/'+source),45])
  const proof = deviceCheck(device)
  // One atomic Postgres statement. The unique active_session and
  // active_entrant indexes arbitrate concurrent starts on different workers.
  // Read the expired update's RETURNING rows before inserting a replacement.
  const {rows:[result]} = await db.query(`
    WITH remembered AS (
      SELECT entrant_id FROM nickname_claims WHERE browser_hash=$13 AND expires_at>now()
    ), guest AS (
      SELECT id FROM sessions WHERE $4::bytea IS NOT NULL AND token_hash=$6
        AND installation_id IS NULL AND expires_at>now()
        AND browser_hash=$13
        AND (guest_id IS NULL OR guest_id=(SELECT entrant_id FROM remembered))
    ), candidate AS (
      SELECT coalesce((SELECT id FROM guest),$3::uuid) AS id,
        coalesce($5::uuid,$15::uuid,(SELECT entrant_id FROM remembered),(SELECT id FROM guest),$3) AS entrant
    ), limits AS (
      SELECT * FROM unnest($7::bytea[],$8::integer[]) AS t(subject,cap)
      UNION ALL
      SELECT sha256(convert_to('attempts/'||entrant::text,'UTF8')),12 FROM candidate
    ), counters AS (
      INSERT INTO rate_limits(subject) SELECT subject FROM limits ORDER BY subject
      ON CONFLICT (minute,subject) DO UPDATE SET hits=rate_limits.hits+1
      RETURNING subject,hits
    ), quota AS (
      SELECT bool_and(hits<=cap) AS allowed FROM counters JOIN limits USING (subject)
    ), eligible AS (
      SELECT id FROM boards WHERE id=$1 AND enabled AND rules=$9 AND platform=$10 AND event=$11
    ), proved AS (
      ${proof.sql}
    ), renewed AS (
      UPDATE sessions SET expires_at=CASE WHEN installation_id IS NULL
        THEN now()+interval '30 minutes' ELSE expires_at END
      WHERE id=(SELECT id FROM candidate) AND installation_id IS NOT DISTINCT FROM $5 AND expires_at>now()
        AND coalesce(installation_id,guest_id,id)=(SELECT entrant FROM candidate)
        AND ($6::bytea IS NULL OR token_hash=$6) AND (SELECT allowed FROM quota)
        AND EXISTS(SELECT FROM proved)
      RETURNING id
    ), created AS (
      INSERT INTO sessions(id,token_hash,installation_id,guest_id,browser_hash,expires_at)
      SELECT $3,$4,$5,(SELECT entrant_id FROM remembered),
        CASE WHEN EXISTS(SELECT FROM remembered) THEN $13 ELSE $14 END,
        now()+CASE WHEN $5::uuid IS NULL THEN interval '30 minutes' ELSE interval '10 minutes' END
      FROM eligible,quota
      WHERE $4 IS NOT NULL AND allowed AND NOT EXISTS(SELECT FROM guest) AND EXISTS(SELECT FROM proved)
      RETURNING id
    ), owner AS (
      SELECT id,(SELECT entrant FROM candidate) AS entrant FROM renewed
      UNION ALL SELECT id,(SELECT entrant FROM candidate) FROM created
    ), expired AS (
      UPDATE runs SET state='incomplete',reason='Attempt expired'
      WHERE state IN ('ready','live') AND entrant_id=(SELECT entrant FROM owner) AND expires_at<=now()
        AND EXISTS(SELECT FROM eligible) RETURNING id
    ), started AS (
      INSERT INTO runs(board_id,engine_build,session_id,entrant_id,state,expires_at)
      SELECT eligible.id,$2,owner.id,owner.entrant,CASE WHEN $12 THEN 'live' ELSE 'ready' END,
        now()+CASE WHEN $12 THEN interval '110 seconds' ELSE interval '25 seconds' END
      FROM eligible CROSS JOIN owner CROSS JOIN (SELECT count(*) FROM expired) cleared
      ON CONFLICT DO NOTHING RETURNING id,session_id,entrant_id
    ), active AS (
      UPDATE nickname_claims SET expires_at=now()+interval '12 months'
      WHERE entrant_id=(SELECT entrant_id FROM started) AND expires_at>now()
    ), dropped AS (
      DELETE FROM runs WHERE entrant_id=(SELECT entrant FROM owner)
        AND state='verified' AND EXISTS(SELECT FROM started)
    )
    SELECT allowed,EXISTS(SELECT FROM eligible) AS enabled,EXISTS(SELECT FROM proved) AS proved,
      EXISTS(SELECT FROM owner) AS valid,
      EXISTS(SELECT FROM created) AS created,EXISTS(SELECT FROM remembered) AS remember,
      started.id,started.session_id,started.entrant_id FROM quota LEFT JOIN started ON true`,
  [boardId(event,platform),build,session.id,fresh,session.installation_id,token,
    limits.map(([key])=>key),limits.map(([,cap])=>cap),rulesVersion,platform,event,live,
    browser,newBrowser,session.guest_id,...proof.args])
  requireValue(result.allowed,'Too many requests. Try again in a minute.',429)
  requireValue(result.enabled,'Ranked play is paused',503)
  requireValue(result.proved,'Try again with a new challenge',409)
  requireValue(result.valid,'Attempt expired',401)
  requireValue(result.id,'An attempt is already open. Finish it or wait for it to expire.',409)
  if (fresh) return result
  return {id:result.id,event}
}

export async function cancelStart(db,id,session) {
  requireValue(session,'Attempt expired',401)
  // A cancelled start can race the upgrade. The socket owns any live run.
  await db.query("DELETE FROM runs WHERE id=$1 AND session_id=$2 AND state='ready'",[id,session.id])
  return {}
}

export async function claim(db,id,token,build,platform='web',previous=null,source='local') {
  requireValue(writes(),'Ranked play is paused',503)
  const {rows:[result]} = await db.query(`WITH quota AS (
    INSERT INTO rate_limits(subject) VALUES ($8)
    ON CONFLICT (minute,subject) DO UPDATE SET hits=rate_limits.hits+1 RETURNING hits<=45 AS allowed
  ), claimed AS (
    UPDATE runs r SET state='live',expires_at=now()+interval '110 seconds'
    FROM sessions s LEFT JOIN app_installations a ON a.id=s.installation_id,boards b
    WHERE r.id=$1 AND s.token_hash=$2 AND r.engine_build=$3 AND r.session_id=s.id
      AND (SELECT allowed FROM quota)
      AND s.expires_at>now() AND r.entrant_id=coalesce(s.installation_id,s.guest_id,s.id)
      AND r.state='ready' AND r.expires_at>now() AND r.board_id=b.id
      AND b.platform=$5 AND b.enabled AND b.rules=$4
      AND (s.installation_id IS NOT NULL)=(b.platform='ios')
      AND ($6::uuid IS NULL OR (r.entrant_id=$6 AND r.board_id=$7))
      RETURNING b.event,r.entrant_id,r.board_id,r.session_id,a.public_key,a.counter
  ) SELECT * FROM quota LEFT JOIN claimed ON true`,
    [id,token,build,rulesVersion,platform,previous?.entrant_id,previous?.board_id,hash('connect/'+source)])
  const {allowed,...run} = result
  requireValue(allowed,'Too many requests. Try again in a minute.',429)
  requireValue(run.event,'Attempt unavailable',409)
  return run
}

export async function abandon(db,id,reason) {
  await db.query(`UPDATE runs SET state='incomplete',reason=$2,finished_at=now()
    WHERE id=$1 AND state IN ('ready','live')`,[id,reason])
}

export async function discard(db,id,session,ticket) {
  await db.query(`DELETE FROM runs WHERE id=$1 AND session_id=$2 AND ticket_hash=$3
    AND state='verified'`,[id,session.id,hash(ticket)])
  return {}
}

// A twist is triggered on press. The duration of that tap has no effect
// on the simulation. Keep release times for holds, charges and the hurdle.
function actions(inputs) {
  return inputs.filter(([,key,down]) => key!=='ArrowUp' || down)
}

function pattern(inputs) {
  const edges = actions(inputs)
  if (edges.length<8) return null
  return hash(JSON.stringify(edges.map(([,key,down,quarter])=>[key,down,quarter])))
}

async function matchingTiming(db,run) {
  if (!run.control_pattern) return false
  // Use a small indexed shortlist. Similarity is only a private review
  // signal. Same skills or totals alone should never trigger this rule.
  const {rows} = await db.query(`SELECT replay->'inputs' AS inputs FROM runs
    WHERE board_id=$1 AND control_pattern=$2 AND entrant_id<>$3 AND replay IS NOT NULL
      AND state IN ('review','published','revoked')
    ORDER BY finished_at DESC LIMIT 32`,[run.board_id,run.control_pattern,run.entrant_id])
  const current = actions(run.replay.inputs)
  return rows.some(({inputs})=>{
    const other = actions(inputs)
    const matched = current.filter(([tick],i)=>Math.abs(tick-other[i][0])<=2)
    return matched.length>=current.length*.9
  })
}

export async function finish(db,id,result,recording) {
  if (result.state !== 'verified') return abandon(db,id,result.reason)
  requireValue(writes(),'Ranked play is paused',503)
  // Returned exactly once over the live connection. The game keeps the
  // ticket in memory only while showing this particular scorecard.
  const ticket = randomBytes(32).toString('base64url')
  const {rows:[card]} = await db.query(`UPDATE runs r SET state='verified',finished_at=clock_timestamp(),
      expires_at=now()+interval '5 minutes',points=$2,parts=$3,replay=$4,fingerprint=$5,control_pattern=$6,ticket_hash=$7
    FROM boards b,sessions s WHERE r.id=$1 AND r.state='live' AND r.expires_at>now() AND b.id=r.board_id
      AND b.enabled AND s.id=r.session_id AND s.expires_at>now() AND r.entrant_id=coalesce(s.installation_id,s.guest_id,s.id)
    RETURNING (SELECT nickname FROM nickname_claims WHERE entrant_id=r.entrant_id AND expires_at>now()) AS nickname`,
    [id,result.points,result.parts,recording,hash(JSON.stringify(recording.inputs)),pattern(recording.inputs),hash(ticket)])
  requireValue(card,'Attempt expired',409)
  return card.nickname ? {ticket,nickname:card.nickname} : {ticket}
}

async function updateBest(db,run) {
  await db.query(`INSERT INTO leaderboard_bests(board_id,entrant_id,run_id,points,finished_at)
    SELECT board_id,entrant_id,id,points,finished_at FROM runs r JOIN nickname_claims n USING (entrant_id)
      WHERE board_id=$1 AND entrant_id=$2 AND state='published'
        AND r.nickname=n.nickname AND published_at>=n.claimed_at AND n.expires_at>now()
      ORDER BY points DESC,finished_at,id LIMIT 1
    ON CONFLICT(board_id,entrant_id) DO UPDATE SET run_id=excluded.run_id,
      points=excluded.points,finished_at=excluded.finished_at`,[run.board_id,run.entrant_id])
}

async function lockBoard(db,board) {
  // One short lock per board also serializes duplicate/record decisions.
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',[board])
}

async function confirmation(db,run) {
  const {rows} = await db.query(`SELECT run_id FROM active_bests WHERE board_id=$1
    ORDER BY points DESC,finished_at,entrant_id LIMIT 10`,[run.board_id])
  const rank = rows.findIndex(row=>row.run_id===run.id)+1
  return {state:run.state,points:run.points,parts:run.parts,rank:rank || null}
}

// Unicode compatibility forms (including full-width letters) and case
// variants share a key. Preserve the first spelling for display and retries.
const nameKey = nickname => nickname.toUpperCase().normalize('NFKC')

async function reserveName(db,run,nickname) {
  // Clear expired slots before the insert. Different boards can race for a
  // name, so the unique indexes decide the winner without raising an error.
  const {rows:[claim]} = await db.query(`WITH expired AS (
      DELETE FROM nickname_claims WHERE expires_at<=now()
        AND (name_key=$3 OR entrant_id=$1) RETURNING entrant_id
    ), renewed AS (
      UPDATE nickname_claims SET expires_at=now()+interval '12 months'
      WHERE entrant_id=$1 AND name_key=$3 AND expires_at>now()
        AND browser_hash IS NOT DISTINCT FROM $4 RETURNING nickname
    ), created AS (
      INSERT INTO nickname_claims(entrant_id,nickname,name_key,browser_hash,expires_at)
      SELECT $1,$2,$3,$4,now()+interval '12 months' FROM (SELECT count(*) FROM expired) cleared
      WHERE NOT EXISTS(SELECT FROM renewed)
      ON CONFLICT DO NOTHING RETURNING nickname
    )
    SELECT coalesce((SELECT nickname FROM renewed),(SELECT nickname FROM created)) AS nickname,
      EXISTS(SELECT FROM nickname_claims WHERE entrant_id=$1 AND expires_at>now()) AS has_name`,
    [run.entrant_id,nickname,nameKey(nickname),run.browser_hash])
  requireValue(claim.nickname,claim.has_name ? 'Use the nickname you already claimed.'
    : 'That nickname is taken. Choose another.',409)
  return claim.nickname
}

export async function publish(pool,id,session,ticket,name) {
  const nickname = nicknameFor(name)
  return transaction(pool,async db => {
    const {rows:[run]} = await db.query(`SELECT r.*,s.browser_hash,b.review_at,b.enabled,r.expires_at<=now() AS expired
      FROM runs r JOIN boards b ON b.id=r.board_id JOIN sessions s ON s.id=r.session_id
      WHERE r.id=$1 AND s.id=$2 AND s.expires_at>now() AND r.ticket_hash=$3
        AND r.entrant_id=coalesce(s.installation_id,s.guest_id,s.id)
        AND (s.installation_id IS NOT NULL)=(b.platform='ios') FOR UPDATE OF r`,
      [id,session.id,hash(ticket)])
    requireValue(run,'Scorecard unavailable',404)
    requireValue(!run.expired,'Scorecard expired. Start a new attempt.',409)
    // An identical retry can recover a dropped response, never rename a post.
    if (['published','review'].includes(run.state)) {
      requireValue(nameKey(run.nickname)===nameKey(nickname),'This score has already been submitted.',409)
      return confirmation(db,run)
    }
    requireValue(run.state === 'verified','This result is not eligible',409)
    requireValue(writes() && run.enabled,'Posting is paused',503)
    await lockBoard(db,run.board_id)
    const reserved = await reserveName(db,run,nickname)
    const {rows:[signals]} = await db.query(`SELECT
      EXISTS(SELECT 1 FROM runs WHERE board_id=$1 AND fingerprint=$2 AND entrant_id<>$3
        AND state IN ('review','published','revoked')) AS duplicate,
      (SELECT points FROM active_bests WHERE board_id=$1 ORDER BY points DESC LIMIT 1) AS record,
      EXISTS(SELECT 1 FROM active_bests WHERE board_id=$1 OFFSET 4) AS established`,
      [run.board_id,run.fingerprint,run.entrant_id])
    const reason = signals.duplicate ? 'Matching controls across players'
      : run.points >= run.review_at ? 'Exceptional score'
      : signals.established && run.points > signals.record ? 'New board record'
      : await matchingTiming(db,run) ? 'Similar control timing across players' : null
    run.state = reason ? 'review' : 'published'
    await db.query(`UPDATE runs SET nickname=$2,state=$3,review_reason=$4,
      published_at=CASE WHEN $3='published' THEN now() END WHERE id=$1`,[id,reserved,run.state,reason])
    if (!reason) await updateBest(db,run)
    return confirmation(db,run)
  })
}

// Only the operator CLI has the administrative database connection.
export async function moderate(pool,id,decision) {
  requireValue(['approve','revoke'].includes(decision))
  await transaction(pool,async db => {
    const {rows:[run]} = await db.query('SELECT * FROM runs WHERE id=$1 FOR UPDATE',[id])
    requireValue(run && (run.state==='review' || (decision==='revoke' && run.state==='published')),
      'Cannot moderate that result',409)
    await lockBoard(db,run.board_id)
    const approve = decision==='approve'
    await db.query(`UPDATE runs SET state=$2,reviewed_at=now(),
      published_at=CASE WHEN $2='published' THEN now() ELSE published_at END WHERE id=$1`,
      [id,approve?'published':'revoked'])
    if (!approve) await db.query('DELETE FROM leaderboard_bests WHERE run_id=$1',[id])
    await updateBest(db,run)
  })
}

// Run housekeeping off the start path. No session or attempt relies on
// background deletion for expiry checks.
export function scheduleExpiry(db) {
  if (Math.random()>=.02) return
  const cleanup = expire(db).catch(error => console.error('Expire attempts',error.code))
  if (process.env.VERCEL) waitUntil(cleanup)
  else return cleanup
}

export async function expire(db) {
  await db.query(`DELETE FROM rate_limits WHERE minute < now()-interval '10 minutes';
    DELETE FROM app_challenges WHERE expires_at<=now();
    DELETE FROM nickname_claims WHERE expires_at<=now();
    DELETE FROM sessions WHERE expires_at<=now();
    DELETE FROM runs WHERE state IN ('ready','live','incomplete','verified') AND expires_at<=now();
    UPDATE runs SET ticket_hash=NULL WHERE ticket_hash IS NOT NULL AND expires_at<=now();
    UPDATE runs SET control_pattern=NULL,
      replay=CASE WHEN replay->'landings'->0 ? 'raw'
        THEN jsonb_build_object('landings',replay->'landings') END
      WHERE replay ? 'inputs' AND finished_at<now()-interval '30 days'`)
}
