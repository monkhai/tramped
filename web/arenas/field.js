import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {batch,galvanized,paint,satin,vinyl} from '../dmt/materials.js'
import {mat,matLength,matWidth,runway} from '../dmt/course.js'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'
import {createSupports} from '../../studies/trampoline/supports.js'
import {padCorner,platformPad,platformWedge} from './platforms.js'
import {stands} from './stands.js'

// Batch the rigid fittings into one instanced draw and the printed panels
// into one draw per artwork. Only the active apparatus needs a shadow pass.
function fixtures(root,entry,look,x0=0,z0=0){
  const padded=batch(root)
  let blue,foam,steel
  function tube(a,b,r){
    steel??=galvanized()
    padded.rod(new T.Vector3(...a),new T.Vector3(...b),r,steel)
  }
  function cushion(x,y,z,w,h,d,angle=0){
    blue??=look?.upholstery(entry.pad,x0,z0,false)??satin(entry.pad,{bumpMap:vinyl(),bumpScale:.0018,roughness:.55})
    return padded.box(x,y,z,w,h,d,blue,padCorner,angle)
  }
  function cover(x,y,z,w,h,d,color){
    if(!look)return box(x,y,z,w,h,d,color)
    foam??=look.upholstery(color,x0,z0,true)
    return padded.box(x,y,z,w,h,d,foam,.012)
  }
  const boxes=[],panels=new Map()
  const transform=new T.Object3D(),tint=new T.Color()
  function box(x,y,z,w,h,d,color,yaw=0,roll=0){
    transform.position.set(x,y,z)
    transform.rotation.set(0,yaw,roll,'YXZ')
    transform.scale.set(w,h,d)
    transform.updateMatrix()
    boxes.push([transform.matrix.clone(),tint.set(color).clone()])
  }
  function plane(map,x,y,z,w,h,yaw=0,light=1,pitch=0){
    const g=new T.PlaneGeometry(w,h).rotateX(pitch).rotateY(yaw).translate(x,y,z)
    g.setAttribute('color',new T.Float32BufferAttribute(new Float32Array(12).fill(light),3))
    if(!panels.has(map))panels.set(map,[])
    panels.get(map).push(g)
  }
  function hardware(){
    const cube=new T.BoxGeometry(),{normal,position}=cube.attributes
    const colors=[]
    for(let i=0;i<normal.count;i++){
      const shade=.8+.22*normal.getY(i)-.13*Math.abs(normal.getX(i))+.34*position.getY(i)
      colors.push(shade,shade,shade)
    }
    cube.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    const mesh=new T.InstancedMesh(cube,new T.MeshBasicMaterial({vertexColors:true}),boxes.length)
    mesh.name='Rigging, railings and deck hardware'
    boxes.forEach(([matrix,color],i)=>{mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,color)})
    root.add(mesh)
  }
  function finish(){
    padded.flush()
    if(boxes.length)hardware()
    for(const [map,parts] of panels){
      const mat=new T.MeshBasicMaterial({map,vertexColors:true,...(map.userData.blend?
        {transparent:true,depthWrite:false,blending:map.userData.blend}:{alphaTest:.4})})
      root.add(new T.Mesh(mergeGeometries(parts),mat))
    }
  }
  return {root,box,plane,cushion,cover,finish,tube:look?tube:null}
}

