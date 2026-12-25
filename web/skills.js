const tau=2*Math.PI
export const noSomersaults=Object.freeze([])

// Interpolate yaw at each completed 360°. Copy on crossing so the input
// clock's shallow checkpoints keep the samples from their own tick.
export function sampleSomersaults(samples,fromAngle,toAngle,fromTwist,toTwist){
  const next=samples.length+1
  const end=Math.abs(toAngle)/tau
  if(end<next)return samples
  const start=Math.abs(fromAngle)/tau
  if(start>=end)return samples
  const updated=samples.slice()
  for(let turn=next;turn<=end;turn++){
    const fraction=Math.max(0,(turn-start)/(end-start))
    updated.push(fromTwist+fraction*(toTwist-fromTwist))
  }
  return Object.freeze(updated)
}

const counts=['','','Double','Triple','Quad']
const backSingles={2:'Full',4:'Double full',6:'Triple full',8:'Quad full'}
const frontSingles={1:'Barani',3:'Rudy',5:'Randy',7:'Adolph'}
const twistWords=['','half','full','full half','double full','double full half','triple full','triple full half']
function twistWord(halves,forward){
  // Keep "half" in established compounds such as half in half out.
  if(forward&&halves>1&&frontSingles[halves])return frontSingles[halves]
  return twistWords[halves]||halves/2+' twists'
}
const capitalise=s=>s[0].toUpperCase()+s.slice(1)

export function saltoName({flip,twist,direction,from='feet',to='feet',ok=true},samples=noSomersaults){
  if(!ok||from!=='feet'||to!=='feet'||!direction)return ''
  const flips=Math.round(flip),quarters=Math.round(twist*4)
  if(flips<1||quarters%2)return ''
  const halves=quarters/2
  const back=direction==='back'
  if(flips===1)return (back?backSingles:frontSingles)[halves]??''
  const count=counts[flips]??flips+'×'
  const basic=count+' '+direction
  if(!halves)return basic
  if(back&&flips===2&&halves===6)return 'Miller'
  if(back&&flips===2&&halves===8)return 'Miller plus'
  if(samples.length<flips-1)return ''

  // FIG notation counts half twists per somersault. Round cumulative
  // twist at each boundary before subtracting so the parts sum to the total.
  // An exact quarter twist between two half-turn counts is ambiguous.
  const boundaries=samples.slice(0,flips-1)
  if(boundaries.some(turn=>Math.abs(turn*2-Math.floor(turn*2)-.5)<1e-8))return ''
  let previous=0
  const split=Array.from({length:flips},(_,i)=>{
    const cumulative=i===flips-1?halves:Math.round(boundaries[i]*2)
    const part=cumulative-previous
    previous=cumulative
    return part
  })
  if(back&&flips===2){
    if(split.every(part=>part===2))return 'Full full'
    if(split[0]===3&&split[1]===1)return 'Full half Barani out'
  }
  if(back&&flips===3&&split[0]===2&&halves===2)return 'Full in triple'
  if(back&&flips===4&&split[0]===2&&halves===2)return 'Full in quadriff'
  // A front half-out and a back half-out share a split. Keep the direction
  // explicit when the element differs from the usual front/back convention.
  const usualDirection=back===!(halves%2)
  const namedCount=usualDirection?(['','','','Triff','Quadriff'][flips]??basic):basic
  let forward=!back
  const parts=split.flatMap((part,i)=>{
    if(!part)return []
    const word=twistWord(part,forward)
    // An odd number of half twists reverses the athlete's facing for the
    // next somersault even though rotation continues around the same axis.
    if(part%2)forward=!forward
    const phase=i===0?'in':i===flips-1?'out':flips===3?'middle':'in salto '+(i+1)
    return [word+' '+phase]
  })
  if(flips===3&&back&&split.every(part=>part===2))return 'Full full full'
  const placement=parts.join(' ')
  return namedCount?namedCount+' '+placement:capitalise(placement)
}

export function skillLabel({skill,shape}){
  return skill?[skill,shape==='straight'?'layout':shape].filter(Boolean).join(' '):''
}
