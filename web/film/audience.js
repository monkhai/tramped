// Small, prelit silhouettes replace the folded seats they cover. All
// coordinates are local to the chair and face down the rake (+Z).
// Reuse its vertex colour shader and draw the whole bank in one batch.
const shirts=[0x253047,0x242533,0x445574,0x314366,0x585c68,0x192237,0x17293b,
  0x28222e,0x6e3540,0x603443,0x777573,0x315277,0x737985,0x295354,0x73543b]
const skin=[0x915947,0x965f4f,0x734735,0x53352e,0x815247,0x704033]
const hair=[0x201e25,0x32252a,0x15151c,0x3a2c2b,0x755542,0x605755]

function silhouette(seed,linear){
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
  const pick=colours=>colours[Math.floor(random()*colours.length)]
  const shirt=pick(shirts),face=pick(skin),cap=pick(hair)
  const denim=random()<.68?0x1b2331:0x33425a
  const light=.33+.52*random(),height=.83+.25*random(),width=.84+.20*random()
  const lean=(random()-.5)*.21,turn=(random()-.5)*.088
  const reach=random()*.18,clap=random()<.15
  const points=[],faces=[],colors=[]
  function vertex(x,y,z,colour,value){
    points.push(width*x+lean*Math.max(0,y-.5),y<.45?y:.45+(y-.45)*height,z+reach*Math.max(0,y-.5))
    for(const shift of [16,8,0])colors.push(Math.round(linear[(colour>>shift)&255]*light*value))
  }
  // Three columns on the torso and face give a soft highlight. The
  // limbs only need two. The last strip of each sleeve includes a hand.
  function strip(colour,n,...rows){
    for(let i=0;i<rows.length;i++){
      const [x,y,z,r,l,tint=colour]=rows[i],j=points.length/3
      vertex(x-r,y,z,tint,(n===3?.23:.45)*l)
      if(n===3)vertex(x+.22*r,y,z+.32*r,tint,1.32*l)
      vertex(x+r,y,z,tint,(n===3?.54:.92)*l)
      if(i)for(let a=j;a<j+n-1;a++)faces.push(a-n,a-n+1,a,a,a-n+1,a+1)
    }
  }
  strip(shirt,3,[0,.44,.475,.166,.29,denim],[0,.58,.204,.184,.38],
    [0,.933,.094,.197,1.12],[0,1.018,.085,.106,1.46])
  const legs=.08+.057*random()
  for(const s of [-1,1]){
    const knee=s*legs,shoe=knee+.082*(random()-.5)
    strip(denim,2,[shoe,.055,.50,.051,.28],[knee,.49,.48,.073,1.05])
    const hand=clap?s*.043:knee*(.35+.58*random()),rise=clap?.32:random()*.061
    strip(shirt,2,[s*.186,.952,.103,.042,1.39],[s*.217,.691,.20,.05,.36],
      [hand,.548+rise,.37,.04,.62],[hand,.625+rise,.41,.033,.96,face])
  }
  const chin=1.031+.034*random()
  strip(face,3,[0,1.003,.163,.045,.13],[turn,chin+.085,.193,.094,.94],
    [turn,1.228,.169,.087,1.22])
  const fringe=.043*random(),length=.18*random()**4
  strip(cap,2,[turn,1.18+fringe,.207,.103,.54],[turn*.75,1.265,.154,.098,1.48],
    [turn*.52,1.303,.102,.051,2.1])
  if(length>.042)strip(cap,2,[turn,1.232,.122,.108,1],[turn,1.152-length,.091,.112,.27])
  return {points,faces,colors}
}

export function audience(linear){
  const shapes=Array.from({length:64},(_,i)=>silhouette((i+1)*907,linear))
  // Hash fixed seat coordinates, keeping a few groups of empty seats
  // together. Changing the camera or the kit never reshuffles the hall.
  return (x,y,z)=>{
    const row=Math.round(y*3),seat=Math.round((x+z)*1.85)
    const hash=Math.imul(seat,73856093)^Math.imul(row,19349663)^Math.imul(Math.round(x*8),83492791)
    const group=Math.imul((seat>>2)+row*47,0x9e3779b1)>>>0
    if(group<0x24000000||(hash&255)<59)return
    return shapes[(hash>>>12)&63]
  }
}
