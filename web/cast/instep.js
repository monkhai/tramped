import {MathUtils} from 'three'

const {smoothstep:ease,DEG2RAD}=MathUtils
const half=73*DEG2RAD/2,spread=7*DEG2RAD
const c=Math.cos(spread),s=Math.sin(spread)

// Fit once in the pointed pose, in metres from the ankle. In this
// region only the shin and foot influence the skin. Undo the 7° bind
// spread and use their normalized quaternion blend at full extension.
export function fitInstep(g,rows,data,shifts,tilts){
  const {position,normal,castIndex,castWeight}=g.attributes
  const posed=position.clone()
  const weights=[]
  for(let i=0;i<position.count;i++){
    if(position.getY(i)>=-.8)continue
    const side=Math.sign(position.getZ(i))
    const w=castIndex.getX(i)===(side>0?10:16)?castWeight.getX(i):1-castWeight.getX(i)
    const angle=2*Math.atan2(w*Math.sin(half),1-w+w*Math.cos(half))
    const a=Math.cos(angle),b=Math.sin(angle)
    const x=position.getX(i),y=position.getY(i),z=Math.abs(position.getZ(i))-.078
    const h=c*y-s*z+.875,lateral=s*y+c*z+.078
    const depth=b*x-a*h,front=a*x+b*h
    if(depth<=-.075)continue
    // Round the heel into the cuff, carry the arch through the ball and
    // draw the outer toes in. Keep the big toes apart and at full reach.
    // Unroll the compressed Achilles from shin to heel. A translation
    // based on depth alone would keep the fold at the back of the sock.
    const back=ease(depth,-.075,-.042)*(1-ease(front,-.04,.018))*(1-ease(depth,-.005,.115))
    const heel=.022*back*ease(w,.25,1.06)
    const down=.058*back*ease(w,.16,1.22)
    const instep=.037*ease(depth,-.01,.105)*(1-.72*ease(depth,.10,.235))
    const narrow=.43*ease(depth,.015,.192)*Math.max(0,lateral-.018)
    const shorten=.013*ease(depth,.122,.217)*ease(lateral,.012,.092)-down
    const dx=heel+instep
    posed.setXYZ(i,front+dx,shorten-depth,side*(lateral-narrow))
    // Negative rows use the last two free texels of each shoulder row.
    const slot=weights.length
    if(64*slot+63>=data.length||rows[i])throw Error('Invalid instep row')
    rows[i]=-1-slot
    const k=64*slot+56
    const dy=b*dx+a*shorten
    data[k]=Math.round((a*dx-b*shorten)*shifts)
    data[k+1]=Math.round((c*dy-s*narrow)*shifts)
    data[k+2]=Math.round(-side*(s*dy+c*narrow)*shifts)
    weights.push({i,a,b,side})
  }
  // Use the fitted normals for the knit as well as its silhouette.
  g.setAttribute('position',posed)
  g.deleteAttribute('normal')
  g.computeVertexNormals()
  const n=g.attributes.normal
  for(let j=0;j<weights.length;j++){
    const {i,a,b,side}=weights[j],k=64*j+60
    const x=n.getX(i),y=n.getY(i),z=n.getZ(i),dy=b*x+a*y
    const fade=ease(-posed.getY(i),-.075,-.025)*tilts
    data[k]=Math.round(fade*(a*x-b*y-normal.getX(i)))
    data[k+1]=Math.round(fade*(c*dy+side*s*z-normal.getY(i)))
    data[k+2]=Math.round(fade*(c*z-side*s*dy-normal.getZ(i)))
  }
  g.setAttribute('position',position)
  g.setAttribute('normal',normal)
}

// A held pose has no ground. In the games, fade out before the sole
// comes within reach of the live sheet or the Double Mini landing mat.
export function pointAmount(pose,state){
  if(!state||state.fall||state.stance||state.planted)return 0
  const extension=ease(pose?.ankle??0,42,73)
  if(!state.phase)return extension
  if(state.phase!=='air'&&state.phase!=='ready')return 0
  const gap=state.clearance??((state.airY??0)-1.84)
  return extension*ease(gap,.055,.56)
}
