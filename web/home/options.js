// The poster and the game-to-game links share the browser's primary input.
export const key = 'tramped.home.v1'
export const arenaKey = 'tramped.arena.v1'
export const athleteKey = 'tramped.athlete.v1'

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

// A shared link can override the preference without changing it. Carry the
// choice between pages even in browsers that disable local storage.
export function readAthlete(search = location.search) {
  let value = new URLSearchParams(search).get('athlete')
  try { value ??= localStorage.getItem(athleteKey) }
  catch { /* Use the original gymnast on a first visit. */ }
  return value === 'female' ? 'female' : 'male'
}

export function athleteUrl(url, athlete) {
  const next = new URL(url)
  if (athlete === 'female' || readAthlete('') === 'female') next.searchParams.set('athlete', athlete)
  else next.searchParams.delete('athlete')
  return next
}