function carpet({plane},entry,centre,beds,grain,look){
  const map=paint(1536,768,(c,w,h,random)=>{
    c.fillStyle=entry.floor
    c.fillRect(0,0,w,h)
    const edge=c.createLinearGradient(0,0,0,h)
    for(const [offset,shade] of [[0,.78],[.16,.55],[.24,.24],[.4,0],[.75,.06],[1,.5]]){
      edge.addColorStop(offset,'rgba(3,9,28,'+shade+')')
    }
    c.fillStyle=edge;c.fillRect(0,0,w,h)
    for(let x=0;x<w;x+=48){
      c.fillStyle=look?'#06152f0b':'#06152f13';c.fillRect(x,0,1,h)
      c.fillStyle=random()>.5?'#ffffff04':'#07112503'
      c.fillRect(x,0,48,h)
    }
    look?.spill(c,w,h,entry)
    // Bake the broad lamp falloff and narrow foot shadows in field metres.
    c.save()
    c.translate(w/2,h/2);c.scale(w/96,h/48)
    function shade(x,z,width,depth,blur,alpha){
      c.fillStyle='rgba(3,9,29,'+alpha/10+')'
      for(let i=0;i<10;i++){
        const b=i*blur/10
        c.fillRect(x-width/2-b,z-depth/2-b,width+2*b,depth+2*b)
      }
    }
    shade(0,-13.85,80,1.25,2,.66)
    if(look){
      shade(0,-11.84,11.5,2.21,.78,1.5)
      // Sideboards and carpeted podium interrupt the apron light.
      for(const s of [-1,1])shade(s*10.55,-13.54,9.16,.36,1.08,1.29)
      if(beds.length===1){
        const length=matLength+2
        const x=mat+length/2-centre
        shade(x,0,length,matWidth,.38,.79)
        shade(-runway/2-centre,0,runway,1,.096,.84)
      }
    }
    else for(let j=-3;j<=3;j++)if(j)shade(j*8,-11.46,7.43,.97,.48,.96)
    for(const z of beds){
      shade(0,z,8,1.95,1.18,.47)
      for(const s of [-1,1]){
        shade(s*TRAMPOLINE.footX,z,.1,2*TRAMPOLINE.footZ,.19,1.3)
        if(look){
          shade(s*TRAMPOLINE.footX,z,.35,2*TRAMPOLINE.footZ,.55,.66)
          for(const dx of [-.85,.85])for(const side of [-1,1]){
            shade(s*platformPad.x+dx,z+1.244*side,.18,.13,.15,2.3)
          }
        }
        for(const d of [-1,1])shade(s*3.53,z+d*1.24,1.77,.05,.28,.62)
        shade(0,z+s*2.55,11.64,2,.22,.52)
        shade(s*5.16,z,1.36,3.05,.20,.52)
      }
    }
    c.restore()
    // Individual fibres disappear when the phone packer halves the map.
    if(!grain)return
    const image=c.getImageData(0,0,w,h),a=image.data
    for(let i=0;i<a.length;i+=4){
      const n=(random()-.5)*9
      a[i]+=n;a[i+1]+=n;a[i+2]+=n
    }
    c.putImageData(image,0,0)
  })
  plane(map,centre,0,0,96,48,0,1,-Math.PI/2)
}

function judges({box},entry,centre){
  for(let j=-3;j<=3;j++){
    if(!j)continue
    const x=centre+j*8
    box(x,.39,-11.48,7.56,.78,.88,entry.colors[0])
    box(x,.798,-11.48,7.64,.052,.95,'#353f50')
    box(x,.11,-11.03,7.56,.047,.017,entry.colors[1])
    for(let i=-3;i<=3;i++){
      const pos=x+1.06*i
      box(pos,.83,-11.41,.27,.027,.17,'#171b27')
      box(pos,.95,-11.41,.04,.24,.036,'#171b27')
      box(pos,1.07,-11.41,.44,.26,.038,'#292e39')
      box(pos,1.07,-11.38,.069,.02,.005,'#a2adba')
      box(pos-.29,.937,-11.42,.062,.22,.06,'#88aabc')
      box(pos-.29,1.052,-11.42,.039,.028,.042,'#253f72')
      box(pos,.757,-12.19,.47,.55,.08,'#141a29')
    }
  }
}

// Lightweight neighbouring bed. The live one still uses the spring model.
function flatBed({root,box,plane,cushion},entry,x,z){
  const map=paint(1024,512,(c,w,h)=>{
    c.fillStyle='#dadde5';c.fillRect(0,0,w,h)
    c.fillStyle='#b33945'
    for(const y of [127,381])c.fillRect(0,y,w,4)
    for(const u of [254,766])c.fillRect(u,0,4,h)
    for(const u of [383,637])c.fillRect(u,127,4,258)
    c.fillRect(428,253,168,6);c.fillRect(509,172,6,168)
  })
  plane(map,x,1.15,z,4.26,2.13,0,1,-Math.PI/2)
  box(x,1.125,z,5.14,.044,2.94,'#a8b5bf')
  for(const s of [-1,1]){
    cushion(x,1.162,z+s*1.295,5.2,.098,.445)
    cushion(x+s*2.37,1.162,z,.44,.098,2.16)
  }
  // A throw-in mat rests on the back rail of the spare trampoline.
  cushion(x,1.276,z-1.32,2.01,.133,1.05)
  for(const dx of [-.67,.67])box(x+dx,1.271,z-.787,.198,.047,.018,'#133670')
  const supports=createSupports()
  supports.position.set(x,1.15,z)
  root.add(supports)
}

