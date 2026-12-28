import {stepLabel} from './skills.js'

// Times in ms from the start of each contact or flight. Like the player,
// these examples only have access to the buttons and the pass clock.
export const routines={
  quad:{title:'Quad tuck',shape:'KeyS',open:1230},
  split:{title:'3× pike · ½ in ½ out',shape:'KeyD',entry:1,out:1175,open:1220},
  full:{title:'3× pike · full in',shape:'KeyD',entry:2,open:1470}
}
const worlds={first:{shape:'KeyD',out:1115,open:1160},exits:routines}
const legacyWorlds={...worlds,exits:{...routines,
  puck:{shape:'KeyS',entry:2,open:1165},
  single:{shape:'KeyS',entry:2,open:1165,chargeAt:1585}
}}

// Archived trials keep their own example inputs, including the pike Rudy.
const previous={
  first:{shape:'KeyD',out:1130,open:1175},
  rudy:{shape:'KeyF',fold:110,foldKey:'KeyD',out:815,open:1315},
  exits:{
    quad:{shape:'KeyS',open:1465},
    split:{shape:'KeyD',entry:1,out:1250,open:1295},
    full:{shape:'KeyD',entry:2,open:1465},
    puck:{shape:'KeyA',entry:2,open:1170},
    single:{shape:'KeyA',entry:2,open:1100,chargeAt:1585}
  }
}
const version5={
  first:{shape:'KeyD',out:1400,open:1445},
  rudy:{shape:'KeyF',fold:30,foldKey:'KeyS',out:1090,open:1445},
  exits:{
    quad:{shape:'KeyS',open:1555},
    split:{shape:'KeyD',entry:1,out:1315,open:1360},
    full:{shape:'KeyD',entry:2,open:1640},
    puck:{shape:'KeyA',entry:2,open:1510},
    single:{shape:'KeyA',entry:2,open:1295,chargeAt:1585}
  }
}
const version6={
  first:{shape:'KeyD',out:1410,open:1455},
  rudy:{shape:'KeyF',fold:10,foldKey:'KeyS',out:1095,open:1445},
  exits:version5.exits
}
const version7={
  ...version6,
  first:{shape:'KeyF',fold:100,foldKey:'KeyD',out:1350,open:1500}
}
const version8={
  first:version7.first,
  rudy:{...version7.rudy,out:1090},
  exits:{
    quad:{shape:'KeyS',open:1535},
    split:{shape:'KeyD',entry:1,out:1280,open:1325},
    full:{shape:'KeyD',entry:2,open:1620},
    puck:{shape:'KeyA',entry:2,open:1495},
    single:version7.exits.single
  }
}
const archived={3:previous,4:previous,5:version5,6:version6,7:version7,8:version8,9:version8}
const trial={
  first:{shape:'KeyF',fold:100,foldKey:'KeyD',out:1195,open:1345},
  rudy:{shape:'KeyF',fold:10,foldKey:'KeyS',out:1005,open:1360},
  exits:{
    quad:{shape:'KeyS',open:1560},
    split:{shape:'KeyD',entry:1,out:1390,open:1435},
    full:{shape:'KeyD',entry:2,open:1630},
    puck:{shape:'KeyA',entry:2,open:1305},
    single:{shape:'KeyA',entry:2,open:1195,chargeAt:1585}
  }
}
export function worldsExample(g){
  const dismount=g.nextLeg==='Dismount'
  const profile=g.trial?(archived[g.settings.rotationVersion]??trial):g.legacyPuck?legacyWorlds:worlds
  const {first,rudy,exits}=profile
  const routine=g.settings.routine
  const exit=(g.legacyPuck||Object.hasOwn(routines,routine)?exits[routine]:null)??exits.quad
  const mount=rudy&&g.settings.routine==='rudy'?rudy:first
  const skill=dismount?exit:mount
  const t=Math.round(g.t*1000)
  if(g.phase==='ready')g.press('Space')
  else if(g.phase==='run'&&g.x>=-3.85)g.release('Space')
  else if(g.phase==='hurdle'&&t===40)g.press('ArrowRight')
  else if(g.phase==='bed'){
    if(t===60){
      g.release('ArrowRight')
      g.press(skill.shape)
    }
    if(skill.entry&&t===115)g.press('ArrowUp')
    if(skill.entry&&t===165)g.release('ArrowUp')
  }else if(g.phase==='air'){
    if(!dismount&&t===(exit.chargeAt??1195))g.press('ArrowRight')
    if(skill.entry===2&&t===75)g.press('ArrowUp')
    if(skill.entry===2&&t===130)g.release('ArrowUp')
    if(skill.fold){
      // Keep F down through the fold and all the twist taps. Release
      // the fold during the last tap, then release F to open.
      if(t===skill.fold)g.press(skill.foldKey)
      if(t===skill.out+(skill===rudy?240:45))g.release(skill.foldKey)
    }
    if(skill===rudy){
      if(t===skill.out+100||t===skill.out+200)g.press('ArrowUp')
      if(t===skill.out+155||t===skill.out+255)g.release('ArrowUp')
    }
    if(t===skill.out)g.press('ArrowUp')
    if(t===skill.open)g.release(skill.shape)
    if(skill.out&&t===skill.out+55)g.release('ArrowUp')
  }
}

// Position within the somersault matters. Two half turns in the first
// flip and a half on either end have the same total yaw.
export function skillName(s,compact=false){
  if(Math.round(s.twist*4)%2)return stepLabel(s)
  const n=Math.round(s.flip),half=Math.round(2*s.twist)
  const plain=half===1?'½ twist':half?half/2+' twist':''
  if(!n)return plain||(compact?'Straight':'Straight jump')
  let turn=compact?(half===1?'½ out':half?'+ '+plain:''):plain
  if(n===1&&half===2&&s.halves&&s.shape==='puck')turn='full twist'
  if(n>=2&&half&&s.halves?.length===half){
    const entry=s.halves.filter(h=>h.at<1).length
    const exit=s.halves.filter(h=>h.at>=n-1).length
    const count=k=>k===1?'½':k===2?'full':''
    if(entry+exit===half&&entry<=2&&exit<=2)
      turn=[entry&&count(entry)+' in',exit&&count(exit)+' out'].filter(Boolean).join(' ')
  }
  const direction=s.direction==='back'?'Back':'Front'
  const shape=s.shape==='straight'?'layout':s.shape
  return [n>1?n+'×':'',compact?direction.toLowerCase():direction,shape,turn].filter(Boolean).join(' ')
}

// Describe the completed attempt without prescribing the next input.
export function passDetails(s,compact=false){
  if(s.result.ok)return s.steps.filter(k=>k.leg!=='Entry').map(k=>skillName(k,compact)).join('  /  ')
  if(s.reason&&s.reason!==s.result.message)return s.reason
  if(s.result.message.startsWith('Hurdle')&&s.releaseX!=null)
    return (-s.releaseX).toFixed(2)+' m from the bed'
  if(s.result.message==='Twist unfinished')return Math.round(s.twist*360)+'° of twist'
  if(s.result.angle)return Math.round(Math.abs(s.result.angle))+'° of rotation'
  return ''
}
