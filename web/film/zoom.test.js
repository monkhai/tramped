import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {track} from './camera.js'
import {lens} from '../visuals/lens.js'
import {mat,runway,matLength} from '../dmt/course.js'
import {courseView,sideMode} from '../dmt/camera.js'
import {training,championship} from './format.js'
import {arenaById,championships} from '../arenas/catalog.js'
import {eventFloor,layout,halfDeck,rowSpacing} from './competition.js'

function square(camera){
  camera.updateMatrixWorld()
  const project=(x,y,z)=>new Vector3(x,y,z).project(camera)
  const direction=camera.getWorldDirection(new Vector3())
  assert.ok(Math.abs(direction.x)<1e-12&&direction.z<0)
  for(const z of [-1.3,1.3]){
    const left=project(-2.6,.1,z),right=project(2.6,.1,z)
    assert.ok(left.x<right.x)
    assert.ok(Math.abs(left.y-right.y)<1e-12,'long rail must be level')
    assert.ok(Math.abs(left.z-right.z)<1e-12,'long rail must be parallel to the image plane')
  }
  return project
}

test('Side and Wide stay square to the trampoline through drift, flight and falls',()=>{
  const view=lens()
  for(const event of [false,true])for(const aspect of [9/16,4/3,16/9,2.2]){
    const camera=new PerspectiveCamera(37,aspect,.1,115)
    for(let step=7;step<=20;step++){
      camera.zoom=step/10
      for(const x of [-2,0,2])for(const y of [.18,1.66,2.25,5.6,7.17]){
        track(camera,{airY:y,x},0,1,event)
        const project=square(camera)
        assert.equal(camera.position.x,0)
        if(step===20)assert.ok(Math.abs(project(x,y,0).x)<1e-10,'centre the athlete at 2×')
        for(const h of [-1.07,1.24]){
          const p=project(x,y+h,.13)
          assert.ok(Math.abs(p.x)<1&&Math.abs(p.y)<1,JSON.stringify({event,aspect,step,x,y,h,p}))
        }
      }
      track(camera,{airY:4,x:1,fall:{x:-1.2,y:.14}},0,1,event)
      square(camera)
      view.wide(camera,event)
      square(camera)
      assert.equal(camera.filmOffset,0)
      assert.equal(camera.zoom,step/10)
    }
  }
})

test('Wide frames every bed, then closes on the active bed without rotating',()=>{
  const view=lens()
  for(const raw of championships){
    const event=eventFloor(raw),{pair,id}=event
    const plan=layout(event,'trampoline')
    for(const aspect of [9/16,4/3,16/9,2.2]){
      const camera=new PerspectiveCamera(37,aspect,.1,115)
      for(let step=7;step<=20;step++){
        camera.zoom=step/10
        view.wide(camera,true,plan)
        const project=square(camera)
        assert.ok(camera.position.z<plan.near,id+' behind the wide camera')
        assert.ok(camera.position.y+1.15<14.45,id+' below the lowest roof')
        assert.equal(camera.zoom,step/10)
        for(const x of [-2,2])for(const y of [0,8.5]){
          const p=project(x,y,.18)
          assert.ok(Math.abs(p.x)<1&&Math.abs(p.y)<1,id+' athlete '+aspect+' '+step)
        }
        if(step>=19||aspect<.78)assert.equal(Math.abs(camera.position.x),0)
        if(aspect<1.33||step>10)continue
        if(!plan.foreground)assert.equal(camera.position.x,pair/2)
        function lane(x,z,w){
          const p=project(x,-.85,z+w)
          assert.ok(Math.abs(p.x)<1&&Math.abs(p.y)<1,id+' lane '+x+' '+z+' '+aspect+' '+step)
        }
        if(plan.track){
          for(const u of [-36,8])lane(plan.trackEnd+plan.finish*u,plan.strip,1.5)
        }
        if(event.course){
          const [x,z]=event.course,dir=event.leftLanding?-1:1
          for(const u of [-runway-mat,matLength+2])lane(x+dir*u,z,plan.apronHalf)
        }
        const edge=project(plan.centre,-1.15,plan.foreground)
        assert.ok(edge.y>-1&&edge.y<1,id+' nearest lane in frame')
        for(const x of plan.columns)for(const end of [-halfDeck,halfDeck]){
          for(const z of [3.55,-rowSpacing-3.55]){
            const p=project(x+end,-1.15,z)
            assert.ok(Math.abs(p.x)<1&&Math.abs(p.y)<1,id+' extents '+aspect+' '+step)
          }
        }
      }
    }
  }
})

test('Tokyo Wide puts both pairs and both landings in the bands seen from the press balcony',()=>{
  const plan=layout(eventFloor(arenaById('tokyo-2019')),'trampoline')
  const camera=new PerspectiveCamera(37,16/9,.1,115)
  lens().wide(camera,true,plan)
  const project=square(camera)
  // Tokyo_325_5668 was shot slightly off-centre. Compare the gap
  // across each row and the vertical spacing, allowing for the crop
  // and the player's perfectly square view. Units are frame fractions.
  const row=z=>plan.columns.map(x=>project(x,0,z))
  const near=row(0),far=row(-rowSpacing)
  const close=(value,target)=>assert.ok(Math.abs(value-target)<.036,value+' vs '+target)
  close((near[1].x-near[0].x)/2,.44)
  close((far[1].x-far[0].x)/2,.37)
  close((1-near[0].y)/2,.725)
  close((1-far[0].y)/2,.66)
  const track=project(plan.trackEnd+2,-.85,plan.strip)
  const landing=project(-6,-.85,plan.secondary)
  close((1-track.y)/2,.607)
  close((1-landing.y)/2,.584)
  assert.ok(track.x>near[1].x&&landing.x<far[0].x)
})

test('the near panel sits below the sightline to a fully depressed bed in Tokyo',()=>{
  const plan=layout(eventFloor(arenaById('tokyo-2019')),'trampoline')
  const desk=plan.desks.find(d=>d.back)
  const camera=new PerspectiveCamera(37,16/9,.1,115)
  track(camera,{airY:.16,x:0},0,1,true)
  const {y,z}=camera.position
  // Allow half a metre of foot travel towards the viewer, then
  // reserve the entire seated portrait, including its top margin.
  const clears=(distance,limit)=>{
    const ray=.15+(y+1.15-.15)*(distance-.5)/(z-.5)
    assert.ok(ray>desk.height+limit+.1)
  }
  clears(desk.z-.37,1.03)
  clears(desk.z+.59,1.38)
  clears(desk.z+1.38,1.05)
})

test('Side stays parallel to the Double Mini runway at every zoom level',()=>{
  for(const room of [training,championship])for(const worlds of [false,true]){
    const camera=new PerspectiveCamera(32,16/9,.1,115)
    for(let step=7;step<=20;step++){
      camera.zoom=step/10
      for(const [x,y] of [[-19.65,1],[-9,1],[.3,1.4],[2,2.7],[5,5.6],[6,1.3]]){
        courseView(camera,{worlds,phase:x===-19.65?'ready':'run'},sideMode,x,y,room===championship,room)
        const project=square(camera)
        for(const h of [-1,1]){
          const p=project(x,y+h,0)
          assert.ok(Math.abs(p.x)<1&&Math.abs(p.y)<1,JSON.stringify({worlds,step,x,y,h,p}))
        }
      }
    }
  }
})
