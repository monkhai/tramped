import {useRef} from 'react'
import {ClipboardPaste, Copy, DiamondMinus, DiamondPlus, PersonStanding, RotateCcw, SlidersHorizontal} from 'lucide-react'
import {groups, limits} from '../../pose/poses.js'
import {curves, clamp, fps, maxFrames, minFrames, pin, progress, removeKey, unpin} from './motion.js'
import {Button, Slider, Tabs, TabsContent, TabsList, TabsTrigger} from './ui'
import {Choices, NumberField, Select, Tool} from './controls.jsx'

const percent = n => Math.round(n * 1000) / 10 + '%'
const round = n => Math.round(n * 10) / 10

function Easing({curve, onChange, time}) {
  const graph = useRef(null)
  const [x1, y1, x2, y2] = curve
  const selected = Object.keys(curves).find(k => curves[k].every((v, i) => v === curve[i]))
  const path = 'M0 100 C' + [x1 * 100, 100 - y1 * 100, x2 * 100, 100 - y2 * 100, 100, 0].join(' ')
  function handle(x, y, index) {
    function move(a, b) {
      const next = [...curve]
      next.splice(index * 2, 2, ...[a, b].map(v => Math.round(clamp(v, 0, 1) * 100) / 100))
      onChange(next)
    }
    return <button className="handle" style={{left: percent(x), bottom: percent(y)}}
      aria-label={index ? 'End easing handle' : 'Start easing handle'}
      title="Drag to change easing or use the arrow keys"
      onPointerDown={e => {e.currentTarget.setPointerCapture(e.pointerId)}}
      onPointerMove={e => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const r = graph.current.getBoundingClientRect()
        move((e.clientX - r.left) / r.width, (r.bottom - e.clientY) / r.height)
      }}
      onKeyDown={e => {
        const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
        const dy = Number(e.key === 'ArrowUp') - Number(e.key === 'ArrowDown')
        if (!dx && !dy) return
        e.preventDefault()
        e.stopPropagation()
        move(x + dx * .01, y + dy * .01)
      }} />
  }
  return <div className="easing">
    <div className="row"><h3>Easing</h3>
      <Select label="Easing" value={selected ?? 'Custom'} onChange={key => onChange(curves[key])}>
        {Object.keys(curves).map(k => <option key={k}>{k}</option>)}
        {!selected && <option disabled>Custom</option>}
      </Select>
    </div>
    <div className="graph">
      <div className="plot" ref={graph}>
        <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none">
          <defs>
            <linearGradient id="fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity=".23" />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity=".025" />
            </linearGradient>
          </defs>
          <path d={path + ' L100 100 Z'} fill="url(#fill)" />
          <path d="M0 100L100 0" className="guide" />
          <path className="tangent" d={'M0 100L' + x1 * 100 + ' ' + (100 - y1 * 100) +
            ' M100 0L' + x2 * 100 + ' ' + (100 - y2 * 100)} />
          <path className="spline" d={path} />
        </svg>
        <span className="graph-time" style={{left: percent(time), height: percent(progress(time, curve))}} />
        {handle(x1, y1, 0)}{handle(x2, y2, 1)}
      </div>
    </div>
  </div>
}

function TimingTrack({name, range, change, children}) {
  return <div className="timing-track">
    <div className="row">
      {children ?? <span>{name}</span>}
      <output>{range[0]}% <span>–</span> {range[1]}%</output>
    </div>
    <Slider labels={[name + ' start', name + ' end']} value={range} minStepsBetweenThumbs={1}
      preserveThumbOrder onValueChange={change} />
  </div>
}

function LaunchTiming({launch, frames, change}) {
  return <section className="windows launch">
    <h3>Tramp takeoff</h3>
    <div className="launch-lengths">
      <label>Push-off<NumberField label="Push-off in frames" unit="f" min={2}
        max={frames - launch.hold - 2} value={launch.push} onChange={push => change({...launch, push})} /></label>
      <label>Hold<NumberField label="Overhead hold in frames" unit="f" min={0}
        max={frames - launch.push - 2} value={launch.hold} onChange={hold => change({...launch, hold})} /></label>
    </div>
    <p>Time the lift and extension during push-off. Hold the overhead reach after liftoff.</p>
    <TimingTrack name="Arm lift" range={launch.arms} change={arms => change({...launch, arms})} />
    <TimingTrack name="Knee extension" range={launch.legs} change={legs => change({...launch, legs})} />
  </section>
}

