// The poster and the game-to-game links share the browser's primary input.
export const key = 'tramped.home.v1'
export const arenaKey = 'tramped.arena.v1'

export function readOptions() {
  try { return JSON.parse(localStorage.getItem(key)) ?? {} }
  catch { return {} }
}

export function doubleMiniPath() {
  return matchMedia('(pointer: coarse)').matches ? '/dmt/touch.html' : '/dmt/'
}

export function readArena() {
  try { return localStorage.getItem(arenaKey) }
  catch { return null }
}

export function saveArena(id) {
  try { localStorage.setItem(arenaKey, id) }
  catch { /* The arena is still carried in the game links. */ }
}
