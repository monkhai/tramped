// Fit a new neckline, armholes and sleeve edges only when changing kits.
// All distances are in millimetres on the 36-degree arm bind pose.
// The thigh bindings, full seat, hands and socks stay on the source mesh.
const ease=(x,a,b)=>{
  const t=Math.min(1,Math.max(0,(x-a)/(b-a)))
  return t*t*(3-2*t)
}
const bell=(x,width)=>Math.exp(-((x/width)**2))
const c=Math.cos(Math.PI/5),s=Math.sin(Math.PI/5)

export function fitNeckline(mesh){
  const {position,normal,cut}=mesh.attributes
  const source=position.array.slice(),direction=normal.array.slice()
  const points=[]
  for(let i=0;i<position.count;i++){
    if(position.getY(i)<.68&&(position.getY(i)>.3||cut.getZ(i)>.03))points.push(i)
  }
  let current
  return pattern=>{
    if(current===pattern)return
    const {front,back,width,point=0,sleeve,strap=152,stand=0}=pattern
    for(const i of points){
      const k=3*i
      const x=1000*source[k],y=1000*source[k+1],z=1000*source[k+2],az=Math.abs(z)
      const arm=cut.getZ(i),side=Math.sign(z)
      const chest=ease(x,-27,38)
      // A partial ellipse runs from the sternum to the clavicle on each
      // side. The V deforms only the front. Keep a continuous back scoop.
      const depth=back+(front-back)*chest
      const u=az/width,v=Math.max(0,599-y)/depth
      const curve=Math.sqrt(u*u+v*v)
      // Upright collars carry a small V vent at the centre-front
      // closure. Their top follows the neck, independent of the straps.
      const neck=stand?599+stand-y-21*chest*bell(z,14):
        (curve-1+chest*point*(u+v-curve))*Math.min(depth,width)
      const h=530+c*(y-530)-s*(az-188)
      const offset=c*(az-188)+s*(y-530)
      let border
      if(sleeve===0){
        // Trace the outer edge of the strap over the shoulder and round
        // the corner at the axilla. Both front and back turn under the arm.
        const outer=strap-az-23*ease(y,543,424)+chest*11*bell(y-454,54)
        const floor=(406-y+.0044*(x+7)**2)/Math.hypot(1,.0088*(x+7))
        const hole=Math.max(outer,floor)+Math.max(53-Math.abs(outer-floor),0)**2/212
        border=Math.min(hole,192-az,(.52-arm)*170)
      }else{
        border=arm>.45?h-530+sleeve-.06*x+1.5*side:90
      }
      const d=Math.min(neck,border,646-y)
      cut.setX(i,.001*Math.max(-50,Math.min(d,50)))
      const thickness=ease(d,-.7,3.2)
      const cloth=ease(y,303,374)+arm*(1-ease(y,303,374))
      const fold=1.53*bell(d-3.5,3.4)-.46*bell(d-9,2.6)
      const facing=stand?1.52*bell(neck-13,12)+.71*bell(neck-stand-2,2.6):0
      let lift=thickness*(.96*cloth+fold+facing)
      if(sleeve&&arm>.12&&d>0){
        // Press only the cloth in the crook of the elbow and above
        // the cuff. Sleeveless shoulders retain the undressed arm contour.
        const along=h-229+side*5,inside=ease(x,-12,34)
        const crease=along+.33*offset
        const ripples=inside*(1.85*bell(crease,9)-.84*bell(crease+10,7)+
          1.22*bell(along-21-.26*offset,8))*bell(offset-4*side,37)
        const gather=1.27*bell(d-25+side*.42*x,7)*bell(offset-8,30)
        lift+=ease(d,7,19)*ease(arm,.12,.70)*(ripples+gather)
      }
      for(let j=k;j<k+3;j++)position.array[j]=source[j]+.001*lift*direction[j]
    }
    position.needsUpdate=cut.needsUpdate=true
    mesh.computeVertexNormals()
    current=pattern
  }
}
