import assert from 'node:assert/strict'
import test from 'node:test'
import {compileFunction} from 'node:vm'
import {MathUtils} from 'three'
import {whites} from './weave.js'

// Run the scalar GLSL filters with controlled screen derivatives. The
// footprint is in mm for seams and radians for periodic yarns.
function filter(name,span){
  const [,args,body]=whites.match(new RegExp('float castWhite'+name+'\\(([^)]+)\\)\\{([^}]+)\\}'))
  const glsl={
    vec2:(x,y)=>[x,y],dot:(a,b)=>a[0]*b[0]+a[1]*b[1],
    max:Math.max,cos:Math.cos,inversesqrt:x=>1/Math.sqrt(x),
    smoothstep:(a,b,x)=>MathUtils.smoothstep(x,a,b),
    dFdx:()=>.6*span,dFdy:()=>.8*span,fwidth:()=>span
  }
  return compileFunction(body.replace(/\b(float|vec2) /g,'const '),
    args.split(',').map(s=>s.split(' ').at(-1)),{contextExtensions:[glsl]})
}

test('Projected topstitch keeps its integrated contrast at gameplay and close range',()=>{
  for(const span of [1850/350,1850/1800]){
    const line=filter('Line',span)
    for(const radius of [.61,.84,1.67]){
      const step=(radius+span)/128
      let area=0
      for(let i=-128;i<128;i++)area+=step*line((i+.5)*step,radius)
      assert.ok(Math.abs(area-16*radius/15)<1e-5)
      assert.ok(line(0,radius)>0&&line(0,radius)<1)
    }
  }
})

test('A 3 mm stitch resolves in close-up and disappears before Nyquist',()=>{
  const frequency=2*Math.PI/3
  assert.ok(filter('Yarn',frequency*1850/1800)(0)>.3)
  for(const span of [Math.PI,frequency*1850/350]){
    const yarn=filter('Yarn',span)
    for(const phase of [0,1,Math.PI])assert.equal(yarn(phase),0)
  }
})
