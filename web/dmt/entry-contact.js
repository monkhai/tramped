import {bed,along,fromBed,smooth} from './course.js'
import {hem,railLevel} from './dimensions.js'
import {bedProfile,offsetAt} from './apparatus.js'

const mix=(a,b,t)=>a+(b-a)*t

// The webbing is curved under load. The deepest point isn't necessarily
// under the heel or the ball. Use the fitted soles, including the knitted
// toe, to place the display rig. The collision body is never moved here.
function heightAtPlant(g,rig,x,patch,cos,sin){
  // The front hem extends past the first marker. A pointed toe can
  // finish there even when none of the sock remains over the stripe.
  const edge=g.worlds?fromBed(-hem):0
  let height=-Infinity
  for(const side of rig.sides)side.ankle.traverse(mesh=>{
    if(mesh.material?.name!=='Rib knit socks')return
    const p=mesh.geometry.attributes.position.array,m=mesh.matrixWorld.elements
    for(let i=0;i<p.length;i+=3){
      const a=p[i],b=p[i+1],c=p[i+2]
      const dx=m[12]+m[0]*a+m[4]*b+m[8]*c
      const dy=m[13]+m[1]*a+m[5]*b+m[9]*c
      const u=x+cos*dx-sin*dy
      const y=sin*dx+cos*dy
      const z=m[14]+m[2]*a+m[6]*b+m[10]*c
      if(u<edge)continue
      const sample=Math.max(0,u)
      // Invert the lateral draw of the loaded sheet once.
      const v=z/(1-.10*g.depth)
      const offset=patch.strength===1&&Math.abs(sample-g.plant)<=.18&&Math.abs(v)<=.20?
        patch.level:offsetAt(g,along(sample),sample,v,patch)
      height=Math.max(height,(u<0?railLevel(u):bed(u))+offset-y)
    }
  })
  if(!Number.isFinite(height))throw Error('Missing sock support at entry')
  return height
}

export function entryAnchor(g,rig,center,hip){
  // Follow the smooth physical contact body instead of an individual
  // spring node. Leave room for the padded floor tube at the lower end.
  const softness=.44+.26*(1-smooth((g.plant-.21)/.19))
  const level=g.hullY<0?g.hullY/(1-softness*g.hullY):g.hullY
  const patch=hip.contact?{level,strength:hip.a}:null
  // The charged block pitches the whole body before release. Use that
  // same rotation both for the support vertices and for the mass centre.
  const cos=Math.cos(g.angle),sin=Math.sin(g.angle)
  const cx=cos*center.x-sin*center.y
  // The forward roll changes the horizontal offset of a pointed toe.
  // Hand the pivot back to the airborne rig as the heels rise.
  const x=mix(hip.x,g.x-cx,(g.extension??0)**2)
  const h=patch?heightAtPlant(bedProfile(g),rig,x,patch,cos,sin):hip.y
  return {
    x:mix(g.x,x+cx,hip.a),
    y:mix(g.airY,h+sin*center.x+cos*center.y,hip.a),patch
  }
}
