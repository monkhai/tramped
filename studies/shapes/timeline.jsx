import {useLayoutEffect, useRef, useState} from 'react'
import {GripVertical, Pause, Play, Repeat, StepBack, StepForward} from 'lucide-react'
import {clamp, isStudy, isTakeoff, keyStep, maxKeyMs, takeoffKey} from './motion.js'
import {speeds} from './links.js'
import {foldStart} from './straight-fold.js'
import {filmstrip} from './view.js'
import {Select, Tool} from './controls.jsx'

function KeyMarker({take, moveKey, left}) {
  const drag = useRef(null)
  const grip = useRef(null)
  const {id, lift, keyFrame, keyMs} = take
  const key = takeoffKey(id)
  const symbol = key === 'ArrowUp' ? '↑' : key.slice(-1)
  const atLift = key === 'ArrowUp' ? 'Queued' : 'Held'
  const last = lift + maxKeyMs / keyStep
  function startDrag(e) {
    if (!e.isPrimary || e.button !== 0) return
    const rect = e.currentTarget.getBoundingClientRect()
    const pixels = rect.width / (take.frames.length - 1)
    // Preserve the grab point on the tab. Pressing the track itself
    // places the key directly under the pointer and starts a drag.
    const frame = grip.current.contains(e.target) ? keyFrame : Math.round((e.clientX - rect.left) / pixels)
    drag.current = {id: e.pointerId, frame, x: e.clientX, pixels}
    grip.current.setPointerCapture(e.pointerId)
    grip.current.focus({preventScroll: true})
    moveKey(frame)
  }
  function move(e, commit = false) {
    const start = drag.current
    if (!start || start.id !== e.pointerId) return
    const steps = Math.round((e.clientX - start.x) / start.pixels)
    moveKey(start.frame + steps, commit)
    if (commit) drag.current = null
  }
  function adjust(e) {
    const step = e.shiftKey ? 5 : 1
    const target = {Home: lift, End: last, ArrowLeft: keyFrame - step, ArrowRight: keyFrame + step,
      ArrowDown: keyFrame - step, ArrowUp: keyFrame + step}[e.key]
    if (target === undefined) return
    e.preventDefault()
    moveKey(target, true)
  }
  return <div className="key-rail rail" onPointerDown={startDrag}>
    <div className="key-span" style={{left: left(lift), width: left(last - lift)}}
      title={'Place the key from liftoff to +' + maxKeyMs + ' ms'} />
    <div className="key-line" style={{left: left(keyFrame)}}>
      <div ref={grip} className="key-grip" role="slider" tabIndex={0} aria-label="Key press"
        aria-valuemin={lift} aria-valuemax={last} aria-valuenow={keyFrame}
        aria-valuetext={symbol + ' at frame ' + keyFrame + ', ' + (keyMs ? keyMs + ' ms after liftoff' : atLift + ' at liftoff')}
        title="Drag to set the key press. Double-click to reset to liftoff."
        onKeyDown={adjust} onDoubleClick={() => moveKey(lift, true)}
        onPointerMove={e => move(e)} onPointerUp={e => move(e, true)}
        onPointerCancel={() => { drag.current = null; moveKey(keyFrame, true) }}>
        <GripVertical /><kbd>{symbol}</kbd>
        <b>{keyFrame}</b>
        <span>{keyMs ? '+' + keyMs + ' ms' : atLift + ' · 0 ms'}</span>
      </div>
    </div>
  </div>
}

function Track({take, cursor, seek, athlete, track, landmarks, setKeyTime, midpoint}) {
  const canvas = useRef(null)
  const [width, setWidth] = useState(720)
  const last = take.frames.length - 1
  const marker = midpoint ?? take.contact ?? take.lift
  const editable = take.keyFrame !== undefined
  const count = Math.min(last + 1, clamp(Math.round(width / 78), 5, 17))
  const left = f => (f / last * 100) + '%'
  useLayoutEffect(() => {
    const resize = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    resize.observe(canvas.current)
    return () => resize.disconnect()
  }, [])
  useLayoutEffect(() => {
    filmstrip(canvas.current, take, count, athlete)
  }, [take, count, width, athlete])
  function moveKey(frame, commit = false) {
    setKeyTime(clamp((frame - take.lift) * keyStep, 0, maxKeyMs), commit)
  }
  function frameAt(e) {
    const rect = e.currentTarget.getBoundingClientRect()
    const inset = rect.width / (count * 2)
    return Math.round((e.clientX - rect.left - inset) / (rect.width - 2 * inset) * last)
  }
  return <>
    {landmarks && <Landmarks {...{take, cursor, seek, count, midpoint}} />}
    <div className="film" data-editable={editable} style={{'--columns': count}}>
      <div ref={track} className="strip" role="slider" tabIndex={0} aria-label="Frame" aria-valuenow={cursor}
        aria-valuemin={0} aria-valuemax={last} aria-valuetext={'Frame ' + cursor + ' of ' + last}
        onPointerDown={e => {
          if (e.button === 0 && e.isPrimary) {
            if (editable && e.shiftKey) return moveKey(frameAt(e), true)
            e.currentTarget.setPointerCapture(e.pointerId)
            seek(frameAt(e))
          }
        }}
        onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) seek(frameAt(e)) }}>
        <canvas ref={canvas} aria-hidden />
        <div className="rail">
          {marker !== null && <span className="lift-mark" style={{left: left(marker)}} />}
          {take.trial?.matched && <span className="shape-mark" style={{left: left(take.trial.first)}} />}
          {take.setRelease !== undefined && <span className="shape-mark" style={{left: left(take.setRelease)}} />}
          {(editable || take.setRelease !== undefined) && <span className="shape-mark" style={{left: left(take.arrival)}} />}
          <div className="playhead" style={{left: left(cursor)}} />
        </div>
      </div>
      {editable && <KeyMarker {...{take, moveKey, left}} />}
    </div>
  </>
}

