import {mat,matLength,runway} from '../dmt/course.js'
import {championship} from './format.js'

// Reconstruct the event in metres from the playable bed. The signed
// distance to the other column is pair. Each [x,z] marks the START of
// its landing mat, not the centre of the apparatus. Negative Z is behind
// the trampoline. When a shared floor isn't visible, omit that lane.
// See competition.md for individual drawings, angles and estimates.
const floors={
  'nanjing-2026':{
    pair:13,course:[-5.4,-19.8],pass:[19,-13.4,'blue'],leftLanding:true,
    desk:'#0062bb',stand:'conference',wings:true,
    apron:'#bed6ec',target:'#ffda4e',
    pad:'#0e78cf',mat:'#51bdf1',floor:'#898991',runway:'#74d4ef'
  },
  'pamplona-2025':{
    pair:13.4,course:[0.42,-19.15],pass:[22.1,-12.3,'red'],leftLanding:true,
    desk:'#251945',stand:'loop',
    apron:'#2761b4',target:'#ffda4e',
    pad:'#1255a4',mat:'#b4d3ed',matEdge:'#253f85',floor:'#cbc0ac',runway:'#bdd9e8'
  },
  'birmingham-2023':{
    pair:13,course:[-4.6,7.3],pass:[20.3,14.7,'cyan'],leftLanding:true,
    desk:'#3f2960',stand:'squares',wings:true,
    apron:'#3867a3',target:'#ffda4e',
    pad:'#1063b3',mat:'#fff2da',matEdge:'#b82546',floor:'#1a87cd',runway:'#7ec3ea'
  },
  'sofia-2022':{
    pair:14.6,course:[-2.2,14.48],pass:[19.6,9.46,'red'],leftLanding:true,
    desk:'#15284d',stand:'scoreCube',wings:true,flags:1,
    apron:'#9bb6d2',target:'#ffda4e',
    floor:'#b8bac4',mat:'#bcd8ec',seats:['#9a2e3e','#802836']
  },
  'baku-2021':{
    pair:13.1,course:[-5.75,-14.8],pass:[19.45,-20.35,'red'],leftLanding:true,
    desk:'#2f2381',stand:'acrobats',stageSide:1,wings:true,flags:2,
    apron:'#bed6ec',target:'#ffda4e',
    covers:[-9.43,-16.36,16.36],coverWidth:6.66,
    floor:'#4e5c71',mat:'#9dd0eb',runway:'#bedceb'
  },
  'tokyo-2019':{
    pair:13,course:[-4,-21.65],pass:[19.5,-14.85,'ice'],leftLanding:true,
    desk:'#34438a',stand:'ariake',stageSide:1,wings:true,flags:1,
    balcony:5.75,
    apron:'#c9dbed',target:'#ffda4e',
    landing:'#163977',floor:'#007fe9',pad:'#3071c2',mat:'#c0d9f7',matEdge:'#153e90',runway:'#dee9fc'
  },
  'st-petersburg-2018':{
    pair:-14.2,course:[6.35,11.2],pass:[-21.7,7,'cyan'],
    desk:'#181925',stand:'panorama',wings:true,flags:2,
    target:'#ffda4e',
    floor:'#dad9cf',pad:'#146cb2',mat:'#c4e6eb',matEdge:'#1889bd',runway:'#d8e6ed'
  },
  'sofia-2017':{
    pair:-14.9,course:[5.67,13.7],pass:[6.8,27.18,'ice'],sameEnd:true,
    desk:'#68182b',stand:'tricolour',jury:[0,9.52,11.3],
    apron:'#bed6ec',target:'#ffda4e',
    mat:'#b7d6ec',floor:'#b2b3bb',pad:'#1266ac'
  },
  'odense-2015':{
    pair:-13,course:[18.2,7.05],pass:[18.2,12.5,'red'],sameEnd:true,
    desk:'#191a26',stand:'lightGrid',jury:[18.45,0,12],wings:true,flags:1,
    apron:'#bed6ec',target:'#e4e9f7',
    floor:'#c4c1b5',mat:'#becee1',matEdge:'#283c77',seats:['#a58b52','#b68a4f']
  },
  'daytona-beach-2014':{
    pair:-12.4,course:[17.6,7.12],pass:[17.6,14,'ice'],sameEnd:true,
    desk:'#24222b',stand:'raceway',jury:[17.6,0,7.3],flags:1,
    apron:'#3865c0',target:'#ffda4e',
    mat:'#466eb0',matEdge:'#303f7c',floor:'#b1ada5',runway:'#3682b7'
  },
  'sofia-2013':{
    pair:13.4,course:[18.42,-13.75],pass:[20.15,-19.9,'ice'],sameEnd:true,
    desk:'#262237',stand:'sofia',flags:1,stageSide:1,
    target:'#f9dc5b',landing:'#204681',apron:'#b5c7d8',
    mat:'#cbdeea',floor:'#c4303d',runway:'#eee9e3'
  },
  'birmingham-2011':{
    pair:12.1,course:[-2.4,9.35],pass:[-6.8,15.65,'claret'],leftLanding:true,sameEnd:true,
    desk:'#161e3c',stand:'indoor',jury:[-2.4,5.17,10.6],wings:true,
    pad:'#bc273b',mat:'#f0e4cf',matEdge:'#b5283d',floor:'#1a4aaf',runway:'#b32639',
    landing:'#ac2738',zoneB:'#f3e8cc'
  },
  'portimao-2026':{
    pair:-13,course:[7.6,7.04],pass:[-16.2,11.54,'ice'],wings:true,
    desk:'#ff9a78',stand:'barrel',stageSide:1,apronHalf:2.5,
    apron:'#bed6ec',target:'#ede9e1',
    floor:'#efd9d2',pad:'#173f89',mat:'#cbdbed',runway:'#c2def2'
  },
  'guimaraes-2024':{
    pair:13,course:[-6.1,12.85],pass:[15.6,17.39,'ice'],leftLanding:true,
    desk:'#131e4d',stand:'multiusos',wings:true,
    target:'#e6dfcf',landing:'#304f93',zoneB:'#e6dfcf',
    floor:'#5577ac',mat:'#d7e7f1',runway:'#e8edf2'
  },
  'rimini-2022':{
    pair:13,course:[-4.2,-18.9],pass:[18.8,-12.6,'ice'],leftLanding:true,
    desk:'#6268a4',stand:'clerestory',flags:1,
    floor:'#9f6eb3',mat:'#a3d6eb',matEdge:'#a4cf3c',runway:'#accee4'
  },
  'sochi-2021':{
    pair:-12.7,course:[6.15,-16.54],pass:[-18.9,-11.32,'ice'],wings:true,
    desk:'#edf3fa',stand:'iceberg',flags:1,
    target:'#ffca39',landing:'#272673',runway:'#91c1e6',
    floor:'#88888f',mat:'#acd6f8',matEdge:'#2062b6',seats:['#195189','#cfe3ef','#2275bb','#dde8ef']
  },
  'baku-2018':{
    pair:13.8,course:[-5.75,-15.1],pass:[20.25,-20.3,'red'],leftLanding:true,
    desk:'#145268',stand:'baku',stageSide:1,wings:true,flags:1,
    apron:'#bed6ec',target:'#ffda4e',
    covers:[-10.09,10.09],coverWidth:7.46,
    floor:'#8295a3',mat:'#a5d4ec',runway:'#abd3eb'
  },
  'valladolid-2016':{
    pair:-12.6,course:[4.57,-13.25],pass:[-18.2,-19.5,'blue'],wings:true,
    desk:'#184273',stand:'pisuerga',flags:1,
    floor:'#cecdd0',mat:'#babec4',pad:'#164baf',seats:['#77346b','#772d65','#683363']
  },
  'guimaraes-2014':{
    pair:12.8,course:[7.65,-12.45],
    desk:'#256441',stand:'wood',seats:['#1c493a','#263c3b'],
    floor:'#e5d9be',pad:'#c13846',mat:'#eadac4',matEdge:'#ae2737',runway:'#bb293d',
    landing:'#245baf',zoneB:'#f7e2ae'
  },
  'st-petersburg-2012':{
    pair:13.4,course:[10.34,9.8],pass:[14.62,16.44,'ice'],sameEnd:true,
    desk:'#181a38',stand:'skk',flags:2,
    floor:'#24af64',pad:'#1266b5',mat:'#336abd',matEdge:'#192d61',
    apron:'#3468ac',target:'#f0db4e',landing:'#225195',runway:'#e2e8ee',
    seats:['#b84620','#dc632a']
  }
}

