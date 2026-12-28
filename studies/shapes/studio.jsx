import {useEffect, useMemo, useRef, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Check, Download, FileUp, Keyboard, Link2, Redo2, Undo2, X} from 'lucide-react'
import mark from '../../web/home/assets/mark.svg'
import {readAthlete} from '../../web/home/options.js'
import {keyFrames, retimeFrame} from '../../transition/clips.js'
import {icon} from '../../pose/icons.js'
import {Button, TooltipProvider} from './ui'
import {Tool} from './controls.jsx'
import {Inspector} from './inspector.jsx'
import {Stage} from './stage.jsx'
import {Timeline} from './timeline.jsx'
import {changeLength, clamp, defaultPair, entryFrame, exportDraft, fps, groupName, label, motion,
  opposite, pairs, pin, removeKey, reverse, shapes, slot, sources, title} from './motion.js'
import {changed, edit, loadLibrary, parseFile, readLink, saveItem, shareLink, stepHistory} from './drafts.js'

const shortcuts = [
  ['Play or pause', 'Space'], ['Step one frame', '← / →'], ['Jump between keys', 'Shift + ← / →'],
  ['First or last frame', 'Home / End'], ['Add or remove key', 'K'], ['Loop', 'L'],
  ['Reverse midair transition', 'R'], ['Preview flip', 'F'], ['Compare with original', 'C'],
  ['Compare directions', 'D'], ['Jump to liftoff', 'T'],
  ['Copy / paste pose', '⌘ C / ⌘ V'], ['Undo / redo', '⌘ Z / ⇧ ⌘ Z'], ['Shortcuts', '?']
]

function Shortcuts({dialog}) {
  return <dialog ref={dialog} aria-labelledby="shortcuts">
    <div className="row"><h2 id="shortcuts">Keyboard shortcuts</h2>
      <Button variant="ghost" size="icon" aria-label="Close" onClick={() => dialog.current.close()}><X /></Button>
    </div>
    <dl>{shortcuts.map(([command, key]) =>
      <div key={command}><dt>{command}</dt><dd><kbd>{key}</kbd></dd></div>)}</dl>
    <p>Choose Forward or Backward to edit that direction. Directions plays both drafts together. Compare shows your draft beside its original. The shorter clip holds its end pose.</p>
    <p>Takeoffs start on the compressed trampoline. The green mark is liftoff. Flip rotates the gymnast in flight. Switch it off to study only the shape.</p>
    <p>Drag a diamond to retime a pose. In Pose, drag a joint to pin its angle. Select a highlighted joint name to release it.</p>
    <p>Drafts stay in this browser. Copy a link or export JSON to share a transition.</p>
  </dialog>
}

function Header({item, undo, share, status, download, upload, help, review}) {
  const file = useRef(null)
  return <header>
    <div className="brand"><img src={mark} alt="" /><strong>Tramped</strong><span>/</span>Shape Studio</div>
    <div className="file-tools">
      <span className="status">{status === 'Saved locally' && <Check />}{status}</span>
      <div className="history">
        <Tool name="Undo" hint="Undo (⌘ Z)" disabled={!!review || !item.past.length} onClick={() => undo(false)}><Undo2 /></Tool>
        <Tool name="Redo" hint="Redo (⇧ ⌘ Z)" disabled={!!review || !item.future.length} onClick={() => undo(true)}><Redo2 /></Tool>
      </div>
      <Tool name="Keyboard shortcuts" className="help" onClick={help}><Keyboard /></Tool>
      <input type="file" hidden ref={file} accept=".json,application/json" onChange={e => {
        if (e.target.files[0]) upload(e.target.files[0])
        e.target.value = ''
      }} />
      <Tool name="Import JSON" onClick={() => file.current.click()}><FileUp /></Tool>
      <Tool variant="outline" name="Export JSON" size="sm" className="export" onClick={download}>
        <Download /><span>Export</span>
      </Tool>
      <Button size="sm" onClick={share} aria-label="Copy link"><Link2 /><span>Copy link</span></Button>
    </div>
  </header>
}

