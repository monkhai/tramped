// One strip follows the shoes, knees, lap and shoulders of each
// spectator. Keep these in the seat's frame (+Z down the rake). The
// portrait grid from scripts/venue/gallery.py has 8 × 8 cells, each
// .80 m × 1.60 m with .055 m of clearance below the soles.
const levels=[[-.055,.48],[.44,.49],[.615,.27],[1.545,.19]]
const faces=[0,1,2,2,1,3,2,3,4,4,3,5,4,5,6,6,5,7]

function portrait(n){
  const points=[],uv=[]
  const height=.94+.13*((n*37)%63)/62
  for(const [y,z] of levels){
    for(const side of [-1,1]){
      points.push(side*.40,y*height,z)
      uv.push(((n%8)+(side+1)/2)/8,1-((n>>3)+1-(y+.055)/1.60)*96/800)
    }
  }
  return {points,faces,uv}
}

const figures=Array.from({length:64},(_,i)=>portrait(i))

// Hash the row and chair separately from the group, so the regular
// spacing of a terrace doesn't repeat the same colours in diagonal runs.
function scramble(x){
  x=Math.imul(x^(x>>>16),0x7feb352d)
  x=Math.imul(x^(x>>>15),0x846ca68b)
  return (x^(x>>>16))>>>0
}

// Place the crowd once when building the seating. The placement lists
// can be discarded as soon as the vertex buffers have been filled.
// Preserve gaps for the coloured seating and aisles. These are
// threshold values for the seeded scatter, not attendance figures.
const gaps={baku:104,acrobats:93,ariake:22,wood:105,multiusos:78,scoreCube:83,
  sofia:76,iceberg:98,skk:126,loop:23,squares:29,indoor:39,barrel:91,lightGrid:93}

export function spectators(kind,edition,stand,sport){
  const seed=(kind==='timber'?101:kind==='drape'?211:309)+(stand?edition*173:0)
  // The press side at Ariake has blocks of empty wooden chairs between
  // supporters. The opposite gallery is full for the individual final.
  const press=stand==='ariake'&&sport==='dmt'
  const gap=press?93:gaps[stand]??57
  const placed=figures.map(()=>[])
  return (x,y,z)=>{
    const row=Math.round(y*3),seat=Math.round((x+z)/.54)
    const hash=scramble(seed+seat+row*131+Math.round(x*8)*2048)
    const group=scramble(seed+(seat>>2)+row*47)
    if(group<0x20000000||(hash&255)<gap)return
    if(press&&z<-17&&Math.abs(x)>16&&group<0xa0000000)return

    // Follow the overlapping pools of light on the rake. The overhang
    // cuts out most of the overhead key along the back row.
    const pool=.5+.5*Math.cos(.56*x+.23*z-.52*y)
    const key=(.47+.29*pool+.19*((hash>>>8)&255)/255)*(1-.4*Math.min(y/4,1))
    const tint=kind==='timber'?[.91,.92,1]:[.73,.84,1]

    // Change the faces between meets without changing geometry. Keep
    // repeat appearances at least four seats apart, including on bends.
    const nearby=p=>(x-p.x)**2+(z-p.z)**2<2.16**2
    let id=scramble(hash^edition)&63
    for(let i=1;i<figures.length&&placed[id].some(nearby);i++)id=(id+1)&63
    placed[id].push({x,z})
    return {...figures[(hash>>>16)&63],uv:figures[id].uv,tint:tint.map(c=>Math.round(key*c*65535))}
  }
}
