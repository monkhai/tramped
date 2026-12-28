import {createServer} from 'node:http'
import {liveDatabase} from '../server/db.js'
import {leaderboardEnabled} from '../server/leaderboard-flag.js'
import {attachLive} from '../server/live.js'

const server = createServer(async (req,res) => {
  res.writeHead(await leaderboardEnabled() ? 426 : 404,{'Cache-Control':'no-store'})
  res.end()
})
attachLive(server,liveDatabase())
export default server
