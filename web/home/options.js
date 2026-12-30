// The poster and the game-to-game links share player preferences.
export const key = 'tramped.home.v1'
export const arenaKey = 'tramped.arena.v1'
export const athleteKey = 'tramped.athlete.v1'

export function readOptions() {
  try { return JSON.parse(localStorage.getItem(key)) ?? {} }
  catch { return {} }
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

// The site builder versions these two image collections separately.
export function pictureUrl(file) {
  return '/assets/' + file + (typeof __ASSETS__ === 'undefined' ? '' : __ASSETS__)
}

export function posterUrl(pose, athlete) {
  return pictureUrl(pose + (athlete === 'female' ? '-female' : '') + '.webp')
}

export function previewUrl(id, sport, view) {
  return '/arenas/' + id + '-' + sport + '-' + view + '.webp' +
    (typeof __PREVIEWS__ === 'undefined' ? '' : __PREVIEWS__)
}

export function viewerOptions(params, athlete, poses) {
  const pose = params.get('pose')
  const linked = Object.hasOwn(poses, pose)
  // Only the men's kit has source paintings. Remember the preference
  // across an athlete swap without fetching a hidden comparison.
  const compareArt = params.has('compare') ? params.get('compare') !== '0' : linked && athlete !== 'female'
  return {name:linked ? pose : 'standing', compareArt, compare:compareArt && athlete !== 'female'}
}

export function athleteUrl(url, athlete) {
  const next = new URL(url)
  if (athlete === 'female' || readAthlete('') === 'female') next.searchParams.set('athlete', athlete)
  else next.searchParams.delete('athlete')
  return next
}
