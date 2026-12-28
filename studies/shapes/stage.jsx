import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {LoaderCircle, RotateCcw, RotateCw} from 'lucide-react'
import {studioView} from './view.js'

export function Stage({view, athlete, takes, cursor, camera, onTap, children}) {
  const ref = useRef(null)
  const touch = useRef(null)
  const [status, setStatus] = useState('loading')
  useEffect(() => {
    let closed = false
    const canvas = ref.current
    const lost = () => setStatus('lost')
    const restored = () => setStatus('3d')
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', restored)
    studioView(canvas, athlete).then(scene => {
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
    view.current?.restore(camera)
  }, [status, camera, view])
  useLayoutEffect(() => {
    if (status === '3d' || status === 'joints') view.current.update({takes, cursor})
  }, [status, takes, cursor, view])

  function tap(e) {
    const down = touch.current
    touch.current = null
    if (down && Math.hypot(down.x - e.clientX, down.y - e.clientY) < 5) onTap?.()
  }
  return <section className="scene" aria-label="Free Play motion">
    <canvas ref={ref} data-mode={status} aria-label="Drag to orbit. Pinch or scroll to zoom. Double-click to reset."
      onPointerDown={e => { touch.current = e.isPrimary && e.pointerType === 'touch' ? {x: e.clientX, y: e.clientY} : null }}
      onPointerUp={tap}
      onDoubleClick={() => view.current?.restore()} />
    {status === 'loading' && <div className="loading"><LoaderCircle />Loading gymnast…</div>}
    {status === 'lost' && <div className="loading">Waiting for graphics to recover…</div>}
    {status === 'error' && <div className="loading">Couldn’t load the gymnast. Reload to try again.</div>}
    {status === 'joints' && <small className="fallback">Joint view · WebGL unavailable</small>}
    {takes.length === 2 && <div className="comparison">
      <span><RotateCw />Forward</span><span><RotateCcw />Backward</span>
    </div>}
    {children}
  </section>
}
