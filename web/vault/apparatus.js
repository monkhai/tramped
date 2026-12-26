import * as T from 'three'
import {batch,V,satin,geometry,vinyl,paint,decal,labelTexture} from '../dmt/materials.js'
import {trackHeight} from '../dmt/course.js'
import {cover,fabric} from '../tumbling/track.js'
import {jumpStripe} from './entry.js'
import {deck,boardWidth,boardLength,tableLength,tableWidth,matLength,matWidth,handMat} from './course.js'

// Side profiles are extruded across the lane. Bevel the nose and both
// ends of the suede separately from the lower, padded shell.
function pad(root,path,width,bevel,material){
  const depth=width-2*bevel
  const g=new T.ExtrudeGeometry(path,{depth,bevelSize:bevel,bevelThickness:bevel,
    bevelSegments:5,curveSegments:24})
  return geometry(root,g.translate(0,0,-depth/2),material)
}
export function vaultTable(root,height,blue=0x23499f){
  const bumpMap=vinyl()
  const vinylPad=color=>satin(color,{bumpMap,bumpScale:.0017,roughness:.58})
  const navy=vinylPad(0x152750),stand=vinylPad(blue),coral=vinylPad(0xd94230)
  const suede=satin(0xe8c299,{bumpMap,bumpScale:.0028,roughness:.92})
  const silver=satin(0x99aabd,{metalness:.28,roughness:.36})
  const {box,rod,tube,flush}=batch(root)
  const top=new T.Group()
  root.add(top)
  top.position.y=height
  const body=new T.Shape()
  body.moveTo(.055,-.36)
  body.bezierCurveTo(.046,-.27,.114,-.18,.24,-.147)
  body.bezierCurveTo(.43,-.08,.77,-.09,1.145,-.092)
  body.lineTo(1.145,-.154)
  body.bezierCurveTo(.8,-.176,.57,-.178,.35,-.272)
  body.bezierCurveTo(.18,-.345,.17,-.446,.10,-.436)
  body.quadraticCurveTo(.052,-.43,.055,-.36)
  pad(top,body,tableWidth-.006,.049,coral)
  const skin=new T.Shape()
  skin.moveTo(.095,-.216)
  skin.bezierCurveTo(.2,-.082,.368,-.029,.59,-.028)
  skin.bezierCurveTo(.775,-.026,.964,-.031,1.153,-.039)
  skin.quadraticCurveTo(1.176,-.041,1.17,-.079)
  skin.lineTo(.658,-.078)
  skin.bezierCurveTo(.304,-.078,.182,-.15,.095,-.216)
  pad(top,skin,tableWidth,.027,suede)
  for(const s of [-1,1]){
    const z=s*(tableWidth/2-.002)
    tube([new V(.134,height-.211,z),new V(.30,height-.138,z),new V(.61,height-.105,z),
      new V(.916,height-.104,z),new V(1.15,height-.104,z)],.004,navy,36)
  }
  box(.664,height-.254,0,.715,.125,.59,navy,.059)
  box(.664,height-.32,0,.505,.074,.46,silver,.028)
  rod(new V(.664,.14,0),new V(.664,height-.34,0),.166,silver,32)
  for(const h of [.66,height-.42])box(.664,h,0,.452,.08,.446,navy,.038)
  box(.665,.363,0,.531,.65,.544,stand,.066)
  box(.655,.10,0,1.06,.175,1.05,navy,.044)
  box(.655,.153,0,1.07,.129,1.06,stand,.047)
  for(const sign of [-1,1]){
    box(.665,.57,.273*sign,.46,.018,.008,navy,.004)
    box(.665,.553,.273*sign,.46,.009,.009,coral,.004)
    box(.665,.26,.273*sign,.46,.014,.008,navy,.004)
  }
  flush()
  decal(root,labelTexture(),.407,.089,.665,.415,.274,0)
  const scale=paint(160,80,(c,w,h)=>{
    c.fillStyle='#142744'
    c.fillRect(0,0,w,h)
    c.fillStyle='#fff8e8'
    c.font='bold 64px Arial'
    c.textAlign='center'
    c.fillText(Math.round(height*100),w/2,62)
  })
  decal(root,scale,.132,.066,.665,height-.42,.225,0)
}

