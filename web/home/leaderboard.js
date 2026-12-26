import {board,score,startLabel} from '../ranked/api.js'

const boards = {
  trampoline:{format:'10-skill routine',art:'tuck',lines:'orbit'},
  dmt:{format:'Two-skill pass',art:'entry',lines:'track'}
}

export function leaderboard(gymnast) {
  const trigger = document.querySelector('#open-leaderboard')
  const dialog = document.querySelector('#leaderboard')
  const find = selector => dialog.querySelector(selector)
  const content = find('.leaderboard-content')
  const buttons = [...dialog.querySelectorAll('[data-board]')]
  const start = find('#leaderboard-start')
  const tbody = find('tbody')
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  const animate = () => !reducedMotion.matches && !document.body.classList.contains('reduce')
  let selected = 'trampoline'
  let motion,closing,revision = 0
  // Public top tens live only on this page. A hover, a tap and the open
  // animation can all share the same read, even on a slow connection.
  const snapshots = new Map()
  function scores(event) {
    let entry = snapshots.get(event)
    if (entry?.pending) return entry.pending
    if (entry?.until>performance.now()) return Promise.resolve(entry.data)
    entry = {data:entry?.data}
    snapshots.set(event,entry)
    entry.pending = board(event).then(data => {
      entry.data = data
      entry.until = performance.now()+5000
      return data
    }).finally(() => { entry.pending = null })
    return entry.pending
  }
  const preload = event => scores(event).catch(() => {})

  function message(text) {
    tbody.replaceChildren()
    const cell = tbody.insertRow().insertCell()
    cell.className = 'board-message'
    cell.colSpan = 3
    cell.textContent = text
  }

  function display(data) {
    tbody.replaceChildren()
    for (const entry of data.entries) {
      const row = tbody.insertRow()
      row.insertCell().textContent = entry.rank
      row.insertCell().textContent = entry.nickname
      row.insertCell().textContent = score(entry.points)
    }
    if (!data.entries.length) message(selected==='trampoline' ?
      'No scores yet. Land ten consecutive skills to be first.' :
      'No scores yet. Land a mount and a dismount to be first.')
    start.disabled = !data.enabled
    start.textContent = data.enabled ? startLabel(selected) : 'Ranked play paused'
  }

  async function load() {
    const version = ++revision
    const {format,art,lines} = boards[selected]
    dialog.dataset.board = selected
    find('.leaderboard-lines').src = '/assets/'+lines+'.svg'
    find('.leaderboard-athlete').src = '/assets/'+art+(gymnast()==='female'?'-female':'')+'.webp'
    find('caption').textContent = format
    for (const button of buttons) button.setAttribute('aria-pressed',String(button.dataset.board===selected))
    start.textContent = startLabel(selected)
    start.disabled = true
    start.onclick = () => {
      const poster = document.querySelector(selected==='dmt'?'.poster.mini':'.poster.trampoline')
      const url = new URL(poster.href)
      url.searchParams.set('ranked','1')
      location.assign(url)
    }
    const previous = snapshots.get(selected)?.data
    if (previous) display(previous)
    else message('Loading scores…')
    try {
      const data = await scores(selected)
      if (revision===version && data!==previous) display(data)
    } catch (error) {
      if (revision!==version) return
      message(error.message)
      start.disabled = false
      start.textContent = 'Retry'
      start.onclick = load
    }
  }

  async function select(next) {
    if (closing) return
    motion?.cancel()
    motion = undefined
    if (next===selected) return
    if (!animate()) {
      selected = next
      return load()
    }
    preload(next)
    const direction = next==='dmt' ? 1 : -1
    const slide = offset => 'translateX('+offset*direction+'px)'
    const outgoing = content.animate([{opacity:1,transform:slide(0)},{opacity:0,transform:slide(-12)}],
      {duration:140,fill:'forwards',easing:'ease-in'})
    motion = outgoing
    await outgoing.finished.catch(() => {})
    if (motion!==outgoing) return
    selected = next
    load()
    outgoing.cancel()
    motion = content.animate([{opacity:0,transform:slide(16)},{opacity:1,transform:slide(0)}],
      {duration:300,easing:'cubic-bezier(.2,.75,.25,1)'})
  }

  function open() {
    load()
    dialog.showModal()
    if (animate()) dialog.animate([{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'none'}],
      {duration:260,easing:'cubic-bezier(.2,.75,.25,1)'})
  }
  async function close() {
    if (closing) return
    revision++
    delete document.documentElement.dataset.boardEntry
    motion?.cancel()
    motion = undefined
    if (animate()) {
      const {opacity,transform} = getComputedStyle(dialog)
      dialog.getAnimations().forEach(animation => animation.cancel())
      closing = dialog.animate([{opacity,transform},{opacity:0,transform:'translateY(6px)'}],
        {duration:210,fill:'forwards',easing:'ease-out'})
      await closing.finished
    }
    dialog.close()
    closing?.cancel()
    closing = undefined
    trigger.focus()
  }
  for (const button of buttons) {
    button.onclick = () => select(button.dataset.board)
    button.onpointerenter = () => preload(button.dataset.board)
  }
  dialog.oncancel = event => {event.preventDefault();close()}
  trigger.hidden = false
  trigger.onpointerenter = trigger.onpointerdown = () => preload(selected)
  trigger.onclick = open
  find('.leaderboard-back').onclick = close
  const url = new URL(location.href)
  const requested = url.searchParams.get('board')
  if (Object.hasOwn(boards,requested)) {
    selected = requested
    url.searchParams.delete('board')
    history.replaceState(history.state,'',url)
    open()
  }
  addEventListener('pagehide',() => { revision++; snapshots.clear() })
  addEventListener('pageshow',e => { if (e.persisted && dialog.open) load() })
}
