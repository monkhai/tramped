import {createServer} from 'node:http'
import {database} from '../server/db.js'
import {attachLive} from '../server/live.js'

const server = createServer((req,res) => { res.writeHead(426); res.end() })
attachLive(server,database())
export default server
