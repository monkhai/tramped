import {database} from './db.js'
import {checkId} from './requests.js'
import {moderate,expire} from './standings.js'
import {inspectRecording,build} from './simulation.js'

const [action='list',id] = process.argv.slice(2)
if (!process.env.LEADERBOARD_ADMIN_URL) throw Error('Provide the operator connection in LEADERBOARD_ADMIN_URL')
const db = database(process.env.LEADERBOARD_ADMIN_URL)
try {
  if (action==='list') {
    console.table((await db.query(`SELECT r.id,board_id,nickname,points,review_reason,finished_at
      FROM runs r JOIN players p ON p.id=r.player_id WHERE r.state='review' ORDER BY finished_at LIMIT 100`)).rows)
  } else if (action==='show') {
    const {rows:[run]} = await db.query(`SELECT b.event,r.engine_build,r.review_reason,r.points,r.parts,r.state,r.replay
      FROM runs r JOIN boards b ON b.id=r.board_id WHERE r.id=$1 AND r.state IN ('review','published','revoked')`,[checkId(id)])
    if (!run) throw Error('No reviewable run found')
    console.dir(run,{depth:null})
    if (run.engine_build!==build) console.warn('Check out the recorded build before comparing results.')
    if (run.replay) console.dir(inspectRecording(run.event,run.replay),{depth:null})
  } else if (action==='expire') await expire(db)
  else {
    await moderate(db,checkId(id),action)
    console.log('Review saved. Standings updated.')
  }
} finally { await db.end() }