function Glyph({id}) {
  if (id === 'twist') return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="4" r="2" /><path d="M12 8v13h3M9 8l-1 4 6-3m1-1 1 4-4-2M5 13c-6 4 8 6 14 2l-3-1m3 1-1 3" />
  </svg>
  return <span aria-hidden dangerouslySetInnerHTML={{__html: icon(id, 18)}} />
}

function Library({draft, library, choose, help}) {
  return <nav aria-label="Transitions">
    <div className="nav-heading"><h2>Transitions</h2><span>{pairs.length}</span></div>
    <div className="catalog">
      {sources.map(from => <section key={from}>
        <h3>{groupName(from)}</h3>
        {shapes.filter(to => to !== from).map(to => {
          const id = from + '-' + to
          const item = library[id + '/' + draft.direction]
          return <button key={id} aria-current={id === draft.id ? 'true' : undefined}
            aria-label={label(id)} onClick={() => choose(id, draft.direction)}>
            <Glyph id={to} />{title(to)}
            {changed(item) && <i className="dot" title="Edited" />}
            <small>{item.draft.frames}f</small>
          </button>
        })}
      </section>)}
    </div>
    <Button variant="ghost" onClick={help}><Keyboard />Shortcuts<kbd>?</kbd></Button>
  </nav>
}

function initialState() {
  const {library, available} = loadLibrary()
  let review, error
  try { review = readLink(location.hash) }
  catch { error = 'This link is invalid. Your saved drafts are unchanged.' }
  const slotName = location.hash.slice(1)
  const current = review ? slot(review.draft) : Object.hasOwn(library, slotName) ? slotName : defaultPair + '/forward'
  return {library, available, current, review, error, athlete: readAthlete()}
}

