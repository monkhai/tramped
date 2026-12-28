import {skillLabel} from './skills.js'
import {elementDifficulty,judgedHalfTwists} from './difficulty.js'

// Flight decides whether a landing succeeded and reports the turns and shape.
export const formatDifficulty=tenths=>(tenths/10).toFixed(1)
const capitalise=s=>s[0].toUpperCase()+s.slice(1)
const twistNames={1:'quarter twist',2:'half twist',3:'¾ twist',4:'full twist',6:'1½ twists',8:'double twist'}
function twistName(quarters){
  return twistNames[quarters]??quarters/4+' twists'
}
function dropName(from,to,quarters,direction,twistQuarters){
  if(!quarters)return from===to?to+' bounce':from+' to '+to
  if(quarters===1)return from==='feet'?to+' drop':'return to feet'
  // A named exit needs the correct takeoff surface, direction and amount
  // of rotation. Give twisting variations a literal description.
  if(to==='feet'&&!twistQuarters){
    if(from==='front'&&quarters===5&&direction==='back')return 'Cody'
    if(from==='back'&&quarters===3&&direction==='back')return 'back pullover'
    if(from==='back'&&quarters===5&&direction==='front')return 'ball out'
  }
  const count=(Math.floor(quarters/4)||'')+['','¼','½','¾'][quarters%4]
  return count+' '+direction+' to '+to
}
export function scoreElement(landing){
  const {ok,flip,twist,direction,shape,from='feet',to='feet'}=landing
  if(!ok)return {label:'Missed landing',difficulty:0}
  const drop=from!=='feet'||to!=='feet'
  const quarters=drop?Math.round(flip*4):4*Math.round(flip)
  const flips=Math.floor(quarters/4),twistQuarters=Math.round(twist*4)
  const folded=shape==='tuck'||shape==='pike'||shape==='straddle'
  const namedShape=folded||shape==='puck'
  const shapedJumpOrSeatDrop=twist===0&&from==='feet'&&(to==='seat'||to==='feet'&&folded)
  const difficulty=elementDifficulty(quarters,judgedHalfTwists(twist),shape==='pike'||shape==='straight',
    direction==='back',shapedJumpOrSeatDrop)
  if(!drop&&!quarters&&!twistQuarters&&!difficulty)return {label:'Plain bounce',difficulty}
  const skill=skillLabel(landing)
  if(skill)return {label:skill,difficulty}
  const parts=[]
  if(drop){
    const name=dropName(from,to,quarters,direction,twistQuarters)
    parts.push(namedShape?name+' ('+shape+')':name)
  }else if(flips){
    const count=['','','double ','triple '][flips]??flips+'× '
    parts.push(count+direction+' '+(namedShape?shape:'layout'))
  }else if(namedShape)parts.push(twistQuarters?shape:shape+' jump')
  if(twistQuarters)parts.push(twistName(twistQuarters))
  return {label:capitalise(parts.join(' + ')),difficulty}
}

function localScores(){
  try{return globalThis.localStorage}catch{return null}
}

export class Score {
  constructor({storage=localScores(),minutes=0,demo=false}={}){
    this.storage=storage
    this.records=new Map()
    this.reset({minutes,demo})
  }
  readBest(){
    const best=this.records.get(this.minutes)||0
    try{
      const saved=Number(this.storage?.getItem(this.key))
      if(Number.isSafeInteger(saved)&&saved>best)this.records.set(this.minutes,saved)
    }catch{/* A file URL can deny reads even if storage exists. */}
    return this.records.get(this.minutes)||0
  }
  reset({minutes=this.minutes,demo=this.demo}={}){
    if(![0,1,3,5].includes(minutes))throw new RangeError('Expected 0, 1, 3 or 5 minutes')
    this.minutes=minutes
    this.demo=demo
    this.key='tramped.free-play.difficulty.v1.'+minutes
    this.best=this.readBest()
    this.score=0
    this.remaining=minutes?60*minutes:Infinity
    this.skillHistory=[]
    this.recenter()
  }
  recenter(){
    this.recentSkills=[]
    this.chain=0
    this.last=null
    this.jump=0
  }
  get ended(){return this.remaining===0}
  // Only pass elapsed play time. The caller owns pausing and resuming.
  advance(seconds){
    if(!Number.isFinite(seconds)||seconds<0)throw new RangeError('Expected nonnegative seconds')
    this.remaining-=seconds
    if(this.remaining<1e-9)this.remaining=0
  }
  // It is safe to call this each frame with Flight.lastLanding.
  land(event){
    if(!event||this.ended||event.jump<=this.jump)return null
    this.jump=event.jump
    this.last=scoreElement(event)
    const {difficulty}=this.last
    const skill=difficulty>0||event.ok&&Math.round(event.twist*4)>0
    this.chain=skill?this.chain+1:0
    if(skill){
      // Recenter starts a new attempt without erasing the pause history.
      const entry={...this.last,number:(this.recentSkills.at(-1)?.number??0)+1}
      this.skillHistory.push(entry)
      this.recentSkills=[...this.recentSkills.slice(-9),entry]
    }
    this.score+=difficulty
    if(!this.demo&&this.score>this.best){
      this.best=this.readBest()
      if(this.score>this.best){
        this.best=this.score
        this.records.set(this.minutes,this.best)
        try{this.storage?.setItem(this.key,String(this.best))}catch{/* Keep the in-memory record. */}
      }
    }
    return this.last
  }
}
