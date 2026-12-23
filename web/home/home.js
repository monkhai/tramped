import {key, readOptions, doubleMiniPath} from './options.js'

const sound = document.querySelector('#sound')
const soundIcons = document.querySelectorAll('.sound-icon')
const audio = document.querySelector('#audio')
const reduce = document.querySelector('#reduce')
const settings = document.querySelector('#settings')
const dialog = document.querySelector('#preferences')
const controls = dialog.querySelector('form').elements.controls
const controlsNote = document.querySelector('#controls-note')
const mini = document.querySelector('.mini')
const posters = [...document.querySelectorAll('.poster')]
const coarse = matchMedia('(pointer: coarse)')
const arena = new URLSearchParams(location.search).get('arena')
const suffix = arena ? '?arena=' + encodeURIComponent(arena) : ''
if (arena) document.querySelector('.trampoline').href = '/trampoline.html' + suffix

function applyOptions() {
  sound.setAttribute('aria-pressed', String(audio.checked))
  for (const icon of soundIcons) icon.setAttribute('href', audio.checked ? '#speaker' : '#muted')
  document.body.classList.toggle('reduce', reduce.checked)
  const path = doubleMiniPath(controls.value)
  mini.href = path + suffix
  const hint = path === '/dmt/touch.html'
    ? 'Tap Run, then Jump when the marker enters the green band.'
    : 'Press Space to run, then again to jump in the green band.'
  if (controlsNote.textContent !== hint) controlsNote.textContent = hint
}

function restore() {
  const options = readOptions()
  if (['auto', 'touch', 'keyboard'].includes(options.controls)) controls.value = options.controls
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
      audio: audio.checked, reduce: reduce.checked, controls: controls.value
    }))
  } catch { /* Changes still apply to the open menu. */ }
}

sound.addEventListener('click', () => {
  audio.checked = !audio.checked
  save()
})
settings.addEventListener('click', () => {
  note(370)
  dialog.showModal()
})
dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close() })
dialog.addEventListener('change', save)
coarse.addEventListener('change', applyOptions)
window.addEventListener('storage', e => { if (e.key === key) restore() })

// Keep ordinary link behavior for keyboard, middle click and open in new tab.
for (const poster of posters) {
  poster.addEventListener('click', e => {
    if (e.metaKey || e.altKey || e.shiftKey || e.ctrlKey) return
    note(poster === mini ? 440 : 330)
    poster.setAttribute('aria-busy', 'true')
  })
}
window.addEventListener('keydown', e => {
  if (dialog.open || e.metaKey || e.altKey || e.ctrlKey) return
  if (['ArrowLeft', 'ArrowUp'].includes(e.key)) posters[0].focus()
  if (['ArrowRight', 'ArrowDown'].includes(e.key)) posters[1].focus()
})
window.addEventListener('pageshow', e => {
  for (const poster of posters) poster.removeAttribute('aria-busy')
  if (e.persisted) restore()
})
restore()
