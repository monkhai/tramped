import {randomBytes} from 'node:crypto'
import {waitUntil} from '@vercel/functions'
import {rulesVersion} from '../web/ranked/version.js'
import {transaction} from './db.js'
import {hash,requireValue} from './requests.js'

export const boardId = (event,platform='web') => platform + '-' + event + '-' + rulesVersion
export const writes = () => process.env.LEADERBOARD_PAUSED !== '1'
const entrant = session => session.installation_id || session.id

export async function standings(db, event, platform='web') {
  const id = boardId(event,platform)
  // One snapshot for both the switch and the ordered scores. Preserve
  // the board row even when nobody has posted yet.
  const {rows} = await db.query(`SELECT b.enabled,r.nickname,t.points FROM boards b
    LEFT JOIN LATERAL (SELECT run_id,points,finished_at,entrant_id FROM leaderboard_bests
      WHERE board_id=b.id ORDER BY points DESC,finished_at,entrant_id LIMIT 10) t ON true
    LEFT JOIN runs r ON r.id=t.run_id WHERE b.id=$1
    ORDER BY t.points DESC,t.finished_at,t.entrant_id`,[id])
  requireValue(rows.length, 'Board unavailable',503)
  const entries = rows.filter(r=>r.points!==null).map(({nickname,points},i)=>({nickname,points,rank:i+1}))
  return {event,enabled:writes() && rows[0].enabled,entries}
}

export function begin(db,event,session,build) {
  return admit(db,event,session,build)
}

// Only called on an idle socket that already proved ownership. Do not
// take an event, previous ID, build or credential from the retry message.
export function restart(db,{owner,token,source,platform},build) {
  const {event,board_id,entrant_id,session_id} = owner
  requireValue(boardId(event,platform)===board_id && token,'Attempt unavailable',409)
  const session = {id:session_id,installation_id:platform==='ios'?entrant_id:null}
  requireValue(entrant(session)===entrant_id,'Attempt unavailable',409)
  return admit(db,event,session,build,{token,source})
}

async function admit(db,event,session,build,live) {
  requireValue(writes(),'Ranked play is paused',503)
  const slot = entrant(session)
  const platform = session.installation_id ? 'ios' : 'web'
  const limits = [['attempts',slot,12]]
  // HTTP starts already spend the IP quotas at the request and upgrade.
  if (live) limits.push(['write',live.source,60],['connect',live.source,45])
  const subjects = limits.map(([action,subject])=>hash(action+'/'+subject))
  // One atomic Postgres statement. The unique active_session and
  // active_entrant indexes arbitrate concurrent starts on different workers.
  // Read the expired update's RETURNING rows before inserting a replacement.
  const {rows:[result]} = await db.query(`
    WITH limits AS (
      SELECT * FROM unnest($7::bytea[],$8::integer[]) AS t(subject,cap)
    ), counters AS (
      INSERT INTO rate_limits(subject) SELECT subject FROM limits ORDER BY subject
      ON CONFLICT (minute,subject) DO UPDATE SET hits=rate_limits.hits+1
      RETURNING subject,hits
    ), quota AS (
      SELECT bool_and(hits<=cap) AS allowed FROM counters JOIN limits USING (subject)
    ), owner AS (
      UPDATE sessions SET expires_at=CASE WHEN installation_id IS NULL
        THEN now()+interval '30 minutes' ELSE expires_at END
      WHERE id=$3 AND installation_id IS NOT DISTINCT FROM $5 AND expires_at>now()
        AND ($6::bytea IS NULL OR token_hash=$6) AND (SELECT allowed FROM quota)
      RETURNING id
    ), eligible AS (
      SELECT b.id FROM boards b,owner WHERE b.id=$1 AND b.enabled AND b.rules=$9
        AND b.platform=$10 AND b.event=$11
    ), expired AS (
      UPDATE runs SET state='incomplete',reason='Attempt expired'
      WHERE state IN ('ready','live') AND entrant_id=$4 AND expires_at<=now()
        AND EXISTS(SELECT FROM eligible) RETURNING id
    ), started AS (
      INSERT INTO runs(board_id,engine_build,session_id,entrant_id,state,expires_at)
      SELECT eligible.id,$2,$3,$4,CASE WHEN $6::bytea IS NULL THEN 'ready' ELSE 'live' END,
        now()+CASE WHEN $6::bytea IS NULL THEN interval '25 seconds' ELSE interval '110 seconds' END
      FROM eligible CROSS JOIN (SELECT count(*) FROM expired) cleared RETURNING id
    ), dropped AS (
      DELETE FROM runs WHERE entrant_id=$4 AND state='verified' AND EXISTS(SELECT FROM started)
    )
    SELECT allowed,EXISTS(SELECT FROM owner) AS valid,(SELECT id FROM started) AS id FROM quota`,
  [boardId(event,platform),build,session.id,slot,session.installation_id,live?.token,
    subjects,limits.map(entry=>entry[2]),rulesVersion,platform,event]).catch(error=>{
    requireValue(error.code !== '23505','An attempt is already open. Finish it or wait for it to expire.',409)
    throw error
  })
  requireValue(result.allowed,'Too many requests. Try again in a minute.',429)
  requireValue(result.valid,'Attempt expired',401)
  requireValue(result.id,'Ranked play is paused',503)
  return {id:result.id,event}
}

export async function cancelStart(db,id,session) {
  requireValue(session,'Attempt expired',401)
  // A cancelled start can race the upgrade. The socket owns any live run.
  await db.query("DELETE FROM runs WHERE id=$1 AND session_id=$2 AND state='ready'",[id,session.id])
  return {}
}

