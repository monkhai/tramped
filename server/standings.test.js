import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import WebSocket from 'ws'
import {simulation,build,LiveRun} from './simulation.js'
import {example} from '../web/dmt/replay.js'
import {gameServer} from '../web/serve.mjs'
import {testDatabase} from './test-db.js'
import {begin,startWeb,reserveApp,restart,cancelStart,claim,finish,standings,publish,discard,moderate,expire} from './standings.js'
import {hash,rate} from './requests.js'
import {migrate} from './migrate.mjs'

const postgres = (name,fn) => test(name,{skip:!process.env.LEADERBOARD_TEST_URL && 'Provide LEADERBOARD_TEST_URL for Postgres tests'},async t => {
  const {db,close} = await testDatabase()
  t.after(close)
  await fn(db,t)
})

const secret = () => randomBytes(32).toString('base64url')
async function guest(db,installation=null) {
  const token = secret()
  const browser = installation ? null : secret()
  const {rows:[session]} = await db.query(`INSERT INTO sessions(token_hash,installation_id,expires_at,browser_hash)
    VALUES($1,$2,now()+interval '10 minutes',$3) RETURNING id,installation_id`,
    [hash(token),installation,browser && hash(browser)])
  return {...session,token,browser}
}
const cookiesFor = guest => 'tramped_local='+guest.token+'; tramped_local-player='+guest.browser
const cookieHeader = values => values.map(c=>c.split(';')[0]).join('; ')

// Only exercise this boundary from the server. A client cannot send scores.
async function fixture(db,session,points,inputs=[randomUUID()],event='trampoline') {
  const {id} = await begin(db,event,session,'fixture')
  assert.equal((await claim(db,id,hash(session.token),'fixture',session.installation_id?'ios':'web')).event,event)
  const {ticket} = await finish(db,id,{state:'verified',parts:{difficulty:points},points},{inputs})
  return {id,ticket}
}
const post = (db,session,card,nickname='Skybound') => publish(db,card.id,session,card.ticket,nickname)
const board = async (db,event='trampoline',platform) => (await standings(db,event,platform)).entries

postgres('new physics and release zones start separate boards with the same posting and review settings',async db=>{
  const boards=async rules=>(await db.query(
    'SELECT platform,event,enabled,review_at FROM boards WHERE rules=$1 ORDER BY platform,event',[rules]
  )).rows
  const previous=await boards(3)
  assert.equal(previous.length,4)
  assert.deepEqual(await boards(4),previous)
  assert.deepEqual(await boards(5),previous)
})

postgres('a verified post reserves one normalized nickname and leaves a conflicting scorecard usable',async db => {
  const me = await guest(db)
  const other = await guest(db)
  const first = await fixture(db,me,3210)
  assert.deepEqual(await standings(db,'trampoline'),{event:'trampoline',enabled:true,entries:[]})
  await assert.rejects(post(db,other,first),{status:404})
  await assert.rejects(post(db,me,{...first,ticket:secret()}),{status:404})
  const results = await Promise.all([post(db,me,first),post(db,me,first)])
  assert.deepEqual(results[0],results[1])
  assert.equal(results[0].rank,1)
  // The pre-launch reset must never run again on subsequent deploys.
  await migrate(db)
  assert.deepEqual((await db.query('SELECT DISTINCT rules FROM boards ORDER BY rules')).rows,[{rules:2},{rules:3},{rules:4},{rules:5}])
  await assert.rejects(post(db,me,first,'Renamed'),{status:409})
  await discard(db,first.id,me,first.ticket)
  assert.deepEqual(await board(db),[{nickname:'Skybound',points:3210,rank:1}])
  const competing = await fixture(db,other,3000)
  for (const name of ['skyBOUND','Ｓｋｙｂｏｕｎｄ',' Skybound '])
    await assert.rejects(post(db,other,competing,name),{status:409,message:/taken/})
  await post(db,other,competing,'Other')
  assert.deepEqual(await board(db),[{nickname:'Skybound',points:3210,rank:1},{nickname:'Other',points:3000,rank:2}])
  const second = await fixture(db,me,3521)
  await assert.rejects(post(db,me,second,'NewName'),{status:409})
  await post(db,me,second,'skyBOUND')
  assert.equal((await board(db))[0].nickname,'Skybound')
  assert.equal((await post(db,me,await fixture(db,me,3100))).rank,null)
  assert.equal((await board(db))[0].points,3521)
  assert.deepEqual(await board(db,'dmt'),[])
  await moderate(db,second.id,'revoke')
  assert.deepEqual((await board(db))[0],{nickname:'Skybound',points:3210,rank:1})
  await assert.rejects(post(db,me,second,'NewName'),{status:409})
  assert.equal((await db.query("SELECT to_regclass('players') AS old")).rows[0].old,null)
})

