// Shared by the measuring rig, the renderer and the off-thread cloth cut.
import {smoothstep as smooth,lerp} from 'three/src/math/MathUtils.js'

export const bump = (n,center,width)=>Math.exp(-(((n-center)/width)**2))

function fan(at,depth,width,offset,count=16) {
  return Array.from({length:count},(_,i)=>[at,depth,width,offset,0,(i+.5)/count])
}

// Monotone slopes keep the sculpted sections smooth without overshooting at
// knuckles, cuffs or the duplicate rings used to wrap a tightly folded knee.
export function refine(rows,spacing) {
  const result=[]
  const derivative=(a,b,c,k)=>{
    if(!a || !c || b[0]===a[0] || b[0]===c[0]) return 0
    const p=((b[k]||0)-(a[k]||0))/(b[0]-a[0])
    const q=((c[k]||0)-(b[k]||0))/(c[0]-b[0])
    return p*q<=0?0:2*p*q/(p+q)
  }
  rows.forEach((a,i)=>{
    result.push(a)
    const b=rows[i+1]
    if(!b)return
    const d=b[0]-a[0], count=Math.ceil(d/spacing)
    for(let j=1;j<count;j++){
      const t=j/count, r=[a[0]+t*d]
      for(let k=1;k<=4;k++){
        r.push((a[k]||0)*(1-t)**2*(1+2*t)+(b[k]||0)*t*t*(3-2*t)+
          d*t*(1-t)*((1-t)*derivative(rows[i-1],a,b,k)-t*derivative(a,b,rows[i+2],k)))
      }
      result.push(r)
    }
  })
  return result
}

const profile = [
  // Rolled lip, elastic band and gathered fabric below the band.
  [-.127,.070,.048,.015],[-.127,.104,.068,.019],[-.127,.110,.070,.019],
  [-.125,.112,.071,.019],
  [-.122,.112,.071,.019],[-.120,.111,.071,.019],[-.108,.112,.072,.018],
  [-.101,.112,.072,.017],[-.099,.114,.073,.016],[-.096,.112,.072,.015],
  [-.094,.114,.073,.014],[-.084,.116,.075,.011],[-.057,.124,.079,.005],
  [-.029,.128,.082,.002],[-.012,.130,.083,.001],
  ...fan(0,.130,.083,.001,20),
  [.019,.129,.084,.004],[.046,.125,.086,.005],[.075,.117,.088,.008],
  [.105,.111,.090,.013],[.126,.110,.090,.016],[.143,.109,.090,.015],
  [.195,.108,.087,.012],[.242,.103,.084,.010],[.295,.095,.079,.010],
  [.352,.088,.070,.009],[.395,.083,.067,.005],[.418,.081,.066,.001],
  ...fan(.445,.079,.064,-.004,18),
  [.471,.076,.063,-.012],[.501,.074,.064,-.015],[.535,.073,.068,-.018],
  [.571,.073,.071,-.021],[.608,.071,.071,-.021],[.666,.067,.067,-.018],
  [.727,.061,.059,-.013],[.765,.058,.053,-.008],[.796,.058,.047,-.006],
  [.812,.060,.045,-.004],[.827,.062,.044,.001],[.835,.063,.044,.004],
  [.838,.062,.043,.005],[.841,.064,.044,.007],[.844,.064,.044,.008],
  [.850,.065,.043,.009],[.856,.065,.043,.009],[.858,.064,.042,.009],
  [.858,.040,.035],[.861,.040,.035],[.870,.039,.035,-.002],[.886,.035,.033,-.002],
  [.907,.024,.026,-.003],[.915,.001,.001]
]

export function legProfile(pelvis) {
  const rows=pelvis?profile.filter(([d])=>d>=pelvis.join):profile
  return {rows,steps:pelvis?.steps??72,spacing:.004,extension:pelvis?.count??0}
}

export function legShape(s,tailored){
  const axis = t=>.078-.021*smooth(t,.12,.445)-.016*smooth(t,.445,.875)
  return {
    centerZ:t=>s*axis(t),
    sectionZ(t,width,sin) {
      // Each upper ring gives one half of the waist. Below the seat,
      // the centre seam opens gradually into two full cross-sections.
      const u = s*sin
      // Let the inside half wrap past the seam to enclose the seat when
      // the thighs rotate outwards. The top edge remains a half ellipse.
      const half = u >= 0 ? 2*width*u : .046*u*smooth(t,-.045,.02)
      const round = axis(t)+width*u+(.005*bump(t,.193,.072)
        -.0032*bump(t,.648,.143))*Math.min(u,0)
      return s*lerp(half,round,smooth(t,.025,.132))
    },
    sculpt(t,f,z) {
      const u=z*s, front=Math.max(f,0), back=Math.max(-f,0)
      const quad=bump(t,.190,.132)*bump(u,.24,.56)*front
      const inner=bump(t,.335,.069)*bump(u,-.53,.46)*front
      const kneeCap=bump(t,.44,.040)*bump(f,1,.19)
      const calf=bump(t,.567,.081)*bump(u,-.15,.58)*back
      const shin=bump(t,.635,.144)*bump(u,-.22,.34)*front
      const shape=.005*quad+.004*inner+.004*kneeCap+.004*calf+.0022*shin

      let folds=0
      if(!tailored){
        // A small number of asymmetric diagonal folds at points of
        // compression. Each valley rolls back into a softer shoulder.
        const fold=(where,w)=>.54*bump(t,where-w*1.2,w*1.4)-bump(t,where,w)
        const seat = .0048*fold(.061+.039*u,.014)*back
          +.0023*fold(.116-.051*u,.012)*front*bump(u,.025,.54)
          +.0014*fold(.082-.063*u,.013)*front*bump(u,.09,.49)
        const gathered=.0011*bump(t,-.081,.020)*Math.cos(32*u+64*t+11*f)
        const kneeFold = .0037*fold(.414+.041*u+.021*f,.011)*(.74-.54*f)
          +.0031*fold(.438-.025*u-.021*f,.009)*(.76-.32*f)
          +.0026*fold(.477-.029*u,.012)*bump(f,-.41,.60)
        const calfFold=.0037*fold(.658+.063*u,.015)*front
          +.0032*fold(.697-.051*u,.016)*bump(u,-.51,.48)*front
          +.0031*fold(.737-.037*f,.013)*bump(u,.78,.45)
        const ankleFold=(.0033*fold(.786+.016*u+.024*f,.010)
          +.0030*fold(.803-.013*u-.018*f,.009)
          +.0021*fold(.820+.009*u,.006))*smooth(-t,-.833,-.817)
        folds=seat*.46+gathered+kneeFold*.55+calfFold*.56+ankleFold*.81
      }
      const opening=smooth(t,.025,.132)
      const press = .54*(1-opening)/(1-.5*opening)
        + smooth(t,.055,.19)*(.13-.11*smooth(t,.44,.77))
      const crease = bump(u,press,.08)*smooth(t,-.096,-.070)*(1-smooth(t,.808,.833))
      // Extra clearance over the obliques at the back of the elastic
      // keeps the leotard tucked underneath at the rear quarters.
      const ease = .0032*bump(f,-.65,.30)*(1-smooth(t,-.116,-.071))
      const waistband = bump(t,-.096,.004)
      const elasticFold = bump(t,.838,.003)
      const shadow = .20*waistband+.14*elasticFold+.18*Math.max(0,-u)**4*opening+
        .075*back*bump(t,.441,.05)
      return [shape+folds+.0007*crease+ease, 1-shadow+10*folds+.02*crease]
    }
  }
}
