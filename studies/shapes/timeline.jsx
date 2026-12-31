import {useLayoutEffect, useRef, useState} from 'react'
import {Pause, Play, Repeat, StepBack, StepForward} from 'lucide-react'
import {clamp, isStudy} from './motion.js'
import {speeds} from './links.js'
import {filmstrip} from './view.js'
import {Select, Tool} from './controls.jsx'

function Track({take, cursor, seek, athlete, track}) {
  const canvas = useRef(null)
  const [width, setWidth] = useState(720)
  const last = take.frames.length - 1
  const marker = take.contact ?? take.lift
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
  function scrub(e) {
    const rect = e.currentTarget.getBoundingClientRect()
    const inset = rect.width / (count * 2)
    seek(Math.round((e.clientX - rect.left - inset) / (rect.width - 2 * inset) * last))
  }
  return <>
    {isStudy(take.id) && <Landmarks {...{take, cursor, seek, count}} />}
    <div ref={track} className="strip" role="slider" tabIndex={0} aria-label="Frame" aria-valuenow={cursor}
      aria-valuemin={0} aria-valuemax={last} aria-valuetext={'Frame ' + cursor + ' of ' + last}
      onPointerDown={e => {
        if (e.button === 0 && e.isPrimary) {
          e.currentTarget.setPointerCapture(e.pointerId)
          scrub(e)
        }
      }}
      onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e) }}
      style={{'--columns': count}}>
      <canvas ref={canvas} aria-hidden />
      <div className="rail">
        {marker !== null && <span className="lift-mark" style={{left: left(marker)}} />}
        <div className="playhead" style={{left: left(cursor)}} />
      </div>
    </div>
  </>
}

function Landmarks({take, cursor, seek, count}) {
  const end = take.frames.length - 1
  const marks = take.id === 'entry'
    ? [['Prep start', 0], ['First contact', take.contact], ['Full compression', end]]
    : [['Full compression', 0], ['Liftoff', end]]
  const at = take.contact && (0.5 + (count - 1) * take.contact / end) / count * 100 + '%'
  return <div className="landmarks" style={{'--contact': at}}>
    {marks.map(([name, frame]) =>
      <button key={name} aria-current={cursor === frame ? 'step' : undefined}
        title={name + ' · Frame ' + frame} onClick={() => seek(frame)}>{name}</button>)}
  </div>
}

export function Timeline({playing, play, loop, setLoop, rate, setRate, ...props}) {
  const {take, cursor, seek} = props
  const last = take.frames.length - 1
  const study = isStudy(take.id)
  const ms = Math.round((cursor - (take.id === 'entry' ? last : 0)) * take.step * 1000)
  return <footer data-study={study}>
    <Track {...props} />
    <div className="transport">
      <div className="readout">
        <output aria-label="Current frame">Frame <b>{cursor}</b> / {last}</output>
        {study && <span className="timing" title="Time relative to full compression">{ms > 0 ? '+' : ''}{ms} ms</span>}
        {!study && take.lift !== null &&
          <Tool name="Liftoff" hint={'Jump to liftoff · Frame ' + take.lift + ' (T)'} size="sm"
            className="lift" onClick={() => seek(take.lift)}>Liftoff</Tool>}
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
