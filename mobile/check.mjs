import vm from 'node:vm'
import {arenas} from '../web/arenas/catalog.js'
import {createCanvas,loadImage} from '@napi-rs/canvas'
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
const fittedMap=await loadImage(Buffer.from(ctx.artMaps[2]))
assert.deepEqual([fittedMap.width,fittedMap.height],[1536,2048],'Incomplete female material atlas')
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

// Compare just the blue poster, away from the captions and diagonal.
// A small amount of JPEG noise is expected at the edges of the crop.
function tuck(image){
  const {width:w,height:h}=image,wide=w>h
  const ctx=createCanvas(80,80).getContext('2d')
  ctx.drawImage(image,w*(wide?.08:.14),h*(wide?.23:.16),w*(wide?.3:.72),h*(wide?.44:.22),0,0,80,80)
  return ctx.getImageData(0,0,80,80).data
}
const difference=(a,b)=>a.reduce((sum,v,i)=>sum+Math.abs(v-b[i]),0)/a.length
for(const shape of ['tall','compact']){
  for(const orientation of ['portrait','landscape']){
    const sizes=[],poses=[]
    for(const screen of ['home','settings','home-female','settings-female']){
      const file='modules/arena/ios/HomePosters/'+[screen,shape,orientation].join('-')+'.jpg'
      const image=await loadImage(file)
      assert.equal(image.height>image.width,orientation==='portrait',file)
      sizes.push([image.width,image.height])
      poses.push(tuck(image))
    }
    for(const size of sizes)assert.deepEqual(size,sizes[0])
    assert.ok(difference(poses[0],poses[1])<1,'Male gymnast moved in Settings')
    assert.ok(difference(poses[2],poses[3])<1,'Female gymnast moved in Settings')
    assert.ok(difference(poses[0],poses[2])>10,'Both choices show the same gymnast')
  }
}
console.log('Both Home and Settings gymnasts match in both orientations for tall and compact phones')

for(const {id} of [...arenas,{id:'male'},{id:'female'}]){
  for(const sport of ['trampoline','dmt']){
    for(const orientation of ['portrait','landscape']){
      const overlay=id==='male'||id==='female'
      const path='modules/arena/ios/ArenaPreviews/'+[id,sport,orientation].join('-')+(overlay?'.png':'.jpg')
      const image=await loadImage(path)
      const expected=orientation==='portrait'?[828,1792]:[1664,832]
      assert.deepEqual([image.width,image.height],expected,path)
    }
  }
}
console.log('All venues and both gymnasts include offline Trampoline and Double Mini stills in both orientations')