export async function claim(db,id,token,build,platform='web',previous=null) {
  requireValue(writes(),'Ranked play is paused',503)
  const {rows:[run]} = await db.query(`UPDATE runs r SET state='live',expires_at=now()+interval '110 seconds'
    FROM sessions s,boards b WHERE r.id=$1 AND s.token_hash=$2 AND r.engine_build=$3 AND r.session_id=s.id
      AND s.expires_at>now() AND r.entrant_id=coalesce(s.installation_id,s.id)
      AND r.state='ready' AND r.expires_at>now() AND r.board_id=b.id
      AND b.platform=$5 AND b.enabled AND b.rules=$4
      AND (s.installation_id IS NOT NULL)=(b.platform='ios')
      AND ($6::uuid IS NULL OR (r.entrant_id=$6 AND r.board_id=$7))
      RETURNING b.event,r.entrant_id,r.board_id,r.session_id`,[id,token,build,rulesVersion,platform,previous?.entrant_id,previous?.board_id])
  requireValue(run,'Attempt unavailable',409)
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
  const {rowCount} = await db.query(`UPDATE runs r SET state='verified',finished_at=clock_timestamp(),
      expires_at=now()+interval '5 minutes',points=$2,parts=$3,replay=$4,fingerprint=$5,control_pattern=$6,ticket_hash=$7
    FROM boards b,sessions s WHERE r.id=$1 AND r.state='live' AND r.expires_at>now() AND b.id=r.board_id
      AND b.enabled AND s.id=r.session_id AND s.expires_at>now() AND r.entrant_id=coalesce(s.installation_id,s.id)`,
    [id,result.points,result.parts,recording,hash(JSON.stringify(recording.inputs)),pattern(recording.inputs),hash(ticket)])
  requireValue(rowCount === 1,'Attempt expired',409)
  return ticket
}

async function updateBest(db,run) {
  await db.query(`INSERT INTO leaderboard_bests(board_id,entrant_id,run_id,points,finished_at)
    SELECT board_id,entrant_id,id,points,finished_at FROM runs WHERE board_id=$1 AND entrant_id=$2
      AND state='published' ORDER BY points DESC,finished_at,id LIMIT 1
    ON CONFLICT(board_id,entrant_id) DO UPDATE SET run_id=excluded.run_id,
      points=excluded.points,finished_at=excluded.finished_at`,[run.board_id,run.entrant_id])
}

async function lockBoard(db,board) {
  // One short lock per board also serializes duplicate/record decisions.
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',[board])
}

async function confirmation(db,run) {
  const {rows} = await db.query(`SELECT run_id FROM leaderboard_bests WHERE board_id=$1
    ORDER BY points DESC,finished_at,entrant_id LIMIT 10`,[run.board_id])
  const rank = rows.findIndex(row=>row.run_id===run.id)+1
  return {state:run.state,points:run.points,parts:run.parts,rank:rank || null}
}

export async function publish(pool,id,session,ticket,nickname) {
  return transaction(pool,async db => {
    const {rows:[run]} = await db.query(`SELECT r.*,b.review_at,b.enabled,r.expires_at<=now() AS expired
      FROM runs r JOIN boards b ON b.id=r.board_id JOIN sessions s ON s.id=r.session_id
      WHERE r.id=$1 AND s.id=$2 AND s.expires_at>now() AND r.ticket_hash=$3
        AND r.entrant_id=coalesce(s.installation_id,s.id)
        AND (s.installation_id IS NOT NULL)=(b.platform='ios') FOR UPDATE OF r`,
      [id,session.id,hash(ticket)])
    requireValue(run,'Scorecard unavailable',404)
    requireValue(!run.expired,'Scorecard expired. Start a new attempt.',409)
    // An identical retry can recover a dropped response, never rename a post.
    if (['published','review'].includes(run.state)) {
      requireValue(run.nickname===nickname,'This score has already been submitted.',409)
      return confirmation(db,run)
    }
    requireValue(run.state === 'verified','This result is not eligible',409)
    requireValue(writes() && run.enabled,'Posting is paused',503)
    await lockBoard(db,run.board_id)
    const {rows:[signals]} = await db.query(`SELECT
      EXISTS(SELECT 1 FROM runs WHERE board_id=$1 AND fingerprint=$2 AND entrant_id<>$3
        AND state IN ('review','published','revoked')) AS duplicate,
      (SELECT points FROM leaderboard_bests WHERE board_id=$1 ORDER BY points DESC LIMIT 1) AS record,
      EXISTS(SELECT 1 FROM leaderboard_bests WHERE board_id=$1 OFFSET 4) AS established`,
      [run.board_id,run.fingerprint,run.entrant_id])
    const reason = signals.duplicate ? 'Matching controls across players'
      : run.points >= run.review_at ? 'Exceptional score'
      : signals.established && run.points > signals.record ? 'New board record'
      : await matchingTiming(db,run) ? 'Similar control timing across players' : null
    run.state = reason ? 'review' : 'published'
    await db.query(`UPDATE runs SET nickname=$2,state=$3,review_reason=$4,
      published_at=CASE WHEN $3='published' THEN now() END WHERE id=$1`,[id,nickname,run.state,reason])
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
    DELETE FROM sessions WHERE expires_at<=now();
    DELETE FROM runs WHERE state IN ('ready','live','incomplete','verified') AND expires_at<=now();
    UPDATE runs SET ticket_hash=NULL WHERE ticket_hash IS NOT NULL AND expires_at<=now();
    UPDATE runs SET replay=NULL,control_pattern=NULL WHERE replay IS NOT NULL AND finished_at<now()-interval '30 days'`)
}
