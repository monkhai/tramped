import assert from 'node:assert/strict'
import test from 'node:test'
import {compileFunction} from 'node:vm'
import {MathUtils,MeshStandardMaterial,ShaderLib} from 'three'
import {weaveBed} from './webbing.js'

// These operations are component-wise. Run one axis of the installed GLSL
// as scalar arithmetic so a change to the live filter is measured here too.
function tapeFilter(){
  const material=new MeshStandardMaterial({transparent:true})
  weaveBed({bed:{material}})
  const shader={...ShaderLib.standard}
  material.onBeforeCompile(shader)
  material.map.dispose()
  material.dispose()
  const src=shader.fragmentShader
  assert.match(src,/webSurface\(diffuseColor,normal,roughnessFactor,faceDirection\)/)
  const helpers=src.match(/vec2 web(?:Band|Tape)\([^{}]*\)\{[^{}]+\}/g).join('\n')
    .replace(/vec2 (\w+)\(([^)]+)\)/g,(_,name,args)=>`function ${name}(${args.replaceAll('vec2 ','')})`)
  const setup=src.match(/vec2 (?:gain|resolved|width|radius|travel)=[^;]+;/g)
  const edges=src.match(/q\+=clamp[^;]+;|vec2 (?:cover|wall)=[^;]+;/g)
  const shading=src.match(/wall\/=max[^;]+;|vec2 (?:bevel|crisp|roll|fibre|across|tone)=[^;]+;/g)
  const make=compileFunction(`
    const {min,max,abs,sign,cos,sin,PI}=Math,PI2=2*PI,RECIPROCAL_PI=1/PI
    const vec2=x=>x
    ${helpers.replaceAll('vec2 ','const ')}
    return (q,footprint,density,gauge,ray,crossing)=>{
      ${setup.join('\n').replaceAll('vec2 ','const ')}
      const rise=crossing*resolved
      ${edges.join('\n').replaceAll('vec2 ','let ')}
      const projected=wall,tuck=.20,yarn={ba:(gauge/density-.002)/.00012}
      ${shading.join('\n').replaceAll('vec2 ','const ')}
      return {cover,wall:projected,across,tone}
    }`,['smoothstep','clamp','mix'])
  return make((a,b,x)=>MathUtils.smoothstep(x,a,b),MathUtils.clamp,MathUtils.lerp)
}
const sample=tapeFilter()
const density=27/.529,gauge=.002*density
const count=512

test('The web keeps its projected area and sidewall at normal and grazing incidence',()=>{
  for(const [pitch,yarn] of [[.529,0],[.530,-1],[.536,1]]){
    const d=27/pitch,g=d*(.002+.00012*yarn)
    for(const ray of [-7,-1.5,0,.8,3.4,7]){
      const width=Math.min(.32,g+d*.00059*Math.abs(ray))
      for(const pixels of [1.2,2,2.5,3.2,4,4.5,5,6,8,12]){
        let area=0,side=0
        for(let i=0;i<count;i++){
          const q=(i+.5)/count-.5
          const {cover,wall}=sample(q,1/pixels,d,g,ray,1)
          assert.ok(cover>=0&&cover<=1&&wall>=0&&wall<=cover+1e-12)
          area+=cover
          side+=wall
        }
        assert.ok(Math.abs(area/count-2*width)<1e-6)
        assert.ok(Math.abs(side/count-2*(width-g))<1e-6)
      }
    }
  }
})

test('At gameplay distance the weave keeps its first harmonic without a second-harmonic beat',()=>{
  for(const pixels of [1.5,2,2.5,3,3.2,4,5,6,9]){
    let first=0,second=0
    for(let i=0;i<count;i++){
      const q=(i+.5)/count-.5,phase=2*Math.PI*q
      const {cover}=sample(q,1/pixels,density,gauge,0,0)
      if(pixels<=2)assert.equal(cover,2*gauge)
      first+=2*cover*Math.cos(phase)/count
      second+=2*cover*Math.cos(2*phase)/count
    }
    if(pixels<=4)assert.ok(Math.abs(second)<1e-10)
    if(pixels>=3)assert.ok(first>.17)
    if(pixels>=6)assert.ok(first>.34&&second>.20)
  }
})

test('The lit sidewall blends smoothly across both frequency cutoffs',()=>{
  // Illuminate a single tape with the other direction unresolved. Use
  // the shader's slope and tone before the final lighting and exposure.
  function lit(q,pixels,ray,light){
    const {cover,across,tone}=sample(q,1/pixels,density,gauge,ray,0)
    const diffuse=(Math.cos(light)-across*Math.sin(light))/Math.hypot(1,across)
    return cover*tone*Math.max(0,diffuse)
  }
  for(const ray of [-7,-1,0,2,6])for(const light of [-1.1,0,.7,1.3]){
    for(const pixels of [2,1/.30,4,6])for(let i=0;i<64;i++){
      const q=(i+.5)/64-.5
      const a=lit(q,pixels-.001,ray,light),b=lit(q,pixels,ray,light),c=lit(q,pixels+.001,ray,light)
      assert.ok(Math.abs(c-a)<.002&&Math.abs(c-2*b+a)<.00002)
    }
  }
})
