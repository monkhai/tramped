import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import WebSocket from 'ws'
import {gameServer} from '../web/serve.mjs'
import {testDatabase} from './test-db.js'
import {begin,claim,finish,standings,publish,status,moderate,expire} from './standings.js'
import {hash,rate} from './requests.js'
import {migrate} from './migrate.mjs'
import {signOut} from './accounts.js'

const postgres = (name,fn) => test(name,{skip:!process.env.LEADERBOARD_TEST_URL && 'Provide LEADERBOARD_TEST_URL for Postgres tests'},async t => {
  const {db,close} = await testDatabase()
  t.after(close)
  await fn(db,t)
})

async function account(db,nickname) {
  const id = randomUUID()
  const token = hash(randomUUID())
  await db.query(`INSERT INTO players(id,nickname,credential_id,public_key,counter)
    VALUES ($1,$2,$3,$4,0)`,[id,nickname,randomUUID(),Buffer.from('local')])
  const {rows:[session]} = await db.query(`INSERT INTO sessions(token_hash,player_id,expires_at)
    VALUES($1,$2,now()+interval '1 day') RETURNING id,player_id`,[token,id])
  return {...session,nickname,token}
}

// Database boundary only. No client route accepts these fixture results.
async function fixture(db,session,points,inputs=[randomUUID()],event='trampoline') {
  const {id} = await begin(db,event,session,'fixture')
  assert.equal(await claim(db,id,session.token,'fixture'),event)
  await finish(db,id,{state:'verified',parts:{difficulty:points},points},{inputs})
  return id
}

postgres('private results, transaction retries, simultaneous personal bests and rank outside top ten',async db => {
  await migrate(db)
  const me = await account(db,'Skybound')
  const other = await account(db,'Elsewhere')
  const first = await fixture(db,me,3210)
  const second = await fixture(db,me,3521)
  assert.equal((await standings(db,'trampoline',me)).entries.length,0)
  await assert.rejects(publish(db,first,other),{status:404})
  await assert.rejects(status(db,first,other),{status:404})
  await assert.rejects(publish(db,first,{id:me.id}),{status:401})
  await Promise.all([publish(db,second,me),publish(db,first,me),publish(db,second,me)])
  assert.equal((await status(db,second,me)).state,'published')
  const board = await standings(db,'trampoline',me)
  assert.deepEqual(board.entries,[{nickname:'Skybound',points:3521,rank:1,yours:true}])
  assert.equal((await standings(db,'dmt',me)).entries.length,0)
  await moderate(db,second,'revoke')
  assert.equal((await standings(db,'trampoline',me)).best.points,3210)
  await assert.rejects(publish(db,second,me),{status:409})
  for (let i=0;i<11;i++) {
    const player = await account(db,'Player'+i)
    await publish(db,await fixture(db,player,3700-i),player)
  }
  const result = await standings(db,'trampoline',me)
  assert.equal(result.entries.length,10)
  assert.equal(result.best.rank,12)
  assert.equal((await standings(db,'trampoline',null)).best,undefined)
  const record = await fixture(db,me,3800)
  assert.equal((await publish(db,record,me)).state,'review')
  assert.equal((await standings(db,'trampoline',me)).best.points,3210)
  await moderate(db,record,'approve')
  assert.equal((await standings(db,'trampoline',me)).best.rank,1)
})

postgres('only one active stream, one owner and one engine can claim an expiring attempt',async db => {
  const me = await account(db,'HalfOut')
  const other = await account(db,'Other')
  const starts = await Promise.allSettled([begin(db,'trampoline',me,'v1'),begin(db,'dmt',me,'v1')])
  assert.equal(starts.filter(s=>s.status==='fulfilled').length,1)
  const {id} = starts.find(s=>s.status==='fulfilled').value
  await assert.rejects(claim(db,id,other.token,'v1'),{status:409})
  await assert.rejects(claim(db,id,me.token,'v2'),{status:409})
  await claim(db,id,me.token,'v1')
  await assert.rejects(claim(db,id,me.token,'v1'),{status:409})
  await db.query("UPDATE runs SET expires_at=now()-interval '1 second'")
  await assert.rejects(finish(db,id,{state:'verified',points:1100,parts:{}},{inputs:[]}),{status:409})
  const next = await fixture(db,me,2977)
  await db.query("UPDATE runs SET expires_at=now()-interval '1 second'")
  await assert.rejects(publish(db,next,me),{status:409})
  await expire(db)
  assert.equal((await db.query('SELECT * FROM runs')).rowCount,0)
  await rate(db,'check','viewer',1)
  await assert.rejects(rate(db,'check','viewer',1),{status:429})
})