function springboard(root,blue,shadow){
  const board=new T.Group(),roof=new T.Group(),collar=new T.Group(),coils=new T.Group()
  root.add(board)
  board.add(roof,collar,coils)
  const wood=satin(0xc88e53),rubber=satin(0x202638)
  const steel=satin(0xcdcbd0,{roughness:.32,metalness:.39})
  const padding=satin(blue,{bumpMap:vinyl(),bumpScale:.002,roughness:.64})
  const {box,flush}=batch(board)
  box(-.30,.023,0,boardLength,.035,boardWidth,wood,.011)
  for(const x of [-.81,.21])box(x,.006,0,.12,.012,.58,rubber,.006)
  flush()
  const face=new T.Shape()
  face.moveTo(-.884,.053)
  face.bezierCurveTo(-.63,.13,-.43,.197,-.19,.197)
  face.lineTo(.29,.197)
  face.lineTo(.29,.18)
  face.lineTo(-.19,.18)
  face.bezierCurveTo(-.43,.18,-.63,.112,-.884,.042)
  padProfile(face,wood,-.005-trackHeight)
  padProfile(face,satin(0xd6413d,{bumpMap:vinyl(),bumpScale:.0023}),.020-trackHeight)
  function padProfile(path,material,offset){
    const mesh=geometry(roof,new T.ExtrudeGeometry(path,{depth:boardWidth-.016,
      bevelSize:.008,bevelThickness:.008,bevelSegments:3,curveSegments:30}),material)
    mesh.position.set(0,offset,-boardWidth/2+.008)
  }
  const springs=batch(coils)
  for(const x of [-.43,-.13,.16])for(const z of [-.185,.185]){
    const h=x<-.4?.087:.105
    const turns=Array.from({length:64},(_,i)=>{
      const u=i/63,a=u*Math.PI*10
      return new V(x+.06*Math.sin(a),u*h,z+.06*Math.cos(a))
    })
    springs.tube(turns,.009,steel,72,7)
    springs.box(x,.006,z,.142,.012,.143,rubber,.006)
  }
  springs.flush()
  coils.position.y=.04
  const guards=batch(collar)
  for(const s of [-1,1])guards.box(-.30,.091,s*.423,1.202,.18,.221,padding,.024)
  guards.box(.419,.091,0,.234,.18,1.066,padding,.021)
  guards.box(-1.43,(handMat-trackHeight)/2,0,1.05,handMat-trackHeight,1,padding,.01)
  guards.flush()
  decal(board,shadow,1.9,1.35,-.29,.001,0,-Math.PI/2,.50)
  board.position.y=trackHeight
  return g=>{
    board.position.x=g.plan.board
    collar.visible=!!g.entry.round
    // The spring pack shortens with the deck while the base stays put.
    const deflection=g.depth
    roof.scale.y=1-deflection/(deck-trackHeight)
    coils.scale.y=1-deflection/.136
  }
}

export function apparatus(root,height,entry,shadow){
  const blue=entry?.pad??0x244caa
  vaultTable(root,height,blue)
  const updateBoard=springboard(root,blue,shadow)
  const bumpMap=vinyl(),pads=satin(blue,{bumpMap,bumpScale:.0025})
  const navy=satin(entry?.matEdge??0x112d70),trim=satin(0x79a6d1)
  const {box,flush}=batch(root)
  const runway=fabric(25,1,entry?.runway??'#497fc3',c=>{
    const {x,width}=jumpStripe
    const left=25+x-width/2
    c.fillStyle='#289c86'
    c.fillRect(left,0,width,1)
    c.fillStyle='#eff4f6'
    for(const end of [left,left+width])c.fillRect(end-.018,0,.036,1)
    for(const y of [.026,.949])c.fillRect(0,y,25,.025)
    for(let x=1;x<25;x++){
      const h=x%5===0?.19:.087
      for(const y of [.05,.95-h])c.fillRect(x,y,.024,h)
    }
  })
  box(-12.5,.011,0,25,.022,1,navy)
  geometry(root,new T.PlaneGeometry(25,1).rotateX(-Math.PI/2).translate(-12.5,trackHeight,0),runway,false)
  for(let j=0;j<3;j++){
    const x=tableLength+1+j*2
    box(x,.10,0,1.998,.20,matWidth,navy,.022)
    box(x,.215,0,1.998,.051,matWidth,pads,.016)
    for(const sign of [-1,1]){
      const z=sign*matWidth/2
      box(x,.247,z,1.994,.106,.025,pads,.01)
      box(x,.208,z,1.99,.008,.03,trim)
      for(const d of [-1,1])box(x+.66*d,.10,z,.21,.031,.034,trim,.012)
    }
  }
  // The two boundary lines fan out from the width of the table.
  const surface=fabric(matLength,matWidth,entry?.mat??'#add2ec',c=>{
    for(const s of [-1,1]){
      c.beginPath()
      c.moveTo(0,matWidth/2+s*tableWidth/2)
      c.lineTo(matLength,matWidth/2+s*1.01)
      c.strokeStyle='#21428a'
      c.lineWidth=.05
      c.stroke()
      c.fillStyle='#20376f'
      c.fillRect(0,s<0?0:matWidth-.05,matLength,.05)
    }
  })
  const mat=cover(root,tableLength,matLength,matWidth,surface)
  flush()
  decal(root,shadow,2.94,2.32,.54,.008,0,-Math.PI/2,.58)
  decal(root,shadow,8,4.25,tableLength+3,.007,0,-Math.PI/2,.56)
  return g=>{
    updateBoard(g)
    mat(g.matX,g.matDent,15)
  }
}
