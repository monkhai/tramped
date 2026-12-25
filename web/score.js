import {skillLabel} from './skills.js'

// Free Play scoring is specific to Tramped. Flight decides whether a landing
// succeeded and reports actual turns and shape, regardless of key presses.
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
function trick(landing){
  const {ok,flip,twist,direction,shape,from='feet',to='feet'}=landing
  if(!ok)return {label:'Missed landing',points:0}
  const drop=from!=='feet'||to!=='feet'
  const quarters=drop?Math.round(flip*4):4*Math.round(flip)
  const flips=Math.floor(quarters/4),twistQuarters=Math.round(twist*4)
  const folded=shape==='tuck'||shape==='pike'
  const namedShape=folded||shape==='puck'
  // The plain quarter-turn recovery is free. A full somersault is
  // still required for the extra somersault + twist bonus.
  if(drop&&to==='feet'&&quarters===1&&!twistQuarters&&!folded)return {label:'Return to feet',points:0}
  const points=25*(quarters+twistQuarters)+(folded?25:0)+(flips&&twistQuarters?50:0)
  if(!points&&!drop)return {label:'Plain bounce',points:0}
  const skill=skillLabel(landing)
  if(skill)return {label:skill,points}
  const parts=[]
  if(drop){
    const name=dropName(from,to,quarters,direction,twistQuarters)
    parts.push(namedShape?name+' ('+shape+')':name)
  }else if(flips){
    const count=['','','double ','triple '][flips]??flips+'× '
    parts.push(count+direction+' '+(namedShape?shape:'layout'))
  }else if(namedShape)parts.push(twistQuarters?shape:shape+' jump')
  if(twistQuarters)parts.push(twistName(twistQuarters))
  return {label:capitalise(parts.join(' + ')),points}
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
    this.key='tramped.free-play.best.v1.'+minutes
    this.best=this.readBest()
    this.score=0
    this.remaining=minutes?60*minutes:Infinity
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
    const {label,points}=trick(event)
    // A scoring trick directly after another earns one 10-point link.
    const award=points&&this.chain?points+10:points
    this.chain=points?this.chain+1:0
    this.last={label,points:award}
    if(award)this.recentSkills=[{...this.last,chain:this.chain},...this.recentSkills].slice(0,10)
    this.score+=award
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
