// The simulation and touch pads always receive these action IDs. A binding
// associates the physical key (KeyboardEvent.code) with one of those IDs.
export const actions=Object.freeze({
  Space:'Jump',KeyS:'Tuck',KeyD:'Pike',KeyF:'Layout',
  ArrowLeft:'Flip left',ArrowRight:'Flip right',ArrowUp:'Twist',
  KeyR:'Recenter',KeyC:'Camera'
})
const ids=Object.keys(actions)
const arrow={ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→'}
export const label=code=>arrow[code]||code.replace(/^(Key|Digit)/,'')
export const standard=Object.freeze(Object.fromEntries(ids.map(k=>[k,k])))
export const bindable=code=>typeof code==='string'&&/^(Key[A-Z]|Digit[0-9]|Arrow(Up|Down|Left|Right)|Space)$/.test(code)
export function restoreBindings(map,exitEnabled=false){
  if(!map||!ids.every(k=>bindable(map[k]))||new Set(ids.map(k=>map[k])).size!==ids.length)
    map=standard
  const restored=Object.fromEntries(ids.map(k=>[k,map[k]]))
  if(exitEnabled){
    // Keep the exit action ID used by recorded runs. If an older key map
    // already uses A, give Exit a free key without displacing that action.
    const used=new Set(Object.values(restored))
    restored.Shift=[map.Shift,'KeyA',...ids].find(code=>bindable(code)&&!used.has(code))
  }
  return restored
}
export function lookup(map,code){
  return Object.keys(map).find(action=>map[action]===code)
}
export function assign(map,action,code){
  if(!Object.hasOwn(map,action)||!bindable(code))throw new RangeError('Unsupported key')
  const next={...map},other=lookup(map,code)
  if(other)next[other]=map[action]
  next[action]=code
  return next
}
