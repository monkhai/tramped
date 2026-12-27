import assert from 'node:assert/strict'
import test from 'node:test'
import {Box3,Group,Raycaster,Vector3} from 'three'
import {createTrampoline,TRAMPOLINE} from '../../studies/trampoline/model.js'
import {setPadColor} from '../../studies/trampoline/pads.js'
import {releaseGraphics} from '../arenas/field.js'
import {padCorner,platformPad,platformTop,platformWedge} from '../arenas/platforms.js'
import {decks} from './decks.js'
import {dressPads} from './padding.js'

function equipment(t){
  const room=new Group()
  decks(room,{pad:'#1758b0',mat:'#f0ede4',matEdge:'#b5253e'})
  t.after(()=>releaseGraphics(room))
  return room
}

test('The raised covers keep the two platform contacts and the shadow export batches',t=>{
  const room=equipment(t)
  const [foam,metal,contact]=room.children
  assert.equal(room.children.length,3)
  assert.equal(foam.name,'End cushions, removable wedges and twenty landing mats')
  assert.equal(metal.name,'Folding end platforms')
  assert.equal(metal.count,2)
  assert.equal(contact.name,'Contact under the floor blocks and platform feet')
  assert.ok(contact.material.transparent)
  // The old fan lids were part of a 24,384 triangle batch. Include
  // both deck crowns and both wedges in a single additional budget.
  const added=foam.geometry.index.count/3-24384
  assert.ok(added>0&&added<=1280)
  const ray=new Raycaster(),down=new Vector3(0,-1,0)
  for(const s of [-1,1])for(const x of [2.42,2.53,2.66,2.83,2.922,3.07,3.535,4.27,4.43]){
    ray.set(new Vector3(s*x,2,0),down)
    const y=ray.intersectObject(foam)[0].point.y
    assert.ok(Math.abs(y-platformTop(s*x)-TRAMPOLINE.height)<1e-6)
  }
})

test('Pressed seams close against the rolled cases without gaps or inverted lid triangles',t=>{
  const {geometry:g}=equipment(t).children[0]
  const {position:p,deckFinish:finish,deckCut:cut}=g.attributes
  const point=i=>new Vector3().fromBufferAttribute(p,i)
  for(const s of [-1,1])for(const pad of [platformPad,platformWedge]){
    const up=new Vector3(-s*Math.sin(pad.angle),Math.cos(pad.angle),0)
    const center=new Vector3(s*pad.x,pad.y,0)
    const rim=new Map(),edges=new Map(),skin=new Map()
    let depth=0,area=0
    for(let i=0;i<p.count;i++){
      if(s*p.getX(i)<=0||Math.abs(finish.getW(i)-(pad.angle?.25:0))>.005)continue
      const v=point(i),key=v.toArray().join(',')
      if(cut.getW(i)<.5){rim.set(key,i);continue}
      // Only the weave changes direction at this UV split. The two
      // sets of surface attributes must meet without a hard stripe.
      if(rim.has(key))for(const attr of [g.attributes.normal,g.attributes.color,finish]){
        const j=rim.get(key)
        for(let k=0;k<attr.itemSize;k++)assert.ok(attr.getComponent(i,k)===attr.getComponent(j,k))
      }
      skin.set(i,key)
      const dip=pad.thickness/2-v.sub(center).dot(up)
      assert.ok(dip>=-1e-6&&dip<.004)
      depth=Math.max(depth,dip)
    }
    assert.ok(depth>.002)
    for(let i=0;i<g.index.count;i+=3){
      const ids=[g.index.getX(i),g.index.getX(i+1),g.index.getX(i+2)]
      if(!skin.has(ids[0]))continue
      const [a,b,c]=ids.map(point)
      const face=b.sub(a).cross(c.sub(a)).dot(up)/2
      assert.ok(face>0)
      area+=face
      // Weld the UV split at the first corner before counting edges.
      for(let j=0;j<3;j++){
        const x=skin.get(ids[j]),y=skin.get(ids[(j+1)%3])
        if(!edges.delete(y+' '+x))edges.set(x+' '+y,[x,y])
      }
    }
    const full=(pad.length-2*padCorner)*(pad.width-2*padCorner)
    assert.ok(Math.abs(area-full)<.0003)
    assert.ok(edges.size>0)
    for(const [x,y] of edges.values())assert.ok(rim.has(x)&&rim.has(y))
  }
})

test('The frame roll keeps the footprint, single mesh and colour-independent sleeve prints',t=>{
  const model=createTrampoline(),mesh=model.pads
  t.after(()=>model.dispose())
  dressPads(model)
  assert.equal(model.pads,mesh)
  assert.equal(mesh.children.length,0)
  assert.equal(mesh.geometry.index.count/3,25568)
  const bounds=new Box3().setFromObject(mesh,true)
  const size=bounds.getSize(new Vector3())
  assert.ok(Math.abs(size.x-TRAMPOLINE.length)<1e-6)
  assert.ok(Math.abs(size.z-TRAMPOLINE.width)<1e-6)
  assert.ok(Math.abs(bounds.max.y-TRAMPOLINE.padTop)<.001)
  const {color,sew}=mesh.geometry.attributes
  const before=color.array.slice()
  setPadColor(mesh,'#1557b4')
  let printed=0
  for(let i=0;i<sew.count;i++)if(sew.getY(i)===0){
    printed++
    assert.deepEqual(color.array.subarray(3*i,3*i+3),before.subarray(3*i,3*i+3))
  }
  assert.ok(printed>0&&printed<sew.count)
  assert.notDeepEqual(color.array,before)
})
