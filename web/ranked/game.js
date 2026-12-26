import {Attempt} from './rules.js'
import {controlClock} from './clock.js'
import {request,startLabel} from './api.js'
import {scorecard} from './scorecard.js'
import {readOptions} from '../home/options.js'

// Keep the existing camera, renderer, key bindings and touch controls. Only
// the hosted game can switch from the practice clock to a live attempt.
export function rankedGame(event,{start,leave,progress:onProgress}) {
  const games = document.querySelector('.games-link')
  if (!games) return
  const mini = event === 'dmt'
  const slot = document.createElement('div')
  slot.className = 'ranked-slot'
  slot.innerHTML = `<button type="button" class="ranked-start"></button>
    <div class="ranked-live" hidden>
      <div><strong role="status"></strong><div class="ranked-marks" aria-hidden="true"></div></div>
      <button type="button" aria-label="End attempt" title="End attempt">×</button>
    </div>`
  const trigger = slot.querySelector('.ranked-start')
  const live = slot.querySelector('.ranked-live')
  const end = live.querySelector('button')
  const deck = document.querySelector('.deck')
  const label = slot.querySelector('strong')
  const marks = slot.querySelector('.ranked-marks')
  const reduce = readOptions().reduce || matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduce) document.body.classList.add('reduce')
  const target = mini ? 2 : 10
  for (let i=0;i<target;i++) marks.append(document.createElement('i'))
  document.querySelector('.stage-status').append(slot)
  slot.dataset.event = event
  const title = mini ? 'Pass' : 'Routine'
  trigger.textContent = startLabel(event)
  trigger.title = mini ? 'Land a mount and dismount' : 'Link ten skills for the Web leaderboard'
  const connecting = document.createElement('dialog')
  connecting.className = 'ranked-connecting'
  connecting.setAttribute('aria-labelledby','connection-title')
  connecting.innerHTML = `<div>
    <i aria-hidden="true"></i>
    <h2 id="connection-title" tabindex="-1" autofocus>Connecting…</h2>
    <button type="button">Cancel</button>
  </div>`
  document.body.append(connecting)
  connecting.querySelector('button').onclick = reset
  connecting.oncancel = e => { e.preventDefault(); reset() }
  const card = scorecard({play:begin,leave:reset,home:() => location.assign(games.href),standings:() => {
    const home = new URL(games.href)
    home.searchParams.set('board',event)
    location.assign(home)
  }})
  let current, inGame = false
  let pendingStart = Promise.resolve()

  function lockControls(locked) {
    if (mini) return
    deck.inert = locked
    end.hidden = locked
    live.classList.toggle('finished',locked)
  }
  function reset() {
    const old = current
    current = null
    if (old?.id && !old.done && !old.attempt) pendingStart = cancelStart(old.id)
    // The player can leave during the out-bounce, before the card takes
    // ownership of a verified posting ticket.
    if (old?.result?.ticket)
      request('discard',{id:old.id,ticket:old.result.ticket}).catch(() => {})
    if (old) old.done = true
    clearTimeout(old?.timer)
    clearInterval(old?.pulse)
    old?.socket?.close()
    if (inGame) leave()
    lockControls(false)
    inGame = false
    delete document.body.dataset.ranked
    connecting.close()
    trigger.hidden = false
    trigger.disabled = false
    trigger.textContent = startLabel(event)
    live.hidden = true
  }
  function progress(attempt) {
    const count = attempt.count
    onProgress?.(attempt)
    label.textContent = title+' · '+count+'/'+target
    for (const [i,mark] of [...marks.children].entries()) mark.classList.toggle('earned',i<count)
  }
  function showResult(run) {
    if (run!==current) return
    connecting.close()
    card.show({id:run.id,event,...run.result})
    run.result = null
  }
  function conclude(run,result) {
    if (run !== current || run.done) return
    run.done = true
    run.result = result
    clearTimeout(run.timer)
    clearInterval(run.pulse)
    if (result.retry) run.reuseUntil = performance.now()+15000
    else run.socket?.close()
    if (run.id && !run.attempt) pendingStart = cancelStart(run.id)
    // The server can finish before or after the gymnast sticks the landing.
    const bounce = run.attempt?.game.outBounce
    if (bounce && !bounce.done) return
    const delay = run.attempt && !connecting.open && !bounce ? (mini ? 700 : 380) : 0
    run.timer = setTimeout(() => showResult(run),delay)
  }
  function abort(reason) {
    if (!current || current.done) return
    conclude(current,{state:'incomplete',reason})
  }
  function cancelStart(id) {
    return request('cancel',{id}).catch(() => {})
  }
  async function reserve(run) {
    if (run!==current || run.done) return
    const response = await request('begin',{event})
    if (run!==current || run.done) return cancelStart(response.id)
    Object.assign(run,response)
  }
  async function begin() {
    if (connecting.open) return
    // A retry goes straight from the old scorecard to the new game. Only
    // an explicit exit should ever switch the renderer back to Free Play.
    const previous = current
    const run = current = {socket:previous?.socket}
    trigger.blur()
    trigger.disabled = true
    connecting.showModal()
    document.body.dataset.ranked = 'connecting'
    try {
      // A player may cancel and start again before the first response.
      // Release the previous grant before asking for the next one.
      const startRequest = pendingStart.then(() => reserve(run))
      pendingStart = startRequest.catch(() => {})
      await startRequest
      if (run!==current || run.done) return
      const reuse = run.socket?.readyState===WebSocket.OPEN && performance.now()<previous.reuseUntil
      if (!reuse) {
        run.socket?.close()
        const url = new URL('/api/ranked',location.href)
        url.protocol = location.protocol==='https:'?'wss:':'ws:'
        url.searchParams.set('run',run.id)
        run.socket = new WebSocket(url)
      }
      const socket = run.socket
      run.timer = setTimeout(() => abort('Could not reach the rankings server.'),15000)
      socket.onclose = e => {
        if (run===current) abort(e.reason || 'Connection lost. Start a new attempt when you’re back online.')
      }
      socket.onmessage = message => {
        if (run!==current || run.done) return
        const data = JSON.parse(message.data)
        if (data.state!=='ready') return conclude(run,data)
        if (run.attempt || data.id!==run.id || data.event!==event) return abort('Unexpected attempt. Please try again.')
        clearTimeout(run.timer)
        lockControls(false)
        const clock = controlClock(run,{
          progress,abort,
          send(frame) {
            if (socket.readyState===WebSocket.OPEN) socket.send(JSON.stringify(frame))
          },
          checking(bounce) {
            if (bounce) lockControls(true)
            else label.textContent = 'Checking…'
            clearTimeout(run.timer)
            run.timer = setTimeout(() => abort('Couldn’t verify the landing. Try again.'),8000)
          },
          landed() {
            if (run!==current) return
            if (run.result) showResult(run)
            else label.textContent = 'Checking…'
          }
        })
        const game = start(clock)
        run.attempt = new Attempt(event,game)
        // Keep the live control clock independent of the GPU's frame rate.
        run.pulse = setInterval(() => {
          if (run.attempt.result || run.done) clearInterval(run.pulse)
          else clock.at(performance.now())
        },120)
        inGame = true
        trigger.hidden = true
        live.hidden = false
        progress(run.attempt)
      }
      if (reuse) socket.send(JSON.stringify({retry:run.id}))
    } catch (error) { conclude(run,{state:'offline',reason:error.message}) }
  }

  // Both renderers call this after drawing, including on a slow GPU.
  function painted() {
    if (!connecting.open || !current?.attempt || current.done) return
    document.body.dataset.ranked = event
    connecting.close()
    if (!reduce) live.animate([{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'none'}],{duration:300})
  }

  // Returning via the browser's back/forward cache must never reopen a card.
  addEventListener('pagehide',() => {
    card.dismiss()
    if (current) reset()
  })
  trigger.onclick = begin
  end.onclick = () => abort('Attempt ended')
  for (const type of ['keydown','keyup']) addEventListener(type,e => {
    if (card.open || connecting.open) { e.stopImmediatePropagation(); return }
    if (!current?.attempt) return
    if (current.attempt.game.outBounce) {
      e.stopImmediatePropagation()
      if (['Space','ArrowUp','ArrowLeft','ArrowRight'].includes(e.code)) e.preventDefault()
      return
    }
    // Trampoline lets players remap every key except Escape. Its normal
    // reset handler already knows how to cancel the ranked attempt.
    if (e.code==='Escape' || (mini && ['KeyV','KeyP','KeyH','Slash','KeyR'].includes(e.code))) {
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.type==='keydown' && !e.repeat && ['Escape','KeyR'].includes(e.code)) abort('Attempt ended')
    }
  },true)
  addEventListener('blur',() => { if (current?.attempt && !current.attempt.result) abort('The game lost focus.') })
  document.addEventListener('visibilitychange',() => {
    if (document.hidden && current?.attempt && !current.attempt.result) abort('The game lost focus.')
  })
  const url = new URL(location.href)
  if (url.searchParams.get('ranked')==='1') {
    url.searchParams.delete('ranked')
    history.replaceState(history.state,'',url)
    begin()
  }
  return {
    get pending() { return !!current },
    get active() { return !!current?.attempt },
    get open() { return card.open || connecting.open },
    get waiting() { return connecting.open && !current?.attempt },
    abort,painted
  }
}
