import {rulesVersion} from '../web/ranked/rules.js'
import {transaction} from './db.js'
import {hash,requireValue,rate} from './requests.js'

const boardId = (event,session) => (session?.platform || 'web') + '-' + event + '-' + rulesVersion
const writes = () => process.env.LEADERBOARD_PAUSED !== '1'

function publicRun(row) {
  return {id:row.id,event:row.event,state:row.state,points:row.points,parts:row.parts,reason:row.reason}
}

export async function standings(db, event, session) {
  const id = boardId(event,session)
  const player = session?.player_id ?? null
  const {rows:[board]} = await db.query('SELECT enabled FROM boards WHERE id=$1',[id])
  requireValue(board, 'Board unavailable',503)
  const {rows} = await db.query(`WITH leaders AS (
      SELECT player_id,points,finished_at FROM leaderboard_bests WHERE board_id=$1
      ORDER BY points DESC,finished_at,player_id LIMIT 10
    ), visible AS (
      SELECT player_id,points,row_number() OVER (ORDER BY points DESC,finished_at,player_id)::integer AS rank
      FROM leaders
      UNION ALL
      SELECT me.player_id,me.points,(1+(SELECT count(*) FROM leaderboard_bests b
        WHERE b.board_id=$1 AND (b.points>me.points OR (b.points=me.points AND
          (b.finished_at,b.player_id)<(me.finished_at,me.player_id)))))::integer
      FROM leaderboard_bests me WHERE me.board_id=$1 AND me.player_id=$2
        AND NOT EXISTS (SELECT 1 FROM leaders WHERE player_id=$2)
    )
    SELECT nickname,points,coalesce(player_id=$2,false) AS yours,rank
    FROM visible v JOIN players p ON v.player_id=p.id ORDER BY rank`,[id,player])
  let recent
  if (session?.id) {
    const {rows:[run]} = await db.query(`SELECT id,state,points FROM runs WHERE board_id=$1 AND
      ((player_id IS NULL AND session_id=$2) OR player_id=$3)
      AND (state='review' OR (state='verified' AND expires_at>now()))
      ORDER BY finished_at DESC LIMIT 1`,[id,session.id,player])
    recent = run
  }
  return {event,enabled:writes() && board.enabled,entries:rows.slice(0,10),best:rows.find(r => r.yours),
    nickname:session?.nickname,recent}
}

export async function status(db, id, session) {
  const {rows:[run]} = await db.query(`SELECT r.*,b.event FROM runs r JOIN boards b ON b.id=r.board_id
    WHERE r.id=$1 AND ((r.player_id IS NULL AND r.session_id=$2) OR r.player_id=$3) AND b.platform=$4`,
    [id,session.id,session.player_id,session.platform || 'web'])
  requireValue(run,'Result not found',404)
  if (['ready','live','verified'].includes(run.state) && run.expires_at <= new Date())
    return {id,state:'incomplete',event:run.event,reason:'Attempt expired'}
  return {...publicRun(run), nickname:session.nickname}
}

export async function begin(pool, event, session, build) {
  requireValue(writes(),'Ranked play is paused',503)
  await rate(pool, 'attempts', session.player_id || session.id, 12)
  return transaction(pool,async db => {
    // Serialize competing starts even on different function instances.
    const owner = await db.query(`SELECT 1 FROM sessions WHERE id=$1 AND player_id IS NOT DISTINCT FROM $2
      AND expires_at>now() FOR UPDATE`,[session.id,session.player_id ?? null])
    requireValue(owner.rowCount,'Session changed. Try again.',401)
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',[session.player_id || session.id])
    await db.query(`UPDATE runs SET state='incomplete',reason='Attempt expired'
      WHERE state IN ('ready','live') AND (session_id=$1 OR player_id=$2) AND expires_at<=now()`,
      [session.id, session.player_id])
    const {rows:[run]} = await db.query(`INSERT INTO runs(board_id,engine_build,session_id,player_id,state)
      SELECT id,$2,$3,$4,'ready' FROM boards WHERE id=$1 AND enabled RETURNING id`,
      [boardId(event,session),build,session.id,session.player_id]).catch(error => {
        requireValue(error.code !== '23505','An attempt is already open. Finish it or wait for it to expire.',409)
        throw error
      })
    requireValue(run,'Ranked play is paused',503)
    return {id:run.id,event,nickname:session.nickname}
  })
}

export async function claim(db,id,token,build,platform='web') {
  requireValue(writes(),'Ranked play is paused',503)
  const {rows:[run]} = await db.query(`UPDATE runs r SET state='live',expires_at=now()+interval '110 seconds'
    FROM sessions s,boards b WHERE r.id=$1 AND s.token_hash=$2 AND r.engine_build=$3 AND r.session_id=s.id
      AND s.expires_at>now() AND r.player_id IS NOT DISTINCT FROM s.player_id
      AND r.state='ready' AND r.expires_at>now() AND r.board_id=b.id
      AND b.platform=$5 AND b.enabled AND b.rules=$4
      AND (s.player_id IS NULL AND b.platform='web' OR EXISTS (
        SELECT 1 FROM players p WHERE p.id=s.player_id AND p.platform=b.platform))
      RETURNING b.event`,[id,token,build,rulesVersion,platform])
  requireValue(run,'Attempt unavailable',409)
  return run.event
}

