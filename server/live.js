import {randomBytes} from 'node:crypto'
import {WebSocketServer} from 'ws'
import {build,LiveRun} from './simulation.js'
import {tokenHash,appTokenHash,checkId,checkEvent,browserSecret,startCookies,originFor,requireValue,address,hash,fields,RequestError} from './requests.js'
import {abandon,claim,finish,restart,scheduleExpiry,startWeb} from './standings.js'
import {leaderboardEnabled} from './leaderboard-flag.js'

export function attachLive(server,db,enabled = leaderboardEnabled) {
  // A signed iOS retry is larger than a control frame. Live input remains
  // capped at 128 bytes, including on the native channel.
  const sockets = new WebSocketServer({noServer:true,maxPayload:1024,perMessageDeflate:false})
  // Keep the credential HttpOnly, including when two upgrades race.
  const cookies = new WeakMap()
  sockets.on('headers',(headers,req) => {
    for (const cookie of cookies.get(req) || []) headers.push('Set-Cookie: '+cookie)
  })
  server.on('upgrade',async (req,socket,head) => {
    const opened = performance.now()
    socket.on('error',() => socket.destroy())
    let claimed, direct = false
    try {
      const url = new URL(req.url,'http://localhost')
      if (url.pathname === '/api/ranked' && !await enabled()) {
        if (!socket.destroyed) socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n')
        return
      }
      // Browsers supply an Origin and a host-only cookie. Only the native
      // grant returned after App Attest may use the bearer channel.
      const native = !!req.headers.authorization && !req.headers.origin
      if (!native) originFor(req)
      requireValue(db && url.pathname === '/api/ranked' && url.searchParams.size===1)
      const platform = native?'ios':'web'
      const source = address(req)
      let token = native ? appTokenHash(req) : tokenHash(req)
      let id, owner
      if (url.searchParams.has('event')) {
        requireValue(!req.headers.authorization)
        const event = checkEvent(url.searchParams.get('event'))
        direct = true
        const start = await startWeb(db,event,token,source,build,{browser:browserSecret(req)})
        id = start.id
        owner = start.owner
        token = start.token
        cookies.set(req,startCookies(req,start))
      } else {
        // Only App Attest can reserve an attempt in advance.
        requireValue(native && token)
        id = checkId(url.searchParams.get('run'))
        owner = await claim(db,id,token,build,platform,null,source)
      }
      claimed = id
      requireValue(!socket.destroyed)
      // ws can reject an invalid handshake without invoking the callback.
      // Release the slot even if the client cancelled while SQL was pending.
      const interrupted = () => {
        if (claimed) abandon(db,id,'Connection lost').catch(() => {})
      }
      socket.once('close',interrupted)
      sockets.handleUpgrade(req,socket,head,ws => {
        socket.off('close',interrupted)
        ws.on('error',() => ws.terminate())
        connect(ws,db,id,{opened,owner,source,platform,token,enabled})
        claimed = null
        ws.once('close',()=>scheduleExpiry(db))
      })
    } catch (error) {
      if (claimed) await abandon(db,claimed,'Connection lost').catch(() => {})
      if (direct && !claimed && !socket.destroyed && error instanceof RequestError) {
        // Browsers hide the HTTP status on a rejected upgrade. Surface only
        // expected admission refusals after the origin and event checks.
        return sockets.handleUpgrade(req,socket,head,ws=>{
          ws.on('error',()=>ws.terminate())
          ws.close(1008,error.message)
        })
      }
      if (!socket.destroyed) socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    }
  })
}

// Leave room for 20 s before takeoff, 82 s of play and a final database
// write before the function's 300 s deadline. Never start on borrowed time.
function waitForRetry(ws,db,connection) {
  const idle = Math.floor(Math.min(90000,180000-(performance.now()-connection.opened)))
  if (idle<=5000) return {retry:false}
  const native = connection.platform==='ios'
  const nonce = native ? randomBytes(32).toString('base64url') : undefined
  const release = setTimeout(() => ws.close(1000),idle)
  const heartbeat = setInterval(() => {
    if (ws.readyState===ws.OPEN) ws.ping()
  },25000)
  const clear = () => {
    clearTimeout(release)
    clearInterval(heartbeat)
  }
  ws.once('close',clear)
  ws.once('message',async (data,binary) => {
    clear()
    ws.off('close',clear)
    if (ws.readyState!==ws.OPEN) return
    const {platform,source,owner} = connection
    try {
      requireValue(await connection.enabled(),'Attempt unavailable',404)
      if (ws.readyState!==ws.OPEN) return
      requireValue(!binary && (native || data.length<=128))
      const next = JSON.parse(data.toString())
      fields(next,native ? ['retry',next?.retry===true?'proof':'token'] : ['retry'])
      let id
      if (next.retry===true) {
        let device
        if (native) {
          const {verifyRetry} = await import('./ios.js')
          device = verifyRetry(owner,nonce,next.proof)
        }
        if (ws.readyState!==ws.OPEN) return
        id = (await restart(db,connection,build,device)).id
      } else {
        requireValue(native)
        id = checkId(next.retry)
        requireValue(typeof next.token==='string' && /^[\w-]{43}$/.test(next.token))
        const credential = hash(next.token)
        connection.owner = await claim(db,id,credential,build,platform,owner,source)
        connection.token = credential
      }
      if (ws.readyState!==ws.OPEN) return await abandon(db,id,'Connection lost')
      connect(ws,db,id,connection)
    } catch (error) {
      ws.close(1008,error instanceof RequestError ? error.message : 'Attempt unavailable')
    }
  })
  return {retry:true,retryMs:idle-5000,nonce}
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
      if (binary || data.length>128) throw Error()
      const frame = JSON.parse(data.toString())
      if (frame?.end===true) {
        fields(frame,['end'])
        result = {state:'incomplete',reason:'Attempt ended',count:run.attempt.count}
      } else result = run.receive(frame,performance.now())
    } catch { return abort('Invalid or delayed controls') }
    if (!result) return
    stop()
    try {
      if (!await connection.enabled()) {
        ws.close(1008,'Attempt unavailable')
        await abandon(db,id,'Attempt unavailable')
        return
      }
      const card = await finish(db,id,result,run.recording())
      if (ws.readyState!==ws.OPEN) return
      const next = waitForRetry(ws,db,connection)
      ws.send(JSON.stringify({...result,...card,...next}))
      if (!next.retry) ws.close(1000)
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
