// Draw crease cross sections on a cylindrical sewing pattern. A stroke
// follows a smooth spline. Its width is perpendicular to the tangent,
// so a diagonal pull has the same depth and edge radius as a straight one.
// Coordinates and signed displacements are millimetres.
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v))
const bell=t=>Math.exp(-t*t)

export function reliefField(width,height,origin){
  const field=new Float32Array(width*height)
  // The first column of each knot list must increase along the chosen
  // axis. The optional third and fourth entries scale depth and width.
  function stroke(vertical,depth,radius,knots,lip=-1,style='fold'){
    const count=knots.length
    const centers=knots.map(p=>p[+vertical]),offsets=knots.map(p=>p[1-vertical])
    const amp=knots.map((p,i)=>p[2]??(i===0||i===count-1?0:1))
    const size=knots.map((p,i)=>p[3]??(.48+.52*Math.min(1,amp[i])))
    const slope=centers.map((_,i)=>{
      const a=Math.max(0,i-1),b=Math.min(count-1,i+1)
      return (offsets[b]-offsets[a])/(centers[b]-centers[a])
    })
    for(let k=0;k<count-1;k++){
      const x0=centers[k],x1=centers[k+1],y0=offsets[k],y1=offsets[k+1]
      const length=x1-x0
      if(length<=0)throw new RangeError('Fold knots must run along the pattern')
      const a=slope[k],b=slope[k+1],u=(y1-y0)/length
      const c=3*u-2*a-b,d=a+b-2*u
      for(let x=Math.ceil(x0);x<x1;x++){
        const t=(x-x0)/length,q=t*t*(3-2*t)
        // Slight, continuous changes in the tension and edge radius
        // prevent parallel rolls from reading as concentric ridges.
        const phase=centers[0]*.59+offsets[1]+.081*x
        const y=y0+(x-x0)*(a+t*(c+t*d))+Math.sin(phase)*.108*radius
        const m=a+2*c*t+3*d*t*t
        const w=radius*(size[k]+(size[k+1]-size[k])*q)*Math.sqrt(1+m*m)*(.923+.131*Math.sin(phase*.74))
        const power=depth*(.89+.14*Math.cos(phase*.66))*(amp[k]+(amp[k+1]-amp[k])*q)
        if(power===0)continue
        const min=Math.ceil(y-4*w),max=Math.floor(y+4*w)
        const yStart=vertical?x+origin:0
        if(vertical&&(yStart<0||yStart>=height))continue
        for(let v=min;v<=max;v++){
          const column=vertical?v:x,row=vertical?yStart:v+origin
          if(row<0||row>=height)continue
          const i=row*width+((column%width+width)%width)
          const z=(v-y)/w
          // A narrow valley, a rolled ridge on the gathered side and
          // a very broad, shallow return to the tensioned panel.
          field[i]+=power*(style==='dome'?bell(z):
            .67*bell((z-lip*1.44)/1.46)+.20*bell((z+lip*1.46)/1.51)-bell(z))
        }
      }
    }
  }
  return {
    field,
    across:(...args)=>stroke(false,...args),
    along:(...args)=>stroke(true,...args)
  }
}