export function eventFloor(entry){
  const floor=entry&&floors[entry.id]
  return floor?{...entry,...floor}:entry
}

// Each column shares the 2 m strip of foam at the back of the first
// trampoline. Its other side is the front edge of the second trampoline.
export const rowSpacing=5.10

// The featured deck spans eight 1.46 m blocks. The same footprint
// is left for the spare beds and the centre gap is filled separately.
export const halfDeck=5.84

// Double Mini is always played from left to right. Put the camera on
// the runway side, looking back at the same trampoline group. Reverse
// the row order when crossing the hall, and reflect X for a left landing.
export function layout(entry,sport){
  const {pair,course,pass}=entry
  const mini=sport==='dmt'
  const [landing,across]=course??[mat,8.5]
  const direction=entry.leftLanding?-1:1
  const along=x=>mini?mat+direction*(x-landing):x
  const depth=z=>mini?(z-across)*Math.sign(across):z
  const z=Math.max(depth(0),depth(-rowSpacing))
  const columns=pair?[along(0),along(pair)]:[along(0)]
  const beds=[]
  for(const x of columns){
    if(mini||x!==0)beds.push({x,z})
    beds.push({x,z:z-rowSpacing})
  }
  const strip=pass?depth(pass[1]):null,finish=entry.sameEnd?1:-1
  const plan={beds,mini,columns,z,balcony:entry.balcony,track:pass?.[2],strip,trackEnd:pass?along(pass[0]):null,
    apronHalf:entry.apron?entry.apronHalf??3.4:1.95,
    finish:finish*(mini?1:direction),secondary:!mini&&course?across:null,
    // A second jury can sit in the aisle or off the end of the beds.
    // Keep it on the same spot in the second sport.
    jury:entry.jury?{x:along(entry.jury[0]),z:depth(entry.jury[1]),width:entry.jury[2]}:null}
  Object.assign(plan,bounds(plan,landing,direction))
  // Keep the entrance set opposite the same end of the apparatus
  // when the second sport looks back from the other side of the hall.
  const axes=[z-rowSpacing,0,strip??0,plan.secondary??0]
  plan.endZ=(Math.min(...axes)+Math.max(...axes))/2
  plan.endSide=(entry.stageSide??-1)*(mini?direction:1)
  plan.desks=desks(entry,plan)
  // The landing is a long way down the floor in Odense. From that end
  // the jury platform, rather than the mats, sets the limit of the room.
  for(const desk of plan.desks){
    plan.half=Math.max(plan.half,Math.abs(desk.x-plan.mid)+desk.width/2+2.9)
  }
  return plan
}

