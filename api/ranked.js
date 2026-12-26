import {createServer} from 'node:http'
import {liveDatabase} from '../server/db.js'
import {attachLive} from '../server/live.js'

const server = createServer((req,res) => { res.writeHead(426); res.end() })
attachLive(server,liveDatabase())
export default server