function Studio() {
  const [initial] = useState(initialState)
  const [library, setLibrary] = useState(initial.library)
  const [current, setCurrent] = useState(initial.current)
  const [review, setReview] = useState(initial.review)
  const [available, setAvailable] = useState(initial.available)
  const [notice, setNotice] = useState(initial.error)
  const [flip, setFlip] = useState(initial.review?.flip ?? true)
  const [compare, changeCompare] = useState(initial.review?.compare ?? false)
  const [pane, setPane] = useState('timing')
  const [mode, setMode] = useState('Bend')
  const [playing, setPlaying] = useState(false)
  const [loop, setLoop] = useState(true)
  const [speed, setSpeed] = useState(initial.review?.speed ?? .5)
  const [copied, setCopied] = useState(null)
  const item = library[current]
  const draft = review?.draft ?? item.draft
  const [elapsed, setElapsed] = useState(initial.review?.frame ?? entryFrame(draft))
  const cursor = Math.round(elapsed)
  const frame = Math.min(draft.frames, cursor)
  const at = useMemo(() => motion(draft), [draft])
  const localPartner = library[draft.id + '/' + opposite(draft.direction)].draft
  const partner = review?.partner ?? localPartner
  const reference = compare === 'directions' ? partner : item.original
  const other = useMemo(() => ({at: motion(reference), draft: reference}), [reference])
  const last = compare ? Math.max(draft.frames, reference.frames) : draft.frames
  const view = useRef(null)
  const dialog = useRef(null)
  const gesture = useRef(null)
  const times = useRef({})
  const fresh = useRef(true)

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 3600)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    if (!review) {
      try { history.replaceState(null, '', '#' + current) } catch {}
    }
  }, [current, review])

  function pause() {
    setPlaying(false)
    setElapsed(Math.round)
  }
  function setCompare(value) {
    const end = value === 'directions' ? partner.frames : value ? item.original.frames : 0
    setElapsed(Math.min(elapsed, Math.max(draft.frames, end)))
    changeCompare(value)
  }
  function seek(f) {
    pause()
    fresh.current = false
    setElapsed(clamp(f, 0, last))
  }
  function choose(id, direction, preview = null) {
    if (!id) return
    if (!preview && review?.partner && id === draft.id && direction === review.partner.direction) {
      setCurrent(slot(review.partner))
      setReview({...review, draft: review.partner, partner: draft})
      if (compare !== 'directions') setElapsed(Math.min(elapsed, review.partner.frames))
      return
    }
    const switching = id === draft.id && direction !== draft.direction && !review && !preview
    const keepLooping = playing && loop && !preview && !review
    if (!keepLooping) pause()
    if (!review) times.current[current] = frame
    const key = id + '/' + direction
    const next = library[key].draft
    setCurrent(key)
    setReview(preview)
    if (switching) setElapsed(compare === 'directions' ? elapsed : Math.min(elapsed, next.frames))
    else setElapsed(keepLooping ? 0 : preview?.frame ?? times.current[key] ?? entryFrame(next))
    if (preview) {
      setFlip(preview.flip)
      changeCompare(preview.compare ?? false)
      setSpeed(preview.speed ?? speed)
    }
    if (!switching) fresh.current = !keepLooping
  }
  useEffect(() => {
    function navigate() {
      try {
        const preview = readLink(location.hash)
        if (preview) return choose(preview.draft.id, preview.draft.direction, preview)
        const key = location.hash.slice(1)
        if (Object.hasOwn(library, key)) choose(...key.split('/'))
      } catch { setNotice('This link is invalid. Your saved drafts are unchanged.') }
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  })
  function replace(next, f, live = false) {
    if (item === next) return
    if (!live) pause()
    setLibrary({...library, [current]: next})
    if (!live || !playing || draft.frames !== next.draft.frames) {
      setElapsed(clamp(f, 0, next.draft.frames))
    }
    try { saveItem(next); setAvailable(true) }
    catch { setAvailable(false); setNotice('Storage unavailable. Export JSON to keep these edits.') }
  }
  function update(next, f = frame, live = false) {
    if (review) return setNotice('Use the shared draft before editing.')
    replace(edit(item, next, gesture.current, frame), f, live)
  }
  function undo(redo) {
    if (review) return
    const next = stepHistory(item, redo, frame)
    replace(next, next.frame)
  }
  function useSharedDraft() {
    // A longer shared partner disappears when we apply just one direction.
    // Reconcile the clock even when this draft already matches local storage.
    const otherFrames = compare === 'directions' ? localPartner.frames : compare ? item.original.frames : 0
    const end = Math.max(draft.frames, otherFrames)
    replace(edit(item, draft, null, times.current[current] ?? 0), frame)
    seek(Math.min(cursor, end))
    setReview(null)
  }
  function copyPose() {
    pause()
    setCopied(at(frame).pose)
    setNotice('Pose copied from frame ' + frame + '.')
  }
  function pastePose() {
    if (copied) update(pin(draft, frame, copied))
  }
  function duration(frames) {
    // Retime from the start of the drag, never from rounded intermediate keys.
    const start = gesture.current ?? {draft, frame}
    const next = changeLength(start.draft, frames)
    const nextFrame = playing ? elapsed * frames / draft.frames : retimeFrame(start.draft, next, start.frame)
    update(next, nextFrame, true)
  }
  function play() {
    if (playing) return pause()
    if (fresh.current || elapsed >= last) setElapsed(0)
    fresh.current = false
    setPlaying(true)
  }
  useEffect(() => {
    if (!playing) return
    const rate = speed * fps / 1000
    let start = performance.now() - elapsed / rate
    let handle
    function advance(now) {
      const f = Math.max(0, (now - start) * rate)
      if (f >= last && !loop) {
        setElapsed(last)
        setPlaying(false)
        return
      }
      if (f >= last + rate * 300) {
        start = now + 175
        setElapsed(0)
      } else setElapsed(Math.min(last, f))
      handle = requestAnimationFrame(advance)
    }
    handle = requestAnimationFrame(advance)
    document.addEventListener('visibilitychange', pause)
    return () => {
      cancelAnimationFrame(handle)
      document.removeEventListener('visibilitychange', pause)
    }
  }, [playing, speed, loop, current, draft.frames, last])

  function help() { pause(); dialog.current.showModal() }
  useEffect(() => {
    function shortcut(e) {
      if (dialog.current.open || e.altKey || e.defaultPrevented) return
      if (e.target.closest('input, select')) return
      const key = e.key.toLowerCase()
      if (e.metaKey || e.ctrlKey) {
        if (key === 'z') undo(e.shiftKey)
        else if (key === 'c' && !window.getSelection()?.toString()) copyPose()
        else if (key === 'v' && copied) pastePose()
        else return
      } else if (/^(arrow|home|end)/.test(key) && e.target.closest('[role="tablist"], [role="radiogroup"], [data-slot="slider"]')) return
      else if (key === 'arrowleft' || key === 'arrowright') {
        const next = key === 'arrowright'
        const keys = keyFrames(draft)
        if (!e.shiftKey) seek(cursor + (next ? 1 : -1))
        else seek((next ? keys.find(f => f > cursor) : keys.reverse().find(f => f < cursor)) ?? cursor)
      } else if (key === 'home' || key === 'end') seek(key === 'home' ? 0 : last)
      else if (key === ' ') { if (!e.repeat) play() }
      else if (e.repeat) return
      else if (key === 'f') setFlip(!flip)
      else if (key === 'l') setLoop(!loop)
      else if (key === 'c') setCompare(compare !== true)
      else if (key === 'd') setCompare(compare === 'directions' ? false : 'directions')
      else if (key === 't' && draft.launch) seek(draft.launch.push)
      else if (key === 'r') choose(reverse(draft.id), draft.direction)
      else if (key === 'k') update(draft.keys[frame] ? removeKey(draft, frame) : pin(draft, frame))
      else if (key === '?') help()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  })

  async function share() {
    if (location.protocol === 'file:') return setNotice('Use Export to share an offline draft.')
    let url
    try {
      const page = new URL(location.href)
      page.searchParams.set('athlete', initial.athlete)
      url = shareLink(page, draft, {frame: Math.round(elapsed), flip, compare, speed, camera: view.current?.camera(),
        ...(compare === 'directions' ? {partner} : {})})
    }
    catch (error) { return setNotice(error.message) }
    try {
      await navigator.clipboard.writeText(url)
      setNotice(compare === 'directions' ? 'Link copied with both directions, frame and camera.' :
        'Link copied with this draft, frame and camera.')
    } catch { window.prompt('Copy the link to this draft', url) }
  }
  function download() {
    const file = new Blob([JSON.stringify(exportDraft(draft), null, 2) + '\n'], {type: 'application/json'})
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    link.download = draft.id + '-' + draft.direction + '.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 2000)
  }
  async function upload(file) {
    try {
      if (file.size > 1_000_000) throw Error()
      const imported = parseFile(await file.text())
      choose(imported.id, imported.direction, {draft: imported, frame: Math.round(imported.frames / 2), flip})
    } catch { setNotice('Choose an exported Shape Studio JSON file. No drafts changed.') }
  }

  const props = {draft, at, frame, pause, update, seek, flip, review}
  const status = review ? 'Shared draft' : !available ? 'Session only' : 'Saved locally'
  return <TooltipProvider>
    <div className="workspace" onPointerDownCapture={() => { gesture.current = {draft, frame} }}
      onPointerUpCapture={() => { gesture.current = null }} onPointerCancelCapture={() => { gesture.current = null }}>
      <Header {...{item, status, undo, help, upload, download, share, review}} />
      <Library {...{draft, library, choose, help}} />
      <main>
        {review && <div className="review" role="status">
          <span>{review.partner ? 'Previewing both · apply ' + title(draft.direction) : 'Previewing a shared draft'}</span>
          <Button size="sm" variant="ghost" onClick={() => choose(draft.id, draft.direction)}>Dismiss</Button>
          <Button size="sm" onClick={useSharedDraft}>Use draft</Button>
        </div>}
        <Stage {...props} {...{other, choose, library, setFlip, compare, setCompare, mode, view, elapsed}}
          sharedCamera={review?.camera} athlete={initial.athlete}
          handles={pane === 'pose' && !playing && !review} />
        <Timeline {...props} {...{playing, play, loop, setLoop, speed, setSpeed, cursor, last}} />
      </main>
      <Inspector {...props} {...{pane, setPane, mode, setMode, copyPose, pastePose, copied}} duration={duration}
        tune={next => update(next, frame, true)}
        modified={changed(item)} reset={() => update(item.original, entryFrame(item.original))} />
      {notice && <div className="toast" role="status">{notice}</div>}
      <Shortcuts dialog={dialog} />
    </div>
  </TooltipProvider>
}

createRoot(document.getElementById('root')).render(<Studio />)
