import {useEffect, useRef, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowRight, ArrowUpLeft, ArrowUpRight, Check, ChevronDown, ChevronRight, Eye, EyeOff, Focus, Keyboard, Link2, Minimize2, RotateCcw, RotateCw, SlidersHorizontal, X} from 'lucide-react'
import mark from '../../web/home/assets/mark.svg'
import {readAthlete} from '../../web/home/options.js'
import {icon} from '../../pose/icons.js'
import {Button, TooltipProvider} from './ui'
import {Choices, Tool} from './controls.jsx'
import {Stage} from './stage.jsx'
import {Timeline} from './timeline.jsx'
import {clamp, directions, entries, groupName, isBackwardTakeoff, isFold, isStudy, label,
  recordings, sources, studies, takeName, targets, title, transitions} from './motion.js'
import {halfway} from './straight-fold.js'
import {frameLink, readPosition, takePath} from './links.js'
import {workspaces} from './workspace.js'
import {entryControls, entryQuery, entrySettings} from './entry-settings.js'
import {entryAngle} from './live-entry.js'

const shortcuts = [
  ['Play or pause', 'Space'], ['Step one frame', '← / →'], ['Start or end', 'Home / End'],
  ['Jump to contact, liftoff or halfway', 'T'], ['Loop', 'L'], ['Switch entry or direction', 'D'],
  ['Previous or next take', '[ / ]'], ['Cycle camera', 'C'], ['Hide or show controls', 'H']
]

function Shortcuts({dialog}) {
  return <dialog ref={dialog} aria-labelledby="shortcuts">
    <div className="row"><h2 id="shortcuts">Keyboard shortcuts</h2>
      <Button variant="ghost" size="icon" aria-label="Close" onClick={() => dialog.current.close()}><X /></Button>
    </div>
    <dl>{shortcuts.map(([command, key]) =>
      <div key={command}><dt>{command}</dt><dd><kbd>{key}</kbd></dd></div>)}</dl>
    <p>Drag to orbit. Scroll or pinch to zoom. Double-click to reset the camera.</p>
    <p>From Straight or Set, choose Tuck or Pike. Set starts in the exit held with A. Jump to A → S or A → D to see the switch to tuck or pike.</p>
    <p>Compare Free Play with Chest first going forward, or Knees first and Legs first going backward. Press T for halfway. During a comparison, D keeps the same frame and camera in either motion.</p>
    <p>Entries end at full compression. Exits start there and end at liftoff. Press D to switch between the two entries or the two exits.</p>
    <p>Press T to see the arch peak at liftoff. Holding F, D or S on the bed starts the shape at liftoff (0 ms). Twist taps on the bed queue for liftoff.</p>
    <p>For a backward twist, drag ↑ to set the first of two half-turn taps. Straight arms spaces the taps apart. Bent arms brings them closer together. Both use Free Play’s rotation.</p>
    <p>Tap the purple track or drag the key to change the pose at the current frame. Shift-click a frame to place the key there. Double-click the key to reset it to liftoff.</p>
    <p>Forward and Backward remember their own transition. Each take keeps its frame, speed, loop and camera while this tab is open.</p>
  </dialog>
}

function Glyph({id}) {
  if (id === 'twist') return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="4" r="2" /><path d="M12 8v13h3M9 8l-1 4 6-3m1-1 1 4-4-2M5 13c-6 4 8 6 14 2l-3-1m3 1-1 3" />
  </svg>
  return <span aria-hidden dangerouslySetInnerHTML={{__html: icon(id, 18)}} />
}

const studyIcons = {'entry/blind': EyeOff, 'entry/visible': Eye, 'exit/forward': ArrowUpRight, 'exit/backward': ArrowUpLeft}
const studyLabel = key => label(...key.split('/'))

function Library({id, direction, study, choose, help, children}) {
  const selected = useRef(null)
  useEffect(() => {
    selected.current?.scrollIntoView({block: 'nearest'})
  }, [id, direction])
  return <nav aria-label={title(direction) + ' transitions'}>
    <div className="brand"><img src={mark} alt="" />Shape Studio</div>
    <section className="studies" aria-label="Bed contact">
      <h3>Bed contact</h3>
      {studies.map(key => {
        const Icon = studyIcons[key]
        return <button key={key} aria-current={study === key ? 'true' : undefined} onClick={() => choose(key)}>
          <Icon />{studyLabel(key)}
        </button>
      })}
    </section>
    <h3 className="transitions">Shape transitions</h3>
    {children}
    <div className="catalog" key={direction}>
      {sources.map(from => <section key={from}>
        <h3>{groupName(from)}</h3>
        {targets(from).map(to => {
          const value = from + '-' + to
          return <button key={value} ref={id === value ? selected : null} aria-current={id === value ? 'true' : undefined}
            aria-label={label(value)} onClick={() => choose(value)}>
            <Glyph id={to} />{title(to)}
          </button>
        })}
      </section>)}
    </div>
    <Button variant="ghost" onClick={help}><Keyboard />Shortcuts<kbd>?</kbd></Button>
  </nav>
}

