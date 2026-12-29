import assert from 'node:assert/strict'
import test from 'node:test'
import {readFile} from 'node:fs/promises'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {Group,Vector3} from 'three'
import {championships,arenaById} from '../arenas/catalog.js'
import {mat,matLength,matWidth,runway} from '../dmt/course.js'
import {eventFloor,layout} from './competition.js'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'
import {platformPad} from '../arenas/platforms.js'
import {atlasW,atlasH,backdrop,chip,web,mural,officials,reversePanel} from './scenery.js'
import {spectators} from './audience.js'
import {roomType} from './format.js'
import {ribbon} from './ribbon.js'

test('all 64 crowd cells have clear edges and share an opaque swatch with the rails',async()=>{
  const sheet=await readFile(new URL('./assets/gallery.webp',import.meta.url))
  assert.ok(sheet.length<128*1024,'shared crowd transfer')
  const image=await loadImage(sheet)
  assert.deepEqual([image.width,image.height],[384,800])
  const ctx=createCanvas(384,800).getContext('2d')
  ctx.drawImage(image,0,0)
  for(let i=0;i<64;i++){
    const {data}=ctx.getImageData(i%8*48,(i>>3)*96,48,96)
    let visible=0
    for(let y=0,k=3;y<96;y++)for(let x=0;x<48;x++,k+=4){
      if(data[k]<112)continue
      assert.ok(x>0&&x<47&&y>0&&y<95,'clipped portrait '+i)
      visible++
    }
    assert.ok(visible>600&&visible<3000,'empty or opaque portrait '+i)
  }
  assert.deepEqual([...ctx.getImageData(0,799,1,1).data],[255,255,255,255])
})

test('neighbouring groups never sit beside a copy of themselves',()=>{
  for(const entry of championships){
    const kind=roomType(entry),portable=kind==='drape'
    const choose=spectators(kind,entry.year*64+entry.edition,eventFloor(entry).stand),visitors=new Map()
    for(let row=0;row<(portable?6:10);row++){
      const y=portable?.48+row*.305:.62+row*.345
      const z=-17.5-(row+.675)*.82
      for(let seat=-6;seat<=6;seat++){
        const x=seat*.54,fan=choose(x,y,z)
        if(!fan)continue
        const key=fan.uv.slice(0,2).join(',')
        const positions=visitors.get(key)??[]
        for(const [u,v] of positions)assert.ok(Math.hypot(x-u,z-v)>=2.16,entry.id)
        positions.push([x,z])
        visitors.set(key,positions)
      }
    }
    assert.ok(visitors.size>20,entry.id)
  }
})

test('both views of the eight seated judges have clear margins',async()=>{
  const sheet=await readFile(new URL('./assets/officials.webp',import.meta.url))
  assert.ok(sheet.length<64*1024)
  const image=await loadImage(sheet)
  assert.deepEqual([image.width,image.height],[864,348])
  const ctx=createCanvas(864,348).getContext('2d')
  ctx.drawImage(image,0,0)
  const h=174
  for(let i=0;i<16;i++){
    const {data}=ctx.getImageData(i%8*108,(i>>3)*h,108,h)
    let visible=0
    for(let j=0;j<h;j++)for(let x=0;x<108;x++){
      if(data[4*(108*j+x)+3]<112)continue
      assert.ok(x>=3&&x<105&&j>=3&&j<h-3,'clipped staff '+i)
      visible++
    }
    assert.ok(visible>4500&&visible<10500)
  }
})