export async function abandon(db,id,reason) {
  await db.query(`UPDATE runs SET state='incomplete',reason=$2,finished_at=now()
    WHERE id=$1 AND state IN ('ready','live')`,[id,reason])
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
    WHERE board_id=$1 AND control_pattern=$2 AND player_id<>$3 AND replay IS NOT NULL
      AND state IN ('review','published','revoked')
    ORDER BY finished_at DESC LIMIT 32`,[run.board_id,run.control_pattern,run.player_id])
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
  const {rowCount} = await db.query(`UPDATE runs r SET state='verified',finished_at=clock_timestamp(),
      expires_at=now()+interval '24 hours',points=$2,parts=$3,replay=$4,fingerprint=$5,control_pattern=$6
    FROM boards b,sessions s WHERE r.id=$1 AND r.state='live' AND r.expires_at>now() AND b.id=r.board_id
      AND b.enabled AND s.id=r.session_id AND s.expires_at>now() AND r.player_id IS NOT DISTINCT FROM s.player_id`,
    [id,result.points,result.parts,recording,hash(JSON.stringify(recording.inputs)),pattern(recording.inputs)])
  requireValue(rowCount === 1,'Attempt expired',409)
}

async function updateBest(db,run) {
  await db.query(`INSERT INTO leaderboard_bests(board_id,player_id,run_id,points,finished_at)
    SELECT board_id,player_id,id,points,finished_at FROM runs WHERE board_id=$1 AND player_id=$2
      AND state='published' ORDER BY points DESC,finished_at,id LIMIT 1
    ON CONFLICT(board_id,player_id) DO UPDATE SET run_id=excluded.run_id,
      points=excluded.points,finished_at=excluded.finished_at`,[run.board_id,run.player_id])
}

async function lockBoard(db,board) {
  // One short lock per board also serializes duplicate/record decisions.
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',[board])
}

export async function publish(pool,id,session,nickname) {
  requireValue(session.player_id,'Sign in to post',401)
  return transaction(pool,async db => {
    const {rows:[run]} = await db.query(`SELECT r.*,b.event,b.review_at,b.enabled,r.expires_at<=now() AS expired
      FROM runs r JOIN boards b ON b.id=r.board_id JOIN sessions s ON s.id=$2
        JOIN players p ON p.id=s.player_id AND p.platform=b.platform
      WHERE r.id=$1 AND s.player_id=$3 AND s.expires_at>now() AND b.platform=$4 AND
        (r.player_id=$3 OR (r.player_id IS NULL AND r.session_id=s.id)) FOR UPDATE OF r`,
      [id,session.id,session.player_id,session.platform || 'web'])
    requireValue(run,'Result not found',404)
    if (['published','review'].includes(run.state)) return publicRun(run)
    requireValue(run.state === 'verified' && !run.expired,'This result is not eligible',409)
    requireValue(writes() && run.enabled,'Posting is paused',503)
    await lockBoard(db,run.board_id)
    if (session.platform==='ios') {
      // Claim a name once, in the same transaction as the first public post.
      const named = await db.query(`UPDATE players SET nickname=$2
        WHERE id=$1 AND platform='ios' AND (nickname IS NULL OR nickname=$2) RETURNING id`,
        [session.player_id,nickname]).catch(error => {
          requireValue(error.code!=='23505','Nickname taken. Choose another.',409)
          throw error
        })
      requireValue(named.rowCount,'Use your existing nickname',409)
    }
    const {rows:[signals]} = await db.query(`SELECT
      EXISTS(SELECT 1 FROM runs WHERE board_id=$1 AND fingerprint=$2 AND player_id<>$3
        AND state IN ('review','published','revoked')) AS duplicate,
      (SELECT points FROM leaderboard_bests WHERE board_id=$1 ORDER BY points DESC LIMIT 1) AS record,
      EXISTS(SELECT 1 FROM leaderboard_bests WHERE board_id=$1 OFFSET 4) AS established`,
      [run.board_id,run.fingerprint,session.player_id])
    run.player_id = session.player_id
    const reason = signals.duplicate ? 'Matching controls across players'
      : run.points >= run.review_at ? 'Exceptional score'
      : signals.established && run.points > signals.record ? 'New board record'
      : await matchingTiming(db,run) ? 'Similar control timing across players' : null
    run.state = reason ? 'review' : 'published'
    await db.query(`UPDATE runs SET player_id=$2,state=$3,review_reason=$4,
      published_at=CASE WHEN $3='published' THEN now() END WHERE id=$1`,[id,run.player_id,run.state,reason])
    if (!reason) await updateBest(db,run)
    return publicRun(run)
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

export async function expire(db) {
  await db.query(`DELETE FROM rate_limits WHERE minute < now()-interval '10 minutes';
    DELETE FROM app_challenges WHERE expires_at<=now();
    DELETE FROM sessions WHERE expires_at<=now();
    DELETE FROM runs WHERE state IN ('ready','live','incomplete','verified') AND expires_at<=now();
    UPDATE runs SET replay=NULL,control_pattern=NULL WHERE replay IS NOT NULL AND finished_at<now()-interval '30 days'`)
}