function platforms({box,plane,cushion,tube},entry,x,z){
  const blue=entry.pad,edge=new T.Color(blue).multiplyScalar(.56)
  const piping=new T.Color(blue).multiplyScalar(1.65)
  // Wedge above the end rail, padded top and a tubular safety platform.
  const badge=paint(512,96,(c,w,h)=>{
    c.fillStyle=blue;c.fillRect(0,0,w,h)
    c.fillStyle='#f1f5ff';c.font='italic 900 77px Arial';c.textAlign='center'
    c.fillText('TRAMPED',w/2,76)
  })
  for(const s of [-1,1]){
    const mid=x+s*platformPad.x
    box(mid,1.02,z,platformPad.length,.06,2.62,'#6b7782')
    for(const pad of [platformPad,platformWedge]){
      cushion(x+s*pad.x,pad.y,z,pad.length,pad.thickness,pad.width,s*pad.angle)
    }
    box(mid,1.241,z+1.326,1.862,.015,.012,piping)
    box(mid,1.083,z+1.326,1.862,.018,.012,edge)
    for(const sign of [-1,1]){
      box(mid,1,z+sign*1.27,1.84,.047,.045,'#aab5c1')
      const u=z+sign*1.24
      if(tube){
        // The cross braces pass on opposite sides of a central pin.
        tube([mid-.85,.08,u],[mid+.85,.974,u],.019)
        tube([mid+.85,.08,u-.043],[mid-.85,.974,u-.043],.019)
        tube([mid,.527,u-.074],[mid,.527,u+.034],.032)
        tube([mid-.92,1.025,u+.047],[mid+.92,1.025,u+.047],.022)
      }else{
        box(mid,.526,u,.038,1.93,.04,'#84919d',0,s*1.06)
        box(mid,.526,u,.044,1.93,.04,'#c0c9ce',0,-s*1.06)
      }
      for(const dx of [-.85,.85]){
        if(tube){
          const v=mid+dx
          tube([v,.06,u],[v,1,u],.023)
          tube([v,.073,u],[v,.122,u],.029)
          tube([v,.875,u],[v,.952,u],.027)
          tube([v,.974,u-.065],[v,.974,u+.04],.019)
        }else box(mid+dx,.505,z+sign*1.244,.045,1,.045,'#b2bdcb')
        box(mid+dx,.032,z+sign*1.244,.14,.061,.104,'#202a37')
      }
    }
    plane(badge,mid,1.16,z+1.336,.608,.114)
  }
}

// Join the two banks of end mats to the long strips beside the apparatus.
// The strip between the live and spare trampoline is shared.
function floorMat({box,cover},entry,x,z,w,d){
  box(x,.09,z,w-.006,.178,d-.006,entry.matEdge??entry.pad)
  cover(x,.19,z,w-.011,.032,d-.009,entry.mat)
  box(x,.172,z+d/2,w-.015,.01,.007,'#153079')
  for(const s of [-1,1])box(x+.36*s,.097,z+d/2,.155,.048,.009,'#153579')
}
function surround(f,entry,x,z,shared=false){
  for(const s of [-1,1]){
    for(const offset of [-.775,.775])floorMat(f,entry,x+s*5.16,z+offset,1.36,1.55)
    if(s===1&&shared)continue
    for(let i=0;i<8;i++)floorMat(f,entry,x+1.46*(i-3.5),z+s*2.55,1.46,2)
  }
}

export function championship(entry,sport,{grain=true,look}={}){
  const root=new T.Group(),far=look?new T.Group():root
  root.name=entry.venue+' · '+entry.year
  const centre=sport==='dmt'?-4:0
  const z=sport==='trampoline'?-5.1:-6.5
  const f=fixtures(far,entry,look,centre,z),near=look?fixtures(root,entry,look):f
  carpet(f,entry,centre,sport==='trampoline'?[0,z]:[z],grain,look)
  stands(f,entry,centre,look)
  if(look)look.officials(f,near,entry,sport,centre)
  else judges(f,entry,centre)
  if(sport==='trampoline'){
    root.position.y=-TRAMPOLINE.height
    platforms(near,entry,0,0)
    surround(near,entry,0,0)
  }
  flatBed(f,entry,centre,z)
  platforms(f,entry,centre,z)
  surround(f,entry,centre,z,sport==='trampoline')
  f.finish()
  if(look){
    look.background(far)
    root.add(far)
    near.finish()
  }
  return root
}

export function disposeRoom(room){
  room.removeFromParent()
  releaseGraphics(room)
}

// Three keeps the CPU geometry and source images on dispose. They can
// be uploaded again if the same scene survives a WebGL context loss.
export function releaseGraphics(root){
  const resources=new Set()
  root.traverse(obj=>{
    if(obj.isLight&&obj.shadow)resources.add(obj.shadow)
    if(!obj.isMesh)return
    if(obj.isInstancedMesh)resources.add(obj)
    resources.add(obj.geometry)
    for(const mat of [obj.material].flat()){
      resources.add(mat)
      for(const prop of Object.values(mat))if(prop?.isTexture)resources.add(prop)
    }
  })
  for(const res of resources)res.dispose()
}
