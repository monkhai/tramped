import * as T from 'three'
import {createBed} from './bed.js'
import {createPads} from './pads.js'
import {createSuspension} from './springs.js'
import {createSupports} from './supports.js'
import {TRAMPOLINE} from './dimensions.js'

export {TRAMPOLINE}

// Local coordinates are metres. The origin is at the centre of the flat
// bed. Positive input depth presses down toward the floor at Y = -1.15.
export function createTrampoline({detail='game'}={}){
  return assembleTrampoline(detail,{createBed,createPads,createSupports})
}

export function assembleTrampoline(detail,{createBed,createPads,createSupports}){
  const root=new T.Group()
  root.name='Tramped · competition trampoline'
  const {bed,deform,setSurface:updateSurface,heightAt}=createBed(TRAMPOLINE)
  const pads=createPads()
  const {suspension,stretch}=createSuspension(detail)
  const supports=createSupports()
  root.add(supports,suspension,pads,bed)
  function setDeflection(depthMeters,xMeters=0,zMeters=0){
    if(deform(depthMeters,xMeters,zMeters))stretch(heightAt)
  }
  function setSurface(surface){
    if(updateSurface(surface))stretch(heightAt)
  }
  function dispose(){
    const owned=new Set()
    root.traverse(m=>{
      if(!m.isMesh)return
      if(m.isInstancedMesh)owned.add(m)
      owned.add(m.geometry)
      for(const mat of [m.material].flat()){
        owned.add(mat)
        for(const value of Object.values(mat))if(value?.isTexture)owned.add(value)
      }
    })
    for(const object of owned)object.dispose()
  }
  return {root,bed,pads,supports,suspension,setDeflection,setSurface,heightAt,dispose}
}
