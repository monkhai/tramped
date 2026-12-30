import vm from 'node:vm'
import {execFileSync,spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {inflateSync} from 'node:zlib'
import {unpackStream} from './streams.mjs'
import {arenas} from '../web/arenas/catalog.js'
import {officials} from '../web/film/scenery.js'
import {unpackAthlete} from '../web/cast/unpack.js'
import {fitNeckline} from '../web/cast/neckline.js'
import {women} from '../web/arenas/finals.js'
import {shaderSource} from './metal-source.mjs'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const src=fs.readFileSync('.expo/reference.js','utf8')
const manifest=fs.readFileSync('game.generated.json','utf8')
const {catalog,maps,signature,source,sourceBytes,shader,warm,lighting,notices}=JSON.parse(manifest)
const {rooms,athletes,checks}=JSON.parse(fs.readFileSync('.expo/cache.json','utf8'))
const binary=fs.readFileSync('game.generated.bin')
const asset=([offset,count])=>binary.subarray(offset,offset+count)
function context(athlete){
  const copy=(data,v)=>{
    assert.equal(data.byteLength,v.byteLength)
    new Uint8Array(v.buffer,v.byteOffset,v.byteLength).set(data)
    return true
  }
  const ctx=vm.createContext({performance:{now:Date.now},athlete,
    arenaRead:(at,v)=>copy(asset([at,v.byteLength]),v),
    arenaInflate:(at,n,v)=>copy(unpackStream(asset([at,n])),v)})
  vm.runInContext(src,ctx)
  return ctx
}
const ctx=context('male')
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
assert.equal(ctx.roomCount,rooms.gym.objects.length)
assert.equal(ctx.drawList.length,ctx.roomCount+9)
assert.ok(ctx.artRevision.endsWith(signature.slice(0,10)))
assert.equal(ctx.drawList[0].name,'Training hall')
assert.deepEqual(asset(ctx.drawList[0].image),fs.readFileSync('../web/film/assets/gym.webp'))
const pads=ctx.drawList.find(o=>o.mode===5)
assert.ok(pads.rgb[2]>pads.rgb[1]&&pads.rgb[1]>pads.rgb[0],'Expected blue frame pads')
assert.ok(ctx.drawList.find(o=>o.mode===2)?.dynamic,'The woven bed must deform')
assert.equal(ctx.drawList.find(o=>o.instances.length>16).instances.length,118*16)
const player=ctx.drawList.filter(o=>[3,4,6].includes(o.mode))
assert.deepEqual(Array.from(player,m=>m.mode).sort(),[3,4,6])
const arenaSource=asset(shader).toString()
assert.equal(arenaSource,shaderSource())
assert.match(arenaSource,/fragment float4 shade/)
assert.doesNotMatch(arenaSource,/@[A-Z]/)
assert.ok(notices.includes(fs.readFileSync('../web/cast/LICENSE.txt','utf8')))
assert.equal(asset(lighting).length,198*284*8)
// The JavaScriptCore tests consume the draw buffers without compiling the
// shader. Check the assembled source the app passes to makeLibrary as well.
if(process.platform==='darwin'){
  const metal=['--sdk','iphoneos','metal']
  if(spawnSync('xcrun',[...metal,'--version']).status===0){
    execFileSync('xcrun',[...metal,'-std=ios-metal2.4','-x','metal','-c','-','-o','/dev/null'],
      {input:arenaSource})
    console.log('Packed shader compiled for iOS')
  }else console.log('Skipping shader compilation because the iOS Metal toolchain is unavailable')
}
assert.ok(ctx.metalLight.length===584+124&&ctx.metalLight.every(Number.isFinite))
assert.ok(Math.abs(ctx.metalLight.slice(0,10).reduce((a,b)=>a+b,0)-1)<.0001)
// Compression changes with the number of painted poses. Check the
// exact textures passed to Metal and decode them at the expected size.
const atlases=[['cast/textile',2048,512],['visuals/elbow',512,1920],['visuals/womens-arm',416,1728],['visuals/knee',640,2048]]
assert.equal(maps.length,atlases.length)
for(const [i,[name,width,height]] of atlases.entries()){
  const bytes=asset(maps[i])
  assert.ok(bytes.equals(fs.readFileSync('../web/'+name+'.webp')),name+' differs from source')
  const image=await loadImage(bytes)
  assert.deepEqual([image.width,image.height],[width,height],name+' atlas')
}
for(const o of ctx.drawList){
  const n=o.pos.length/3
  if(o.norm)assert.equal(o.norm.length,o.pos.length)
  assert.equal(o.rgb.length,4*n)
  assert.ok(o.pos.every(Number.isFinite)&&o.index.every(i=>i<n))
  assert.equal(o.param.length,8)
  if(o.mode===3)assert.equal(o.extra.length,5*n)
  if(o.uv)assert.equal(o.uv.length,n*(o.mode===3?4:2))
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
console.log('Metal meshes, stable HUD storage, directional holds, shape swaps, reset and twist passed')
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
for(let i=0;i<500&&first[4]===1;i++)frame()
assert.equal(first[4],2,'settled landings should pause Metal')
assert.equal(frame(9,10)[4],2,'returning to the game preserves the resting pose')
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

const cutout=createCanvas(512,512).getContext('2d')
for(const {id} of arenas){
  for(const sport of ['trampoline','dmt']){
    for(const orientation of ['portrait','landscape','athlete','female']){
      const path='modules/arena/ios/ArenaPreviews/'+[id,sport,orientation].join('-')+'.webp'
      const image=await loadImage(path)
      const overlay=orientation==='athlete'||orientation==='female'
      const expected=overlay?[512,512]:orientation==='portrait'?[828,1792]:[1664,832]
      assert.deepEqual([image.width,image.height],expected,path)
      if(overlay){
        cutout.clearRect(0,0,512,512)
        cutout.drawImage(image,0,0)
        const pixels=cutout.getImageData(0,0,512,512).data
        let opaque=0,transparent=0
        for(let i=3;i<pixels.length;i+=4){
          if(pixels[i]===255)opaque++
          if(pixels[i]===0)transparent++
        }
        assert.ok(opaque>1000&&transparent>pixels.length/8,'Expected an isolated gymnast in '+path)
      }
    }
  }
}
console.log('All venues include both room orientations and both gymnast cutouts for each sport')

// Verify every stream independently of the Apple decoder.
for(const [offset,{bytes,length,hash}] of Object.entries(checks)){
  const payload=asset([Number(offset),length||bytes])
  const unpacked=length?unpackStream(payload):payload
  assert.equal(unpacked.length,bytes)
  assert.equal(createHash('sha256').update(unpacked).digest('hex'),hash,'stream at '+offset)
}
assert.equal(binary.subarray(0,32).toString(),signature)
assert.equal(source[0]+source[1],binary.length)
const program=inflateSync(asset(source))
assert.equal(program.length,sourceBytes)
assert.doesNotMatch(program.toString(),/gl_FragColor|texture2D\(|float windowShadow/,
  'Exclude WebGL shaders from the JavaScriptCore program')
assert.ok(Buffer.byteLength(manifest)-Buffer.byteLength(notices)<20_000,'Keep images and game code off the Expo bridge')
// The prefetch index must cover only the selected rig, once per file
// range, even when multiple meshes use the same data.
for(const name of ['male','female']){
  const wanted=new Set()
  const {body,hair}=athletes[name]
  const records=[body,...hair].flatMap(mesh=>[...Object.values(mesh),...mesh.shade??[]])
  for(const [offset,n,type,length] of records.filter(a=>Array.isArray(a)&&typeof a[2]==='string')){
    const bytes=n*globalThis[type].BYTES_PER_ELEMENT
    if(length&&bytes>=32768){
      assert.ok(offset>=32&&offset+length<=source[0])
      wanted.add(JSON.stringify([offset,length,bytes]))
    }
  }
  assert.ok(wanted.size>0)
  assert.equal(warm[name].length,wanted.size)
  assert.deepEqual(new Set(warm[name].map(row=>JSON.stringify(row))),wanted)
  assert.ok(warm[name].reduce((total,row)=>total+row[2],0)<=20*1024*1024,'Exceeds Metal prefetch budget')
}
assert.deepEqual(catalog.map(a=>a.id),arenas.map(a=>a.id))
assert.deepEqual(Object.keys(rooms),arenas.map(a=>a.id))
const assertLossless=ref=>assert.equal(asset(ref).toString('ascii',12,16),'VP8L')
let sharedOfficials
for(const [i,entry] of catalog.entries()){
  assert.equal(entry.winner,arenas[i].winner)
  assert.equal(entry.team,arenas[i].team)
  assert.equal(entry.winnerFemale,women[entry.id].finalist)
  assert.equal(entry.teamFemale,women[entry.id].team)
  assertLossless(entry.femaleFabric)
  const panels=rooms[entry.id].objects.filter(mesh=>mesh.patch)
  assert.equal(panels.length,entry.id==='gym'?0:1,entry.id)
  if(panels.length){
    const {image,patch}=panels[0]
    assertLossless(entry.fabric)
    assertLossless(image)
    assertLossless(patch)
    if(!sharedOfficials){
      sharedOfficials=patch
      const tile=await loadImage(asset(patch))
      assert.deepEqual([...patch.slice(2),tile.width,tile.height],officials)
    }
    assert.deepEqual(patch,sharedOfficials,'Store only one copy of the officials')
  }
  const print=await loadImage(asset(entry.femaleFabric))
  assert.deepEqual([print.width,print.height],[1536,1024])
  for(const key of ['swatch','femaleSwatch','fabric','art']){
    const swatch=key==='swatch'||key==='femaleSwatch'
    if(!i&&!swatch){
      assert.equal(entry[key],undefined)
      continue
    }
    const image=await loadImage(asset(entry[key]))
    if(key==='art')assert.ok(image.width>0&&image.height>0)
    else assert.deepEqual([image.width,image.height],swatch?[512,640]:[256,320])
  }
}
const streams=Object.values(rooms).flatMap(room=>room.objects).flatMap(mesh=>
  Object.values(mesh).filter(a=>Array.isArray(a)&&typeof a[2]==='string'))
const unique=new Map(streams.map(([at,n,type,length])=>[at,length||n*globalThis[type].BYTES_PER_ELEMENT]))
const packed=[...unique.values()].reduce((a,b)=>a+b,0)
assert.ok(unique.size<streams.length/3,'Arenas should share repeated streams')
assert.ok(packed<8.5*1048576,'Geometry for the 21 film sets exceeds 8.5 MiB')
assert.ok(binary.length+Buffer.byteLength(manifest)<34*1048576,'Offline archive exceeds 34 MiB')
console.log(catalog.length+' wardrobes, '+(packed/1048576).toFixed(2)+' MiB shared venue geometry')

// Compare the shipping streams to the web source independently of the
// packer. Include all 4 joint weights, corrective rows and pose lighting.
for(const name of ['male','female']){
  const mesh=unpackAthlete(fs.readFileSync('../web/cast/'+name+'.bin'),name==='female')
  const {position,normal,cut,castIndex,castWeight,castRow,shadeA,shadeB,shadeC}=mesh.attributes
  const {body}=athletes[name]
  for(const [attr,ref] of [[position,body.pos],[cut,body.uv],[castIndex,body.joints],
       [castWeight,body.rgb],[castRow,body.rows],[mesh.index,body.index],[mesh.userData.shoulders.image,body.sculpt],
       ...[shadeA,shadeB,shadeC].map((a,i)=>[a,body.shade[i]])]){
    const source=attr.array??attr.data
    const bytes=Buffer.from(source.buffer,source.byteOffset,source.byteLength)
    assert.equal(createHash('sha256').update(bytes).digest('hex'),checks[ref[0]].hash,name+' source at '+ref[0])
  }
  const run=context(name)
  const state=[...run.tick(0,1.2)],surface=run.drawList.find(o=>o.mode===3)
  if(name==='female')fitNeckline(mesh)(women.gym)
  const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)
  for(const [from,to] of [[position.array,surface.pos],[normal.array,surface.norm],[cut.array,surface.uv]])
    assert.ok(bytes(from).equals(bytes(to)),name+' bind surface differs from the web fit')
  const original=surface.pos.slice()
  let refitted=0
  for(const {id} of catalog.slice(1).concat(catalog[0])){
    run.selectLeotard(id)
    assert.deepEqual([...run.tick(0,1.2)],state)
    assert.ok(run.metalLight.every(Number.isFinite))
    assert.equal(run.metalLight[27],Number(name==='female'||id!=='gym'))
    if(name==='female'&&surface.pos.some((x,i)=>x!==original[i]))refitted++
  }
  assert.equal(refitted>0,name==='female')
  assert.deepEqual(surface.pos,original)
  console.log(name,position.count,'web vertices, joint indices, cut, corrective and visibility data matched')
}

// Run the mobile input bridge into the same live verifier used by WebSockets.
// Keep the virtual refresh at 10 Hz so the server sees genuine clock gaps.
const {LiveRun}=await import('../server/simulation.js')
const verifier=new LiveRun('trampoline')
const counts=[]
let practiceResult
ctx.arenaRanked=(frame,count)=>{
  if(count===-1)verifier.receive(JSON.parse(frame),ms)
  else {
    counts.push(count)
    if(count===11)practiceResult=JSON.parse(frame)
  }
}
ctx.rankedRun(true,ms)
let last=0
for(let i=0;i<600&&!verifier.attempt.result;i++){
  const g=verifier.attempt.game
  const turn=g.phase==='air'&&g.t>.3&&g.count>last
  if(turn)last=g.count
  frame(...turn?[3,-3]:[])
  ms+=80
}
assert.deepEqual(counts,[1,2,3,4,5,6,7,8,9,10,11])
assert.equal(verifier.attempt.result.points,2951)
assert.equal(verifier.attempt.result.repeats,9)
assert.deepEqual(practiceResult,verifier.attempt.result)
// Keep pressing twist, flip and tuck after the ten landings. A single
// straight out-bounce must finish before iOS can present the card. The
// verifier would reject any further input sent by the bridge.
let outPeak=0, contacts=0, airborne=false
for(let i=0;i<60;i++){
  const [height,charge,,,missed]=frame(3,-3,1,-1,5,-5)
  assert.equal(charge,0)
  assert.equal(missed,0)
  if(height>0)airborne=true
  if(height<0&&airborne){contacts++;airborne=false}
  outPeak=Math.max(outPeak,height)
  if(i<25)assert.equal(counts.at(-1),11)
  ms+=80
}
assert.ok(outPeak>2&&outPeak<5)
assert.equal(contacts,1)
assert.deepEqual(counts.slice(10),[11,-3])
assert.ok(first[0]<0&&first[0]>-.2)
ctx.rankedRun(false,ms)
const previous=counts.length
frame(3,-3)
assert.equal(counts.length,previous)
console.log('iOS finishes 10 linked skills at 29.51, then shows one unscored out-bounce')