postgres('tied scores prefer the earlier finish, then player ID, including the cut at ten', async db => {
  const players = []
  for (let i=0;i<12;i++) {
    const player = await account(db,'Tied'+i)
    const id = await fixture(db,player,3000)
    await db.query("UPDATE runs SET finished_at=$2 WHERE id=$1",[id,new Date(i<9 ? i+1 : 20)])
    await publish(db,id,player)
    players.push(player)
  }
  const ordered = [...players.slice(0,9),...players.slice(9).sort((a,b)=>a.player_id.localeCompare(b.player_id))]
  const board = await standings(db,'trampoline',ordered[10])
  assert.deepEqual(board.entries.map(row=>row.nickname),ordered.slice(0,10).map(p=>p.nickname))
  assert.deepEqual(board.entries.map(row=>row.rank),[1,2,3,4,5,6,7,8,9,10])
  assert.equal(board.best.rank,11)
  assert.equal((await standings(db,'trampoline',ordered[9])).best.rank,10)
})

postgres('signing out closes ongoing attempts and rejects stale identities',async db => {
  const owner = await account(db,'Orbit')
  const guest = {...owner,player_id:null}
  await assert.rejects(begin(db,'trampoline',guest,'v1'),{status:401})
  const {id} = await begin(db,'trampoline',owner,'v1')
  await claim(db,id,owner.token,'v1')
  await signOut(db,owner)
  await assert.rejects(finish(db,id,{state:'verified',points:2400,parts:{}},{inputs:[]}),{status:409})
  assert.deepEqual((await db.query('SELECT state,reason FROM runs WHERE id=$1',[id])).rows,
    [{state:'incomplete',reason:'Session changed'}])
  await assert.rejects(begin(db,'trampoline',owner,'v1'),{status:401})
})

postgres('matching controls across players and exceptional scores stay private for operator review',async db => {
  const a = await account(db,'JumpA')
  const b = await account(db,'JumpB')
  const duplicate = [[0,'Space',1],[555,'Space',0]]
  const one = await fixture(db,a,1200,duplicate,'dmt')
  const two = await fixture(db,b,1200,duplicate,'dmt')
  const results = await Promise.all([publish(db,one,a),publish(db,two,b)])
  assert.deepEqual(results.map(r=>r.state).sort(),['published','review'])
  assert.equal((await standings(db,'dmt',b)).entries.length,1)
  const high = await fixture(db,a,1600,undefined,'dmt')
  assert.equal((await publish(db,high,a)).state,'review')
  await moderate(db,high,'approve')
  assert.equal((await standings(db,'dmt',a)).best.points,1600)
  await db.query("UPDATE boards SET enabled=false WHERE event='dmt'")
  await assert.rejects(begin(db,'dmt',b,'v1'),{status:503})
  assert.equal((await standings(db,'dmt',a)).enabled,false)
  assert.equal((await standings(db,'dmt',a)).best.points,1600)
})

postgres('nearly identical action timing across accounts is reviewed, playing the same skills is allowed',async db => {
  const [a,b,c] = await Promise.all(['EchoA','EchoB','EchoC'].map(name=>account(db,name)))
  // Only the private replay supplied by the simulation participates.
  const trace = (adjust,hold) => [[0,'Space',1],...Array.from({length:10},(_,i)=>{
    const tick=170+475*i+adjust(i)
    return [[tick,'ArrowUp',1],[tick+hold,'ArrowUp',0]]
  }).flat()]
  const save = async (player,inputs) => publish(db,await fixture(db,player,2951,inputs),player)
  assert.equal((await save(a,trace(()=>0,12))).state,'published')
  const similar = await save(b,trace(i=>i%3-1,20))
  assert.equal(similar.state,'review')
  assert.equal((await save(c,trace(i=>i*4,9))).state,'published')
  assert.equal((await standings(db,'trampoline',b)).best,undefined)
  assert.equal((await standings(db,'trampoline',b)).recent.state,'review')
  assert.ok(!Object.hasOwn(similar,'review_reason'))
  await moderate(db,similar.id,'approve')
  assert.equal((await standings(db,'trampoline',b)).best.rank,2)
})

