import {pictureUrl,posterUrl} from './options.js'
import {board,leaderboardAvailable,score,startLabel} from '../ranked/api.js'

const boards = {
  trampoline:{format:'10-skill routine',art:'tuck',lines:'orbit'},
  dmt:{format:'Two-skill pass',art:'entry',lines:'track'}
}

export async function leaderboard(gymnast) {
  const url = new URL(location.href)
  const requested = url.searchParams.get('board')
  if (requested !== null) {
    url.searchParams.delete('board')
    history.replaceState(history.state,'',url)
  }
  if (!await leaderboardAvailable()) {
    delete document.documentElement.dataset.boardEntry
    return
  }
  const template = document.querySelector('#leaderboard-template')
  template.replaceWith(template.content)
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

  const collapsed = {height:'0px',opacity:0}
  const slide = {duration:250,easing:'cubic-bezier(.2,.75,.25,1)'}
  function collapse(button) {
    const row = button.closest('tr').nextElementSibling
    const drawer = row.querySelector('.board-skills')
    button.setAttribute('aria-expanded','false')
    button.removeAttribute('aria-controls')
    row.setAttribute('aria-hidden','true')
    drawer.removeAttribute('id')
    if (!animate()) return row.remove()
    const current = {height:drawer.getBoundingClientRect().height+'px',opacity:getComputedStyle(drawer).opacity}
    drawer.animate([current,collapsed],slide).finished.then(()=>row.remove())
  }

  // Details arrive with the top ten. Keep the score and the gymnast on
  // screen while the individual landings open underneath them.
  function disclosure(row,cell,entry) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'board-gymnast'
    button.textContent = entry.nickname
    const mini = selected==='dmt'
    const title = (mini?'Pass':'Routine')+' by '+entry.nickname+', rank '+entry.rank
    button.setAttribute('aria-label',title)
    button.setAttribute('aria-expanded','false')
    cell.replaceChildren(button)
    button.onclick = () => {
      const expanded = button.getAttribute('aria-expanded')==='true'
      const previous = tbody.querySelector('[aria-expanded=true]')
      if (previous) collapse(previous)
      if (expanded) return
      const detail = tbody.insertRow(row.sectionRowIndex+1)
      detail.className = 'board-detail'
      const panel = detail.insertCell()
      panel.colSpan = 3
      const drawer = document.createElement('div')
      drawer.className = 'board-skills'
      drawer.id = 'board-skills-'+entry.rank
      button.setAttribute('aria-controls',drawer.id)
      button.setAttribute('aria-expanded','true')
      const list = document.createElement('ol')
      list.setAttribute('aria-label',title)
      for (const [index,skill] of entry.skills.entries()) {
        const line = document.createElement('li')
        const number = document.createElement('span')
        number.textContent = mini ? ['Mount','Dismount'][index] : index+1
        const name = document.createElement('span')
        name.textContent = skill.label
        const credit = document.createElement('span')
        credit.textContent = score(skill.difficulty)
        if (skill.repeat) {
          const repeated = document.createElement('small')
          repeated.textContent = 'Repeat'
          name.append(' ',repeated)
        }
        line.append(number,name,credit)
        list.append(line)
      }
      drawer.innerHTML = '<div><span>Skill</span><span>Difficulty</span></div>'
      drawer.append(list)
      panel.append(drawer)
      if (animate()) drawer.animate([collapsed,{height:drawer.scrollHeight+'px',opacity:1}],slide)
    }
  }

  function display(data) {
    tbody.replaceChildren()
    for (const entry of data.entries) {
      const row = tbody.insertRow()
      row.insertCell().textContent = entry.rank
      const name = row.insertCell()
      name.textContent = entry.nickname
      if (entry.skills?.length) disclosure(row,name,entry)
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
    find('.leaderboard-lines').src = pictureUrl(lines+'.svg')
    find('.leaderboard-athlete').src = posterUrl(art,gymnast())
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
  if (Object.hasOwn(boards,requested)) {
    selected = requested
    open()
  }
  addEventListener('pagehide',() => { revision++; snapshots.clear() })
  addEventListener('pageshow',e => { if (e.persisted && dialog.open) load() })
}