const read = recordings()
const athlete = readAthlete()
const choice = {
  forward: <><RotateCw />Forward</>,
  backward: <><RotateCcw />Backward</>
}
const entryChoice = {blind: <><EyeOff />Blind</>, visible: <><Eye />Visible</>}
const samples = {short: 'Short', center: 'Center', long: 'Long', layout: 'High layout'}
const defaults = entrySettings(new URLSearchParams())
const cameras = [undefined, {azimuth: 0, polar: Math.PI / 2, zoom: 1},
  {azimuth: Math.PI / 2, polar: Math.PI / 2, zoom: 1}]

function linkNotice(link) {
  if (link.invalid) return 'This link is outdated. Showing the forward tuck.'
  if (link.legacy) return 'This comparison now opens in Forward. Press D to switch directions.'
  return ''
}

function normalizeAddress(link) {
  const hash = !location.hash || link.invalid ? '#' + link.id + '/' + link.direction
    : location.hash.replace('/both', '/forward').replace(/\/v[123](?=\/|\?|$)/, '')
  // Back/Forward should resume this take after the reviewer has scrubbed
  // away from a ticket's starting frame. A newly opened link stays exact.
  history.replaceState({shapeStudio: true}, '', hash)
}

function EntryEditor({take, cursor, change}) {
  const {trial, tilt} = take
  if (!trial) return <div className="tune-entry">
    <Button variant="ghost" onClick={() => change(defaults)}><SlidersHorizontal />Tune entry</Button>
  </div>
  const {sample, first, accepted, matched, startKey} = trial
  const angle = -entryAngle(take.frames[cursor], take.frames[take.contact])
  const ms = Math.round((take.contact - cursor) * take.step * 1000)
  const wait = cursor < take.release ? 'Layout held' : ms >= trial.time ? 'Waiting for time' : 'Waiting for angle'
  const phase = ms <= 0 ? !accepted ? 'Outside limit' : ms ? 'Compression' : 'First contact'
    : cursor < first ? wait : matched ? 'Entry from key ' + Math.round(startKey) : 'Free flight'
  const verdict = !accepted ? 'Outside limit' : matched ? 'Feet landing' : 'No entry'
  return <section className="entry-editor" aria-label="Visible entry settings">
    <div className="entry-options">
      <Choices label="Test jump" options={samples} value={sample} onChange={sample => change({...trial, sample})} />
      <div className="entry-result" data-match={accepted && matched} aria-live="polite">
        {Math.abs(tilt).toFixed(1)}° {tilt < 0 ? 'short' : 'over'} · <b>{verdict}</b>
      </div>
      <div className="entry-actions">
        <Tool name="Reset entry" hint="Reset timing and angles" onClick={() => change({...defaults, sample})}><RotateCcw /></Tool>
        <a href={'contact.html?demo=entry&' + entryQuery(trial) + '&athlete=' + athlete} target="_blank" rel="noopener">Free Play <ArrowUpRight /></a>
        <Tool name="Return to reference" hint="Return to the reference entry" onClick={() => change()}><X /></Tool>
      </div>
    </div>
    <div className="entry-angles">
      {Object.entries(entryControls).map(([key, {label, min, max, step, hint}]) =>
        <label key={key}>
          <span>{label} <b>{trial[key]}{key === 'time' ? ' ms' : '°'}</b></span>
          <input type="range" min={min} max={max} step={step} value={trial[key]} aria-label={label}
            aria-valuetext={trial[key] + (key === 'time' ? ' milliseconds' : ' degrees')}
            onChange={e => change({...trial, [key]: +e.target.value})} />
          <small>{hint}</small>
        </label>)}
    </div>
    <div className="entry-phase">{ms > 0 && <>{ms} ms to contact · {Math.abs(angle).toFixed(1)}° {angle > 0 ? 'to' : 'past'} upright · </>}{phase}</div>
  </section>
}

