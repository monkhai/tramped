import {Attempt} from './rules.js'
import {controlClock} from './clock.js'
import {request,startLabel,status} from './api.js'
import {scorecard} from './scorecard.js'
import {readOptions} from '../home/options.js'

// Keep the existing camera, renderer, key bindings and touch controls. Only
// the hosted game can switch from the practice clock to a live attempt.
export function rankedGame(event,{start,leave,progress:onProgress}) {
  if (!document.querySelector('.games-link')) return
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
  const card = scorecard({play:begin,leave:reset,standings:() => {
    const home = new URL('/',location.href)
    home.searchParams.set('board',event)
    for (const key of ['athlete','arena','leotard']) {
      const value = new URL(location.href).searchParams.get(key)
      if (value) home.searchParams.set(key,value)
    }
    location.assign(home)
  }})
  let current

  function reset() {
    const old = current
    current = null
    if (old) old.done = true
    clearTimeout(old?.timer)
    clearInterval(old?.pulse)
    old?.socket?.close()
    if (old?.attempt) leave()
    delete document.body.dataset.ranked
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
  function conclude(run,result) {
    if (run !== current || run.done) return
    run.done = true
    clearTimeout(run.timer)
    clearInterval(run.pulse)
    run.socket?.close()
    // Let the final landing settle before showing the server's scorecard.
    run.timer = setTimeout(() => {
      if (run===current) card.show({id:run.id,event,nickname:run.nickname,...result})
    },run.attempt ? (mini ? 700 : 380) : 0)
  }
  function abort(reason) {
    if (!current || current.done) return
    conclude(current,{state:'incomplete',reason})
  }
  async function disconnected(run,reason) {
    if (run!==current || run.done) return
    if (run.attempt?.result) {
      for (const delay of [200,600,1200]) {
        await new Promise(resolve => setTimeout(resolve,delay))
        if (run!==current || run.done) return
        const result = await status(run.id).catch(() => null)
        if (result && !['ready','live'].includes(result.state)) return conclude(run,result)
      }
      return conclude(run,{state:'live'})
    }
    abort(reason || 'Connection lost. Start a new attempt when you’re back online.')
  }

  async function begin() {
    reset()
    const run = current = {}
    trigger.blur()
    trigger.disabled = true
    trigger.textContent = 'Connecting…'
    try {
      const response = await request('begin',{event})
      if (run!==current || run.done) return
      Object.assign(run,response)
      const url = new URL('/api/ranked',location.href)
      url.protocol = location.protocol==='https:'?'wss:':'ws:'
      url.searchParams.set('run',run.id)
      const socket = run.socket = new WebSocket(url)
      run.timer = setTimeout(() => abort('Could not reach the rankings server.'),15000)
      socket.onclose = e => disconnected(run,e.reason)
      socket.onmessage = message => {
        if (run!==current || run.done) return
        const data = JSON.parse(message.data)
        if (data.state!=='ready') return conclude(run,data)
        clearTimeout(run.timer)
        const clock = controlClock(run,{
          progress,abort,
          send(frame) {
            if (socket.readyState===WebSocket.OPEN) socket.send(JSON.stringify(frame))
          },
          checking() {
            label.textContent = 'Checking…'
            clearTimeout(run.timer)
            run.timer = setTimeout(() => disconnected(run),8000)
          }
        })
        const game = start(clock)
        run.attempt = new Attempt(event,game)
        // Keep the live control clock independent of the GPU's frame rate.
        run.pulse = setInterval(() => {
          if (run.attempt.result || run.done) clearInterval(run.pulse)
          else clock.at(performance.now())
        },120)
        document.body.dataset.ranked = event
        trigger.hidden = true
        live.hidden = false
        progress(run.attempt)
        if (!reduce) live.animate([{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'none'}],{duration:300})
      }
    } catch (error) { conclude(run,{state:'offline',reason:error.message}) }
  }

  trigger.onclick = begin
  live.querySelector('button').onclick = () => abort('Attempt ended')
  for (const type of ['keydown','keyup']) addEventListener(type,e => {
    if (card.open) { e.stopImmediatePropagation(); return }
    if (!current?.attempt) return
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
    get open() { return card.open },
    abort
  }
}
