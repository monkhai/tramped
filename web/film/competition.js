// Observations from the floor photographs and side feeds in competition.md.
// The catalogue also supplies the native game and the athlete's outfit.
// Keep the competition floor, its neighbours and their dyes local to film.
//
// pair: centre of the second pair along X from the featured pair in metres.
// Sign picks the end with the remaining beds. Zero means the source only
// establishes a single pair. Lane order is read away from the jumper.
// near puts a lane between the trampoline and the usual side camera.
// offset locates the start of the Double Mini landing along X.
const floors={
  'nanjing-2026':{
    pair:10.9,lanes:['blue','mini'],desk:'#0062bb',stand:'conference',leftLanding:true,
    pad:'#0e78cf',mat:'#51bdf1',floor:'#898991',runway:'#74d4ef'
  },
  'pamplona-2025':{
    pair:-10.8,lanes:['red','mini'],desk:'#251945',stand:'loop',leftLanding:true,
    pad:'#1255a4',mat:'#b4d3ed',matEdge:'#253f85',floor:'#cbc0ac',runway:'#bdd9e8'
  },
  'birmingham-2023':{
    pair:11.2,lanes:['cyan','mini'],desk:'#3f2960',stand:'squares',
    pad:'#1063b3',mat:'#fff2da',matEdge:'#b82546',floor:'#1a87cd',runway:'#7ec3ea'
  },
  'sofia-2022':{
    pair:11.8,lanes:['red','mini'],desk:'#15284d',stand:'scoreCube',flags:1,leftLanding:true,
    floor:'#b8bac4',mat:'#bcd8ec',seats:['#9a2e3e','#802836']
  },
  'baku-2021':{
    pair:-11.8,lanes:['mini','red'],desk:'#2f2381',stand:'acrobats',flags:2,leftLanding:true,
    covers:[-9.43,-16.36,16.36],coverWidth:6.66,
    floor:'#4e5c71',mat:'#9dd0eb',runway:'#bedceb'
  },
  'tokyo-2019':{
    pair:10.8,lanes:['ice','mini'],desk:'#164d89',stand:'ariake',flags:1,leftLanding:true,
    floor:'#0b64b3',pad:'#0f52a4',mat:'#d5e9f6',runway:'#dce6f3'
  },
  'st-petersburg-2018':{
    pair:-12.5,lanes:['cyan','mini'],near:true,offset:10.4,desk:'#093e46',stand:'panorama',flags:2,
    floor:'#dad9cf',pad:'#146cb2',mat:'#c4e6eb',matEdge:'#1889bd',runway:'#d8e6ed'
  },
  'sofia-2017':{
    pair:-10.8,lanes:['mini','ice'],near:true,offset:-8.4,leftLanding:true,sameEnd:true,
    divider:'judges',desk:'#68182b',stand:'tricolour',
    mat:'#b7d6ec',floor:'#b2b3bb',pad:'#1266ac'
  },
  'odense-2015':{
    pair:10.6,lanes:['mini','red'],near:true,offset:11.4,sameEnd:true,desk:'#191a26',stand:'lightGrid',flags:1,
    floor:'#c4c1b5',mat:'#becee1',matEdge:'#283c77',seats:['#a58b52','#b68a4f']
  },
  'daytona-beach-2014':{
    pair:-11.6,lanes:['ice','mini'],desk:'#24222b',stand:'raceway',flags:1,
    mat:'#466eb0',matEdge:'#303f7c',floor:'#b1ada5',runway:'#3682b7'
  },
  'sofia-2013':{
    pair:11.6,lanes:['mini','ice'],desk:'#921f3d',stand:'sofia',
    mat:'#cbdeea',floor:'#c4303d',runway:'#eee9e3'
  },
  'birmingham-2011':{
    pair:10.9,lanes:['mini'],near:true,offset:-2.4,leftLanding:true,divider:'judges',desk:'#161e3c',stand:'indoor',
    pad:'#bc273b',mat:'#f0e4cf',matEdge:'#b5283d',floor:'#1a4aaf',runway:'#b32639',
    landing:'#ac2738',zoneB:'#f3e8cc'
  },
  'portimao-2026':{
    pair:-10.8,lanes:['mini','ice'],near:true,offset:-10.2,leftLanding:true,desk:'#ff9a78',stand:'barrel',
    floor:'#efd9d2',pad:'#173f89',mat:'#cbdbed',runway:'#c2def2'
  },
  'guimaraes-2024':{
    pair:12.4,lanes:['mini','ice'],desk:'#131e4d',stand:'multiusos',leftLanding:true,
    floor:'#5378b0',mat:'#cbe2f3',runway:'#e8edf2'
  },
  'rimini-2022':{
    pair:11.2,lanes:['ice','mini'],desk:'#6268a4',stand:'clerestory',flags:1,
    floor:'#9f6eb3',mat:'#a3d6eb',matEdge:'#a4cf3c',runway:'#accee4'
  },
  'sochi-2021':{
    pair:-11.6,lanes:[],desk:'#476ba7',stand:'iceberg',flags:1,
    floor:'#c3deeb',mat:'#c2e9f3',seats:['#195189','#b3d6ee','#2275bb','#dde8ef']
  },
  'baku-2018':{
    pair:12.3,lanes:['mini','red'],desk:'#145268',stand:'baku',flags:1,leftLanding:true,
    covers:[-10.09,10.09],coverWidth:7.46,
    floor:'#8295a3',mat:'#a5d4ec',runway:'#abd3eb'
  },
  'valladolid-2016':{
    pair:-11.5,lanes:['mini','blue'],desk:'#184273',stand:'pisuerga',flags:1,
    floor:'#cecdd0',mat:'#babec4',pad:'#164baf',seats:['#77346b','#772d65','#683363']
  },
  'guimaraes-2014':{
    pair:11.3,lanes:[],desk:'#256441',stand:'wood',seats:['#1c493a','#263c3b'],
    floor:'#e5d9be',pad:'#c13846',mat:'#eadac4',matEdge:'#ae2737',runway:'#bb293d',
    landing:'#245baf',zoneB:'#f7e2ae'
  },
  'st-petersburg-2012':{
    pair:0,lanes:['green'],desk:'#273d6d',stand:'orange',
    floor:'#a9c3d2',pad:'#4674c9',mat:'#dce4f2',matEdge:'#234479',seats:['#b75c35','#d67f4c']
  }
}

