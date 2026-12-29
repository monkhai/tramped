import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {createCanvas,Path2D} from '@napi-rs/canvas'
import {ShaderLib} from 'three'
import {arenas,championships,gym,arenaById} from '../arenas/catalog.js'
import {fitLeotard} from '../arenas/fabric.js'
import {kitCredit,women} from '../arenas/finals.js'
import {fitNeckline} from '../cast/neckline.js'
import {unpackAthlete} from '../cast/unpack.js'
import {tailor} from '../cast/material.js'

test('each women’s kit has an individual final reference and a matching caption',()=>{
  assert.deepEqual(Object.keys(women).sort(),arenas.map(e=>e.id).sort())
  for(const entry of championships){
    const p=women[entry.id]
    assert.ok(p.finalist&&p.team&&p.front>0&&p.width>0)
    assert.notEqual(kitCredit(entry,true),kitCredit(entry,false))
    assert.equal(kitCredit(entry,false),entry.winner+' · '+entry.team)
  }
  assert.equal(kitCredit(arenaById('birmingham-2023'),true),'Bryony Page · GBR')
  assert.equal(kitCredit(arenaById('st-petersburg-2012'),true),'Amanda Parker · GBR')
})

function wardrobe(t){
  globalThis.Path2D=Path2D
  globalThis.document={createElement:()=>createCanvas(1,1)}
  t.after(()=>{delete globalThis.document;delete globalThis.Path2D})
  const rig={castDriver:true,female:true}
  const equip=fitLeotard(rig)
  const {material}=tailor(rig,{uniform:{},capWeights:{}},{userData:{shoulders:{}}})
  const shader={...ShaderLib.standard,uniforms:{}}
  material.onBeforeCompile(shader)
  const {fragmentShader:fs,uniforms}=shader
  assert.match(fs,/#define FEMALE_CAST/)
  assert.match(fs,/art=mix\(art,wrap,sleeve\)/)
  assert.match(fs,/pigment=mix\(art.rgb,edgeInk,/)
  for(const key of ['sleeveLength','collarStand','edgeInk','panelMap','hasPrint'])
    assert.equal(uniforms[key],rig.wardrobe[key])
  t.after(()=>{uniforms.panelMap.value?.dispose();material.dispose()})
  const sample=(x,y)=>Array.from(uniforms.panelMap.value.image.getContext('2d')
    .getImageData(Math.floor(1.28*x),Math.floor(1024*y/(x<800?720:640)),1,1).data)
  return {rig,equip,uniforms,sample}
}

test('the same cloth texture holds independent torso and sleeve charts for every kit',t=>{
  const {rig,equip,uniforms,sample}=wardrobe(t)
  let texture
  const seen=new Set()
  for(const entry of arenas){
    const pattern=women[entry.id]
    equip(entry)
    texture??=uniforms.panelMap.value
    assert.equal(texture,uniforms.panelMap.value)
    assert.equal(uniforms.sleeveLength.value,pattern.sleeve)
    assert.equal(uniforms.collarStand.value,pattern.stand)
    assert.equal(uniforms.edgeInk.value.getHex(),pattern.edge)
    assert.equal(rig.eventSuit,pattern)
    assert.equal(uniforms.hasPrint.value,true)
    for(const x of [200,600,900,1100]){
      const filled=sample(x,300)[3]>0
      assert.equal(filled,x<800||!!pattern.sleeve,'unexpected coverage '+entry.id+' at '+x)
    }
    // Two Chinese finals have related artwork. Include small patches,
    // like the red accent at Hu's shoulder, between sparse sample points.
    const {image}=texture
    const pixels=image.getContext('2d').getImageData(0,0,image.width,image.height)
    const key=createHash('sha256').update(pixels.data).digest('hex')
    assert.ok(!seen.has(key),'duplicate print '+entry.id)
    seen.add(key)
  }
  assert.equal(seen.size,arenas.length)
})

test('Birmingham uses white shoulders, the offset stone cross, navy hips and dark cuffs',t=>{
  const {equip,sample}=wardrobe(t)
  const kit=arenaById('birmingham-2023')
  equip(kit)
  const points=[[134,91],[254,217],[229,581],[900,570],[1100,570]]
  const first=points.map(p=>sample(...p))
  assert.ok(first[0].slice(0,3).every(c=>c>174))
  for(const [r,g,b] of first.slice(2))assert.ok(r<94&&b>r,'navy '+[r,g,b])
  let red=0,stones=0
  for(let y=106;y<372;y+=3){
    const [r,g,b,a]=sample(227,y)
    if(r>g+45)red++
    if(a<195)stones++
  }
  assert.ok(red>15&&stones>8,'red edge and reflective dots '+[red,stones])
  equip(arenaById('nanjing-2026'))
  assert.equal(sample(900,570)[3],0)
  equip(kit)
  assert.deepEqual(points.map(p=>sample(...p)),first)
})

test('the high collars leave a solid flag patch below the clasp and above the blue wings',t=>{
  const {equip,sample}=wardrobe(t)
  for(const id of ['pamplona-2025','nanjing-2026']){
    equip(arenaById(id))
    for(let x=166;x<=233;x+=2)for(let y=45;y<84;y+=2){
      const [red,,blue,coverage]=sample(x,y)
      assert.equal(coverage,255,'no crystals on the patch')
      assert.ok(red>blue+90,id+' patch at '+x+', '+y)
    }
    let bright=0,blue=0
    for(let x=105;x<294;x+=4)for(let y=180;y<284;y+=3){
      const [r,,b,a]=sample(x,y)
      if(a<180)bright++
      if(b-r>69)blue++
    }
    assert.ok(blue>300&&bright>110,id+' wing inlay '+[blue,bright])
  }
})

test('Valladolid has a white yoke, scalloped cobalt body and red sleeve scrolls',t=>{
  const {equip,sample}=wardrobe(t)
  equip(arenaById('valladolid-2016'))
  assert.ok(women['valladolid-2016'].point>0)
  for(const x of [175,340,915,1115]){
    assert.ok(sample(x,91).slice(0,3).every(c=>c>212),'white upper panel')
  }
  for(const [x,y] of [[93,279],[218,401],[246,565]]){
    const [r,g,b]=sample(x,y)
    assert.ok(b>2*r&&b>g&&b>82,'cobalt lobe')
  }
  for(const x of [232,805,1005]){
    let scrolls=0
    for(let a=x;a<x+152;a+=3)for(let b=52;b<516;b+=3){
      const [r,g,blue]=sample(a,b)
      if(r>155&&g<91&&blue<120)scrolls++
    }
    assert.ok(scrolls>205,'red scrolls')
  }
})

// Each boundary must be a single continuous loop. A stray positive
// patch or a tiny skin island gives the wrong number or size of loops.
function contours(mesh){
  const {position:p,cut}=mesh.attributes,tri=mesh.index.array
  const next=new Map(),points=new Map()
  for(let j=0;j<tri.length;j+=3){
    const a=tri[j],b=tri[j+1],c=tri[j+2]
    if((cut.getX(a)<0)===(cut.getX(b)<0)&&(cut.getX(a)<0)===(cut.getX(c)<0))continue
    const sides=[]
    for(let k=0;k<3;k++){
      const u=tri[j+k],v=tri[j+(k+1)%3],d=cut.getX(u),e=cut.getX(v)
      if((d<0)===(e<0))continue
      const edge=Math.min(u,v)*p.count+Math.max(u,v)
      sides[Number(d<0)]=edge
      points.set(edge,p.getY(u)+(p.getY(v)-p.getY(u))*d/(d-e))
    }
    assert.ok(!next.has(sides[0]))
    next.set(sides[0],sides[1])
  }
  const loops=[]
  while(next.size){
    let i=next.keys().next().value
    const start=i,y=[]
    do{
      y.push(points.get(i))
      const b=next.get(i)
      assert.ok(next.delete(i))
      i=b
    }while(start!==i)
    loops.push([y.length,Math.round(1000*Math.min(...y)),Math.round(1000*Math.max(...y))])
  }
  return loops.sort((a,b)=>a[1]-b[1])
}

test('all fitted suits have five closed openings and leave the seated and sock surfaces alone',()=>{
  const mesh=unpackAthlete(readFileSync(new URL('../cast/female.bin',import.meta.url)),true)
  const fit=fitNeckline(mesh)
  const {position:p,cut,normal}=mesh.attributes
  const xyz=p.array.slice(),raw=cut.array.slice()
  fit(women.gym)
  const home=p.array.slice(),n=normal.array.slice()
  for(const {id} of arenas){
    const pattern=women[id]
    fit(pattern)
    const loops=contours(mesh)
    const log=id+' '+JSON.stringify(loops)
    assert.equal(loops.length,5,log)
    assert.ok(loops.every(([count])=>count>20),log)
    assert.ok(loops[4][1]>480&&loops[4][2]<650,log)
    assert.ok(loops[2][1]>(pattern.sleeve?20:320),log)
    assert.ok(loops[3][1]<(pattern.sleeve?190:455),log)
    for(let i=0;i<p.count;i+=13)if(xyz[3*i+1]<.21&&raw[4*i+2]===0){
      assert.equal(p.getX(i),xyz[3*i])
      assert.equal(cut.getX(i),raw[4*i])
    }
  }
  fit(women.gym)
  assert.deepEqual(p.array,home)
  assert.deepEqual(normal.array,n)
  mesh.dispose()
})
