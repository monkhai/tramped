import {arenas, gym} from '../arenas/catalog.js'
import {badge} from '../arenas/art.js'
import {badgeBook} from '../arenas/badges.js'

const title = arena => arena === gym ? arena.city : arena.city + ' ' + arena.year
const picture = (arena, sport, view) => '/arenas/' + [arena.id, sport, view].join('-') + '.jpg'
const overlay = (athlete, sport, view) => '/arenas/' + [athlete, sport, view].join('-') + '.png'

export function venueBrowser(choose) {
  const card = document.querySelector('#choose-arena')
  const browser = document.querySelector('#arena-browser')
  const stage = browser.querySelector('.arena-stage')
  const [current, previous, next, gymnast] = stage.children
  const [back, apparatus, use] = browser.querySelector('.arena-toolbar').children
  const [prevButton, count, nextButton] = browser.querySelector('.arena-paging').children
  const pin = browser.querySelector('.badge')
  const book = badgeBook()
  const wide = matchMedia('(orientation: landscape)')
  let equipped, index, sport, athlete

  function showCurrent(arena, choice) {
    equipped = arena
    athlete = choice
    card.querySelector('strong').textContent = title(arena)
    card.querySelector('.venue').textContent = arena.venue
    card.querySelector('img').src = picture(arena, 'trampoline', 'landscape')
    card.querySelector('.preview-gymnast').src = overlay(athlete, 'trampoline', 'landscape')
    if (browser.open) pictures()
  }

  const wrap = i => (i + arenas.length) % arenas.length
  function pictures() {
    const view = wide.matches ? 'landscape' : 'portrait'
    current.src = picture(arenas[index], sport, view)
    previous.src = picture(arenas[wrap(index - 1)], sport, view)
    next.src = picture(arenas[wrap(index + 1)], sport, view)
    gymnast.src = overlay(athlete, sport, view)
  }

  function preview(step) {
    index = wrap(index + step)
    const arena = arenas[index]
    pictures()
    browser.querySelector('h2').textContent = title(arena)
    browser.querySelector('.series').textContent = arena.series ?? 'Practice'
    browser.querySelector('.venue').textContent = arena.venue
    pin.hidden = arena === gym
    if (!pin.hidden) {
      pin.src = badge(arena)
      pin.alt = book.has(arena) ? 'Badge earned' : 'Badge available'
      pin.classList.toggle('earned', book.has(arena))
    }
    count.textContent = (index + 1) + ' / ' + arenas.length
    use.setAttribute('aria-label', 'Use ' + title(arena))
  }

  function setSport(value) {
    sport = value
    for (const button of apparatus.children) {
      button.setAttribute('aria-pressed', String(button.dataset.sport === sport))
    }
  }

  card.onclick = () => {
    book.sync()
    index = arenas.indexOf(equipped)
    setSport('trampoline')
    preview(0)
    browser.showModal()
  }
  back.onclick = () => browser.close()
  use.onclick = () => {
    choose(arenas[index])
    browser.close()
  }
  prevButton.onclick = () => preview(-1)
  nextButton.onclick = () => preview(1)
  for (const button of apparatus.children) {
    button.onclick = () => {
      setSport(button.dataset.sport)
      pictures()
    }
  }
  wide.addEventListener('change', () => { if (browser.open) pictures() })
  browser.addEventListener('keydown', e => {
    if (e.metaKey || e.altKey || e.ctrlKey) return
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      preview(e.key === 'ArrowLeft' ? -1 : 1)
    }
  })

  // Move the cut between adjacent rooms. The camera and gymnast stay fixed.
  let start
  stage.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return
    stage.setPointerCapture(e.pointerId)
    start = e.clientX
  }
  stage.onpointermove = e => {
    if (e.isPrimary && stage.hasPointerCapture(e.pointerId)) stage.style.setProperty('--drag', e.clientX - start + 'px')
  }
  stage.onpointerup = e => {
    if (!e.isPrimary || !stage.hasPointerCapture(e.pointerId)) return
    const distance = e.clientX - start
    if (Math.abs(distance) > Math.min(64, stage.clientWidth * .14)) preview(-Math.sign(distance))
  }
  stage.onlostpointercapture = () => stage.style.removeProperty('--drag')
  return {showCurrent}
}
