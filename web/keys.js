// The simulation and touch pads always receive these action IDs. A binding
// associates the physical key (KeyboardEvent.code) with one of those IDs.
export const actions=Object.freeze({
  Space:'Jump',KeyA:'Puck',KeyS:'Tuck',KeyD:'Pike',KeyF:'Layout',
  ArrowLeft:'Flip left',ArrowRight:'Flip right',ArrowUp:'Twist',
  KeyR:'Recenter',KeyC:'Camera'
})
const ids=Object.keys(actions)
const arrow={ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→'}
export const label=code=>arrow[code]||code.replace(/^(Key|Digit)/,'')
export const standard=Object.freeze(Object.fromEntries(ids.map(k=>[k,k])))
export const bindable=code=>typeof code==='string'&&/^(Key[A-Z]|Digit[0-9]|Arrow(Up|Down|Left|Right)|Space)$/.test(code)
export function restoreBindings(map){
  if(map&&!Object.hasOwn(map,'KeyA')){
    const used=Object.values(map)
    const puck=Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ',letter=>'Key'+letter)
      .find(code=>!used.includes(code))
    map={...map,KeyA:puck}
  }
  if(!map||!ids.every(k=>bindable(map[k]))||new Set(ids.map(k=>map[k])).size!==ids.length)
    return {...standard}
  return Object.fromEntries(ids.map(k=>[k,map[k]]))
}
export const lookup=(map,code)=>ids.find(action=>map[action]===code)
export function assign(map,action,code){
  if(!ids.includes(action)||!bindable(code))throw new RangeError('Unsupported key')
  const next={...map},other=lookup(map,code)
  if(other)next[other]=map[action]
  next[action]=code
  return next
}