// Upholstery, carpet shadows and nylon stay in the two existing draws.
// Every visible quarter must be wound upwards, including the reflected pair.
function checkBeds(court,shadows,plan,id){
  assert.equal(shadows.material.map,court.material.map)
  const {attributes:{position:p,uv,color},index}=shadows.geometry
  const {bedLength,bedWidth,height}=TRAMPOLINE
  const area=plan.beds.map(()=>0)
  const [left,top,width,depth]=web
  for(let k=0;k<index.count;k+=3){
    const a=index.getX(k),b=index.getX(k+1),c=index.getX(k+2)
    if(uv.getX(a)===chip[0]&&uv.getY(a)===chip[1])continue
    const x=(p.getX(a)+p.getX(b)+p.getX(c))/3,z=(p.getZ(a)+p.getZ(b)+p.getZ(c))/3
    const i=plan.beds.findIndex(bed=>Math.abs(x-bed.x)<bedLength/2&&Math.abs(z-bed.z)<bedWidth/2)
    assert.notEqual(i,-1,id+' unexpected floating fabric')
    for(const j of [a,b,c]){
      const dx=Math.abs(p.getX(j)-plan.beds[i].x),dz=Math.abs(p.getZ(j)-plan.beds[i].z)
      assert.ok(Math.abs(p.getY(j)-height)<1e-5&&dx<=bedLength/2+1e-5&&dz<=bedWidth/2+1e-5,id)
      assert.ok(color.getW(j)>0&&color.getW(j)<1,id+' transmission')
      assert.ok(Math.abs(uv.getX(j)*atlasW-left-6-dx*2*(width-12)/bedLength)<.001,id+' weave across')
      assert.ok(Math.abs((1-uv.getY(j))*atlasH-top-6-dz*2*(depth-12)/bedWidth)<.001,id+' weave along')
    }
    const twice=(p.getZ(b)-p.getZ(a))*(p.getX(c)-p.getX(a))-(p.getX(b)-p.getX(a))*(p.getZ(c)-p.getZ(a))
    assert.ok(twice>0,id+' underside facing camera')
    area[i]+=twice/2
  }
  for(const a of area)assert.ok(Math.abs(a-bedLength*bedWidth)<.00005,id+' spare bed coverage')
}

function checkFloor(group,sport,id){
  // Nothing below the roof may penetrate the moving fabric or either
  // flight path. A shadow may extend beneath the platforms at floor level.
  const [court,shadows]=group.children
  const {position:p,uv,courtOffset}=court.geometry.attributes
  const plan=layout(eventFloor(arenaById(id)),sport)
  let figures=0,patches=0
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=Math.abs(p.getZ(i)),u=uv.getX(i),v=uv.getY(i)
    assert.ok(Number.isFinite(x+y+z)&&u>=0&&u<=1&&v>=0&&v<=1,id)
    if(courtOffset.getX(i)){
      figures++
      const desk=plan.desks.find(d=>Math.abs(x-d.x)<d.width/2&&
        Math.abs(p.getZ(i)-d.z-(d.back?.59:-.59))<1e-4)
      assert.ok(desk,id+' every figure sits behind a table')
      const near=desk.back
      const [left,top,width,height]=near?reversePanel:officials
      if(near)assert.ok(id==='tokyo-2019'&&sport==='trampoline'&&z>7,'only behind the press rail')
      const col=u*atlasW,row=(1-v)*atlasH
      assert.ok(col>left&&col<left+width&&row>top&&row<top+height,id+' seated portrait')
      // Odense and Daytona place the DMT desk beyond the end of the
      // entire bank, in line with the near trampoline.
      const endTable=sport==='trampoline'&&['odense-2015','daytona-beach-2014'].includes(id)&&x>12
      assert.ok(z>2.98||endTable,id+' no personnel beside the bed or runway')
      if(figures%4===3)assert.ok(y-p.getY(i-1)<1.45,id+' only seated judges')
    }
    if(y>=10.8)continue
    if(sport==='trampoline'){
      if(Math.abs(x)<=4.47&&z<=1.525){
        // The only face on the playable deck is the thin print at the
        // front edge of each Tokyo end cushion. Enforce all four edges.
        const dx=Math.abs(Math.abs(x)-platformPad.x)
        assert.ok(id==='tokyo-2019'&&Math.abs(dx-.455)<1e-5&&
          Math.abs(z-platformPad.width/2-.006)<1e-5&&
          (Math.abs(y-platformPad.y+.091)<1e-5||Math.abs(y-platformPad.y-.085)<1e-5),id+' on the bed')
        patches++
      }
    }else if(x>=-runway&&x<mat+matLength+2){
      const width=x<-.32?.5:x<mat?1:matWidth/2
      assert.ok(z>width,id+' on the course')
    }
  }
  assert.equal(patches,sport==='trampoline'&&id==='tokyo-2019'?8:0,id)
  assert.equal(figures,plan.desks.reduce((sum,d)=>sum+d.count*4,0),id+' only the jury, no standing figures')
  assert.ok(shadows.material.transparent&&!shadows.material.depthWrite)
  assert.ok(court.material.alphaTest>0&&!court.material.transparent)
  checkBeds(court,shadows,plan,id)
  const tris=(court.geometry.index.count+shadows.geometry.index.count)/3
  assert.ok(tris<26500,id+' court budget '+tris)
  const a=new Vector3(),ab=new Vector3(),ac=new Vector3()
  for(const {geometry} of group.children){
    const {index:{array},attributes:{position}}=geometry
    for(let k=0;k<array.length;k+=3){
      a.fromBufferAttribute(position,array[k])
      ab.fromBufferAttribute(position,array[k+1]).sub(a)
      ac.fromBufferAttribute(position,array[k+2]).sub(a)
      assert.ok(ab.cross(ac).lengthSq()>1e-17,id+' collapsed triangle')
    }
  }
}

