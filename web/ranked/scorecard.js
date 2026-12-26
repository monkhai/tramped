import {board,request,score,signIn,status,title} from './api.js'

const partNames = {center:'Center',flight:'Flight time',landing:'Landing',difficulty:'Difficulty'}
const order = ['center','flight','landing','difficulty']

// Shown directly over the game, or reopened from the player's private
// result on Home. The only score displayed here comes from the server.
export function scorecard({play,leave,standings}) {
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
        <input name="nickname" required minlength="2" maxlength="16" placeholder="Your nickname"
          autocapitalize="none" autocomplete="off" spellcheck="false" disabled>
      </label>
      <p role="alert"></p>
      <button class="card-main" type="submit"></button>
      <button class="card-other" type="button"></button>
      <button class="card-close" type="button"></button>
    </form>`
  document.body.append(dialog)
  const find = selector => dialog.querySelector(selector)
  const form = find('form')
  const input = find('input')
  const heading = find('h2')
  const primary = find('.card-main')
  const secondary = find('.card-other')
  const cancel = find('.card-close')
  const error = find('[role=alert]')
  const breakdown = find('dl')
  let run,action,alternate,back,working = false

  function close(fn) {
    dialog.close()
    fn?.()
  }
  function render(label,detail,options = {}) {
    heading.textContent = label
    find('.card-event').textContent = 'Web · '+title(run.event)
    find('.card-detail').textContent = detail
    const visible = !!run.points && !options.hideScore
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
    input.disabled = find('label').hidden = !options.nickname
    primary.hidden = !options.main
    primary.textContent = options.main?.[0] || ''
    action = options.main?.[1]
    secondary.hidden = !options.other
    secondary.textContent = options.other?.[0] || ''
    alternate = options.other?.[1]
    cancel.hidden = !!options.pending
    cancel.textContent = options.back ? 'Back to score' : (play ? 'Free play' : 'Back to leaderboard')
    back = options.back || (() => close(leave))
    if (!dialog.open) dialog.showModal()
    heading.focus()
    if (!input.disabled) input.focus()
    if (!document.body.classList.contains('reduce') && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      form.animate([{opacity:.4,transform:'translateY(9px)'},{opacity:1,transform:'none'}],
        {duration:280,easing:'cubic-bezier(.2,.75,.25,1)'})
  }

  async function perform(fn) {
    if (working || !fn) return
    working = true
    for (const b of form.querySelectorAll('button')) b.disabled = true
    error.textContent = ''
    try { await fn() }
    catch (e) { error.textContent = e.message }
    finally {
      working = false
      for (const b of form.querySelectorAll('button')) b.disabled = false
    }
  }

  function signup() {
    render('Post your score','Your nickname will appear on the Web leaderboard. Use a passkey to come back to your scores.',{
      nickname:true,hideScore:true,main:['Create passkey and post',async () => {
        const nickname = input.value.trim()
        if (!nickname) throw Error('Choose a nickname.')
        run.nickname = (await signIn(nickname)).nickname
        await publish()
      }],
      other:['Sign in with an existing passkey',async () => {
        run.nickname = (await signIn()).nickname
        result()
      }],back:result
    })
  }
  async function publish() {
    try {
      const receipt = await request('publish',{id:run.id})
      await show(receipt)
    } catch (e) {
      if (!e.status) {
        // A lost response may have followed a successful commit.
        const saved = await status(run.id).catch(() => null)
        if (['published','review'].includes(saved?.state)) return show(saved)
      }
      if (e.status === 401) run.nickname = null
      result()
      throw e
    }
  }
  function result() {
    render(run.event==='dmt'?'Pass complete':'Routine complete',
      run.nickname ? 'Post as '+run.nickname+' on the Web leaderboard.' :
        'Verified. Post with a nickname or keep this result private for 24 hours.',{
        main:['Post score',run.nickname ? publish : signup],
        other:play && ['Play again',() => close(play)]
      })
  }
  async function show(data) {
    run = data
    input.value = ''
    if (run.state==='verified') return result()
    if (run.state==='published' || run.state==='review') {
      const review = run.state==='review'
      let message = review ? 'Your result is private while it’s checked.' : 'Your score is on the Web leaderboard.'
      if (!review) {
        const current = await board(run.event).catch(() => null)
        if (current?.best) message = 'Your best · #'+current.best.rank+' with '+score(current.best.points)+' points'
      }
      render(review?'Under review':'Score posted',message,{
        main:['View leaderboard',() => close(standings)],other:play && ['Play again',() => close(play)]
      })
      return
    }
    if (run.state==='live' || run.state==='ready') {
      render('Checking result','Waiting for the server to confirm your landing.',{
        main:['Check again',async () => show(await status(run.id))]
      })
      return
    }
    render(run.state==='offline' ? 'Ranked play unavailable' :
      (run.event==='dmt'?'Pass incomplete':'Routine incomplete'),run.reason || 'This attempt can’t be posted.',{
      main:play && ['Try again',() => close(play)],
      other:play && ['View leaderboard',() => close(standings)]
    })
  }
  form.onsubmit = e => {e.preventDefault();perform(action)}
  secondary.onclick = () => perform(alternate)
  cancel.onclick = () => { if (!working) back() }
  dialog.oncancel = e => { e.preventDefault(); if (!working && !cancel.hidden) back() }
  return {show,get open(){return dialog.open}}
}
