import {useEffect, useMemo, useRef, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowRight, Check, ChevronDown, Columns2, Focus, Keyboard, Link2, Minimize2, RotateCcw, RotateCw, X} from 'lucide-react'
import mark from '../../web/home/assets/mark.svg'
import {readAthlete} from '../../web/home/options.js'
import {icon} from '../../pose/icons.js'
import {Button, TooltipProvider} from './ui'
import {Choices, Tool} from './controls.jsx'
import {Stage} from './stage.jsx'
import {Timeline} from './timeline.jsx'
import {clamp, directions, groupName, label, pairs, recordings, shapes, sources, title} from './motion.js'
import {frameLink, readPosition} from './links.js'

const shortcuts = [
  ['Play or pause', 'Space'], ['Step one frame', '← / →'], ['Start or end', 'Home / End'],
  ['Jump to liftoff', 'T'], ['Loop', 'L'], ['Compare directions', 'D'],
  ['Previous or next transition', '[ / ]'], ['Cycle camera', 'C'], ['Hide or show controls', 'H']
]

function Shortcuts({dialog}) {
  return <dialog ref={dialog} aria-labelledby="shortcuts">
    <div className="row"><h2 id="shortcuts">Keyboard shortcuts</h2>
      <Button variant="ghost" size="icon" aria-label="Close" onClick={() => dialog.current.close()}><X /></Button>
    </div>
    <dl>{shortcuts.map(([command, key]) =>
      <div key={command}><dt>{command}</dt><dd><kbd>{key}</kbd></dd></div>)}</dl>
    <p>Drag to orbit. Scroll or pinch to zoom. Double-click to reset the camera.</p>
    <p>Each frame is one Free Play simulation step. Copy a frame link to share the exact view.</p>
  </dialog>
}

function Glyph({id}) {
  if (id === 'twist') return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="4" r="2" /><path d="M12 8v13h3M9 8l-1 4 6-3m1-1 1 4-4-2M5 13c-6 4 8 6 14 2l-3-1m3 1-1 3" />
  </svg>
  return <span aria-hidden dangerouslySetInnerHTML={{__html: icon(id, 18)}} />
}