function Studio() {
  const [library] = useState(() => workspaces(read, athlete))
  const [entry] = useState(() => readPosition(location.hash))
  const [position, setPosition] = useState(() => library.open(entry))
  const {id, direction, frame, rate, loop, camera} = position
  const study = isStudy(id) ? id + '/' + direction : null
  const takeoff = isBackwardTakeoff(id, direction)
  const catalog = study ? library.lastDirection : direction
  const name = takeName(position)
  const [from, to] = id.split('-')
  const [playing, setPlaying] = useState(false)
  const [focus, setFocus] = useState(false)
  const [notice, setNotice] = useState(() => linkNotice(entry))
  const view = useRef(null)
  const track = useRef(null)
  const help = useRef(null)
  const take = library.resolve(position)
  const midpoint = isFold(id) ? halfway(take) : undefined
  const last = take.frames.length - 1
  const setLoop = value => setPosition(p => ({...p, loop: value}))

  function seek(next) {
    setPlaying(false)
    setPosition(p => ({...p, frame: clamp(next, 0, last), fresh: false}))
  }
  function play() {
    if (!playing && (position.fresh || frame === last)) seek(0)
    setPlaying(!playing)
  }
  function changeSettings(changes, commit) {
    setPlaying(false)
    setPosition(p => ({...p, ...changes}))
    if (commit) {
      const link = frameLink(location.href, {...position, ...changes, athlete, camera: view.current?.camera() ?? camera})
      history.replaceState({shapeStudio: true}, '', new URL(link).hash)
    }
  }
  function changeTrial(trial) {
    const next = library.resolve({...position, trial})
    const reset = trial?.sample !== position.trial?.sample
    const frame = reset ? trial ? Math.round((next.trial.first + next.contact) / 2) : next.contact
      : Math.min(position.frame, next.frames.length - 1)
    changeSettings({trial, frame, fresh: reset || position.fresh}, true)
  }
  function setKeyTime(keyMs, commit) {
    changeSettings({keyMs}, commit)
  }
  function switchTake(next, message = '') {
    library.remember(position, view.current?.camera())
    setPlaying(false)
    setNotice(message)
    setPosition(next)
  }
  function select(side, pair) {
    // Compare new siblings at the same scale. A previously visited take
    // still resumes its own frame, camera and speed.
    const sameGroup = (id === 'exit' && pair === 'exit') || (takeoff && isBackwardTakeoff(pair, side))
    const defaults = sameGroup ? {rate, keyMs: position.keyMs, camera: view.current?.camera()} : {}
    // D keeps the same tick for comparing the lead in opposite flips.
    // The other fold has a different duration, so open it halfway.
    const compare = position.motion && (!pair || isFold(pair))
    const next = compare
      ? pair ? library.open({id: pair, direction: side, motion: position.motion, rate, camera: view.current?.camera() ?? camera})
        : {...position, direction: side, camera: view.current?.camera() ?? camera}
      : library.resume({direction: side, id: pair, ...defaults})
    if (next.id === id && side === direction) return
    switchTake(next, focus ? takeName(next) : '')
    const hash = compare ? new URL(frameLink(location.href, {...next, athlete})).hash : '#' + takePath(next)
    history.pushState({shapeStudio: true}, '', hash)
  }
  function choose(value) {
    const [pair, side] = value.split('/')
    select(side ?? catalog, pair)
  }
  const picker = <Choices label="Direction" options={choice} value={catalog} onChange={side => select(side)} />
  function focusPlayback(e) {
    // A pointer selection should leave Space and the arrows ready for
    // playback. Keep normal keyboard focus inside the direction group.
    if (e.detail && e.target.closest('button') && !help.current.open) {
      track.current?.focus({preventScroll: true})
    }
  }
  async function share() {
    setPlaying(false)
    const link = frameLink(location.href, {...position, athlete, camera: view.current?.camera() ?? camera})
    try {
      await navigator.clipboard.writeText(link)
      setNotice('Frame link copied')
    } catch {
      window.prompt('Copy this frame link', link)
    }
  }

  useEffect(() => {
    if (!playing) return
    // 1× follows the game's own wall clock. Slow review or a missed repaint
    // changes only which recorded tick is selected, never the motion.
    let start = performance.now(), first = frame, request
    function draw(now) {
      const elapsed = Math.max(0, now - start) * take.speed * rate / (take.step * 1000)
      const next = Math.min(last, first + Math.floor(elapsed))
      setPosition(p => p.frame === next ? p : {...p, frame: next})
      if (next === last) {
        if (!loop) return setPlaying(false)
        start = now
        first = 0
      }
      request = requestAnimationFrame(draw)
    }
    request = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(request)
  }, [playing, rate, take, loop, last])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 2600)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    document.title = name + ' · Shape Studio'
  }, [name])
  useEffect(() => { normalizeAddress(entry) }, [entry])
  useEffect(() => {
    function navigate() {
      const link = readPosition(location.hash)
      const returning = history.state?.shapeStudio
      if (!returning) normalizeAddress(link)
      switchTake(returning ? library.resume(link) : library.open(link), linkNotice(link))
      setFocus(false)
    }
    function key(e) {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || help.current.open ||
          e.target.closest('select, input, textarea')) return
      if (e.key === ' ' && e.target.closest('button') && e.target.matches(':focus-visible')) return
      switch (e.key.toLowerCase()) {
        case ' ': if (!e.repeat) play(); break
        case 'arrowleft': seek(frame - 1); break
        case 'arrowright': seek(frame + 1); break
        case 'home': seek(0); break
        case 'end': seek(last); break
        case 't': {
          const marker = midpoint ?? take.contact ?? take.lift
          if (marker !== null) seek(marker)
          break
        }
        case 'l': setLoop(!loop); break
        case 'd': {
          const sides = id === 'entry' ? entries : directions
          if (!e.repeat) select(sides[1 - sides.indexOf(direction)], study ? id : undefined)
          break
        }
        case 'h': setFocus(!focus); break
        case 'escape': setFocus(false); break
        case 'c': {
          const preset = (position.preset + 1) % cameras.length
          view.current?.restore(cameras[preset])
          setPosition(p => ({...p, preset}))
          break
        }
        case '[': case ']': {
          const list = study ? studies : transitions
          choose(list[(list.indexOf(study ?? id) + (e.key === '[' ? -1 : 1) + list.length) % list.length])
          break
        }
        case '?': setPlaying(false); help.current.showModal(); break
        default: return
      }
      e.preventDefault()
    }
    window.addEventListener('hashchange', navigate)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('hashchange', navigate)
      window.removeEventListener('keydown', key)
    }
  })

  return <TooltipProvider>
    <div className="workspace" data-direction={direction} data-study={study ? id : undefined} data-focus={focus} onClick={focusPlayback}>
      <Library {...{id, study, choose}} direction={catalog} help={() => { setPlaying(false); help.current.showModal() }}>
        {picker}
      </Library>
      <main>
        <header data-fold={midpoint ? 'true' : undefined}>
          <div className="heading">
            <span className="path">{study ? 'Bed contact' : title(direction)} <ChevronRight /></span>
            <h1>{study ? name : <>{title(from)} <ArrowRight /> {title(to)}</>}<ChevronDown className="mobile" /></h1>
            <select className="mobile" aria-label="Transition" value={study ?? id} onChange={e => choose(e.target.value)}>
              <optgroup label="Bed contact">
                {studies.map(key => <option key={key} value={key}>{studyLabel(key)}</option>)}
              </optgroup>
              <optgroup label={title(catalog) + ' transitions'}>
                {transitions.map(value => <option key={value} value={value}>{label(value)}</option>)}
              </optgroup>
            </select>
            {!study && !takeoff && !midpoint && <span className="source">Free Play</span>}
          </div>
          {study ? <Choices label={title(id)} options={id === 'entry' ? entryChoice : choice}
            value={direction} onChange={side => select(side, id)} /> : take.arms || midpoint ? (
            <div className="take-options">
              {picker}
              {midpoint
                ? <Choices label="Motion" className="fold-motion" options={{game: 'Free Play', study: direction === 'forward' ? 'Chest first' : to === 'pike' ? 'Legs first' : 'Knees first'}}
                  value={position.motion ?? 'game'} onChange={motion => changeSettings({motion}, true)} />
                : <Choices label="Twist arms" className="twist-arms" options={{straight: 'Straight arms', bent: 'Bent arms'}}
                  value={take.arms} onChange={arms => changeSettings({arms}, true)} />}
            </div>
          ) : picker}
          <div className="actions">
            <Tool name="Copy frame link" size="sm" hint="Copy a link to this exact frame" onClick={share}>
              {notice === 'Frame link copied' ? <Check /> : <Link2 />}<span>Copy frame link</span>
            </Tool>
            <Tool name="Hide controls" hint="Hide controls (H)" onClick={() => setFocus(true)}><Focus /></Tool>
          </div>
        </header>
        <Stage {...{view, athlete, take, camera}} cursor={frame} onTap={focus ? play : undefined}>
          {focus && <Tool name="Show controls" className="exit" hint="Show controls (H)"
            onClick={() => setFocus(false)}><Minimize2 /></Tool>}
          {notice && <div role="status">{notice}</div>}
        </Stage>
        {study === 'entry/visible' && !focus && <EntryEditor take={take} cursor={frame} change={changeTrial} />}
        <Timeline {...{take, midpoint, athlete, seek, playing, play, loop, setLoop, rate, track, setKeyTime}} cursor={frame}
          setRate={value => setPosition(p => ({...p, rate: value}))} />
      </main>
      <Shortcuts dialog={help} />
    </div>
  </TooltipProvider>
}

createRoot(document.getElementById('root')).render(<Studio />)
