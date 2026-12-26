import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {existsSync,statSync} from 'node:fs'
import {gameServer} from './serve.mjs'

test('one practice server serves only the three games and the athlete viewer',async t=>{
  const server=gameServer()
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port
  const get=(path,method='HEAD')=>fetch(url+path,{method})
  for(const [file,paths] of [
    ['index.html',['/','/index.html?start=1']],
    ['turntable.html',['/turntable.html?pose=pike']],
    ['vault/index.html',['/vault','/vault/','/vault/index.html?entry=handspring&flight=tuck']],
    ['dmt/index.html',['/dmt','/dmt/','/dmt/index.html']]
  ]){
    const target=new URL(file,import.meta.url)
    for(const path of paths){
      const res=await get(path)
      // The Double Mini and Vault bundles are generated locally after a fresh clone.
      if(file.includes('/')&&!existsSync(target)){
        assert.equal(res.status,503,path)
        continue
      }
      assert.equal(res.status,200,path)
      assert.equal(Number(res.headers.get('content-length')),statSync(target).size)
      assert.match(res.headers.get('content-type'),/^text\/html/)
    }
  }
  for(const path of ['/vault/game.js','/dmt/game.js','/tumbling','/tumbling/','/tumbling/index.html','/tumbling/studio/','/mobile/App.js','/package.json']){
    assert.equal((await get(path,'GET')).status,404,path)
  }
  assert.equal((await get('/tumbling/','POST')).status,405)
})
