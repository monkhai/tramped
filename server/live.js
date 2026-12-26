import {WebSocketServer} from 'ws'
import {build,LiveRun} from './simulation.js'
import {tokenHash,appTokenHash,checkId,originFor,requireValue,rate,address,hash,fields} from './requests.js'
import {abandon,claim,finish} from './standings.js'

export function attachLive(server,db) {
  const sockets = new WebSocketServer({noServer:true,maxPayload:128,perMessageDeflate:false})
  server.on('upgrade',async (req,socket,head) => {
    const opened = performance.now()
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
      const platform = native?'ios':'web'
      const source = address(req)
      await rate(db,'connect',source,45)
      const owner = await claim(db,id,token,build,platform)
      claimed = id
      requireValue(!socket.destroyed)
      sockets.handleUpgrade(req,socket,head,ws => {
        ws.on('error',() => ws.terminate())
        connect(ws,db,id,{opened,owner,source,platform,token})
        claimed = null
      })
    } catch (error) {
      if (claimed) await abandon(db,claimed,'Connection lost').catch(() => {})
      if (!socket.destroyed) socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    }
  })
}

// An idle socket accepts only a newly issued start. The normal begin request
// (including App Attest on iOS) still runs before every attempt.
function waitForRetry(ws,db,connection) {
  const release = setTimeout(() => ws.close(1000),20000)
  const clear = () => clearTimeout(release)
  ws.once('close',clear)
  ws.once('message',async (data,binary) => {
    clear()
    ws.off('close',clear)
    if (ws.readyState!==ws.OPEN) return
    const {platform,token,source,owner} = connection
    try {
      requireValue(!binary)
      const next = JSON.parse(data.toString())
      const native = platform==='ios'
      fields(next,native ? ['retry','token'] : ['retry'])
      const id = checkId(next.retry)
      if (native) requireValue(typeof next.token==='string' && /^[\w-]{43}$/.test(next.token))
      await rate(db,'connect',source,45)
      await claim(db,id,native?hash(next.token):token,build,platform,owner)
      if (ws.readyState!==ws.OPEN) return await abandon(db,id,'Connection lost')
      connect(ws,db,id,connection)
    } catch {
      ws.close(1008,'Attempt unavailable')
    }
  })
}

function connect(ws,db,id,connection) {
  const {event} = connection.owner
  const run = new LiveRun(event)
  const ready = performance.now()
  let closed = false
  function stop() {
    closed = true
    clearInterval(timer)
    ws.off('message',input)
    ws.off('close',lost)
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
  function lost() { abort('Connection lost') }
  async function input(data,binary) {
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
      if (ws.readyState!==ws.OPEN) return
      // Reserve time for the idle period and an entire new run within
      // the ranked function's 300 second lifetime, even after many retries.
      const retry = performance.now()-connection.opened < 160000
      if (retry) waitForRetry(ws,db,connection)
      ws.send(JSON.stringify({...result,ticket,retry}))
      if (!retry) ws.close(1000)
    } catch (error) {
      console.error('Save attempt',error.code || error.name)
      ws.close(1011,'Could not save the result')
      await abandon(db,id,'Could not save the result').catch(() => {})
    }
  }
  ws.once('close',lost)
  ws.on('message',input)
  ws.send(JSON.stringify({state:'ready',event,id}))
}
