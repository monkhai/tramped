// Only completed draws enter the window. The first draw establishes a
// timestamp, so neither startup nor time spent asleep dilutes the rate.
export function frameWindow(){
  let since,frames=0,cpu=0,gpu=0,samples=0
  return (now,work,graphics)=>{
    if(since===undefined){since=now;return}
    frames++
    cpu+=work
    if(graphics>0){gpu+=graphics;samples++}
    const elapsed=now-since
    if(elapsed<500)return
    const result={fps:frames*1000/elapsed,cpu:cpu/frames,gpu:samples?gpu/samples:null}
    since=now
    frames=cpu=gpu=samples=0
    return result
  }
}

// Sample at most once per 50 ms. One query can be pending. Never wait for
// the GPU, read an unavailable result or nest inside another profiler.
export function gpuTimer(gl){
  const ext=gl?.getExtension('EXT_disjoint_timer_query_webgl2')
  if(!ext)return
  const target=ext.TIME_ELAPSED_EXT
  let query,running=false,next=0
  function reset(){
    if(query)gl.deleteQuery(query)
    query=null
    running=false
    next=0
  }
  function begin(now){
    if(now<next||gl.isContextLost())return
    next=now+50
    if(gl.getQuery(target,gl.CURRENT_QUERY))return
    let ms
    if(query){
      const ready=gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE)
      if(gl.getParameter(ext.GPU_DISJOINT_EXT)){
        reset()
        return
      }
      if(!ready)return
      ms=gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6
    }else{
      query=gl.createQuery()
      if(!query)return
    }
    gl.beginQuery(target,query)
    running=true
    return ms
  }
  function end(){
    if(running)gl.endQuery(target)
    running=false
  }
  return {begin,end,reset}
}

function readout(canvas){
  const panel=document.createElement('div')
  panel.className='preview-stats'
  panel.setAttribute('aria-hidden','true')
  panel.innerHTML='<span>FPS</span><b>0</b><span>CPU</span><b>—</b><span>GPU</span><b>—</b>'
  canvas.after(panel)
  const [fps,cpu,gpu]=panel.querySelectorAll('b')
  const duration=value=>value==null?'—':(value<.1?'<0.1':value.toFixed(1))+' ms'
  return values=>{
    fps.textContent=String(Math.round(values?.fps??0))
    cpu.textContent=duration(values?.cpu)
    gpu.textContent=duration(values?.gpu)
  }
}

export function previewMeter(canvas){
  if(new URLSearchParams(location.search).get('perf')==='0')return
  const show=readout(canvas)
  let timer,started,last,graphics,record,timeout
  function idle(){
    clearTimeout(timeout)
    record=null
    timer?.reset()
    show()
  }
  function checkIdle(){
    const remaining=750-(performance.now()-last)
    if(remaining>0)timeout=setTimeout(checkIdle,remaining)
    else idle()
  }
  document.addEventListener('visibilitychange',idle)
  canvas.addEventListener('webglcontextlost',()=>{timer=undefined;idle()})
  canvas.addEventListener('webglcontextrestored',()=>{timer=undefined})
  return {
    start(){started=performance.now()},
    draw(){
      // Three must create the context first, with the game's own attributes.
      if(timer===undefined)timer=gpuTimer(canvas.getContext('webgl2'))??null
      if(record&&started-last>750)idle()
      graphics=timer?.begin(started)
    },
    end(){
      timer?.end()
      const work=performance.now()-started
      last=started
      if(!record){
        record=frameWindow()
        timeout=setTimeout(checkIdle,750)
      }
      const values=record(started,work,graphics)
      if(values)show(values)
    }
  }
}
