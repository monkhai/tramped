import vm from 'node:vm'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const src=JSON.parse(fs.readFileSync('game.generated.js','utf8').slice(15))
const ctx=vm.createContext({performance:{now:Date.now}})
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
assert.equal(ctx.drawList.length,19)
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
console.log('19 meshes, stable HUD storage, directional holds, shape swaps, reset and twist passed')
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
