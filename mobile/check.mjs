import vm from 'node:vm'
import {execFileSync,spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {brotliDecompressSync,inflateSync} from 'node:zlib'
import {arenas} from '../web/arenas/catalog.js'
import {displayRig} from '../web/visuals/rig.js'
import {createKernel} from '../engine/wasm.js'
import {useEngine} from '../engine/runtime.js'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const src=fs.readFileSync('.expo/reference.js','utf8')
const ctx=vm.createContext({performance:{now:Date.now},arenaBake:{legs:[],feet:[]}})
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
const joinery=ctx.drawList.find(o=>o.mode===8)
assert.equal(joinery.index.length,joinery.pos.length/3)
assert.ok(joinery.index.every((vertex,i)=>vertex===i),'Metal gym grain needs the original per-corner stream')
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
// The JavaScriptCore tests consume the draw buffers without compiling the
// shader. Check the assembled source the app passes to makeLibrary as well.
if(process.platform==='darwin'){
  const metal=['--sdk','iphoneos','metal']
  if(spawnSync('xcrun',[...metal,'--version']).status===0){
    execFileSync('xcrun',[...metal,'-std=ios-metal2.4','-x','metal','-c','-','-o','/dev/null'],
      {input:ctx.arenaSource})
    console.log('Packed shader compiled for iOS')
  }else console.log('Skipping shader compilation because the iOS Metal toolchain is unavailable')
}
assert.ok(ctx.metalLight.length===152&&ctx.metalLight.every(Number.isFinite))
assert.ok(Math.abs(ctx.metalLight.slice(0,10).reduce((a,b)=>a+b,0)-1)<.0001)
// Compression changes with the number of painted poses. Check the
// exact textures passed to Metal and decode them at the expected size.
const atlases=[['weave',3072,2304],['fiber',1792,1920],['female-fiber',1536,2048]]
assert.equal(ctx.artMaps.length,atlases.length)
for(const [i,[name,width,height]] of atlases.entries()){
  const bytes=Buffer.from(ctx.artMaps[i])
  assert.ok(bytes.equals(fs.readFileSync('../web/visuals/'+name+'.png')),name+' differs from source')
  const image=await loadImage(bytes)
  assert.deepEqual([image.width,image.height],[width,height],name+' atlas')
}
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

const manifest=fs.readFileSync('game.generated.json','utf8')
const {catalog,maps,signature,source,sourceBytes,shader,warm}=JSON.parse(manifest)
const {rooms,athletes,table,checks}=JSON.parse(fs.readFileSync('.expo/cache.json','utf8'))
const binary=fs.readFileSync('game.generated.bin')
const asset=([offset,count])=>binary.subarray(offset,offset+count)
// Verify every stream independently of the Apple decoder.
for(const [offset,{bytes,length,hash}] of Object.entries(checks)){
  const payload=asset([Number(offset),length||bytes])
  const unpacked=length?brotliDecompressSync(payload):payload
  assert.equal(unpacked.length,bytes)
  assert.equal(createHash('sha256').update(unpacked).digest('hex'),hash,'stream at '+offset)
}
assert.equal(binary.subarray(0,32).toString(),signature)
assert.equal(source[0]+source[1],binary.length)
const program=inflateSync(asset(source))
assert.equal(program.length,sourceBytes)
assert.doesNotMatch(program.toString(),/gl_FragColor|texture2D\(|float windowShadow/,
  'Exclude WebGL shaders from the JavaScriptCore program')
assert.equal(asset(shader).toString(),ctx.arenaSource)
assert.ok(Buffer.byteLength(manifest)<20_000,'Keep images and game code off the Expo bridge')
// The prefetch index must cover only the selected rig, once per file
// range, even when multiple meshes use the same data.
for(const name of ['male','female']){
  const wanted=new Set()
  for(const [offset,n,type,length] of Object.values(athletes[name].table)){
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
assert.equal(maps.length,3)
for(const [i,map] of maps.entries())assert.deepEqual(asset(map),Buffer.from(ctx.artMaps[i]))
assert.deepEqual(catalog.map(a=>a.id),arenas.map(a=>a.id))
assert.deepEqual(Object.keys(rooms),arenas.slice(1).map(a=>a.id))
for(const [i,entry] of catalog.entries()){
  assert.equal(entry.winner,arenas[i].winner)
  assert.equal(entry.team,arenas[i].team)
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
const streams=Object.values(rooms).flat().flatMap(mesh=>
  ['pos','norm','uv','rgb','index','extra','texture'].map(field=>mesh[field]))
const size=([,n,type,length])=>length||n*globalThis[type].BYTES_PER_ELEMENT
const unique=new Map(streams.map(s=>[s[0],size(s)]))
const total=values=>values.reduce((a,b)=>a+b,0)
const packed=total([...unique.values()])
// Better compression of the most frequent meshes changes the ratio of
// compressed sizes. Check sharing and the bytes we ship independently.
assert.ok(unique.size<streams.length*.16,'Arenas should share repeated streams')
assert.ok(packed<5*1048576,'Shared venue data exceeds 5 MiB')
console.log(catalog.length+' leotard previews, '+Object.keys(rooms).length+' competition prints, '+(packed/1048576).toFixed(2)+' MiB shared venue data')

// The packer uses a pinned skeleton. Compare its actual bind data with
// the live web rig before any pose can overwrite the packet headers.
const kernel=createKernel(fs.readFileSync('../engine/tramped.wasm'))
for(const name of ['male','female']){
  const checked=new Set()
  // The frozen torso cut is measured in the JS inspection pose at bake
  // time. The native replay uses the C++ skinner, which skips that pass.
  const reference=name==='male'?ctx:vm.createContext({athlete:name,performance,arenaBake:{legs:[],feet:[]}})
  if(reference!==ctx){
    vm.runInContext(src,reference)
    reference.tick(0,1232/2029,1.2)
  }
  for(const [i,mesh] of athletes[name].objects.entries()){
    const raw=reference.drawList[13+i].extra
    const [offset]=athletes[name].table[mesh.extra]
    assert.equal(createHash('sha256').update(raw).digest('hex'),checks[offset].hash,name+' material '+i)
  }
  function compare(key,input){
    const stream=athletes[name].table[key]??table[key]
    // The native renderer checks the same digest after decoding the archive.
    const web=Buffer.from(input.buffer,input.byteOffset,input.byteLength)
    assert.equal(createHash('sha256').update(web).digest('hex'),checks[stream[0]].hash,name+' '+key+' differs from the web fit')
    checked.add(key)
  }
  let leg=0,foot=0
  useEngine({...kernel,bindMesh(input,extra,skin,...surface){
    if(skin){
      compare('skin',skin)
      compare('body',input)
    }else if(input[0]===2)compare('leg'+leg++,input)
    else if(input[0]===3)compare('foot'+foot++,input)
    return kernel.bindMesh(input,extra,skin,...surface)
  }})
  try{displayRig(name)}finally{useEngine(null)}
  assert.equal(checked.size,6,name+' must bind both legs, both feet, skin and torso')
}
console.log('Both gymnasts match the web skin, torso, leg and foot inputs byte for byte')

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