function Timing({draft, frame, tune, duration}) {
  const {frames, windows, turn, curve, launch} = draft
  const minimum = minFrames(draft)
  const start = launch ? launch.push + launch.hold : 0
  const graph = <Easing time={clamp((frame - start) / (frames - start), 0, 1)} curve={curve}
    onChange={value => tune({...draft, curve: value})} />
  // Keep the twist angle in view even when a fold also has four body tracks.
  const tracks = Object.keys(windows).filter(name => name !== 'Turn')
  if (windows.Turn) tracks.unshift('Turn')
  return <>
    <section className="duration">
      <div className="row">
        <h3>Duration</h3>
        <span className="value-pair"><span>{Math.round(frames * 1000 / fps)} ms</span>
          <NumberField label="Duration in frames" unit="f" value={frames} min={minimum}
            max={maxFrames} onChange={duration} />
        </span>
      </div>
      <Slider labels={['Duration']} min={Math.min(minimum, maxFrames - 1)} max={maxFrames} value={[frames]}
        disabled={minimum === maxFrames} onValueChange={([n]) => duration(n)} />
      {!launch && graph}
    </section>
    {launch && <LaunchTiming {...{launch, frames}} change={value => tune({...draft, launch: value})} />}
    <section className="windows">
      <h3>{launch ? 'Airborne shape' : 'Body timing'}</h3>
      <p>{launch ? 'Timing runs from frame ' + start + ' to ' + frames + '.' : 'Drag the ends to set when each part moves.'}</p>
      {tracks.map(track => <TimingTrack key={track} name={track} range={windows[track]}
        change={value => tune({...draft, windows: {...windows, [track]: value}})}>
        {track === 'Turn' ? <label className="twist-angle">Twist
          <NumberField label="Twist angle in degrees" unit="°" min={0} max={720} value={turn}
            onChange={value => tune({...draft, turn: value})} />
        </label> : null}
      </TimingTrack>)}
      {launch && graph}
    </section>
  </>
}

export function KeyButton({draft, frame, update, review}) {
  const end = frame === 0 || frame === draft.frames
  const keyed = Boolean(draft.keys[frame])
  const name = end ? 'Reset end pose' : keyed ? 'Remove key' : 'Add key'
  return <Tool name={name} hint={name + ' (K)'} variant="outline" size="sm" className="key-button"
    disabled={!!review || (end && !Object.keys(draft.keys[frame]).length)}
    onClick={() => update(keyed ? removeKey(draft, frame) : pin(draft, frame))}>
    {keyed ? <DiamondMinus /> : <DiamondPlus />}<span>{name}</span>
  </Tool>
}

function Pose({draft, frame, update, pause, at, mode, setMode, copied, copyPose, pastePose}) {
  const axis = {Bend: 1, Side: 2, Twist: 3}[mode]
  const {pose} = at(frame)
  const keyed = Object.hasOwn(draft.keys, frame)
  return <>
    <section className="pose-header">
      <div className="row">
        <h3>Frame {frame}</h3>
        <div className="pose-actions">
          <Tool name="Copy pose" hint="Copy pose (⌘ C)" onClick={copyPose}><Copy /></Tool>
          <Tool name="Paste pose" hint="Paste pose (⌘ V)" disabled={!copied} onClick={pastePose}><ClipboardPaste /></Tool>
          <KeyButton {...{draft, frame, update}} />
        </div>
      </div>
      <p>{keyed ? 'Drag a joint or adjust its angle below.' : 'Drag a joint to add a key at this frame.'}</p>
      <Choices label="Joint axis" options={{Bend: 'Bend', Side: 'Side', Twist: 'Twist'}}
        value={mode} onChange={setMode} />
    </section>
    {groups.map(([group, , rows]) =>
      <section key={group} className="pose-group">
        <h3>{group}</h3>
        {rows.map(row => {
          const joint = row[axis]
          const [min, max] = limits[joint]
          const label = row[0] + ' ' + mode.toLowerCase()
          const change = v => update(pin(draft, frame, {[joint]: v}))
          const value = round(pose[joint])
          const pinned = draft.keys[frame]?.[joint] !== undefined
          return <div className="joint" key={joint}>
            {pinned ? <button className="unpin" aria-label={'Unpin ' + label}
              title="Restore this angle to the motion curve"
              onClick={() => update(unpin(draft, frame, joint))}>{row[0]}<RotateCcw /></button> : <span>{row[0]}</span>}
            <Slider labels={[label]} min={min} max={max} step={.1} value={[value]}
              onPointerDown={pause} onValueChange={([n]) => change(n)} />
            <NumberField label={label + ' in degrees'} min={min} max={max} unit="°" step={.1}
              value={value} onChange={change} onFocus={pause} />
          </div>
        })}
      </section>
    )}
  </>
}

export function Inspector({reset, modified, pane, setPane, review, ...props}) {
  return <aside aria-label="Inspector">
    <Tabs value={pane} onValueChange={value => {props.pause(); setPane(value)}}>
      <TabsList aria-label="Inspector" variant="line">
        <TabsTrigger value="timing"><SlidersHorizontal />Timing</TabsTrigger>
        <TabsTrigger value="pose"><PersonStanding />Pose</TabsTrigger>
      </TabsList>
      <TabsContent value="timing"><div inert={Boolean(review)}><Timing {...props} /></div></TabsContent>
      <TabsContent value="pose"><div inert={Boolean(review)}><Pose {...props} /></div></TabsContent>
    </Tabs>
    <div className="reset">
      <Button variant="ghost" disabled={!!review || !modified} onClick={reset}>
        <RotateCcw />Reset transition
      </Button>
    </div>
  </aside>
}
