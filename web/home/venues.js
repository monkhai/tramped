import {arenas, gym} from '../arenas/catalog.js'
import {badge} from '../arenas/art.js'
import {badgeBook} from '../arenas/badges.js'

const title = arena => arena === gym ? arena.city : arena.city + ' ' + arena.year
const picture = (arena, sport, view) => '/arenas/' + [arena.id, sport, view].join('-') + '.webp'

// A tour through all the full-size <img> sources can leave hundreds of MiB
// in the browser's decoded image cache. Give each visible room a canvas with
// an explicit lifetime instead. The small transparent gymnast stays separate.
async function drawRoom(layer, path) {
  const {node:canvas, request:{signal}} = layer
  try {
    const response = await fetch(path, {signal})
    const bitmap = await createImageBitmap(await response.blob())
    try {
      if (signal.aborted) return
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      canvas.getContext('2d', {alpha:false}).drawImage(bitmap, 0, 0)
      canvas.dataset.src = path
    } finally {
      bitmap.close()
    }
  } catch {
    if (signal.aborted) return
    // Some WebViews can display a WebP but cannot decode it as a bitmap.
    const image = new Image()
    image.draggable = false
    image.onload = () => { image.dataset.src = path }
    image.src = path
    canvas.replaceWith(image)
    layer.node = image
  }
}

export function venueBrowser(choose) {
  const card = document.querySelector('#choose-arena')
  const browser = document.querySelector('#arena-browser')
  const stage = browser.querySelector('.arena-stage')
  const athlete = stage.querySelector('.arena-athlete')
  const rooms = new Map()
  const [back, apparatus, use] = browser.querySelector('.arena-toolbar').children
  const [prevButton, count, nextButton] = browser.querySelector('.arena-paging').children
  const pin = browser.querySelector('.badge')
  const book = badgeBook()
  const wide = matchMedia('(orientation: landscape)')
  let equipped, leotard, layer, index, sport

  function show(image, path) {
    if (image.getAttribute('src') !== path) image.src = path
  }

  function showCurrent(arena, kit, gymnast) {
    layer = gymnast === 'female' ? 'female' : 'athlete'
    equipped = arena
    leotard = kit
    card.querySelector('strong').textContent = title(arena)
    card.querySelector('.venue').textContent = arena.venue
    show(card.querySelector('img'), picture(arena, 'trampoline', 'landscape'))
    show(card.querySelector('.arena-athlete'), picture(kit, 'trampoline', layer))
    if (browser.open) pictures()
  }

  const wrap = i => (i + arenas.length) % arenas.length
  // Move already-decoded neighbours into place. Only the new edge needs a
  // fetch on each swipe. Rotation and close cancel any obsolete requests.
  function display(paths) {
    for (const [path, layer] of rooms) {
      if (paths.includes(path)) continue
      layer.request.abort()
      layer.node.width = 0
      rooms.delete(path)
    }
    const layers = paths.map(path => {
      if (!rooms.has(path)) {
        const layer = {node:document.createElement('canvas'), request:new AbortController()}
        rooms.set(path, layer)
        drawRoom(layer, path)
      }
      return rooms.get(path).node
    })
    stage.replaceChildren(...layers, athlete)
  }

  function pictures() {
    const view = wide.matches ? 'landscape' : 'portrait'
    show(athlete, picture(leotard, sport === 'vault' ? 'dmt' : sport, layer))
    display([index, wrap(index - 1), wrap(index + 1)].map(i => picture(arenas[i], sport, view)))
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
  // Let decoded neighbours go when leaving the full-screen picker.
  browser.onclose = () => {
    if (browser.open) return
    display([])
    athlete.removeAttribute('src')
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