export function eventFloor(entry){
  const floor=entry&&floors[entry.id]
  return floor?{...entry,...floor}:entry
}

// Each column shares the 2 m strip of foam at the back of the first
// trampoline. Its other side is the front edge of the second trampoline.
export const rowSpacing=5.10
const halfDeck=5.84

// The playable deck already has eight 1.46 m panels. Cut the facing
// column to meet its edge. On Double Mini both columns are scenery
// and meet halfway. A wider aisle leaves the carpet visible.
export function matEdges(plan,i){
  const x=plan.columns[i],other=plan.columns[1-i]
  if(other===undefined||(!plan.mini&&i===0))return [-halfDeck,halfDeck]
  const distance=Math.abs(other-x)
  const facing=Math.min(halfDeck,plan.mini?distance/2:distance-halfDeck)
  return other<x?[-facing,halfDeck]:[-halfDeck,facing]
}

// The active apparatus never moves. The run-up and track are low enough
// to leave the side sightline open. The end camera sees the near lanes
// on the left, the far lanes on the right.
export function layout(entry,sport){
  const {pair,lanes}=entry
  const mini=sport==='dmt',reverse=lanes[0]==='mini',judges=entry.divider==='judges'
  const track=lanes.find(name=>name!=='mini')
  const between=judges||(!reverse&&track)
  const beds=[]
  const centre=mini?(pair?Math.abs(pair)/2-2.4:1.4):0
  const z=mini?between?-8.05:-6.56:0
  const columns=[centre]
  if(pair)columns.push(mini?centre-Math.abs(pair):pair)
  for(const x of columns){
    if(mini||x!==0)beds.push({x,z})
    beds.push({x,z:z-rowSpacing})
  }
  // The Double Mini player always runs left to right. Most tracks
  // finish at the opposite end. The Odense and Sofia views show both
  // landings together. Allow a wider aisle for a judging table.
  const direction=mini||!entry.leftLanding?1:-1
  const finish=!lanes.includes('mini')?1:entry.sameEnd?direction:-direction
  const aisle=judges?8.66:6.24
  let strip=null,secondary=null
  if(mini){
    if(track)strip=reverse?4.65:-3.57
  }else if(entry.near){
    if(track)strip=reverse?aisle+3.94:5.74
    secondary=reverse?aisle:9.65
  }else{
    if(track)strip=reverse?-14.02:-9.96
    if(lanes.includes('mini'))secondary=reverse?-10.41:-13.47
  }
  return {beds,mini,columns,z,track,judges,finish,strip,secondary}
}
