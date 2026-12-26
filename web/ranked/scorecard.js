import {request,score,title} from './api.js'

const partNames = {center:'Center',flight:'Flight time',landing:'Landing',difficulty:'Difficulty'}
const order = ['center','flight','landing','difficulty']

// Only the server's live verdict can supply a posting ticket.
export function scorecard({play,leave,standings,home}) {
  const dialog = document.createElement('dialog')
  dialog.className = 'scorecard'
  dialog.setAttribute('aria-labelledby','card-title')
  dialog.innerHTML = `
    <form>
      <p class="card-event"></p>
      <h2 id="card-title" tabindex="-1"></h2>
      <strong class="card-score"></strong>
      <dl></dl>
      <p class="card-detail"></p>
      <label hidden>Public nickname
        <input name="nickname" required minlength="2" maxlength="16" placeholder="Your nickname" aria-describedby="name-note"
          autocapitalize="none" autocomplete="off" spellcheck="false" disabled>
      </label>
      <p id="name-note" hidden>We’ll hold your name for 12 months after your last ranked game. Keep this browser’s cookies to use it again.</p>
      <p role="alert"></p>
      <button class="card-main" type="submit"></button>
      <button class="card-other" type="button"></button>
      <div class="card-exits">
        <button class="card-close" type="button">Free play</button>
        <button class="card-home" type="button">Home</button>
      </div>
    </form>`
  const find = selector => dialog.querySelector(selector)
  const form = find('form')
  const input = find('input')
  const heading = find('h2')
  const primary = find('.card-main')
  const secondary = find('.card-other')
  const cancel = find('.card-close')
  const error = find('[role=alert]')
  const breakdown = find('dl')
  let run,action,alternate,working = false

  function dismiss(retrying = false) {
    if (!retrying && run?.ticket && !working)
      request('discard',{id:run.id,ticket:run.ticket}).catch(() => {})
    run = null
    input.value = ''
    dialog.close()
    dialog.remove()
  }
  function close(fn) {
    const previous = fn===play && run?.ticket ? {id:run.id,ticket:run.ticket} : null
    dismiss(!!previous)
    fn(previous)
  }
  function render(label,detail,options = {}) {
    heading.textContent = label
    find('.card-event').textContent = 'Web · '+title(run.event)
    find('.card-detail').textContent = detail
    const visible = !!run.points
    find('.card-score').textContent = visible ? score(run.points) : ''
    breakdown.replaceChildren()
    if (visible) for (const key of order) {
      if (!Object.hasOwn(run.parts,key)) continue
      const part = document.createElement('div')
      const name = document.createElement('dt')
      const value = document.createElement('dd')
      name.textContent = partNames[key]
      value.textContent = score(run.parts[key])
      part.append(name,value)
      breakdown.append(part)
    }
    error.textContent = ''
    input.disabled = find('label').hidden = find('#name-note').hidden = !options.nickname
    primary.hidden = !options.main
    primary.textContent = options.main?.[0] || ''
    action = options.main?.[1]
    secondary.hidden = !options.other
    secondary.textContent = options.other?.[0] || ''
    alternate = options.other?.[1]
    if (!dialog.open) {
      document.body.append(dialog)
      dialog.showModal()
    }
    heading.focus()
    if (!document.body.classList.contains('reduce') && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      form.animate([{opacity:.4,transform:'scale(.976)'},{opacity:1,transform:'none'}],
        {duration:280,easing:'cubic-bezier(.2,.75,.25,1)'})
  }

  async function publish() {
    if (working) return
    const nickname = run.nickname || input.value.trim()
    if (!nickname) { error.textContent = 'Choose a nickname.'; return }
    const card = run
    const postLabel = primary.textContent
    const post = () => request('publish',{id:card.id,ticket:card.ticket,nickname})
    working = true
    input.readOnly = true
    primary.textContent = 'Posting…'
    for (const b of form.querySelectorAll('button')) b.disabled = true
    error.textContent = ''
    try {
      // Retry the exact same post if its confirmation was lost.
      const receipt = await post().catch(e => {
        if (e.status || run!==card) throw e
        return post()
      })
      if (run===card) show({event:card.event,...receipt})
    } catch (e) {
      if (run===card) {
        primary.textContent = postLabel
        error.textContent = e.message
        if (!input.disabled && e.status===409) input.select()
      }
    } finally {
      working = false
      input.readOnly = false
      for (const b of form.querySelectorAll('button')) b.disabled = false
    }
  }
  function show(data) {
    run = data
    input.value = ''
    const again = ['Play again',() => close(play)]
    // Leave this card in place until pagehide so the gym doesn't flash
    // between the posted score and the destination board.
    const view = ['View leaderboard',standings]
    if (run.state==='verified' && run.ticket) {
      const repeats = run.repeats ? run.repeats+(run.repeats===1?' repeat':' repeats')+' earned no extra difficulty. ' : ''
      render(run.event==='dmt'?'Pass complete':'Routine complete',
        repeats+'Post now or leave this score behind.',{
          nickname:!run.nickname, main:[run.nickname ? 'Post as '+run.nickname : 'Post score',publish], other:again
        })
      return
    }
    if (run.state==='published' || run.state==='review') {
      const review = run.state==='review'
      const message = review ? 'Your score will appear if approved.' :
        run.rank ? '#'+run.rank+' on the Web leaderboard' : 'This score didn’t change the top ten.'
      render(review?'Under review':'Score posted',message,{main:view,other:again})
      return
    }
    render(run.state==='offline' ? 'Ranked play unavailable' :
      (run.event==='dmt'?'Pass incomplete':'Routine incomplete'),run.reason || 'This attempt can’t be posted.',{
      main:['Try again',() => close(play)],other:view
    })
  }
  form.onsubmit = e => { e.preventDefault(); if (!working) action() }
  input.oninput = () => { error.textContent = '' }
  secondary.onclick = () => { if (!working) alternate() }
  cancel.onclick = () => { if (!working) close(leave) }
  find('.card-home').onclick = () => { if (!working) home() }
  dialog.oncancel = e => { e.preventDefault(); if (!working) close(leave) }
  return {show,dismiss,get open(){return dialog.open}}
}
