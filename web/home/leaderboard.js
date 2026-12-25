const webTrampoline = {
  event: 'Trampoline', format: '10-skill routine', art: 'tuck', lines: 'orbit',
  breakdown: [['Center', 910], ['Flight time', 1580], ['Difficulty', 1230]],
  entries: [
    ['Skybound', 4485], ['HalfOut', 4065], ['PikePilot', 3690],
    ['BedScout', 3450], ['AirMilo', 3175]
  ]
}
const webDoubleMini = {
  event: 'Double Mini', format: 'Two-skill pass', art: 'entry', lines: 'track',
  sample: 1585,
  entries: [
    ['StickShift', 1875], ['RunwayRae', 1760], ['HalfOut', 1645],
    ['BlueMat', 1530], ['SpringKit', 1495]
  ]
}
const iosTrampoline = {
  ...webTrampoline, breakdown: [['Center', 875], ['Flight time', 1440], ['Difficulty', 1040]],
  entries: [
    ['PocketPike', 4120], ['AirtimeKai', 3815], ['BounceKit', 3540],
    ['MatSide', 3290], ['UpAndOver', 3075]
  ]
}

export function leaderboardPreview(gymnast, params) {
  const ios = params.get('platform') === 'ios'
  const platform = ios ? 'iOS app' : 'Web'
  const scenario = params.get('outcome')
  const boards = ios ? {trampoline: iosTrampoline} : {trampoline: webTrampoline, dmt: webDoubleMini}
  const trigger = document.querySelector('#open-leaderboard')
  const dialog = document.querySelector('#leaderboard')
  const find = selector => dialog.querySelector(selector)
  const content = find('.leaderboard-content')
  const apparatus = find('.apparatus')
  const buttons = [...apparatus.querySelectorAll('[data-board]')]
  const rankings = find('[aria-label="Rankings"]')
  const run = find('.leaderboard-run')
  const heading = run.querySelector('h2')
  const primary = run.querySelector('[type=submit]')
  const secondary = run.querySelector('.leaderboard-cancel')
  const startButton = find('#leaderboard-start')
  const nicknameInput = find('#leaderboard-nickname')
  const personal = find('#leaderboard-personal-status')
  const tbody = find('tbody')
  const court = find('.leaderboard-court')
  const skills = find('.leaderboard-skills')
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  // Identity, attempts and scores exist only in this tab's mock session.
  const bests = new Map()
  let selected = 'trampoline'
  let view = 'board'
  let signedIn = false
  let nickname = ''
  let attempt
  let timer
  let boardMotion
  let closingMotion

  const board = () => boards[selected]
  const skillTarget = () => selected === 'trampoline' ? 10 : 2
  const sampleScore = () => board().sample ?? board().breakdown.reduce((total, [, points]) => total + points, 0)
  const scoreFormat = new Intl.NumberFormat(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})
  const formatScore = points => scoreFormat.format(points / 100)
  const animate = () => !reducedMotion.matches && !document.body.classList.contains('reduce')

  function stopBoardMotion() {
    boardMotion?.cancel()
    boardMotion = undefined
  }

  function revealPanel(panel) {
    if (!animate()) return
    panel.getAnimations().forEach(animation => animation.cancel())
    panel.animate(
      [{opacity:0, transform:'translateY(8px)'}, {opacity:1, transform:'translateY(0)'}],
      {duration:260, easing:'cubic-bezier(.2,.75,.25,1)'}
    )
  }

  function standings() {
    const entries = board().entries.map(([name, score]) => ({name, score}))
    if (bests.has(selected)) {
      entries.push({name: nickname, score: bests.get(selected), yours: true})
      entries.sort((a, b) => b.score - a.score)
    }
    return entries
  }

  function renderBoard() {
    const {event, format, art, lines} = board()
    dialog.dataset.board = selected
    find('.leaderboard-lines').src = '/assets/' + lines + '.svg'
    find('.leaderboard-athlete').src = '/assets/' + art + (gymnast() === 'female' ? '-female' : '') + '.webp'
    find('caption').textContent = ios ? event + ' · ' + format : format
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.board === selected))

    const entries = standings()
    const rank = entries.findIndex(entry => entry.yours) + 1
    tbody.replaceChildren()
    for (const [index, entry] of entries.slice(0, 5).entries()) {
      const row = tbody.insertRow()
      if (entry.yours) row.classList.add('leaderboard-your-row')
      row.insertCell().textContent = index + 1
      row.insertCell().textContent = entry.yours ? entry.name + ' (you)' : entry.name
      row.insertCell().textContent = formatScore(entry.score)
    }
    personal.textContent = rank ? '#' + rank + ' · ' + formatScore(bests.get(selected)) + ' points' : 'No score yet'
  }

  function showBoard(focus = false) {
    clearTimeout(timer)
    stopBoardMotion()
    const returning = dialog.open && view !== 'board'
    view = 'board'
    dialog.dataset.view = view
    rankings.hidden = false
    run.hidden = true
    apparatus.hidden = ios
    renderBoard()
    if (returning) revealPanel(rankings)
    if (focus) startButton.focus()
  }

  async function selectBoard(next) {
    if (closingMotion) return
    stopBoardMotion()
    if (next === selected) return
    if (!animate()) {
      selected = next
      renderBoard()
      return
    }

    const direction = next === 'dmt' ? 1 : -1
    const slide = offset => 'translateX(' + offset * direction + 'px)'
    const outgoing = content.animate(
      [{opacity:1, transform:slide(0)}, {opacity:0, transform:slide(-12)}],
      {duration:140, fill:'forwards', easing:'ease-in'}
    )
    boardMotion = outgoing
    await outgoing.finished.catch(() => {})
    if (boardMotion !== outgoing) return
    selected = next
    renderBoard()
    outgoing.cancel()
    boardMotion = content.animate(
      [{opacity:0, transform:slide(16)}, {opacity:1, transform:slide(0)}],
      {duration:300, easing:'cubic-bezier(.2,.75,.25,1)'}
    )
  }

  function show(next) {
    stopBoardMotion()
    view = next
    dialog.dataset.view = view
    const screen = screens[view]
    const {event, format, breakdown} = board()
    rankings.hidden = true
    apparatus.hidden = true
    run.hidden = false
    heading.textContent = screen.title
    find('.leaderboard-run-event').textContent = platform + ' · ' + event + ' · ' + format
    const score = find('.leaderboard-run-score')
    score.hidden = !screen.score
    score.textContent = screen.score ? formatScore(sampleScore()) + ' points' : ''
    const components = find('.leaderboard-breakdown')
    components.hidden = !breakdown || view !== 'result'
    components.replaceChildren()
    if (!components.hidden) {
      for (const [label, points] of breakdown) {
        const part = document.createElement('div')
        const name = document.createElement('dt')
        name.textContent = label
        const value = document.createElement('dd')
        value.textContent = formatScore(points)
        part.append(name, value)
        components.append(part)
      }
    }
    find('.leaderboard-run-detail').textContent = typeof screen.detail === 'function' ? screen.detail() : screen.detail
    primary.hidden = !screen.action
    primary.textContent = screen.action ?? ''
    secondary.hidden = !screen.back
    secondary.textContent = screen.back ?? ''
    court.hidden = view !== 'playing'
    if (!court.hidden) court.querySelector('img').src = '/arenas/gym-' + selected + '-landscape.webp'
    skills.hidden = !['playing', 'incomplete'].includes(view)
    if (!skills.hidden) updateSkills()
    find('.leaderboard-verifying').hidden = view !== 'verifying'
    const needsNickname = view === 'nickname'
    find('.leaderboard-nickname-field').hidden = !needsNickname
    nicknameInput.disabled = !needsNickname
    if (needsNickname) {
      nicknameInput.value = ''
      nicknameInput.setCustomValidity('')
    }
    heading.focus()
    revealPanel(run)
  }

  function begin() {
    attempt = {landed:0, retried:false, improved:false}
    show('playing')
  }

  function updateSkills() {
    const target = skillTarget()
    skills.querySelector('strong').textContent = attempt.landed + ' / ' + target
    const progress = skills.querySelector('progress')
    progress.max = target
    progress.value = attempt.landed
  }

  function playSample() {
    if (primary.hidden) return
    primary.hidden = true
    heading.focus()
    const incomplete = scenario === 'incomplete' && selected === 'trampoline'
    const finish = incomplete ? 8 : skillTarget()
    function land() {
      attempt.landed++
      updateSkills()
      if (attempt.landed === finish) show(incomplete ? 'incomplete' : 'result')
      else timer = setTimeout(land, 260)
    }
    timer = setTimeout(land, 260)
  }

  function verify() {
    show('verifying')
    timer = setTimeout(() => {
      if (scenario === 'retry' && !attempt.retried) {
        attempt.retried = true
        show('retry')
        return
      }
      if (scenario === 'rejected') {
        show('rejected')
        return
      }
      const score = sampleScore()
      attempt.improved = score > (bests.get(selected) ?? 0)
      if (attempt.improved) bests.set(selected, score)
      show('posted')
    }, 1300)
  }

  const screens = {
    practice: {
      title:'Trampoline', detail:'Practice is available in the installed app. Explore the ranked flow here.',
      action:'See ranked board', forward:() => showBoard(true), back:'Back to games', backward:close
    },
    signin: {
      title:'Sign in to play ranked', detail:'Use the demo player to see the full flow.',
      action:'Continue as demo player', forward:() => { signedIn = true; begin() }, back:'Back to leaderboard'
    },
    playing: {
      title:'Ranked run', detail:() => selected === 'trampoline'
        ? 'Link ten eligible skills. The tenth clean landing ends the routine.'
        : 'Land a full two-skill pass to earn a score.',
      action:'Play sample run', forward:playSample,
      back:'Exit run'
    },
    result: {
      title:'Run complete', score:true, detail:() => selected === 'trampoline'
        ? '10 of 10 skills landed. This routine is eligible to post.'
        : 'Two-skill pass landed. This result is eligible to post.',
      action:'Post score', forward:() => nickname ? verify() : show('nickname'), back:'View leaderboard'
    },
    incomplete: {
      title:'Routine incomplete', detail:'A missed landing ended this run. Land all ten skills to post a score.',
      action:'Try again', forward:begin, back:'View leaderboard'
    },
    nickname: {
      title:'Choose your nickname', score:true, detail:'This name appears on the public leaderboard.',
      action:'Post score', forward:() => {
        const name = nicknameInput.value.trim()
        if (!name) {
          nicknameInput.setCustomValidity('Enter a nickname.')
          nicknameInput.reportValidity()
          return
        }
        nickname = name
        verify()
      },
      back:'Back to result', backward:() => show('result')
    },
    verifying: {
      title:'Verifying run', detail:'Checking the recorded inputs against the ranked rules.'
    },
    retry: {
      title:'Connection lost', score:true, detail:'Your result is ready. Retry to post this same run.',
      action:'Retry submission', forward:verify, back:'View leaderboard'
    },
    rejected: {
      title:'Run could not be verified', detail:'The recorded inputs did not produce a valid ranked result.',
      action:'Play again', forward:begin, back:'View leaderboard'
    },
    posted: {
      title:'Score posted', score:true, detail:() => {
        const rank = standings().findIndex(entry => entry.yours) + 1
        return (attempt.improved ? 'New personal best' : 'Personal best kept') + ' · Rank #' + rank
      },
      action:'View leaderboard', forward:() => showBoard(true), back:'Play again', backward:begin
    }
  }

  function goBack() {
    const screen = screens[view]
    if (screen.backward) screen.backward()
    else showBoard(true)
  }

  function open() {
    showBoard()
    dialog.showModal()
    revealPanel(dialog)
  }

  async function close() {
    if (closingMotion) return
    clearTimeout(timer)
    stopBoardMotion()
    if (animate()) {
      const {opacity, transform} = getComputedStyle(dialog)
      dialog.getAnimations().forEach(animation => animation.cancel())
      closingMotion = dialog.animate([{opacity, transform}, {opacity:0, transform:'translateY(6px)'}], {
        duration:210, fill:'forwards', easing:'ease-out'
      })
      await closingMotion.finished
    }
    dialog.close()
    closingMotion?.cancel()
    closingMotion = undefined
  }

  for (const button of buttons) {
    button.addEventListener('click', () => selectBoard(button.dataset.board))
  }
  startButton.addEventListener('click', () => signedIn ? begin() : show('signin'))
  run.addEventListener('submit', event => {
    event.preventDefault()
    screens[view]?.forward?.()
  })
  secondary.addEventListener('click', goBack)
  dialog.addEventListener('cancel', event => {
    event.preventDefault()
    if (view === 'board') close()
    else if (view === 'posted') showBoard(true)
    else if (view !== 'verifying') goBack()
  })
  nicknameInput.addEventListener('input', () => nicknameInput.setCustomValidity(''))

  trigger.hidden = false
  trigger.addEventListener('click', open)
  find('.leaderboard-preview-label').textContent = platform + ' · Prototype'
  const homeLabel = document.querySelector('.leaderboard-home-label')
  homeLabel.textContent = platform + ' · Leaderboard prototype'
  homeLabel.hidden = false
  find('.leaderboard-back').addEventListener('click', close)
  dialog.addEventListener('close', () => {
    clearTimeout(timer)
    trigger.focus()
  })

  if (ios) {
    document.querySelector('#sound').hidden = true
    const mini = document.querySelector('.poster.mini')
    mini.setAttribute('aria-label', 'Double Mini, unavailable')
    mini.setAttribute('aria-disabled', 'true')
    mini.removeAttribute('href')
    mini.querySelector('.go svg').style.display = 'none'
    mini.querySelector('.preview-locked').hidden = false
    document.querySelector('.poster.trampoline').addEventListener('click', event => {
      event.preventDefault()
      open()
      show('practice')
    }, {capture:true})
  }
}
