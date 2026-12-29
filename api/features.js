import {leaderboardEnabled} from '../server/leaderboard-flag.js'

export function featureHandler(enabled = leaderboardEnabled) {
  return async (req,res) => {
    res.setHeader('Cache-Control','no-store')
    if (req.method !== 'GET') {
      res.writeHead(405,{'Allow':'GET'})
      return res.end()
    }
    res.setHeader('Content-Type','application/json; charset=utf-8')
    res.end(JSON.stringify({leaderboard:await enabled()}))
  }
}

export default featureHandler()
