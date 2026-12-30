import {cardTexture,useDetail,sampleCard,trouserDetail} from './textile.js'
import {legProfile,legShape} from './rings.js'
import * as THREE from 'three'

// Distances are in metres. Positive d goes from the hip down the leg.
// The cloth pattern follows the original ring coordinates through bends.
const silver = 0xb6b1ae, elastic = 0xb5b0ad, white = 0xded8ed
// Narrow, filtered seam and piping details stay attached to the fabric.
// Their apparent width tracks the camera, down to a subpixel thread.
const textile = `
  varying vec2 clothUV;
  float seam(float d, float halfWidth) {
    float spread = max(.00001, .54 * fwidth(d));
    float w = max(spread, halfWidth);
    return (halfWidth / w) * (1. - smoothstep(w - spread, w + spread, abs(d)));
  }
  float rib(float phase) {
    return cos(phase) * (1. - smoothstep(1.4, 3.7, fwidth(phase)));
  }
`
const pleats = `
  float h = clothUV.y, phi = 6.2831853 * clothUV.x;
  float lateral = sin(phi) * legSign, front = cos(phi);
  float opening = smoothstep(.025, .132, h);
  float crease = .54 * (1.-opening)/(1.-.5*opening)
    + smoothstep(.055,.19,h) * (.13-.11*smoothstep(.44,.77,h));
  float dist = lateral - crease;
  float width = mix(.016,.048,smoothstep(-.06,.82,h));
  float line = seam(dist, width), edge = seam(dist-.037, width*.65);
  float stitch = .91 + .09 * rib(h * 1860.);
  float outer = seam(front+.026,width) * max(0.,lateral);
  float hem = seam(h+.122,.0008)+seam(h+.101,.0008)
    + seam(h-.843,.00075)+seam(h-.855,.00075);
  float welt = seam(h+.096,.00135)+seam(h-.838,.00125);
  float gusset = seam(fit.z,.00105) * (1.-smoothstep(.054,.119,h));
  float pressed = smoothstep(-.094,-.087,h) * (1.-smoothstep(.831,.838,h));
  float shade = 1. + pressed * ((.16*edge-.22*line)*stitch - .17*outer)
    - .43*welt - .23*hem*stitch - .26*gusset;
  shade+=.18*seam(h+.091,.0014)+.15*seam(h+.124,.0009);
  // Dyed fibres break up the smooth, stretched satin highlights.
  vec2 yarn=floor(vec2(phi*42.,h*548.));
  shade+=.105*(fract(52.982*fract(dot(yarn,vec2(.06711,.005837))))-.5);
  float ribbing = rib(phi*68.) * .065;
  shade += ribbing * smoothstep(.857,.860,h);
  shade += (.011*rib(phi*132.+h*1725.)+.016*rib(phi*132.-h*1725.));
  diffuseColor.rgb *= shade;
  ${trouserDetail}
`
const ribbing = `
  float phi = clothUV.x * 6.2831853, x = clothUV.y;
  float course = 92.*phi + 1.35*sin(18.*x+2.*sin(phi));
  float toe = x-.171+.009*sin(phi)*legSign;
  float toeSeam = seam(toe,.0009);
  float stitches = rib(2070.*x)*rib(course+.8);
  float knit = .036*rib(course)+.012*rib(course*2.)+.026*stitches;
  float sole=smoothstep(.048,.073,localDepth);
  diffuseColor.rgb *= 1. + knit*(1.-.66*smoothstep(-.004,.005,toe)) - .071*toeSeam-.24*sole;
`

function fabric(cloth, s, foot=false) {
  const m = cloth(new THREE.MeshStandardMaterial(), foot?8:14, 30)
  m.name = foot?'Rib knit socks':'Silver gymnastics trousers'
  m.userData.studySurface=!foot
  m.roughness = foot?.8:.73
  m.bumpScale = foot?.00034:.0004
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,{cardTexture,useDetail,legSign:{value:s}})
    const study=foot?'varying float localDepth;\n':'attribute vec3 study,studyNormal; varying vec3 fit,fitNormal;\n'
    shader.vertexShader = study+'varying vec2 clothUV;\n'+shader.vertexShader
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nclothUV = uv;'+(foot?'localDepth=position.x;':'fit=study;fitNormal=studyNormal;'))
    const threads=m.userData.threads??(foot?ribbing:pleats)
    shader.fragmentShader = (foot?study:sampleCard)+'uniform float legSign;\n'+textile+shader.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n{'+threads+'}')
  }
  m.customProgramCacheKey = ()=>m.userData.threads??(foot?'sock-knit':'trouser-seams')
  return m
}