postgres('a browser keeps its name and best across sessions, games and network changes in one start query',async (db,t)=>{
  const {send} = await api(db,t,'/api/leaderboard')
  const first = await startWeb(db,'trampoline',null,'home',build)
  assert.notEqual(first.cookie,first.playerCookie)
  assert.equal(first.remember,false)
  const player = first.playerCookie
  const cookie = start => cookiesFor({token:start.cookie,browser:player})
  const complete = (start,points) => finish(db,start.id,{state:'verified',parts:{difficulty:points},points},
    {inputs:[randomUUID()]})
  const card = await complete(first,3120)
  assert.equal(card.nickname,undefined)
  const postCard = (start,card,header=cookie(start)) => send({
    action:'publish',id:start.id,ticket:card.ticket,nickname:'SkyPilot'
  },{cookie:header})
  assert.equal((await postCard(first,card,'tramped_local='+first.cookie)).status,401)
  assert.equal((await postCard(first,card,'tramped_local-player='+player)).status,401)
  assert.equal((await postCard(first,card,cookiesFor({token:first.cookie,browser:secret()}))).status,401)
  assert.equal((await db.query('SELECT * FROM nickname_claims')).rowCount,0)
  for (let i=0;i<2;i++) {
    const res = await postCard(first,card)
    assert.equal(res.status,200)
    const headers = res.headers.getSetCookie()
    assert.equal(headers.length,1)
    assert.equal(headers[0],'tramped_local-player='+player+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=31622400')
    assert.equal((await res.json()).rank,1)
  }
  const {rows:[profile]} = await db.query(`SELECT *,expires_at>now()+interval '364 days' AS valid FROM nickname_claims`)
  assert.ok(profile.valid)
  assert.deepEqual(profile.browser_hash,hash(player))
  assert.equal(profile.entrant_id,first.owner.entrant_id)
  assert.equal(profile.name_key,'SKYPILOT')
  await db.query("UPDATE sessions SET expires_at=now(); UPDATE nickname_claims SET expires_at=now()+interval '1 day'")
  await expire(db)
  assert.equal((await postCard(first,card)).status,401)
  const query = db.query.bind(db)
  let calls = 0
  db.query = (...args)=>{ calls++; return query(...args) }
  const next = await startWeb(db,'trampoline',null,'different-network',build,{browser:player})
  assert.equal(calls,1)
  assert.ok(next.remember)
  assert.equal(next.playerCookie,player)
  assert.notEqual(next.cookie,first.cookie)
  assert.notEqual(next.owner.session_id,first.owner.session_id)
  assert.equal(next.owner.entrant_id,first.owner.entrant_id)
  const renewed = await query("SELECT 1 FROM nickname_claims WHERE expires_at>now()+interval '364 days'")
  assert.equal(renewed.rowCount,1)
  const nextCard = await complete(next,3100)
  assert.equal(nextCard.nickname,'SkyPilot')
  assert.equal((await (await postCard(next,nextCard)).json()).rank,null)
  const connection = {owner:next.owner,source:'different-network',platform:'web',token:next.token}
  await assert.rejects(restart(db,{...connection,owner:{...next.owner,entrant_id:randomUUID()}},build),{status:401})
  calls = 0
  const retry = await restart(db,connection,build)
  assert.equal(calls,1)
  const improved = await complete(retry,3350)
  assert.equal(improved.nickname,'SkyPilot')
  assert.equal((await postCard(retry,improved,cookie(next))).status,200)
  assert.deepEqual(await board(db),[{rank:1,nickname:'SkyPilot',points:3350}])
  const dmt = await startWeb(db,'dmt',next.token,'new-network',build,{browser:player})
  assert.ok(dmt.remember)
  assert.equal(dmt.owner.entrant_id,first.owner.entrant_id)
  const pass = await complete(dmt,1130)
  assert.equal(pass.nickname,'SkyPilot')
  assert.equal((await postCard(dmt,pass,cookie(next))).status,200)
  assert.deepEqual(await board(db,'dmt'),[{rank:1,nickname:'SkyPilot',points:1130}])
})

postgres('taking or renewing a name and declining a collision each use one statement without SQL errors',async db=>{
  let writes = 0
  const failures = []
  const observed = {async connect() {
    const client = await db.connect()
    return {
      release:()=>client.release(),
      async query(sql,args) {
        if (/(?:INSERT INTO|UPDATE|DELETE FROM) nickname_claims\b/i.test(sql)) writes++
        try { return await client.query(sql,args) }
        catch (error) { failures.push(error.code); throw error }
      }
    }
  }}
  const [owner,other] = await Promise.all([guest(db),guest(db)])
  await post(observed,owner,await fixture(db,owner,3000))
  assert.equal(writes,1)
  await post(observed,owner,await fixture(db,owner,3100),'skybound')
  assert.equal(writes,2)
  const card = await fixture(db,other,3200)
  await assert.rejects(post(observed,other,card,'SKYBOUND'),{status:409,message:/taken/})
  assert.deepEqual(failures,[])
  assert.equal(writes,3)
  assert.equal((await post(db,other,card,'Gull')).rank,1)
})

postgres('two boards racing for the same name give only one guest the reservation',async db=>{
  const guests = await Promise.all([guest(db),guest(db)])
  const cards = await Promise.all([fixture(db,guests[0],3210),fixture(db,guests[1],1060,undefined,'dmt')])
  const results = await Promise.allSettled(guests.map((g,i)=>post(db,g,cards[i],i?'STRASSE':'Straße')))
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  const loser = results.findIndex(r=>r.status==='rejected')
  assert.equal(results[loser].reason.status,409)
  assert.match(results[loser].reason.message,/taken/)
  assert.equal((await db.query('SELECT 1 FROM nickname_claims')).rowCount,1)
  assert.equal((await post(db,guests[loser],cards[loser],'OtherName')).state,'published')
  assert.equal((await db.query('SELECT 1 FROM nickname_claims')).rowCount,2)
})

postgres('expired names can be claimed without transferring old scores or accepting a stale cookie',async db=>{
  const old = await guest(db)
  await post(db,old,await fixture(db,old,3250),'HighFly')
  await db.query("UPDATE nickname_claims SET expires_at=now()-interval '1 second'; DELETE FROM sessions")
  const other = await guest(db)
  await post(db,other,await fixture(db,other,2960),'HighFly')
  const stale = await startWeb(db,'trampoline',hash(old.token),'home',build,{browser:old.browser})
  assert.equal(stale.remember,false)
  assert.notEqual(stale.playerCookie,old.browser)
  assert.notEqual(stale.owner.entrant_id,other.id)
  assert.notEqual(stale.owner.entrant_id,old.id)
  const {ticket,nickname} = await finish(db,stale.id,{state:'verified',parts:{},points:3330},{inputs:[]})
  assert.equal(nickname,undefined)
  await assert.rejects(post(db,{id:stale.owner.session_id},{id:stale.id,ticket},'HIGHFLY'),{status:409})
  assert.deepEqual(await board(db),[{nickname:'HighFly',points:2960,rank:1}])
  await db.query("UPDATE nickname_claims SET expires_at=now()")
  assert.deepEqual(await board(db),[])
  await expire(db)
  assert.equal((await db.query('SELECT 1 FROM nickname_claims')).rowCount,0)
  assert.equal((await db.query('SELECT 1 FROM leaderboard_bests')).rowCount,0)
})

postgres('the winning pass retains its raw landings after private inputs expire, with names derived on read',async db => {
  const run = new LiveRun('dmt')
  const a = run.attempt
  while (!a.result) {
    example(a.game)
    a.advance(a.tick+1)
  }
  const recording = run.recording()
  assert.equal(a.result.points,2370)
  assert.deepEqual(recording.landings.map(s=>s.leg),['Mount','Dismount'])
  for (const [i,{raw}] of recording.landings.entries()) {
    assert.equal(raw.flip,a.game.steps[i].flip)
    assert.equal(raw.twist,a.game.steps[i].twist)
    assert.equal(raw.shape,a.game.steps[i].shape)
    assert.equal(raw.twistShape,a.game.steps[i].twistShape)
    assert.ok(!('label' in recording.landings[i]) && !('skill' in raw))
  }
  assert.deepEqual(recording.landings[0].raw.somersaultTwists,[0,0,.5])
  assert.equal(recording.landings[1].finish.zone,'A')
  const me = await guest(db)
  const {id} = await startWeb(db,'dmt',hash(me.token),'landing-test',build,{browser:me.browser})
  const {ticket} = await finish(db,id,a.result,recording)
  await db.query("UPDATE runs SET finished_at=now()-interval '31 days' WHERE id=$1",[id])
  assert.equal((await post(db,me,{id,ticket})).state,'review')
  assert.deepEqual(await board(db,'dmt'),[])
  await moderate(db,id,'approve')
  const expected = [{rank:1,nickname:'Skybound',points:2370,skills:[
    {label:'Triff half out pike',difficulty:570,repeat:false},
    {label:'Quad back tuck',difficulty:800,repeat:false}
  ]}]
  assert.deepEqual(await board(db,'dmt'),expected)
  await expire(db)
  const {rows:[row]} = await db.query('SELECT replay,control_pattern FROM runs WHERE id=$1',[id])
  assert.deepEqual(row.replay,{landings:recording.landings})
  assert.equal(row.control_pattern,null)
  assert.deepEqual(await board(db,'dmt'),expected)
  await post(db,me,await fixture(db,me,1000,[randomUUID()],'dmt'))
  assert.deepEqual(await board(db,'dmt'),expected)
  await moderate(db,id,'revoke')
  assert.deepEqual(await board(db,'dmt'),[{nickname:'Skybound',rank:1,points:1000}])
})

postgres('leaving, starting again or expiry closes a scorecard permanently',async db => {
  const me = await guest(db)
  const other = await guest(db)
  const closed = await fixture(db,me,3160)
  await discard(db,closed.id,other,closed.ticket)
  await discard(db,closed.id,me,secret())
  assert.equal((await db.query("SELECT * FROM runs WHERE state='verified'")).rowCount,1)
  await discard(db,closed.id,me,closed.ticket)
  await assert.rejects(post(db,me,closed),{status:404})
  const old = await fixture(db,me,3120)
  const next = await fixture(db,me,3140)
  await assert.rejects(post(db,me,old),{status:404})
  const {rows:[duration]} = await db.query('SELECT extract(epoch from (expires_at-finished_at)) AS seconds FROM runs')
  assert.ok(duration.seconds<=300 && duration.seconds>290)
  await db.query("UPDATE runs SET expires_at=now()-interval '1 second'")
  await assert.rejects(post(db,me,next),{status:409})
  await expire(db)
  assert.equal((await db.query('SELECT * FROM runs')).rowCount,0)
  assert.deepEqual(await board(db),[])
})

postgres('only one active stream, one owner and one engine can claim an expiring attempt',async db => {
  const me = await guest(db)
  const other = await guest(db)
  const starts = await Promise.allSettled([begin(db,'trampoline',me,'v1'),begin(db,'dmt',me,'v1')])
  assert.equal(starts.filter(s=>s.status==='fulfilled').length,1)
  const {id} = starts.find(s=>s.status==='fulfilled').value
  await assert.rejects(claim(db,id,hash(other.token),'v1'),{status:409})
  await assert.rejects(claim(db,id,hash(me.token),'v2'),{status:409})
  await claim(db,id,hash(me.token),'v1')
  await assert.rejects(claim(db,id,hash(me.token),'v1'),{status:409})
  await db.query("UPDATE runs SET expires_at=now()-interval '1 second'")
  await assert.rejects(finish(db,id,{state:'verified',points:1100,parts:{}},{inputs:[]}),{status:409})
  await expire(db)
  assert.equal((await db.query('SELECT * FROM runs')).rowCount,0)
  await rate(db,'check','viewer',1)
  await assert.rejects(rate(db,'check','viewer',1),{status:429})
})

postgres('only the owner may cancel an unclaimed start and a retry stays on its original board',async db => {
  const me = await guest(db)
  const other = await guest(db)
  const start = (event='trampoline',player=me) => begin(db,event,player,'test')
  const open = (run,previous,player=me) => claim(db,run.id,hash(player.token),'test','web',previous)
  const first = await start()
  await cancelStart(db,first.id,other)
  const owner = await open(first)
  await cancelStart(db,first.id,me)
  await finish(db,first.id,{state:'incomplete',reason:'Missed landing'},{inputs:[]})
  const wrongBoard = await start('dmt')
  await assert.rejects(open(wrongBoard,owner),{status:409})
  await cancelStart(db,wrongBoard.id,me)
  await assert.rejects(open(wrongBoard),{status:409})
  const wrongOwner = await start('trampoline',other)
  await assert.rejects(open(wrongOwner,owner,other),{status:409})
  const retry = await start()
  assert.notEqual(retry.id,first.id)
  assert.deepEqual(await open(retry,owner),owner)
  await assert.rejects(open(retry,owner),{status:409})
})

postgres('top ten use earliest finish and stable tie breaks, with established records reviewed',async db => {
  const guests = []
  for (let i=0;i<12;i++) {
    const session = await guest(db)
    const card = await fixture(db,session,3000)
    await db.query("UPDATE runs SET finished_at=$2 WHERE id=$1",[card.id,new Date(i<9 ? i+1 : 20)])
    const nickname = 'Tied'+i
    await post(db,session,card,nickname)
    guests.push({...session,nickname})
  }
  const ordered = [...guests.slice(0,9),...guests.slice(9).sort((a,b)=>a.id.localeCompare(b.id))]
  const entries = await board(db)
  assert.deepEqual(entries.map(row=>row.nickname),ordered.slice(0,10).map(p=>p.nickname))
  assert.deepEqual(entries.map(row=>row.rank),[1,2,3,4,5,6,7,8,9,10])
  const record = await fixture(db,ordered[11],3800)
  assert.equal((await post(db,ordered[11],record,ordered[11].nickname)).state,'review')
  assert.equal((await board(db))[0].points,3000)
  await moderate(db,record.id,'approve')
  assert.equal((await board(db))[0].points,3800)
})

postgres('an expired session cannot finish, start or post',async db => {
  const owner = await guest(db)
  const other = await guest(db)
  const card = await fixture(db,other,2400)
  const {id} = await begin(db,'trampoline',owner,'v1')
  await claim(db,id,hash(owner.token),'v1')
  await db.query("UPDATE sessions SET expires_at=now()-interval '1 second'")
  await assert.rejects(finish(db,id,{state:'verified',points:2400,parts:{}},{inputs:[]}),{status:409})
  await assert.rejects(post(db,other,card),{status:404})
  await assert.rejects(begin(db,'trampoline',owner,'v1'),{status:401})
})

postgres('matching controls across guests and exceptional scores stay private for operator review',async db => {
  const a = await guest(db)
  const b = await guest(db)
  const duplicate = [[0,'Space',1],[555,'Space',0]]
  const one = await fixture(db,a,1200,duplicate,'dmt')
  const two = await fixture(db,b,1200,duplicate,'dmt')
  const results = await Promise.all([post(db,a,one),post(db,b,two,'Other')])
  assert.deepEqual(results.map(r=>r.state).sort(),['published','review'])
  assert.equal((await board(db,'dmt')).length,1)
  const high = await fixture(db,a,1600,undefined,'dmt')
  assert.equal((await post(db,a,high)).state,'review')
  await moderate(db,high.id,'approve')
  assert.equal((await board(db,'dmt'))[0].points,1600)
  await db.query("UPDATE boards SET enabled=false WHERE event='dmt'")
  await assert.rejects(begin(db,'dmt',b,'v1'),{status:503})
  assert.equal((await standings(db,'dmt')).enabled,false)
  assert.equal((await board(db,'dmt'))[0].points,1600)
})

postgres('nearly identical action timing across guests is reviewed, playing the same skills is allowed',async db => {
  const [a,b,c] = await Promise.all([guest(db),guest(db),guest(db)])
  const trace = (adjust,hold) => [[0,'Space',1],...Array.from({length:10},(_,i)=>{
    const tick=170+475*i+adjust(i)
    return [[tick,'ArrowUp',1],[tick+hold,'ArrowUp',0]]
  }).flat()]
  const first = await fixture(db,a,2951,trace(()=>0,12))
  assert.equal((await post(db,a,first)).state,'published')
  const similar = await fixture(db,b,2951,trace(i=>i%3-1,20))
  const result = await post(db,b,similar,'Another')
  assert.equal(result.state,'review')
  assert.equal((await post(db,c,await fixture(db,c,2951,trace(i=>i*4,9)),'Third')).state,'published')
  assert.equal((await board(db)).length,2)
  assert.ok(!Object.hasOwn(result,'review_reason'))
  await moderate(db,similar.id,'approve')
  assert.equal((await board(db)).length,3)
})

async function api(db,t,path) {
  const server = gameServer({site:true,db,enabled:()=>true}).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const origin = 'http://127.0.0.1:'+server.address().port
  const address = origin+path
  return {origin,
    read:(query,headers={})=>fetch(address+'?'+query,{headers}),
    send:(body,headers={})=>fetch(address,{method:'POST',
      headers:{...path==='/api/ios'?{}:{origin},'content-type':'application/json',...headers},
      body:JSON.stringify(body)})}
}

postgres('web accepts only live guest submissions and exposes no login or saved-result routes',async (db,t) => {
  const {origin,send,read} = await api(db,t,'/api/leaderboard')
  const start = {action:'begin',event:'trampoline'}
  for (const invalid of [{...start,points:9000},{...start,platform:'ios'},{...start,event:'bad'},
    {action:'finish',replay:[]},{action:'register',nickname:'Skybound'},{action:'signin'},
    {action:'signout'},{action:'verify',response:{}}]) {
    assert.equal((await send(invalid)).status,400)
  }
  assert.equal((await send(start,{origin:'https://example.org'})).status,403)
  assert.equal((await send(start,{'content-type':'text/plain'})).status,415)
  assert.equal((await send({data:'a'.repeat(17000)})).status,413)
  assert.equal((await send(start)).status,400)
  const url = origin.replace('http:','ws:')+'/api/ranked'
  const ws = new WebSocket(url+'?event=trampoline',{headers:{origin}})
  let cookie
  ws.once('upgrade',response=>{ cookie = cookieHeader(response.headers['set-cookie']) })
  const [ready] = await once(ws,'message')
  const {id} = JSON.parse(ready)
  assert.deepEqual(JSON.parse(ready),{state:'ready',event:'trampoline',id})
  const fabricated = {action:'publish',id,ticket:secret(),nickname:'FlyHigh'}
  assert.equal((await send(fabricated)).status,401)
  assert.equal((await send(fabricated,{cookie})).status,404)
  assert.equal((await send({...fabricated,points:9000},{cookie})).status,400)
  assert.equal((await read('run='+id,{cookie})).status,400)
  await assert.rejects(once(new WebSocket(url+'?run='+id,{headers:{origin,cookie}}),'open'),/403/)
  const closed = once(ws,'close')
  ws.send(JSON.stringify({points:9999}))
  await closed
  assert.equal((await send(fabricated,{cookie})).status,404)
  assert.equal((await db.query('SELECT state FROM runs WHERE id=$1',[id])).rows[0].state,'incomplete')
  const ranks = await read('event=trampoline',{cookie})
  assert.deepEqual(await ranks.json(),{event:'trampoline',enabled:true,entries:[]})
  assert.match(ranks.headers.get('Cache-Control'),/no-store/)
  assert.match(ranks.headers.get('Server-Timing'),/^leaderboard;dur=\d+(\.\d+)?$/)
})

postgres('one statement each for a new guest, a returning guest, a board read and a warm Web retry',async (db,t) => {
  const {origin,read} = await api(db,t,'/api/leaderboard')
  const query = db.query.bind(db)
  let calls = 0
  db.query = (...args) => { calls++; return query(...args) }
  const url = origin.replace('http:','ws:')+'/api/ranked?event=trampoline'
  for (const [path,headers] of [
    [url,{}],[url,{origin:'https://example.org'}],[url,{origin,authorization:'Bearer '+secret()}],
    [url+'&platform=ios',{origin}],[url+'&run='+randomUUID(),{origin}],[url.replace('trampoline','unknown'),{origin}]
  ]) await assert.rejects(once(new WebSocket(path,{headers}),'open'),/403/)
  assert.equal(calls,0)
  const ws = new WebSocket(url,{headers:{origin}})
  let cookies
  ws.once('upgrade',response=>{ cookies = response.headers['set-cookie'] })
  t.after(()=>ws.terminate())
  const receive = async () => JSON.parse((await once(ws,'message',{signal:AbortSignal.timeout(5000)}))[0])
  const first = await receive()
  const {id} = first
  assert.deepEqual(first,{state:'ready',id,event:'trampoline'})
  assert.match(cookies[0],/^tramped_local=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict$/)
  assert.match(cookies[1],/^tramped_local-player=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict$/)
  assert.equal(calls,1)
  const exchange = frame => {
    const reply = receive()
    ws.send(JSON.stringify(frame))
    return reply
  }
  const stop = await exchange({end:true})
  assert.equal(stop.state,'incomplete')
  assert.equal(stop.retry,true)
  assert.ok(stop.retryMs>15000 && stop.retryMs<=85000)
  assert.equal(stop.nonce,undefined)
  calls = 0
  assert.deepEqual(await (await read('event=trampoline')).json(),{event:'trampoline',enabled:true,entries:[]})
  assert.equal(calls,1)
  const second = await exchange({retry:true})
  assert.equal(calls,2)
  assert.equal(second.event,'trampoline')
  assert.equal(second.state,'ready')
  assert.notEqual(second.id,id)
  assert.equal((await exchange({end:true})).count,0)
  // Keep the idle channel open while measuring the returning guest.
  // Socket close may trigger unrelated background expiry work.
  calls = 0
  const back = new WebSocket(url,{headers:{origin,cookie:cookieHeader(cookies)}})
  t.after(()=>back.terminate())
  back.once('upgrade',response=>assert.equal(response.headers['set-cookie'],undefined))
  assert.equal(JSON.parse((await once(back,'message'))[0]).state,'ready')
  assert.equal(calls,1)
  const {rows} = await db.query('SELECT session_id,state FROM runs ORDER BY created_at')
  assert.deepEqual(rows.map(row=>row.state),['incomplete','incomplete','live'])
  assert.equal(new Set(rows.map(row=>row.session_id)).size,1)
  back.send(JSON.stringify({end:true}))
  await once(back,'message')
  const closed = once(ws,'close')
  ws.send(JSON.stringify({retry:true,event:'dmt'}))
  assert.equal((await closed)[0],1008)
})

postgres('a direct Web start rotates unknown and expired credentials and enforces all admission limits',async db=>{
  const ip = 'web-test'
  const start = (token,browser) => startWeb(db,'trampoline',token,ip,build,{browser})
  const forged = hash(secret())
  const a = await start(forged)
  assert.notDeepEqual(a.token,forged)
  assert.deepEqual(a.token,hash(a.cookie))
  await assert.rejects(start(a.token,a.playerCookie),{status:409})
  await finish(db,a.id,{state:'incomplete',reason:'Stopped'})
  await db.query('UPDATE sessions SET expires_at=now()')
  const b = await start(a.token,a.playerCookie)
  assert.notEqual(a.owner.session_id,b.owner.session_id)
  assert.notDeepEqual(a.token,b.token)
  await finish(db,b.id,{state:'incomplete',reason:'Stopped'})
  await db.query('UPDATE boards SET enabled=false')
  await assert.rejects(start(null),{status:503})
  await db.query('UPDATE boards SET enabled=true')
  for (const key of ['connect/'+ip,'write/'+ip,'attempts/'+b.owner.session_id]) {
    await db.query('UPDATE rate_limits SET hits=100 WHERE subject=$1',[hash(key)])
    await assert.rejects(start(b.token,b.playerCookie),{status:429})
    await db.query('UPDATE rate_limits SET hits=1')
  }
  assert.equal((await db.query('SELECT * FROM sessions')).rowCount,2)
  assert.equal((await db.query("SELECT * FROM runs WHERE state='live'")).rowCount,0)
})

postgres('warm starts check ownership, the board switch, quota, expiry and concurrent attempts',async db => {
  const user = await guest(db)
  const token = hash(user.token)
  const {id} = await begin(db,'trampoline',user,build)
  const owner = await claim(db,id,token,build)
  await finish(db,id,{state:'incomplete',reason:'Missed'})
  const connection = {platform:'web',token,source:'test',owner}
  const retry = options => restart(db,{...connection,...options},build)
  await assert.rejects(retry({token:hash('someone else')}),{status:401})
  await db.query('UPDATE boards SET enabled=false WHERE id=$1',[owner.board_id])
  await assert.rejects(retry(),{status:503})
  await db.query('UPDATE boards SET enabled=true WHERE id=$1',[owner.board_id])
  const starts = await Promise.allSettled([retry(),retry()])
  assert.deepEqual(starts.map(r=>r.status).sort(),['fulfilled','rejected'])
  assert.equal(starts.find(r=>r.reason).reason.status,409)
  await finish(db,starts.find(r=>r.value).value.id,{state:'incomplete',reason:'Missed'})
  await db.query("UPDATE sessions SET expires_at=now()-interval '1 second' WHERE id=$1",[user.id])
  await assert.rejects(retry(),{status:401})
  await db.query("UPDATE sessions SET expires_at=now()+interval '10 minutes' WHERE id=$1",[user.id])
  await db.query('UPDATE rate_limits SET hits=60 WHERE subject=$1',[hash('write/test')])
  await assert.rejects(retry(),{status:429})
  assert.equal((await db.query("SELECT 1 FROM runs WHERE state IN ('ready','live')")).rowCount,0)
})

postgres('iOS spends each verified device counter once and starts a fresh retry in one statement',async db=>{
  // Enter at the persistence boundary with the verifier's result.
  const device = {id:randomUUID(),keyId:Buffer.alloc(32,1).toString('base64'),publicKey:Buffer.from('test')}
  await assert.rejects(reserveApp(db,'trampoline',device,build),{status:503})
  assert.equal((await db.query('SELECT * FROM app_installations')).rowCount,0)
  assert.equal((await db.query('SELECT * FROM sessions')).rowCount,0)
  await db.query("UPDATE boards SET enabled=true WHERE id='ios-trampoline-5'")
  const query = db.query.bind(db)
  let calls = 0
  db.query = (...args)=>{ calls++; return query(...args) }
  const grant = await reserveApp(db,'trampoline',device,build)
  assert.equal(calls,1)
  const {rows:[row]} = await query('SELECT session_id,entrant_id,state FROM runs WHERE id=$1',[grant.id])
  assert.equal(row.entrant_id,device.id)
  assert.equal(row.state,'ready')
  const token = hash(grant.token)
  const activate = source => claim(db,grant.id,token,build,'ios',null,source)
  await query('INSERT INTO rate_limits(subject,hits) VALUES ($1,45)',[hash('connect/limited')])
  await assert.rejects(activate('limited'),{status:429})
  assert.equal(calls,2)
  const owner = await activate('fresh')
  assert.deepEqual(owner,{session_id:row.session_id,entrant_id:device.id,public_key:device.publicKey,
    counter:'0',board_id:'ios-trampoline-5',event:'trampoline'})
  assert.equal(calls,3)
  await assert.rejects(activate('fresh'),{status:409})
  assert.equal(calls,4)
  const end = id => finish(db,id,{state:'incomplete',reason:'Stopped'})
  await end(grant.id)
  const retry = proof=>restart(db,{owner,token,source:'fresh',platform:'ios'},build,proof)
  const proof = {id:device.id,publicKey:device.publicKey,signCount:1}
  assert.throws(()=>retry(),{status:401})
  assert.throws(()=>retry(device),{status:401})
  await assert.rejects(retry({...proof,publicKey:Buffer.from('changed')}),{status:409})
  calls = 0
  const next = await retry(proof)
  assert.equal(calls,1)
  await end(next.id)
  await assert.rejects(retry(proof),{status:409})
  await assert.rejects(reserveApp(db,'trampoline',device,build),{status:409})
  const fresh = await reserveApp(db,'trampoline',{...proof,signCount:3},build)
  await cancelStart(db,fresh.id,(await query('SELECT id FROM sessions WHERE token_hash=$1',[hash(fresh.token)])).rows[0])
  await assert.rejects(retry({...proof,signCount:2}),{status:409})
  const concurrent = await Promise.allSettled([retry({...proof,signCount:4}),retry({...proof,signCount:4})])
  assert.equal(concurrent.filter(r=>r.status==='fulfilled').length,1)
  assert.equal((await query('SELECT counter FROM app_installations')).rows[0].counter,'4')
  assert.equal((await query("SELECT * FROM runs WHERE state='live'")).rowCount,1)
})

postgres('a live iOS retry uses a fresh grant for the same installation and resets the clock',async (db,t) => {
  const {origin,send} = await api(db,t,'/api/ios')
  await db.query("UPDATE boards SET enabled=true WHERE id='ios-trampoline-5'")
  // Test the transport after the App Attest boundary. Each start gets a
  // different session token, even when the installation stays the same.
  const {rows:[device]} = await db.query('INSERT INTO app_installations(key_id,public_key) VALUES ($1,$2) RETURNING id',
    [Buffer.alloc(32,2).toString('base64'),Buffer.from('test')])
  const app = await guest(db,device.id)
  const first = await begin(db,'trampoline',app,build)
  const ws = new WebSocket(origin.replace('http:','ws:')+'/api/ranked?run='+first.id,
    {headers:{authorization:'Bearer '+app.token}})
  t.after(()=>ws.terminate())
  const receive = async () => JSON.parse((await once(ws,'message',{signal:AbortSignal.timeout(5000)}))[0])
  assert.deepEqual(await receive(),{state:'ready',id:first.id,event:'trampoline'})
  const write = data => ws.send(JSON.stringify(data))
  // Play a genuine missed landing, measured in real time.
  const verdict = receive()
  const {tickMs} = simulation('trampoline')
  const start = performance.now()
  write([0,'Space',1])
  for (const frame of [[10,'ArrowLeft',1],[100,'ArrowLeft',0],[220],[320],[400],[460]]) {
    await delay(Math.max(0,frame[0]*tickMs-(performance.now()-start)))
    write(frame)
  }
  const {nonce,retryMs,...miss} = await verdict
  assert.deepEqual(miss,{state:'incomplete',reason:'Rotation unfinished',count:0,retry:true})
  assert.match(nonce,/^[\w-]{43}$/)
  assert.ok(retryMs>15000)
  const next = await guest(db,device.id)
  const second = await begin(db,'trampoline',next,build)
  assert.equal((await send({action:'cancel',id:second.id},{authorization:'Bearer '+app.token})).status,200)
  const ready = receive()
  write({retry:second.id,token:next.token})
  assert.deepEqual(await ready,{state:'ready',id:second.id,event:'trampoline'})
  write([0,'Space',1])
  await delay(80)
  write([10])
  const {rows} = await db.query('SELECT state FROM runs ORDER BY created_at')
  assert.deepEqual(rows.map(row=>row.state),['incomplete','live'])
  const ended = receive()
  write({end:true})
  assert.notEqual((await ended).nonce,nonce)
  const closed = once(ws,'close')
  write({retry:true,proof:Buffer.alloc(160).toString('base64')})
  assert.equal((await closed)[0],1008)
  assert.equal((await db.query("SELECT * FROM runs WHERE state='live'")).rowCount,0)
})

postgres('one public nickname and an in-memory ticket suffice, leaving removes the unposted score',async (db,t) => {
  const {send,read} = await api(db,t,'/api/leaderboard')
  const session = await guest(db)
  const other = await guest(db)
  const headers = {cookie:cookiesFor(session)}
  const card = await fixture(db,session,3100)
  const body = {action:'publish',...card,nickname:'  Skybound  '}
  for (const nickname of ['','a','x'.repeat(17),'<script>','two words',42]) {
    assert.equal((await send({...body,nickname},headers)).status,400)
  }
  assert.equal((await send(body,{cookie:cookiesFor(other)})).status,404)
  assert.equal((await read('run='+card.id,headers)).status,400)
  const receipt = await (await send(body,headers)).json()
  assert.deepEqual(receipt,{state:'published',rank:1,points:3100,parts:{difficulty:3100}})
  assert.deepEqual(await (await send(body,headers)).json(),receipt)
  const another = await fixture(db,session,3322)
  const publicData = {event:'trampoline',enabled:true,entries:[{nickname:'Skybound',points:3100,rank:1}]}
  assert.deepEqual(await (await read('event=trampoline',headers)).json(),publicData)
  assert.deepEqual(await (await read('event=trampoline')).json(),publicData)
  assert.equal((await send({action:'discard',...another},headers)).status,200)
  assert.equal((await send({...body,...another},headers)).status,404)
})

postgres('native challenges are single-use and isolated from browser cookies, origins and scores',async (db,t)=>{
  const {origin,send,read} = await api(db,t,'/api/ios')
  const keyId = Buffer.alloc(32,1).toString('base64')
  const start = {action:'challenge',intent:'begin',keyId}
  const publicBoard = () => read('event=trampoline').then(r=>r.json())
  assert.equal((await publicBoard()).enabled,false)
  assert.equal((await send(start)).status,503)
  assert.equal((await send(start,{origin})).status,403)
  assert.equal((await send({...start,platform:'web'})).status,400)
  assert.equal((await send({...start,intent:'resume'})).status,400)
  await db.query("UPDATE boards SET enabled=true WHERE id='ios-trampoline-5'")
  const query = db.query.bind(db)
  let calls = 0
  db.query = (...args)=>{ calls++; return query(...args) }
  const {nonce,enroll} = await (await send(start)).json()
  assert.equal(calls,1)
  assert.equal(enroll,true)
  const rejected = {...start,action:'authorize',nonce,proof:Buffer.alloc(256).toString('base64')}
  assert.equal((await send({...rejected,keyId:Buffer.alloc(32,2).toString('base64')})).status,401)
  assert.equal((await send(rejected)).status,401)
  assert.equal(calls,3)
  const retry = await send(rejected)
  assert.match((await retry.json()).error,/expired/)
  assert.equal((await db.query('SELECT * FROM app_installations')).rowCount,0)
  assert.equal((await db.query('SELECT * FROM runs')).rowCount,0)

  // Enter at the database boundary after genuine device verification.
  // There is no alternate attestation mode available to the deployed app.
  const web = await guest(db)
  await post(db,web,await fixture(db,web,3210),'Somebody')
  assert.deepEqual((await publicBoard()).entries,[])
  const {rows:[installation]} = await db.query('INSERT INTO app_installations(key_id,public_key) VALUES ($1,$2) RETURNING id',
    [keyId,Buffer.from('test')])
  const app = await guest(db,installation.id)
  const other = await guest(db,installation.id)
  const {id} = await begin(db,'trampoline',app,'test')
  await assert.rejects(claim(db,id,hash(app.token),'test','web'),{status:409})
  await claim(db,id,hash(app.token),'test','ios')
  const {ticket} = await finish(db,id,{state:'verified',points:2951,parts:{center:1000,flight:1941,difficulty:10}},{inputs:[]})
  const cookie = 'tramped_local='+app.token
  const body = {action:'publish',id,ticket,nickname:'Somebody'}
  const headers = {authorization:'Bearer '+app.token}
  const challenge = {...start,intent:'publish',id,ticket,nickname:body.nickname}
  assert.equal((await send(challenge,{cookie})).status,401)
  assert.equal((await send(challenge,{authorization:'Bearer '+web.token})).status,401)
  const proof = await (await send(challenge,headers)).json()
  assert.equal(proof.enroll,false)
  const submit = {...challenge,action:'authorize',nonce:proof.nonce,proof:rejected.proof}
  for (const [payload,auth] of [[{...submit,nickname:'SomeoneElse'},headers],
    [submit,{authorization:'Bearer '+other.token}]]) {
    assert.match((await (await send(payload,auth)).json()).error,/expired/)
  }
  assert.match((await (await send(submit,headers)).json()).error,/verify this installation/)
  assert.match((await (await send(submit,headers)).json()).error,/expired/)
  assert.equal((await read('run='+id,headers)).status,400)
  const browser = await api(db,t,'/api/leaderboard')
  assert.equal((await browser.send(body,{cookie})).status,401)
  await assert.rejects(post(db,web,{id,ticket}),{status:404})
  await assert.rejects(post(db,other,{id,ticket}),{status:404})
  await assert.rejects(post(db,app,{id,ticket},'somebody'),{status:409,message:/taken/})
  await post(db,app,{id,ticket},'AppFlyer')
  assert.deepEqual((await publicBoard()).entries,[{nickname:'AppFlyer',rank:1,points:2951}])
  assert.equal((await board(db))[0].points,3210)
  const newCard = await fixture(db,other,3200)
  await assert.rejects(post(db,other,newCard,'FreshLabel'),{status:409})
  await post(db,other,newCard,'AppFlyer')
  assert.deepEqual((await publicBoard()).entries,[{nickname:'AppFlyer',rank:1,points:3200}])
  const skipped = await fixture(db,app,3300)
  assert.equal((await send({action:'discard',...skipped},headers)).status,200)
  await assert.rejects(post(db,app,skipped),{status:404})
})
