import test from 'node:test'
import assert from 'node:assert/strict'
import {NoColorSpace,RepeatWrapping,ShaderLib} from 'three'
import {register,develop} from '../../scripts/athlete/complexion.mjs'
import {complexionMap} from './complexion.js'
import {tailor} from '../cast/material.js'

test('each joint chart follows its four cameras and is continuous at the wrap',()=>{
  const width=400,height=75,data=new Uint8Array(width*height*4)
  const plate={size:[180,96],height:.60,joint:.26,marks:[],directions:[1,-1,1,-1]}
  for(let i=0;i<4;i++){
    const hinge=30+i*3
    plate.marks.push([9,hinge,66])
    for(let y=0;y<height;y++)for(let x=9;x<=90;x++){
      const colour=[156+i*20+(y===hinge?15:0),102+.36*x,77,255]
      data.set(colour,4*(y*width+i*100+x))
    }
  }
  const [r,g]=register({width,height,data},plate)
  for(let i=0;i<4;i++){
    const x=i*45,p=180*20+x
    assert.ok(r[p]>r[180*20+(i-1)*45]||!i)
    assert.ok((g[p+4]-g[p-4])*plate.directions[i]>0)
    let peak=0
    for(let y=1;y<96;y++)if(r[180*y+x]>r[180*peak+x])peak=y
    assert.ok(Math.abs((peak+.5)/96-plate.joint/plate.height)<.011)
  }
  for(let y=0;y<96;y++)assert.ok(Math.abs(r[180*y]-r[180*y+179])<.001)
})

test('constant exposure cancels and joint pigment separates from the surface response',()=>{
  const w=192,h=128,layout={size:[w,h],height:.64}
  const guide=[-.57,-1.47,-2.1].map(level=>new Float32Array(w*h).fill(level))
  const flat=develop(guide,layout)
  assert.equal(flat.height,2*h)
  assert.ok(flat.data.every((x,i)=>x===(i%4===3?255:128)))
  for(let x=0;x<w;x++)for(let y=50;y<70;y++)guide[0][x+w*y]+=.133
  const a=develop(guide,layout).data
  const b=develop(guide.map(c=>c.map(t=>t-.5)),layout).data
  assert.ok(a.every((v,i)=>Math.abs(v-b[i])<=1))
  const point=4*(w*60+96),finish=point+4*w*h
  assert.ok(a[point]-a[point+1]>12)
  assert.ok(a[finish]-a[finish+2]>5)
})

test('a tinted knee keeps warm contrast without turning the studio shadow into pigment',()=>{
  const w=128,h=192,layout={size:[w,h],height:.72}
  const guide=[-.57,-1.47,-2.1].map(level=>new Float32Array(w*h).fill(level))
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,angle=2*Math.PI*x/w
    const shadow=.65*Math.cos(angle)+.23*Math.cos(4*angle)
    for(const c of guide)c[i]+=shadow
    if(y>=78&&y<=116){
      guide[0][i]+=.11
      guide[1][i]-=.16
    }
  }
  const {data}=develop(guide,layout)
  const read=(x,y)=>Array.from(data.subarray(4*(y*w+x),4*(y*w+x)+3))
  const [r,g,b]=read(32,95)
  assert.ok(r-g>=17&&r-g<=28,'the knee retains its flush')
  assert.ok(b-g<14,'cool light stays separate from the joint colour')
  const [a]=read(0,95),[z]=read(64,95)
  assert.ok(Math.abs(a-z)<15,'exclude broad highlights and shadows')
  const ring=Array.from({length:w},(_,x)=>read(x,95)[0])
  assert.ok(Math.max(...ring)-Math.min(...ring)<19,'exclude the four repeated lights')
  const [high,,low]=read(32,95+h)
  assert.ok(Math.abs(high-low)<49,'the knee keeps its reflection')
})

test('both arms use their own study and the women’s leg has an independent chart',()=>{
  const texture=complexionMap({width:512,height:1920})
  assert.equal(texture.colorSpace,NoColorSpace)
  assert.equal(texture.wrapS,RepeatWrapping)
  assert.equal(texture.flipY,false)
  for(const female of [false,true]){
    const shader={...ShaderLib.standard,uniforms:{}}
    const palette={uniform:{},capWeights:{}}
    const geometry={userData:{shoulders:{}}}
    const {material}=tailor({female},palette,geometry)
    material.onBeforeCompile(shader)
    assert.equal(shader.uniforms.castSculpt.value,geometry.userData.shoulders)
    const src=shader.fragmentShader
    assert.equal(src.match(/uniform sampler2D panelMap,complexion;/g)?.length,1)
    const pigment=src.indexOf('complexionAt(pigment,')
    assert.ok(pigment>src.indexOf('#include <roughnessmap_fragment>'))
    assert.ok(pigment<src.indexOf('#include <lights_physical_fragment>'))
    assert.equal(src.startsWith('#define FEMALE_CAST'),female)
    assert.match(src,/textureGrad\(plate,uv,/)
    assert.match(src,/textureGrad\(complexion,handUV,/)
    assert.match(src,/skinSample\(complexion,uv,/)
    assert.match(src,/#ifdef FEMALE_CAST\s+uniform sampler2D legDetail;/)
    assert.match(src,/if\(useLeg\)\{\s+delta=skinSample\(legDetail,uv,/)
    material.dispose()
  }
})
