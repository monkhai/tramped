// Offline art only. The camera and airborne pose stay registered across
// every venue so a swipe can reveal the next room under a stationary athlete.
import * as T from 'three'
import {performanceAthlete,lighting} from '../web/visuals/athlete.js'
import {contactLight} from '../web/visuals/contact-light.js'
import {measure} from '../web/anatomy.js'
import {poses} from '../web/flight.js'
import {createGym,bayWidth} from '../web/gym.js'
import {gym,arenaById} from '../web/arenas/catalog.js'
import {championship,disposeRoom} from '../web/arenas/field.js'
import {createTrampoline} from '../studies/trampoline/model.js'
import {setPadColor} from '../studies/trampoline/pads.js'
import {apparatus} from '../web/dmt/apparatus.js'
import {materials} from '../web/dmt/materials.js'
import {Pass} from '../web/dmt/pass.js'

const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
const scene=new T.Scene()
scene.background=new T.Color(0xf3e8d9)
const light=lighting(scene,renderer,true)
const athlete=performanceAthlete()
const person=new T.Group()
scene.add(person)
const pass=new Pass()

async function preview(id,sport){
  const mini=sport==='dmt'
  const entry=arenaById(id)
  const room=entry===gym?createGym({lane:mini}):championship(entry,sport)
  if(mini&&entry===gym){
    room.position.y=1.15
    const extension=room.clone()
    extension.position.set(-bayWidth,0,0)
    room.add(extension)
  }
  scene.add(room)

  const rig=await athlete
  person.remove(rig.root)
  rig.root.position.set(0,0,0)
  rig.applyPose(mini?poses.tuck:poses.pike)
  rig.root.position.copy(measure(rig,'center').center).negate()
  person.add(rig.root)
  person.rotation.z=mini?1.15:.46
  person.position.set(mini?1.4:0,mini?3.46:2.42,0)
  person.updateMatrixWorld(true)
  light(person.position)

  const equipment=new T.Group()
  if(mini){
    apparatus(equipment,materials(entry),pass.window,entry===gym?null:entry)({phase:'air'})
  }else{
    const trampoline=createTrampoline()
    setPadColor(trampoline.pads,entry.pad)
    trampoline.setDeflection(0)
    contactLight(trampoline,rig)()
    equipment.add(trampoline.root)
  }
  scene.add(equipment)

  function picture(width,height,span,focus){
    const target=new T.Vector3(mini?1.55:0,focus,0)
    const camera=new T.PerspectiveCamera(2*Math.atan(span/24)*180/Math.PI,width/height,.1,110)
    camera.position.set(2.75,2.65,11.68).add(target)
    camera.lookAt(target)
    renderer.setSize(width,height,false)
    renderer.render(scene,camera)
    return renderer.domElement.toDataURL('image/jpeg',.84).split(',')[1]
  }
  const portrait=picture(828,1792,mini?11.5:12.4,mini?2.78:1.92)
  const landscape=picture(1664,832,mini?7.25:6.8,mini?2.74:1.84)
  disposeRoom(equipment)
  disposeRoom(room)
  return {portrait,landscape}
}

window.renderStudy={preview}
