import {WebSocketServer} from 'ws'
import {build,LiveRun} from './simulation.js'
import {tokenHash,appTokenHash,checkId,originFor,requireValue,rate,address} from './requests.js'
import {abandon,claim,finish} from './standings.js'

export function attachLive(server,db) {
  const sockets = new WebSocketServer({noServer:true,maxPayload:128,perMessageDeflate:false})
  server.on('upgrade',async (req,socket,head) => {
    socket.on('error',() => socket.destroy())
    let claimed
    try {
      const url = new URL(req.url,'http://localhost')
      // Browsers supply an Origin and a host-only cookie. Only the native
      // grant returned after App Attest may use the bearer channel.
      const native = !!req.headers.authorization && !req.headers.origin
      if (!native) originFor(req)
      const token = native ? appTokenHash(req) : tokenHash(req)
      requireValue(db && url.pathname === '/api/ranked' && token && url.searchParams.size===1)
      const id = checkId(url.searchParams.get('run'))
      await rate(db,'connect',address(req),45)
      const event = await claim(db,id,token,build,native?'ios':'web')
      claimed = id
      requireValue(!socket.destroyed)
      sockets.handleUpgrade(req,socket,head,ws => {
        connect(ws,db,id,event)
        claimed = null
      })
    } catch (error) {
      if (claimed) await abandon(db,claimed,'Connection lost').catch(() => {})
      if (!socket.destroyed) socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    }
  })
}

function connect(ws,db,id,event) {
  const run = new LiveRun(event)
  const ready = performance.now()
  let closed = false
  function stop() {
    closed = true
    clearInterval(timer)
  }
  function abort(reason) {
    if (closed) return
    stop()
    ws.close(1008,reason)
    abandon(db,id,reason).catch(error => console.error('Abandon attempt',error.code))
  }
  const timer = setInterval(() => {
    const now = performance.now()
    if (run.last === null ? now-ready>20000 : now-run.last>1250 || now-run.start>82000)
      abort('Attempt timed out')
  },250)
  ws.on('error',() => abort('Connection lost'))
  ws.on('close',() => abort('Connection lost'))
  ws.on('message',async (data,binary) => {
    if (closed) return
    let result
    try {
      if (binary) throw Error()
      result = run.receive(JSON.parse(data.toString()),performance.now())
    } catch { return abort('Invalid or delayed controls') }
    if (!result) return
    stop()
    try {
      const ticket = await finish(db,id,result,run.recording())
      if (ws.readyState===ws.OPEN) ws.send(JSON.stringify({...result,ticket}))
      ws.close()
    } catch (error) {
      console.error('Save attempt',error.code || error.name)
      ws.close(1011,'Could not save the result')
      await abandon(db,id,'Could not save the result').catch(() => {})
    }
  })
  ws.send(JSON.stringify({state:'ready',event,id}))
}
