import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {batch,paint,satin,vinyl} from '../dmt/materials.js'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'
import {createSupports} from '../../studies/trampoline/supports.js'
import {padCorner,platformPad,platformWedge} from './platforms.js'
import {stands} from './stands.js'

// Batch the rigid fittings into one instanced draw and the printed panels
// into one draw per artwork. Only the active apparatus needs a shadow pass.
function fixtures(root,entry){
  const padded=batch(root)
  const blue=satin(entry.pad,{bumpMap:vinyl(),bumpScale:.0018,roughness:.55})
  const cushion=(x,y,z,w,h,d,angle=0)=>padded.box(x,y,z,w,h,d,blue,padCorner,angle)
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
  function finish(){
    padded.flush()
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
    for(const [map,parts] of panels){
      const mat=new T.MeshBasicMaterial({map,vertexColors:true,alphaTest:.4})
      root.add(new T.Mesh(mergeGeometries(parts),mat))
    }
  }
  return {root,box,plane,cushion,finish}
}

function carpet({plane},entry,centre,beds,grain){
  const map=paint(1536,768,(c,w,h,random)=>{
    c.fillStyle=entry.floor
    c.fillRect(0,0,w,h)
    const edge=c.createLinearGradient(0,0,0,h)
    for(const [offset,shade] of [[0,.78],[.16,.55],[.24,.24],[.4,0],[.75,.06],[1,.5]]){
      edge.addColorStop(offset,'rgba(3,9,28,'+shade+')')
    }
    c.fillStyle=edge;c.fillRect(0,0,w,h)
    for(let x=0;x<w;x+=48){
      c.fillStyle='#06152f13';c.fillRect(x,0,1,h)
      c.fillStyle=random()>.5?'#ffffff04':'#07112503'
      c.fillRect(x,0,48,h)
    }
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
    for(let j=-3;j<=3;j++)if(j)shade(j*8,-11.46,7.43,.97,.48,.96)
    for(const z of beds){
      shade(0,z,8,1.95,1.18,.47)
      for(const s of [-1,1]){
        shade(s*TRAMPOLINE.footX,z,.1,2*TRAMPOLINE.footZ,.19,1.3)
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

function platforms({box,plane,cushion},entry,x,z){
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
      box(mid,.526,z+sign*1.24,.038,1.93,.04,'#84919d',0,s*1.06)
      box(mid,.526,z+sign*1.24,.044,1.93,.04,'#c0c9ce',0,-s*1.06)
      for(const dx of [-.85,.85]){
        box(mid+dx,.505,z+sign*1.244,.045,1,.045,'#b2bdcb')
        box(mid+dx,.032,z+sign*1.244,.14,.061,.104,'#202a37')
      }
    }
    plane(badge,mid,1.16,z+1.336,.608,.114)
  }
}

// Join the two banks of end mats to the long strips beside the apparatus.
// The strip between the live and spare trampoline is shared.
function floorMat({box},entry,x,z,w,d){
  box(x,.09,z,w-.006,.178,d-.006,entry.matEdge??entry.pad)
  box(x,.19,z,w-.011,.032,d-.009,entry.mat)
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

export function championship(entry,sport,{grain=true}={}){
  const root=new T.Group(),f=fixtures(root,entry)
  root.name=entry.venue+' · '+entry.year
  const centre=sport==='dmt'?-4:0
  const z=sport==='trampoline'?-5.1:-6.5
  carpet(f,entry,centre,sport==='trampoline'?[0,z]:[z],grain)
  stands(f,entry,centre)
  judges(f,entry,centre)
  if(sport==='trampoline'){
    root.position.y=-TRAMPOLINE.height
    platforms(f,entry,0,0)
    surround(f,entry,0,0)
  }
  flatBed(f,entry,centre,z)
  platforms(f,entry,centre,z)
  surround(f,entry,centre,z,sport==='trampoline')
  f.finish()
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
      for(const map of mat.userData?.shaderTextures??[])if(map?.isTexture)resources.add(map)
    }
  })
  for(const res of resources)res.dispose()
}