test('both sports share one court atlas and two draws, with a distinct print at every meet',async t=>{
  globalThis.document={createElement:()=>createCanvas(1,1)}
  t.after(()=>{delete globalThis.document})
  const [staff,skyline]=await Promise.all(['officials','petersburg'].map(async name=>
    loadImage(await readFile(new URL('./assets/'+name+'.webp',import.meta.url)))))
  assert.deepEqual([skyline.width,skyline.height],[1132,864])
  const designs=new Set()
  for(const raw of championships)for(const sport of ['trampoline','dmt']){
    const group=new Group()
    ribbon(group,eventFloor(raw),sport,staff,skyline)
    assert.equal(group.children.length,2)
    checkFloor(group,sport,raw.id)
    const ctx=group.children[0].material.map.image.getContext('2d')
    assert.deepEqual([...ctx.getImageData(chip[0]*atlasW,(1-chip[1])*atlasH,1,1).data],[255,255,255,255])
    if(sport==='trampoline'){
      const pixel=(x,z)=>ctx.getImageData(web[0]+6+x,web[1]+6+z,1,1).data
      // Centre cross, half-box divider, full-length lines and unprinted
      // nylon beyond the short divider, all measured in weave pitches.
      for(const [x,z] of [[0,12],[12,0],[27,14],[54,42],[87,27]]){
        const [r,g]=pixel(x*3,z*3)
        assert.ok(r>g*2,raw.id+' missing red bed ink')
      }
      const [r,g,,tape]=pixel(81,120)
      assert.ok(Math.abs(r-g)<12&&pixel(82,121)[3]<tape,raw.id+' open mesh')
      const sample=createCanvas(64,32).getContext('2d')
      const panels=raw.id==='st-petersburg-2018'?Object.values(mural):[backdrop]
      for(const area of panels){
        sample.clearRect(0,0,64,32)
        sample.drawImage(ctx.canvas,...area,0,0,64,32)
        const data=sample.getImageData(0,0,64,32).data
        assert.ok(data[4*(16*64+32)+3]>240,raw.id+' centre of print')
        const key=Buffer.from(data).toString('base64')
        assert.ok(!designs.has(key),raw.id)
        designs.add(key)
      }
    }
    for(const {geometry,material} of group.children){
      geometry.dispose()
      material.map?.dispose()
      material.dispose()
    }
  }
})
