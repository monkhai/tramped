import {Attempt} from './rules.js'
import {controlClock} from './clock.js'
import {leaderboardAvailable,rankedSocket,request,startLabel} from './api.js'
import {scorecard} from './scorecard.js'
import {readOptions} from '../home/options.js'

// Keep the existing camera, renderer, key bindings and touch controls. Only
// the hosted game can switch from the practice clock to a live attempt.
export async function rankedGame(event,{start,leave,invalidate,progress:onProgress}) {
  const games = document.querySelector('.games-link')
  if (!games) return
  const url = new URL(location.href)
  const autoStart = url.searchParams.get('ranked')==='1'
  if (autoStart) {
    url.searchParams.delete('ranked')
    history.replaceState(history.state,'',url)
  }
  if (!await leaderboardAvailable()) return
  const mini = event === 'dmt'
  const slot = document.createElement('div')
  slot.className = 'ranked-slot'
  slot.innerHTML = `<button type="button" class="ranked-start"></button>
    <div class="ranked-live" hidden>
      <div><strong role="status"></strong><div class="ranked-marks" aria-hidden="true"></div></div>
      <button class="ranked-end" type="button" aria-label="End attempt" title="End attempt" hidden>×</button>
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
  games.closest('header').append(live)
  games.closest('header').querySelector('nav').append(end)
  slot.dataset.event = event
  const title = mini ? 'Pass' : 'Routine'
  const kind = document.createElement('span')
  kind.textContent = title+' · '
  const numeral = document.createElement('b')
  trigger.textContent = startLabel(event)
  trigger.title = mini ? 'Land a mount and dismount' : 'Link ten skills for the Web leaderboard'
  const connecting = document.createElement('dialog')
  connecting.className = 'ranked-connecting'
  connecting.setAttribute('aria-labelledby','connection-title')
  connecting.innerHTML = `<div>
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
  let current, idle, inGame = false
  let releasing

  function lockControls(locked) {
    end.hidden = locked || !current
    if (mini) return
    deck.inert = locked
    live.classList.toggle('finished',locked)
  }
  function reset() {
    const old = current
    current = null
    // The player can leave during the out-bounce, before the card takes
    // ownership of a verified posting ticket.
    if (old?.result?.ticket)
      request('discard',{id:old.id,ticket:old.result.ticket}).catch(() => {})
    if (old) old.done = true
    clearTimeout(old?.timer)
    clearInterval(old?.pulse)
    if (old?.socket && old.socket!==idle?.socket) {
      if (connecting.open && !old.attempt) releasing = cancelPending(old.socket)
      else old.socket.close()
    }
    discardPrevious(old)
    if (inGame) leave()
    else invalidate() // Resume the existing practice scene after cancelled admission.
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
    numeral.textContent = count
    label.replaceChildren(kind,numeral,'/'+target)
    for (const [i,mark] of [...marks.children].entries()) mark.classList.toggle('earned',i<count)
    if (count && !reduce) numeral.animate([{transform:'scale(1.18)'},{transform:'none'}],
      {duration:240,easing:'ease-out'})
  }
  function discardPrevious(run) {
    if (!run?.previous) return
    request('discard',run.previous).catch(() => {})
    run.previous = null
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
    if (result.retry && result.retryMs>0 && run.socket?.readyState===WebSocket.OPEN) {
      idle = {socket:run.socket,id:run.id,until:performance.now()+result.retryMs}
    } else run.socket?.close()
    discardPrevious(run)
    // The server can finish before or after the gymnast sticks the landing.
    const bounce = run.attempt?.game.outBounce
    if (bounce && !bounce.done) return
    const delay = run.attempt && !connecting.open && !bounce && !run.ending ? (mini ? 700 : 380) : 0
    run.timer = setTimeout(() => showResult(run),delay)
  }
  function abort(reason) {
    if (!current || current.done || current.ending) return
    if (current.attempt && !current.attempt.result && current.socket?.readyState===WebSocket.OPEN) {
      // Mark an intentional stop incomplete on the same channel. The next
      // attempt can start as soon as the server releases this one.
      const run = current
      run.ending = reason
      clearInterval(run.pulse)
      clearTimeout(run.timer)
      run.timer = setTimeout(() => conclude(run,{state:'incomplete',reason}),2000)
      run.socket.send(JSON.stringify({end:true}))
      return
    }
    conclude(current,{state:'incomplete',reason})
  }
  // A tap on Cancel can race the admission query. End that exact attempt
  // before a second tap can compete with it for the guest's only slot.
  function cancelPending(socket) {
    if (socket.readyState>=WebSocket.CLOSING) return
    return new Promise(resolve => {
      const timeout = setTimeout(done,5000)
      function done() {
        clearTimeout(timeout)
        socket.onclose = socket.onmessage = null
        socket.close()
        resolve()
      }
      socket.onclose = done
      socket.onmessage = e => {
        if (JSON.parse(e.data).state==='ready') socket.send(JSON.stringify({end:true}))
        else done()
      }
    })
  }
  function begin(previous) {
    if (connecting.open) return
    // A retry goes straight from the old scorecard to the new game. Only
    // an explicit exit should ever switch the renderer back to Free Play.
    const reuse = idle?.socket.readyState===WebSocket.OPEN && performance.now()<idle.until ? idle : null
    if (!reuse) idle?.socket.close()
    idle = null
    const run = current = {previous}
    trigger.blur()
    trigger.disabled = true
    connecting.classList.toggle('warm',!!reuse)
    connecting.classList.toggle('from-card',inGame)
    connecting.querySelector('h2').textContent = reuse ? 'Starting…' : 'Connecting…'
    connecting.showModal()
    document.body.dataset.ranked = 'connecting'
    connect(run,reuse)
  }
  async function connect(run,reuse) {
    try {
      if (releasing) {
        await releasing
        if (run!==current || run.done) return
        releasing = null
      }
      const early = !reuse && window.takeRankedStart?.()
      const socket = run.socket = reuse?.socket ?? early?.socket ?? rankedSocket(event)
      run.timer = setTimeout(() => abort('Could not reach the rankings server.'),15000)
      socket.onclose = e => {
        if (idle?.socket===socket) idle = null
        if (run!==current || run.done || run.socket!==socket) return
        if (reuse && !run.attempt && (e.code===1000 || e.code===1006)) {
          // An idle connection can disappear between the tap and send.
          // Reconnect once, never replay gameplay or retry a refusal.
          clearTimeout(run.timer)
          connecting.classList.remove('warm')
          connecting.querySelector('h2').textContent = 'Connecting…'
          return connect(run,null)
        }
        conclude(run,{state:run.attempt?'incomplete':'offline',reason:run.ending || e.reason || 'Connection lost. Start a new attempt when you’re back online.'})
      }
      socket.onmessage = message => {
        if (run!==current || run.done || run.socket!==socket) return
        const data = JSON.parse(message.data)
        if (data.state!=='ready') {
          if (run.ending && data.state==='incomplete') data.reason = run.ending
          return conclude(run,data)
        }
        if (run.attempt || data.event!==event || !data.id || data.id===reuse?.id)
          return abort('Unexpected attempt. Please try again.')
        run.id = data.id
        // Admission atomically removes any prior unpublished result.
        run.previous = null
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
          // A pulse may be the final tick before an interruption. Paint
          // that tick even if the next display callback can't advance it.
          else if (clock.at(performance.now())) invalidate()
        },120)
        inGame = true
        trigger.hidden = true
        live.hidden = false
        progress(run.attempt)
      }
      if (reuse) socket.send(JSON.stringify({retry:true}))
      else if (early?.close) socket.onclose(early.close)
      else if (early?.message) socket.onmessage(early.message)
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
    idle?.socket.close()
    idle = null
  })
  trigger.onclick = () => begin()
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
  if (autoStart) begin()
  return {
    get pending() { return !!current },
    get active() { return !!current?.attempt },
    get open() { return card.open || connecting.open },
    get waiting() { return connecting.open && !current?.attempt },
    abort,painted
  }
}
