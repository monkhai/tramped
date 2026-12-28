export const stages=s=>s.ready?'Ready':s.run?'Run-up':s.phase==='hurdle'?'Hurdle':s.ended?'Landing':s.leg
export function available(s,key){
  if(s.ended)return false
  if(s.ready)return key==='Space'
  if(key==='ArrowUp')return s.flight||!!(s.worlds&&(s.settingUp||s.phase==='bed'))
  if(key.startsWith('Arrow'))return !s.worlds||s.canCharge
  return !s.run
}