// Preserve the rake, clearance for the camera and the live shadow grid.
// Centre the stands on the beds where possible, allowing for the run-up
// and landing at either end. Reserve an aisle for desks and advertising.
function bounds(plan,landing,direction){
  const {columns,z,secondary,strip,finish,trackEnd,mini,apronHalf:width}=plan
  const ends=[Math.min(...columns)-8.6,Math.max(...columns)+8.6]
  const edges=[z-rowSpacing-3.55,z+3.55]
  if(secondary!==null){
    ends.push(landing-direction*(mat+runway),landing+direction*(matLength+2))
    edges.push(secondary-width,secondary+width)
  }
  if(strip!==null){
    ends.push(trackEnd-finish*36,trackEnd+finish*8)
    edges.push(strip-1.5,strip+1.5)
  }
  const lo=Math.min(mini?-26:-18,...ends)-2.75,hi=Math.max(18,...ends)+2.75
  const half=Math.max(championship.half,(hi-lo)/2)
  const centre=(columns[0]+columns.at(-1))/2
  const mid=Math.max(hi-half,Math.min(lo+half,centre))
  const rear=Math.max(championship.rear,6.65-Math.min(...edges))
  // When the camera looks over a runway, the first row of seats has
  // to be behind the long lens as well as behind the landing mats.
  const foreground=mini?0:Math.max(0,secondary>0?secondary+width:0,strip>0?strip+1.5:0)
  const near=Math.max(championship.near+foreground,3+Math.max(...edges))
  // The ends of the lanes can be well beyond either pair in an
  // asymmetric floor plan, particularly in Odense and Daytona Beach.
  const left=Math.min(...ends),right=Math.max(...ends)
  const overview=foreground?(left+right)/2:centre
  return {half,mid,rear,near,centre,foreground,overview,extent:right-left}
}

