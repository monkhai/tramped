// The poster and the game-to-game links use the same Double Mini controls.
export const key = 'tramped.home.v1'

export function readOptions() {
  try { return JSON.parse(localStorage.getItem(key)) ?? {} }
  catch { return {} }
}

export function doubleMiniPath(controls = readOptions().controls) {
  const touch = controls === 'touch' || (controls !== 'keyboard' && matchMedia('(pointer: coarse)').matches)
  return touch ? '/dmt/touch.html' : '/dmt/'
}