function socks(ankle,s,{loft,node,bump,cloth,smooth,finish}) {
  // The sole is nearly flat at the heel and ball. Its inside edge scoops
  // up at the arch, then broadens around the big toe before tapering off.
  const foot = node(ankle)
  foot.rotation.z = -Math.PI/2
  loft(foot,[
    [-.059,.001,.001,.027],[-.057,.013,.013,.026],[-.049,.022,.024,.022],
    [-.040,.035,.030,.026],[-.024,.045,.035,.027],[-.008,.053,.037,.019],
    [.010,.056,.036,.016],[.024,.054,.035,.018],[.041,.049,.034,.022],
    [.065,.043,.035,.030],[.085,.038,.038,.036],[.111,.032,.042,.042],
    [.128,.027,.045,.048],[.147,.024,.048,.050],[.166,.022,.048,.052,-s*.002],
    [.178,.018,.044,.054,-s*.005],[.190,.016,.039,.056,-s*.010],
    [.198,.013,.032,.056,-s*.015],[.204,.011,.023,.056,-s*.018],
    [.208,.006,.014,.056,-s*.021],[.209,.001,.001,.056,-s*.022]
  ],white,{
    material:fabric(cloth,s,true), spacing:.003, steps:60,
    sculpt(t,f,z){
      const medial = -z*s
      const arch = .004*bump(t,.056,.042)*Math.max(0,f*.55+medial*.86)
      const toes = .00085*bump(t,.184,.024)*Math.cos(14*medial+.12)*Math.max(0,-f)
      const heel = .0018*bump(t,-.033,.024)*bump(f,.34,.33)
      const ankleCrease = bump(t,.036+.008*medial,.003)*Math.max(-f,0)
      return [toes+heel-arch-.0007*ankleCrease,1-.1*ankleCrease-.055*bump(t,0,.036)]
    }
  })
  // The sock is rigid on the ankle. Compress its lower section once,
  // broadening the contact surface without stretching the upper knit.
  const geometry=foot.children[0].geometry
  const {position,uv}=geometry.attributes
  for(let i=0;i<position.count;i++){
    const d=position.getX(i), t=position.getY(i)
    const sole=smooth(t,-.056,-.027)*(1-smooth(t,.177,.209))
    const f=Math.max(0,Math.cos(uv.getX(i)*2*Math.PI))
    position.setX(i,d+(.072-d)*sole*f*(1.8-.91*f))
  }
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  return finish?.sock?.(foot.children[0],ankle,s)
}

// The waist rings rise at the sides. The fitted suit also needs their
// actual height to meet the torso along the same cross-section.
export function waistRise(t,f){
  return (.009-.013*Math.max(f,0)-.006*Math.max(-f,0))*(1-THREE.MathUtils.smoothstep(t,-.095,-.018))
}

export function addLeg(base,thigh,knee,ankle,s,helpers) {
  if(helpers.finish?.contactsOnly){
    socks(ankle,s,helpers)
    return ()=>{}
  }
  const {loft,cloth} = helpers
  const {rows,steps,spacing,extension}=legProfile(helpers.finish?.pelvis)
  const bend = loft(base,rows,t=>t<-.096?elastic:t>.858?white:t>.838?0xc6beba:silver,{
    down:true, steps, extension, spacing, material:fabric(cloth,s),
    finish:helpers.finish?.leg?.(thigh,knee,ankle,s),
    hinges:[[0,thigh,.028],[.445,knee,.028]],
    rise:waistRise,
    ...legShape(s,helpers.finish?.tailored)
  })
  const point=socks(ankle,s,helpers)
  return point?()=>{bend();point()}:bend
}
