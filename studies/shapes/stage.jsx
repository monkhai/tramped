import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {ArrowLeftRight, ArrowRight, ChevronDown, Columns2, LoaderCircle, Maximize, Minus, Plus, RotateCcw, RotateCw, Rotate3d, SquareSplitHorizontal} from 'lucide-react'
import {Choices, Tool} from './controls.jsx'
import {changed} from './drafts.js'
import {clamp, directions, groupName, label, pairs, pin, reverse, sources, title} from './motion.js'
import {studioView} from './view.js'
import {angles} from '../../pose/scene.js'
import {createDrag} from '../../pose/drag.js'
import {groups, limits} from '../../pose/poses.js'

const fields = Object.fromEntries(groups.flatMap(([, , rows]) => rows.map(row => [row[1], row])))

function Handles({layer, view, mode, draft, frame, at, update}) {
  const drag = useRef(null)
  function start(e) {
    if (e.button !== 0 || !view.current || drag.current) return
    e.preventDefault()
    const key = e.currentTarget.dataset.joint
    const field = fields[angles[key]][{Bend: 1, Side: 2, Twist: 3}[mode]]
    const origin = view.current.point(key)
    const pose = at(frame).pose
    const direct = mode === 'Twist' || (mode === 'Side' && !['elbow', 'wrist', 'hand', 'knee', 'ankle', 'toe'].includes(key))
    const solve = direct ? x => ({[field]: clamp(pose[field] + (x - origin.x) * .55, ...limits[field])})
      : createDrag({key, pose, limits, frontal: mode === 'Side', project: p => ({[key]: view.current.point(key, p)})})
    drag.current = {draft, pose, solve, dx: origin.x - e.clientX, dy: origin.y - e.clientY}
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function move(e) {
    if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    const {draft, pose, solve, dx, dy} = drag.current
    const next = solve(e.clientX + dx, e.clientY + dy)
    const patch = {}
    for (const [k, v] of Object.entries(next)) {
      if (v !== pose[k]) patch[k] = Math.round(v * 10) / 10
    }
    update(Object.keys(patch).length ? pin(draft, frame, patch) : draft)
  }
  return <div className="joints" ref={layer}>
    {Object.entries(angles).map(([key, angle]) =>
      <button key={key} tabIndex={-1} data-joint={key} aria-label={'Drag ' + fields[angle][0]}
        title={fields[angle][0] + ' · ' + mode} onPointerDown={start} onPointerMove={move}
        onLostPointerCapture={() => {drag.current = null}} />)}
  </div>
}

function Heading({draft, choose, library}) {
  const [from, to] = draft.id.split('-')
  return <div className="stage-heading">
    <div className="pair">
      <h1>{title(from)}<ArrowRight />{title(to)}<ChevronDown className="mobile" />
        <select className="mobile" aria-label="Transition" value={draft.id}
          onChange={e => choose(e.target.value, draft.direction)}>
          {sources.map(start => <optgroup key={start} label={groupName(start)}>
            {pairs.filter(id => id.startsWith(start + '-')).map(id =>
              <option key={id} value={id}>{label(id)}{changed(library[id + '/' + draft.direction]) ? ' •' : ''}</option>)}
          </optgroup>)}
        </select>
      </h1>
      {reverse(draft.id) && <Tool name="Reverse transition" hint={'Switch to ' + label(reverse(draft.id)) + ' (R)'}
        onClick={() => choose(reverse(draft.id), draft.direction)}><ArrowLeftRight /></Tool>}
    </div>
    <Choices label="Flip direction" className="direction" value={draft.direction}
      onChange={direction => choose(draft.id, direction)}
      options={{forward: <><RotateCw />Forward</>, backward: <><RotateCcw />Backward</>}} />
  </div>
}

export function Stage({compare, setCompare, flip, setFlip, choose, library, handles, mode,
  view, athlete, sharedCamera, elapsed, ...props}) {
  const {draft, at, other} = props
  const split = compare === 'directions'
  const ref = useRef(null)
  const layer = useRef(null)
  const [status, setStatus] = useState('loading')
  const [camera, setCamera] = useState({view: '¾', percent: 100})
  useEffect(() => {
    let closed = false
    const canvas = ref.current
    const lost = () => setStatus('lost')
    const restored = () => setStatus('3d')
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', restored)
    studioView(canvas, setCamera, athlete).then(scene => {
      if (closed) return scene.dispose()
      view.current = scene
      setStatus(scene.mode)
    }).catch(error => {
      console.error(error)
      setStatus('error')
    })
    return () => {
      closed = true
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', restored)
      view.current?.dispose()
      view.current = null
    }
  }, [athlete, view])
  useLayoutEffect(() => {
    if (sharedCamera) view.current?.restore(sharedCamera)
  }, [status, sharedCamera, view])
  useLayoutEffect(() => {
    if (status === '3d' || status === 'joints') {
      view.current?.update({draft, elapsed, frame: Math.min(elapsed, draft.frames), at,
        compare, flip, other, handles: layer.current})
    }
  }, [status, draft, elapsed, at, compare, flip, other, handles, view])

  return <section className="stage" aria-label="Gymnast preview">
    <Heading {...{draft, choose, library}} />
    <div className="scene" data-takeoff={!!draft.launch}>
      <canvas ref={ref} data-mode={status} aria-label="Drag to orbit. Scroll or pinch to zoom."
        onDoubleClick={() => view.current?.zoom(0)} />
      {status === 'loading' && <div className="loading"><LoaderCircle />Loading gymnast…</div>}
      {status === 'lost' && <div className="loading">Waiting for graphics to recover…</div>}
      {status === 'error' && <div className="loading">Couldn’t load the gymnast. Reload to try again.</div>}
      {status === 'joints' && <small className="fallback">Joint view · WebGL unavailable</small>}
      {compare && <div className="comparison">
        {split ? directions.map(dir => {
          const active = draft.direction === dir
          return <span key={dir} data-active={active}>
            <button aria-label={'Edit ' + dir + ' direction'} aria-pressed={active}
              onClick={() => { if (!active) choose(draft.id, dir) }}>
              {dir === 'forward' ? <RotateCw /> : <RotateCcw />}
              {title(dir)} · {active ? draft.frames : other.draft.frames}f
            </button>
          </span>
        }) : <><span>Original · {other.draft.frames}f</span><span data-active="true">Draft · {draft.frames}f</span></>}
      </div>}
      {handles && (status === '3d' || status === 'joints') && <Handles {...props} {...{layer, view, mode}} />}
      <div className="stage-tools">
        <Choices label="Camera view" value={camera.view} onChange={value => view.current?.view(value)}
          options={{Side: 'Side', '¾': '¾', Front: 'Front'}} />
        <div className="toolset">
          <Tool name="Preview flip" hint="Preview a half somersault (F)" size="sm"
            aria-pressed={flip} onClick={() => setFlip(!flip)}><Rotate3d /><span>Flip</span></Tool>
          <Tool name="Compare directions" hint="Forward and backward drafts side by side (D)" size="sm"
            aria-pressed={split} onClick={() => setCompare(split ? false : 'directions')}><Columns2 /><span>Directions</span></Tool>
          <Tool name="Compare" hint="Compare this draft with its original (C)" size="sm"
            aria-pressed={compare === true} onClick={() => setCompare(compare !== true)}><SquareSplitHorizontal /><span>Compare</span></Tool>
        </div>
      </div>
      <div className="camera-tools">
        <span className="orbit-help">{handles ? 'Drag a joint to edit' : 'Drag to orbit'} <span>·</span> Scroll to zoom</span>
        <div className="toolset">
          <Tool name="Zoom out" disabled={camera.percent <= 55} onClick={() => view.current?.zoom(.85)}><Minus /></Tool>
          <button className="zoom" aria-label="Reset zoom" onClick={() => view.current?.zoom(0)}>{camera.percent}%</button>
          <Tool name="Zoom in" disabled={camera.percent >= 350} onClick={() => view.current?.zoom(1 / .85)}><Plus /></Tool>
          <Tool name="Reset camera" onClick={() => view.current?.view('¾')}><Maximize /></Tool>
        </div>
      </div>
    </div>
  </section>
}
