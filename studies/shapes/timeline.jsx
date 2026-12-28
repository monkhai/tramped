import {useLayoutEffect, useRef, useState} from 'react'
import {Pause, Play, Repeat, SkipBack, SkipForward, StepBack, StepForward} from 'lucide-react'
import {keyFrames} from '../../transition/clips.js'
import {clamp, fps, moveKey} from './motion.js'
import {speeds} from './drafts.js'
import {filmstrip} from './view.js'
import {NumberField, Select, Tool} from './controls.jsx'
import {KeyButton} from './inspector.jsx'

function Track({draft, cursor: frame, last: frames, at, seek, update, flip, review}) {
  const canvas = useRef(null)
  const track = useRef(null)
  const drag = useRef(null)
  const [width, setWidth] = useState(600)
  const count = Math.min(frames + 1, clamp(Math.round(width / 76), 4, 15))
  const inside = width * (1 - 1 / count)
  const step = [1, 2, 3, 4, 5, 10, 15, 20, 30, 60].find(n => n * inside / frames >= 33) ?? 60
  const left = f => f / frames * 100 + '%'
  useLayoutEffect(() => {
    const resize = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    resize.observe(canvas.current)
    return () => resize.disconnect()
  }, [])
  useLayoutEffect(() => {
    filmstrip(canvas.current, draft, at, flip, count, frames)
  }, [draft, at, flip, count, width, frames])
  function frameAt(e) {
    const rect = track.current.getBoundingClientRect()
    return clamp(Math.round((e.clientX - rect.left) / rect.width * frames), 0, frames)
  }
  function down(e) {
    if (e.button !== 0 || drag.current) return
    const key = Number(e.target.dataset.frame)
    const f = Number.isInteger(key) ? key : frameAt(e)
    const keys = keyFrames(draft)
    const i = keys.indexOf(key)
    drag.current = {pointer: e.pointerId, key, draft, start: e.clientX,
      moving: !review && i > 0 && i < keys.length - 1, min: keys[i - 1] + 1, max: keys[i + 1] - 1}
    e.currentTarget.setPointerCapture(e.pointerId)
    seek(f)
  }
  function move(e) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    if (!d.moving) return seek(frameAt(e))
    const target = d.key + Math.round((e.clientX - d.start) * frames / track.current.clientWidth)
    const next = clamp(target, d.min, d.max)
    if (next !== frame) update(moveKey(d.draft, d.key, next), next)
  }
  return <div className="strip" role="slider" tabIndex={0} aria-label="Timeline"
    aria-valuenow={frame} aria-valuemin={0} aria-valuemax={frames} aria-valuetext={'Frame ' + frame + ' of ' + frames}
    onPointerDown={down} onPointerMove={move} onLostPointerCapture={() => {drag.current = null}}
    style={{'--columns': count}}>
    <canvas ref={canvas} aria-hidden="true" />
    <div className="rail" ref={track}>
      {Array.from({length: frames + 1}, (_, f) =>
        <span key={f} style={{left: left(f)}} className="tick">
          {f === frames || (f % step === 0 && (frames - f) * inside / frames >= 22) ? f : null}
        </span>)}
      {draft.launch && <span className="lift-mark" style={{left: left(draft.launch.push)}} />}
      {frames > draft.frames && <span className="clip-hold" style={{left: left(draft.frames)}} />}
      <div className="playhead" style={{left: left(frame)}} />
      {keyFrames(draft).map(f => <span key={f} data-frame={f} className="key"
        data-active={frame === f} style={{left: left(f), width: Math.min(23, inside / frames)}}
        title={f === 0 || f === draft.frames ? 'End pose' : 'Frame ' + f + ' · Drag to retime'} />)}
    </div>
  </div>
}

export function Timeline({playing, play, loop, setLoop, speed, setSpeed, pause, ...props}) {
  const {draft, cursor: frame, last: frames, seek} = props
  return <section className="timeline" aria-label="Playback">
    <div className="transport">
      <div className="frame-readout">
        <span>Frame</span><NumberField label="Current frame" value={frame} min={0} max={frames}
          onChange={seek} onFocus={pause} /> <span className="muted">/ {frames}</span>
      </div>
      <div className="playback">
        <Tool name="First frame" hint="First frame (Home)" disabled={!frame} onClick={() => seek(0)}>
          <SkipBack />
        </Tool>
        <Tool name="Previous frame" hint="Previous frame (←)" disabled={!frame} onClick={() => seek(frame - 1)}>
          <StepBack />
        </Tool>
        <Tool name={playing ? 'Pause' : 'Play'} hint={playing ? 'Pause (Space)' : 'Play (Space)'}
          variant="default" className="play" onClick={play}>
          {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        </Tool>
        <Tool name="Next frame" hint="Next frame (→)" disabled={frame === frames} onClick={() => seek(frame + 1)}>
          <StepForward />
        </Tool>
        <Tool name="Last frame" hint="Last frame (End)" disabled={frame === frames} onClick={() => seek(frames)}>
          <SkipForward />
        </Tool>
      </div>
      <div className="play-options">
        <Tool name="Loop playback" hint="Loop playback (L)" aria-pressed={loop} onClick={() => setLoop(!loop)}>
          <Repeat />
        </Tool>
        <Select label="Playback speed" value={speed} onChange={n => setSpeed(+n)}>
          {speeds.map(n => <option key={n} value={n}>{n}×</option>)}
        </Select>
      </div>
    </div>
    <Track {...props} />
    <div className="timeline-footer">
      <KeyButton {...props} />
      <span>{keyFrames(draft).length} keys</span>
      {draft.launch && <button className="jump-lift" onClick={() => seek(draft.launch.push)}
        title="Jump to the frame the feet leave the bed (T)" aria-label="Jump to liftoff">
        Liftoff · {draft.launch.push}f
      </button>}
      <span className="time">{Math.round(1000 * frame / fps)} / {Math.round(1000 * frames / fps)} ms</span>
      <span className="fps">{fps} fps</span>
    </div>
  </section>
}