// Most desks face the camera. A change of sport may put the
// trampoline jury at the far side, or put the lanes in front of it.
// Placement is in court metres, independent of the width of the stand.
function desks(entry,{mini,mid,centre,rear,secondary,jury}){
  const rows=[]
  const add=(x,z,width,height,count)=>rows.push({x,z,width,height,count})
  const style=entry.stand
  const line=3.83-rear
  if(style==='ariake'){
    // Two short banks, not one continuous table across the track.
    if(mini)add(centre,line,32.8,.64,28)
    else{
      add(-3.1,-26.45,9.32,.36,9)
      add(14.7,-26.45,9.32,.36,9)
      // Wide sees the backs of the same panel seen beyond the beds
      // in Double Mini. Keep the top rail below the side sightline.
      rows.push({x:centre,z:6.67,width:32.8,height:.37,count:28,back:true})
    }
  }else if(mini||secondary>0||!entry.course){
    const tiers=(w1,w2,n1,n2)=>{
      add(centre,line+1.54,w1,.39,n1)
      add(centre,line-.62,w2,1.04,n2)
    }
    switch(style){
      case 'skk':tiers(19.5,13,17,10);break
      case 'tricolour':case 'scoreCube':tiers(40,30,29,19);break
      case 'lightGrid':tiers(36,32,25,18);break
      case 'barrel':case 'multiusos':{
        // The two Portuguese work plans give both tier heights and
        // widths. Their DMT panels occupy the other side of the hall.
        const width=style==='barrel'?31.72:30
        add(centre,line+1.54,width,1.2,24)
        add(centre,line-.92,width,1.7,18)
        break
      }
      case 'iceberg':add(centre,line,31.18,.87,24);break
      case 'panorama':tiers(23.4,21.8,21,16);break
      case 'loop':tiers(31,28,23,20);break
      case 'squares':add(centre,line,30,.33,24);break
      case 'raceway':add(centre,line,24,.35,18);break
      default:add(centre,line,20.65,.31,15)
    }
  }else{
    // The Baku jury is in the narrow aisle in front of the DMT landing.
    const baku=style==='baku'||style==='acrobats'
    add(mid-8.15,baku?-9.63:line,11.27,.28,9)
    add(mid+8.15,line,11.27,.28,9)
  }
  // Each terminal and seated figure needs a metre along the desk.
  if(jury)add(jury.x,jury.z,jury.width,style==='tricolour'?.35:.11,Math.min(9,Math.floor(jury.width)))
  return rows
}

// Fit the straight run behind the floor, keeping each tier at the depth
// at which the chair backs, front rail and tunnel lips meet the bake.
// Stretch only the returns behind the active apparatus. Translating the
// whole room alone would put the Wide camera outside the near wall.
export function fitHall(wall,plan){
  const dz=championship.rear-plan.rear
  wall.position.set(plan.mid,0,dz)
  wall.scale.x=plan.half/championship.half
  const stretch=(plan.near-dz)/championship.near
  if(stretch===1)return
  wall.traverse(mesh=>{
    if(!mesh.isMesh)return
    const p=mesh.geometry.attributes.position
    for(let i=0;i<p.count;i++){
      const z=p.getZ(i)
      if(z>0)p.setZ(i,z*stretch)
    }
  })
}
