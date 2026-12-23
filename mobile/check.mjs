import vm from 'node:vm'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const src=fs.readFileSync('.expo/reference.js','utf8')
const ctx=vm.createContext({performance:{now:Date.now},arenaBake:{legs:[],feet:[],hinges:[]}})
vm.runInContext(src,ctx)
let ms=0
function frame(...commands){
  ctx.inputs[0]=commands.length
  for(let i=0;i<commands.length;i++){
    ctx.inputs[i*2+1]=commands[i]
    ctx.inputs[i*2+2]=ms
  }
  const state=ctx.tick(ms,844/390)
  assert.ok(state.every(Number.isFinite))
  assert.equal(ctx.inputs[0],0)
  ms+=20
  return state
}
const first=frame()
assert.equal(ctx.drawList.length,22)
const pads=ctx.drawList.find(o=>o.mode===5)
assert.ok(pads.rgb[2]>pads.rgb[1]&&pads.rgb[1]>pads.rgb[0],'Expected blue frame pads')
assert.ok(ctx.drawList.find(o=>o.mode===2)?.dynamic,'The woven bed must deform')
assert.equal(ctx.drawList.find(o=>o.instances.length>16).instances.length,118*16)
const player=ctx.drawList.filter(o=>[3,4,6].includes(o.mode))
assert.equal(player.length,9)
assert.equal(player.find(o=>o.mode===3).pos.length,23675*3)
assert.equal(player.filter(o=>o.mode===4).length,2)
assert.ok(ctx.arenaSource.includes('fragment float4 shade'))
assert.ok(!ctx.arenaSource.includes('// @'))
assert.ok(ctx.metalLight.length===152&&ctx.metalLight.every(Number.isFinite))
assert.ok(Math.abs(ctx.metalLight.slice(0,10).reduce((a,b)=>a+b,0)-1)<.0001)
assert.ok(ctx.artMaps[0].length>2e6&&ctx.artMaps[1].length>8e5)
for(const item of player)assert.equal(item.extra.length,item.pos.length*4)
for(const o of ctx.drawList){
  assert.equal(o.pos.length,o.norm.length)
  assert.equal(o.rgb.length,o.pos.length)
  assert.ok(o.pos.every(Number.isFinite))
}
frame(1,6)
for(let i=0;i<10;i++)frame()
const charge=first[1]
assert.ok(charge>0)
assert.equal(frame(-6,4),first)
assert.ok(first[1]>=charge)
frame(-4,6)
frame(-6,5)
frame(-5,6)
frame(-6,-1)
frame(8)
frame(2)
for(let i=0;i<10;i++)frame()
assert.ok(first[1]<0)
frame(-2,3)
frame(-3)
console.log('22 meshes, stable HUD storage, directional holds, shape swaps, reset and twist passed')
// Charge during descent and release a partial rotation to miss the landing.
for(let i=0;i<330&&!first[4];i++){
  if(i%60===0)frame(1)
  else if(i%60===17)frame(-1)
  else frame()
}
assert.equal(first[4],1,'expected missed landing')
for(let key=1;key<=6;key++){
  assert.equal(frame(key)[4],1)
  assert.equal(frame(-key)[4],1)
}
assert.equal(frame(8)[4],0)
assert.equal(first[1],0)
let peak=0
for(let i=0;i<110;i++)peak=Math.max(peak,frame()[0])
assert.ok(peak>2.5,"auto bounce did not rebuild height")
console.log('Only Restart resumes after a miss and auto bounce is active')
// Changing magnification at the same simulation time affects only the camera.
for(const aspect of [390/620,844/390]){
  const wide=Array.from(ctx.tick(ms,aspect,1))
  const xScale=ctx.viewProjection[0]
  for(const zoom of [1.2,1.5,2,1]){
    assert.deepEqual(Array.from(ctx.tick(ms,aspect,zoom)),wide)
    assert.ok(Math.abs(ctx.viewProjection[0]/xScale-zoom)<1e-5)
    assert.ok(ctx.viewProjection.every(Number.isFinite))
  }
}
console.log('Portrait and landscape zoom preserve the simulation')

const poster=fs.readFileSync('home.generated.js','utf8')
const html=JSON.parse(poster.slice('export default '.length))
assert.match(html,/href="tramped-home:\/\/play"/)
assert.match(html,/id="settings"/)
assert.match(html,/tramped-home:\/\/settings/)
assert.match(html,/aria-disabled="true" aria-label="Double Mini, unavailable"/)
assert.match(html,/href="#locked"/)
assert.doesNotMatch(html,/(?:src|href)="\//)
console.log('Offline poster includes Trampoline and Settings routes, a disabled Double Mini and bundled art')
