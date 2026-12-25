const boards = {
  trampoline: {
    event: 'Trampoline', format: '1-minute run', art: 'tuck', lines: 'orbit', title: 'trampoline',
    sample: 18250,
    entries: [
      ['Skybound', 24850], ['HalfOut', 21375], ['PikePilot', 17900],
      ['BedScout', 16350], ['AirMilo', 14875]
    ]
  },
  dmt: {
    event: 'Double Mini', format: 'Two-skill pass', art: 'entry', lines: 'track', title: 'double-mini',
    sample: 15.85,
    entries: [
      ['StickShift', 18.75], ['RunwayRae', 17.60], ['HalfOut', 16.45],
      ['BlueMat', 15.30], ['SpringKit', 14.95]
    ]
  }
}

export function leaderboardPreview(gymnast) {
  const trigger = document.querySelector('#open-leaderboard')
  const dialog = document.querySelector('#leaderboard')
  const find = selector => dialog.querySelector(selector)
  const buttons = [...dialog.querySelectorAll('[data-board]')]
  const rankings = find('[aria-label="Rankings"]')
  const result = find('.leaderboard-result')
  const sample = find('#leaderboard-sample')
  const nicknameInput = find('#leaderboard-nickname')
  const personal = find('#leaderboard-personal-status')
  const tbody = find('tbody')
  // Sample scores and nicknames live only for the lifetime of this page.
  const submitted = new Map()
  let selected = 'trampoline'
  let nickname = ''

  function formatScore(score) {
    const digits = selected === 'dmt' ? 2 : 0
    return score.toLocaleString(undefined, {minimumFractionDigits: digits, maximumFractionDigits: digits})
  }

  function render() {
    const board = boards[selected]
    dialog.dataset.board = selected
    find('.leaderboard-lines').src = '/assets/' + board.lines + '.svg'
    find('.leaderboard-athlete').src = '/assets/' + board.art + (gymnast() === 'female' ? '-female' : '') + '.webp'
    find('.leaderboard-event-title').src = '/assets/' + board.title + '.svg'
    find('.leaderboard-event-format').textContent = board.format
    find('caption').textContent = board.event + ' · ' + board.format
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.board === selected))

    const entries = board.entries.map(([name, score]) => ({name, score}))
    if (submitted.has(selected)) {
      entries.push({name: nickname, score: submitted.get(selected), yours: true})
      entries.sort((a, b) => b.score - a.score)
    }
    const rank = entries.findIndex(entry => entry.yours) + 1
    tbody.replaceChildren()
    for (const [index, entry] of entries.slice(0, 5).entries()) {
      const row = tbody.insertRow()
      if (entry.yours) row.classList.add('leaderboard-your-row')
      row.insertCell().textContent = index + 1
      row.insertCell().textContent = entry.yours ? entry.name + ' (you)' : entry.name
      row.insertCell().textContent = formatScore(entry.score)
    }
    personal.textContent = rank ? '#' + rank + ' · ' + formatScore(submitted.get(selected)) + ' points' : 'No score yet'
    sample.hidden = rank > 0
  }

  function showRankings() {
    result.hidden = true
    rankings.hidden = false
    render()
  }

  function open() {
    showRankings()
    dialog.showModal()
  }

  for (const button of buttons) {
    button.addEventListener('click', () => {
      selected = button.dataset.board
      showRankings()
    })
  }
  sample.addEventListener('click', () => {
    const board = boards[selected]
    find('.leaderboard-result-event').textContent = board.event + ' · ' + board.format
    find('.leaderboard-result-score').textContent = formatScore(board.sample) + ' points'
    nicknameInput.value = nickname
    nicknameInput.setCustomValidity('')
    rankings.hidden = true
    result.hidden = false
    find('.leaderboard-result h2').focus()
  })
  function cancelResult() {
    showRankings()
    sample.focus()
  }
  find('.leaderboard-cancel').addEventListener('click', cancelResult)
  dialog.addEventListener('cancel', event => {
    if (!result.hidden) {
      event.preventDefault()
      cancelResult()
    }
  })
  nicknameInput.addEventListener('input', () => nicknameInput.setCustomValidity(''))
  result.addEventListener('submit', event => {
    event.preventDefault()
    const name = nicknameInput.value.trim()
    if (!name) {
      nicknameInput.setCustomValidity('Enter a nickname.')
      nicknameInput.reportValidity()
      return
    }
    nickname = name
    submitted.set(selected, boards[selected].sample)
    showRankings()
    personal.closest('.leaderboard-personal').focus()
  })

  trigger.hidden = false
  trigger.addEventListener('click', open)
  find('.leaderboard-back').addEventListener('click', () => dialog.close())
  dialog.addEventListener('close', () => trigger.focus())
  open()
}