const arrival = {straight: 'Straight', pike: 'Pike grip', tuck: 'Tuck grip', twist: 'Half twist'}

function Landmarks({take, cursor, seek, count, midpoint}) {
  const end = take.frames.length - 1
  const held = take.setRelease !== undefined
  const marks = held
    ? [['Hold A', 0], ['A → ' + takeoffKey(take.id).slice(-1), take.setRelease],
       ['Halfway', midpoint], [arrival[take.id.split('-')[1]], take.arrival]]
    : midpoint
    ? [['Straight', 0], ['Halfway', midpoint], [arrival[take.id.split('-')[1]], take.arrival ?? end]]
    : take.fullTwist
    ? [['Full compression', 0, 'Compression'], ['Liftoff · Peak arch', take.lift, 'Liftoff'],
       ['Eighth twist', take.eighthTwist, '45°'], ['Quarter twist', take.quarterTwist, '90°'],
       ['Half twist', take.arrival, '180°'], ['Full twist', take.fullTwist, '360°']]
    : take.trial
    ? [['Approach', 0], ['First contact', take.contact]]
    : take.id === 'entry'
    ? [['Prep start', 0], ['First contact', take.contact], ['Full compression', end]]
    : [['Full compression', 0], [take.arch === take.lift ? 'Liftoff · Peak arch' : 'Liftoff', take.lift]]
  if (isTakeoff(take.id) && !take.fullTwist) marks.push([arrival[take.id.split('-')[1]], take.arrival ?? end])
  if (take.trial?.matched) {
    marks.splice(1, 0, ['Entry starts', take.trial.first])
    if (end > take.contact) marks.push(['Full compression', end, 'Compression'])
  }
  // Two turn markers can be just seven frames apart. Keep the buttons
  // evenly spaced when their labels would collide on the time axis.
  const at = frame => (0.5 + (count - 1) * frame / end) / count * 100 + '%'
  const align = !take.trial && !take.fullTwist && (count >= 10 || (!held && take.arch === undefined))
  return <div className="landmarks" data-align={align}>
    {marks.map(([name, frame, short], index) =>
      <button key={name} style={{'--at': at(frame)}} aria-current={cursor === frame ? 'step' : undefined}
        data-marker={index === (held ? 2 : 1) || undefined}
        aria-label={name} data-arrival={frame === take.arrival || undefined} title={name + ' · Frame ' + frame}
        onClick={() => seek(frame)}>{short && count < 9 ? short : name}</button>)}
  </div>
}

export function Timeline({playing, play, loop, setLoop, rate, setRate, ...props}) {
  const {take, cursor, seek, midpoint} = props
  const last = take.frames.length - 1
  const takeoff = isTakeoff(take.id)
  const landmarks = isStudy(take.id) || takeoff || !!midpoint
  const zero = midpoint ? foldStart(take) : takeoff ? take.lift : take.trial ? take.contact : take.id === 'entry' ? last : 0
  const reference = midpoint ? 'start of fold'
    : takeoff ? 'liftoff' : take.trial ? 'first contact' : 'full compression'
  const ms = Math.round((cursor - zero) * take.step * 1000)
  const yaw = take.frames[cursor].visualYaw ?? take.frames[cursor].yaw
  return <footer data-study={landmarks}>
    <Track {...props} landmarks={landmarks} />
    <div className="transport">
      <div className="readout">
        <output aria-label="Current frame">Frame <b>{cursor}</b> / {last}</output>
        {landmarks && <span className="timing" title={'Time relative to ' + reference}>{ms > 0 ? '+' : ''}{ms} ms</span>}
        {take.fullTwist && <span className="timing twist-angle">{Math.round(yaw * 180 / Math.PI)}° twist</span>}
      </div>
      <div className="player">
        <Tool name="Previous frame" hint="Previous frame (←)" disabled={cursor === 0} onClick={() => seek(cursor - 1)}>
          <StepBack />
        </Tool>
        <Tool name={playing ? 'Pause' : 'Play'} hint="Play or pause (Space)" className="play" variant="default" onClick={play}>
          {playing ? <Pause /> : <Play />}
        </Tool>
        <Tool name="Next frame" hint="Next frame (→)" disabled={cursor === last} onClick={() => seek(cursor + 1)}>
          <StepForward />
        </Tool>
      </div>
      <div className="speed">
        <Tool name="Loop" hint="Loop playback (L)" aria-pressed={loop} onClick={() => setLoop(!loop)}><Repeat /></Tool>
        <Select label="Playback speed" value={rate} onChange={v => setRate(+v)}>
          {speeds.map(value => <option value={value} key={value}>{value}×</option>)}
        </Select>
      </div>
    </div>
  </footer>
}