postgres('real API refuses cross-origin, malformed, fabricated and wrong-session requests',async (db,t) => {
  const server = gameServer({site:true,db}).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const origin = 'http://127.0.0.1:'+server.address().port
  const post = (body,headers={}) => fetch(origin+'/api/leaderboard',{method:'POST',
    headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(body)})
  const start = {action:'begin',event:'trampoline'}
  for (const invalid of [{...start,points:9000},{...start,platform:'ios'},{...start,event:'bad'},
    {action:'finish',replay:[]},{action:'register',nickname:'<script>'}]) {
    assert.equal((await post(invalid)).status,400)
  }
  assert.equal((await post(start,{origin:'https://example.org'})).status,403)
  assert.equal((await post(start,{'content-type':'text/plain'})).status,415)
  assert.equal((await post({data:'a'.repeat(17000)})).status,413)
  const result = await post(start)
  const {id} = await result.json()
  const cookie = result.headers.get('set-cookie').split(';')[0]
  assert.match(result.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/)
  assert.equal((await post({action:'publish',id},{cookie})).status,401)
  const read = () => fetch(origin+'/api/leaderboard?run='+id,{headers:{cookie}})
  assert.equal((await fetch(origin+'/api/leaderboard?run='+id)).status,401)
  const socket = headers => new WebSocket(origin.replace('http:','ws:')+'/api/ranked?run='+id,{headers})
  await assert.rejects(once(socket({origin:'https://example.org',cookie}),'open'),/403/)
  const ws = socket({origin,cookie})
  await once(ws,'message')
  const closed = once(ws,'close')
  ws.send(JSON.stringify({points:9999}))
  await closed
  assert.equal((await (await read()).json()).state,'incomplete')
  const ranks = await fetch(origin+'/api/leaderboard?event=trampoline')
  assert.deepEqual((await ranks.json()).entries,[])
  assert.match(ranks.headers.get('Cache-Control'),/no-store/)
})

postgres('native challenges are single-use and isolated from browser cookies, origins and scores',async (db,t)=>{
  const server = gameServer({site:true,db}).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const origin = 'http://127.0.0.1:'+server.address().port
  const address = origin+'/api/ios'
  const post = (body,extra={}) => fetch(address,{method:'POST',headers:{'content-type':'application/json',...extra},
    body:JSON.stringify(body)})
  const keyId = Buffer.alloc(32,1).toString('base64')
  const start = {action:'challenge',intent:'begin',keyId}
  const publicBoard = () => fetch(address+'?event=trampoline').then(r=>r.json())
  assert.equal((await publicBoard()).enabled,false)
  assert.equal((await post(start)).status,503)
  assert.equal((await post(start,{origin})).status,403)
  assert.equal((await post({...start,platform:'web'})).status,400)
  await db.query("UPDATE boards SET enabled=true WHERE id='ios-trampoline-1'")
  const {nonce,enroll} = await (await post(start)).json()
  assert.equal(enroll,true)
  const rejected = {...start,action:'authorize',nonce,proof:Buffer.alloc(256).toString('base64')}
  assert.equal((await post({...rejected,intent:'resume'})).status,401)
  assert.equal((await post(rejected)).status,401)
  const retry = await post(rejected)
  assert.match((await retry.json()).error,/expired/)
  assert.equal((await db.query('SELECT * FROM players')).rowCount,0)
  assert.equal((await db.query('SELECT * FROM runs')).rowCount,0)

  // Begin at the DB boundary after validation. There is no native test
  // identity or alternate attestation mode available to the deployed app.
  const web = await account(db,'Somebody')
  await publish(db,await fixture(db,web,3210),web)
  assert.deepEqual((await publicBoard()).entries,[])
  const app = {...await account(db,'Installation'),platform:'ios'}
  const token = 'a'.repeat(43)
  app.token = hash(token)
  await db.query('UPDATE sessions SET token_hash=$1 WHERE id=$2',[app.token,app.id])
  await db.query("UPDATE players SET nickname=NULL,platform='ios',credential_id=$2 WHERE id=$1",
    [app.player_id,'ios:'+keyId])
  const {id} = await begin(db,'trampoline',app,'test')
  await assert.rejects(claim(db,id,app.token,'test','web'),{status:409})
  await claim(db,id,app.token,'test','ios')
  await finish(db,id,{state:'verified',points:2951,parts:{center:1000,flight:1941,difficulty:10}},{inputs:[]})
  const cookie = 'tramped_local='+token
  assert.equal((await fetch(origin+'/api/leaderboard?run='+id,{headers:{cookie}})).status,401)
  assert.equal((await fetch(address+'?run='+id,{headers:{cookie}})).status,401)
  assert.equal((await fetch(address+'?run='+id,{headers:{authorization:'Bearer '+token}})).status,200)
  await assert.rejects(publish(db,id,web),{status:404})
  await publish(db,id,app,'Somebody')
  assert.deepEqual((await publicBoard()).entries,[{nickname:'Somebody',rank:1,points:2951,yours:false}])
  assert.equal((await standings(db,'trampoline',web)).entries[0].points,3210)
})