function Library({id, choose, help}) {
  return <nav aria-label="Transitions">
    <div className="brand"><img src={mark} alt="" />Shape Studio</div>
    <div className="catalog">
      {sources.map(from => <section key={from}>
        <h3>{groupName(from)}</h3>
        {shapes.filter(to => to !== from).map(to => {
          const value = from + '-' + to
          return <button key={value} aria-current={id === value ? 'true' : undefined}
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
  backward: <><RotateCcw />Backward</>,
  both: <><Columns2 />Both</>
}
const cameras = [undefined, {azimuth: 0, polar: Math.PI / 2, zoom: 1},
  {azimuth: Math.PI / 2, polar: Math.PI / 2, zoom: 1}]

function openPosition({id, mode, frame, rate, camera, invalid}) {
  const take = read(id, mode === 'both' ? 'forward' : mode)
  const last = take.frames.length - 1
  const start = take.lift ?? 0
  // The first part of a takeoff clip still shows the overhead reach.
  // Pause on the fold for inspection. Play always starts a fresh clip at 0.
  const sample = start && !id.endsWith('-twist') ? .75 : .5
  return {id, mode, rate, camera, invalid, frame: frame === undefined
    ? Math.round(start + (last - start) * sample) : clamp(frame, 0, last), fresh: frame === undefined}
}

function Studio() {
  const [position, setPosition] = useState(() => openPosition(readPosition(location.hash)))
  const {id, mode, frame, rate, camera} = position
  const [from, to] = id.split('-')
  const [playing, setPlaying] = useState(false)
  const [loop, setLoop] = useState(false)
  const [focus, setFocus] = useState(false)
  const [notice, setNotice] = useState(position.invalid ? 'Showing the original Free Play motion. This link is outdated.' : '')
  const view = useRef(null)
  const track = useRef(null)
  const help = useRef(null)
  const solo = useRef(mode === 'both' ? 'forward' : mode)
  const angle = useRef(0)
  const takes = useMemo(() => (mode === 'both' ? directions : [mode]).map(dir => read(id, dir)), [id, mode])
  const take = takes[0]
  const last = take.frames.length - 1

  function seek(next) {
    setPlaying(false)
    setPosition(p => ({...p, frame: clamp(next, 0, last), fresh: false}))
  }
  function play() {
    if (!playing && (position.fresh || frame === last)) seek(0)
    setPlaying(!playing)
  }
  function choose(next) {
    setPlaying(false)
    setPosition(openPosition({id: next, mode, rate, camera}))
  }
  function show(next) {
    if (next !== 'both') solo.current = next
    setPosition(p => ({...p, mode: next}))
  }
  function focusPlayback(e) {
    // A pointer selection should leave Space and the arrows ready for
    // playback. Keep normal keyboard focus inside the direction group.
    if (e.detail && e.target.closest('button') && !help.current.open) {
      track.current?.focus({preventScroll: true})
    }
  }
  async function share() {
    setPlaying(false)
    const link = frameLink(location.href, {...position, athlete, camera: view.current?.camera()})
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
    function navigate() {
      const p = openPosition(readPosition(location.hash))
      if (p.mode !== 'both') solo.current = p.mode
      setPlaying(false)
      setPosition(p)
      setFocus(false)
      if (p.invalid) setNotice('Showing the original Free Play motion. This link is outdated.')
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  useEffect(() => {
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
        case 't': if (take.lift !== null) seek(take.lift); break
        case 'l': setLoop(!loop); break
        case 'd': show(mode === 'both' ? solo.current : 'both'); break
        case 'h': setFocus(!focus); break
        case 'escape': setFocus(false); break
        case 'c': view.current?.restore(cameras[angle.current = (angle.current + 1) % cameras.length]); break
        case '[': case ']': choose(pairs[(pairs.indexOf(id) + (e.key === '[' ? -1 : 1) + pairs.length) % pairs.length]); break
        case '?': setPlaying(false); help.current.showModal(); break
        default: return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  return <TooltipProvider>
    <div className="workspace" data-focus={focus} onClick={focusPlayback}>
      <Library {...{id, choose}} help={() => { setPlaying(false); help.current.showModal() }} />
      <main>
        <header>
          <div className="heading">
            <h1>{title(from)} <ArrowRight /> {title(to)}<ChevronDown className="mobile" /></h1>
            <select className="mobile" aria-label="Transition" value={id} onChange={e => choose(e.target.value)}>
              {pairs.map(value => <option key={value} value={value}>{label(value)}</option>)}
            </select>
            <span className="source">Free Play</span>
          </div>
          <Choices label="Direction" options={choice} value={mode} onChange={show} />
          <div className="actions">
            <Tool name="Copy frame link" size="sm" hint="Copy a link to this exact frame" onClick={share}>
              {notice === 'Frame link copied' ? <Check /> : <Link2 />}<span>Copy frame link</span>
            </Tool>
            <Tool name="Hide controls" hint="Hide controls (H)" onClick={() => setFocus(true)}><Focus /></Tool>
          </div>
        </header>
        <Stage {...{view, athlete, takes, camera}} cursor={frame} onTap={focus ? play : undefined}>
          {focus && <Tool name="Show controls" className="exit" hint="Show controls (H)"
            onClick={() => setFocus(false)}><Minimize2 /></Tool>}
          {notice && <div role="status">{notice}</div>}
        </Stage>
        <Timeline {...{take, athlete, seek, playing, play, loop, setLoop, rate, track}} cursor={frame}
          setRate={value => setPosition(p => ({...p, rate: value}))} />
      </main>
      <Shortcuts dialog={help} />
    </div>
  </TooltipProvider>
}

createRoot(document.getElementById('root')).render(<Studio />)
