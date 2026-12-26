import {key, readOptions, doubleMiniPath, arenaKey, readArena, saveArena,
  athleteKey, readAthlete, athleteUrl} from './options.js'
import {arenaById, arenaUrl} from '../arenas/catalog.js'
import {venueBrowser} from './venues.js'
import {wardrobe,readLeotard,saveLeotard,leotardKey,leotardUrl} from '../arenas/wardrobe.js'

const sound = document.querySelector('#sound')
const soundIcons = document.querySelectorAll('.sound-icon')
const audio = document.querySelector('#audio')
const reduce = document.querySelector('#reduce')
const settings = document.querySelector('#settings')
const dialog = document.querySelector('#preferences')
const athletes = dialog.querySelector('form').elements.athlete
const trampoline = document.querySelector('.trampoline')
const mini = document.querySelector('.mini')
const diving = document.querySelector('.diving')
const posters = [...document.querySelectorAll('.poster')]
const coarse = matchMedia('(pointer: coarse)')
const requested = () => new URLSearchParams(location.search).get('arena')
let arena = arenaById(requested() ?? readArena())
let athlete = readAthlete()
let leotard = readLeotard(location.search)
let showLeotard
function equip(entry) {
  leotard = entry
  saveLeotard(entry)
  try { history.replaceState(history.state, '', leotardUrl(location.href, entry)) }
  catch { /* Game links still include the selected leotard. */ }
  updateGames()
  note(460)
}
const venues = venueBrowser(entry => {
  arena = entry
  saveArena(entry.id)
  try { history.replaceState(history.state, '', arenaUrl(location.href, entry)) }
  catch { /* Restricted web views can block history changes. */ }
  updateGames()
  note(460)
})

function updateGames() {
  const suffix = leotardUrl(athleteUrl(arenaUrl(new URL('/', location.href), arena), athlete), leotard).search
  trampoline.href = '/trampoline.html' + suffix
  mini.href = doubleMiniPath() + suffix
  // The pool has its own setting. Keep the selected athlete and kit.
  const pool = leotardUrl(athleteUrl(new URL('/diving/', location.href), athlete), leotard)
  diving.href = pool.pathname + pool.search
  for (const poster of posters) {
    const img = poster.querySelector('.athlete')
    const src = '/assets/' + img.dataset.pose + (athlete === 'female' ? '-female' : '') + '.webp'
    if (img.getAttribute('src') !== src) img.src = src
  }
  athletes.value = athlete
  if (dialog.open) {
    venues.showCurrent(arena, leotard, athlete)
    showLeotard(leotard, athlete)
  }
}

function applyOptions() {
  sound.setAttribute('aria-pressed', String(audio.checked))
  for (const icon of soundIcons) icon.setAttribute('href', audio.checked ? '#speaker' : '#muted')
  document.body.classList.toggle('reduce', reduce.checked)
}

function restore() {
  const options = readOptions()
  audio.checked = options.audio !== false
  reduce.checked = options.reduce === true
  applyOptions()
}

let context
function note(pitch) {
  if (!audio.checked || !window.AudioContext) return
  try {
    context ??= new AudioContext()
    if (context.state === 'suspended') context.resume().catch(() => {})
    const t = context.currentTime
    const wave = context.createOscillator(), volume = context.createGain()
    wave.frequency.setValueAtTime(pitch, t)
    wave.frequency.exponentialRampToValueAtTime(pitch * 1.42, t + .085)
    volume.gain.setValueAtTime(.001, t)
    volume.gain.exponentialRampToValueAtTime(.08, t + .008)
    volume.gain.exponentialRampToValueAtTime(.001, t + .13)
    wave.connect(volume).connect(context.destination)
    wave.start(t)
    wave.stop(t + .14)
  } catch { /* Audio is optional, including on restricted WebViews. */ }
}

function save() {
  applyOptions()
  note(460)
  try {
    localStorage.setItem(key, JSON.stringify({
      audio: audio.checked, reduce: reduce.checked
    }))
  } catch { /* Changes still apply to the open menu. */ }
}

sound.addEventListener('click', () => {
  audio.checked = !audio.checked
  save()
})
settings.addEventListener('click', () => {
  note(370)
  showLeotard ??= wardrobe(document.querySelector('#choose-leotard'),equip)
  showLeotard(leotard, athlete)
  venues.showCurrent(arena, leotard, athlete)
  dialog.showModal()
})
dialog.addEventListener('change', e => {
  if (e.target.name !== 'athlete') return save()
  athlete = athletes.value
  try { localStorage.setItem(athleteKey, athlete) }
  catch { /* Links still carry the current selection. */ }
  try { history.replaceState(history.state, '', athleteUrl(location.href, athlete)) }
  catch { /* Restricted web views can block history changes. */ }
  updateGames()
  note(460)
})
coarse.addEventListener('change', updateGames)
window.addEventListener('storage', e => {
  if (e.key === key) restore()
  if (e.key === athleteKey && !new URLSearchParams(location.search).has('athlete')) {
    athlete = readAthlete()
    updateGames()
  }
  if (e.key === leotardKey) {
    leotard = readLeotard(location.search)
    updateGames()
  }
  if (e.key === arenaKey && !requested()) {
    arena = arenaById(e.newValue)
    updateGames()
  }
})

// Keep ordinary link behavior for keyboard, middle click and open in new tab.
for (const poster of posters) {
  poster.addEventListener('click', e => {
    if (e.metaKey || e.altKey || e.shiftKey || e.ctrlKey) return
    note(poster === mini ? 440 : poster === diving ? 550 : 330)
    poster.setAttribute('aria-busy', 'true')
  })
}
window.addEventListener('keydown', e => {
  if (dialog.open || e.metaKey || e.altKey || e.ctrlKey) return
  const index = posters.indexOf(document.activeElement)
  if (['ArrowLeft', 'ArrowUp'].includes(e.key)) posters[Math.max(0,index-1)].focus()
  if (['ArrowRight', 'ArrowDown'].includes(e.key)) posters[Math.min(posters.length-1,Math.max(0,index)+1)].focus()
})
window.addEventListener('pageshow', e => {
  for (const poster of posters) poster.removeAttribute('aria-busy')
  if (e.persisted) {
    arena = arenaById(requested() ?? readArena())
    athlete = readAthlete()
    leotard = readLeotard(location.search)
    updateGames()
    restore()
  }
})
updateGames()
restore()
document.querySelector('main').inert = false
