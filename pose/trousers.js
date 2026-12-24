import {cardTexture,useDetail,sampleCard,trouserDetail} from './textile.js'
import * as THREE from 'three'

// Distances are in metres. Positive d goes from the hip down the leg.
// The cloth pattern follows the original ring coordinates through bends.
const silver = 0xb6b1ae, elastic = 0xb5b0ad, white = 0xded8ed
const legProfile = fan => [
  // Rolled lip, elastic band and gathered fabric below the band.
  [-.127,.070,.048,.015],[-.127,.104,.068,.019],[-.127,.110,.070,.019],
  [-.125,.112,.071,.019],
  [-.122,.112,.071,.019],[-.120,.111,.071,.019],[-.108,.112,.072,.018],
  [-.101,.112,.072,.017],[-.099,.114,.073,.016],[-.096,.112,.072,.015],
  [-.094,.114,.073,.014],[-.084,.116,.075,.011],[-.057,.124,.079,.005],
  [-.029,.128,.082,.002],[-.012,.130,.083,.001],
  ...fan(0,.130,.083,.001,20),
  [.019,.129,.084,.004],[.046,.125,.086,.005],[.075,.117,.088,.008],
  [.105,.111,.090,.013],[.126,.110,.090,.016],[.143,.109,.090,.015],
  [.195,.108,.087,.012],[.242,.103,.084,.010],[.295,.095,.079,.010],
  [.352,.088,.070,.009],[.395,.083,.067,.005],[.418,.081,.066,.001],
  ...fan(.445,.079,.064,-.004,18),
  [.471,.076,.063,-.012],[.501,.074,.064,-.015],[.535,.073,.068,-.018],
  [.571,.073,.071,-.021],[.608,.071,.071,-.021],[.666,.067,.067,-.018],
  [.727,.061,.059,-.013],[.765,.058,.053,-.008],[.796,.058,.047,-.006],
  [.812,.060,.045,-.004],[.827,.062,.044,.001],[.835,.063,.044,.004],
  [.838,.062,.043,.005],[.841,.064,.044,.007],[.844,.064,.044,.008],
  [.850,.065,.043,.009],[.856,.065,.043,.009],[.858,.064,.042,.009],
  [.858,.040,.035],[.861,.040,.035],[.870,.039,.035,-.002],[.886,.035,.033,-.002],
  [.907,.024,.026,-.003],[.915,.001,.001]
]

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
  const {loft,fan,bump,smooth,cloth} = helpers
  const axis = t=>.078-.021*smooth(t,.12,.445)-.016*smooth(t,.445,.875)
  const pelvis=helpers.finish?.pelvis
  const rows=legProfile(fan)
  const bend = loft(base,pelvis?rows.filter(([d])=>d>=pelvis.join):rows,t=>t<-.096?elastic:t>.858?white:t>.838?0xc6beba:silver,{
    down:true, steps:pelvis?.steps??72, extension:pelvis?.count, spacing:.004, material:fabric(cloth,s),
    finish:helpers.finish?.leg?.(thigh,knee,ankle,s),
    hinges:[[0,thigh,.028],[.445,knee,.028]],
    centerZ:t=>s*axis(t),
    rise:waistRise,
    sectionZ(t,width,sin) {
      // Each upper ring gives one half of the waist. Below the seat,
      // the centre seam opens gradually into two full cross-sections.
      const u = s*sin
      // Let the inside half wrap past the seam to enclose the seat when
      // the thighs rotate outwards. The top edge remains a half ellipse.
      const half = u >= 0 ? 2*width*u : .046*u*smooth(t,-.045,.02)
      const round = axis(t)+width*u+(.005*bump(t,.193,.072)
        -.0032*bump(t,.648,.143))*Math.min(u,0)
      return s*THREE.MathUtils.lerp(half,round,smooth(t,.025,.132))
    },
    sculpt(t,f,z) {
      const u=z*s, front=Math.max(f,0), back=Math.max(-f,0)
      const quad=bump(t,.190,.132)*bump(u,.24,.56)*front
      const inner=bump(t,.335,.069)*bump(u,-.53,.46)*front
      const kneeCap=bump(t,.44,.040)*bump(f,1,.19)
      const calf=bump(t,.567,.081)*bump(u,-.15,.58)*back
      const shin=bump(t,.635,.144)*bump(u,-.22,.34)*front
      const shape=.005*quad+.004*inner+.004*kneeCap+.004*calf+.0022*shin

      // A small number of asymmetric diagonal folds at points of
      // compression. Each valley rolls back into a softer shoulder.
      const fold=(where,w)=>.54*bump(t,where-w*1.2,w*1.4)-bump(t,where,w)
      const seat = .0048*fold(.061+.039*u,.014)*back
        +.0023*fold(.116-.051*u,.012)*front*bump(u,.025,.54)
        +.0014*fold(.082-.063*u,.013)*front*bump(u,.09,.49)
      const gathered=.0011*bump(t,-.081,.020)*Math.cos(32*u+64*t+11*f)
      const kneeFold = .0037*fold(.414+.041*u+.021*f,.011)*(.74-.54*f)
        +.0031*fold(.438-.025*u-.021*f,.009)*(.76-.32*f)
        +.0026*fold(.477-.029*u,.012)*bump(f,-.41,.60)
      const calfFold=.0037*fold(.658+.063*u,.015)*front
        +.0032*fold(.697-.051*u,.016)*bump(u,-.51,.48)*front
        +.0031*fold(.737-.037*f,.013)*bump(u,.78,.45)
      const ankleFold=(.0033*fold(.786+.016*u+.024*f,.010)
        +.0030*fold(.803-.013*u-.018*f,.009)
        +.0021*fold(.820+.009*u,.006))*smooth(-t,-.833,-.817)
      const folds = helpers.finish?.tailored ? 0 : seat*.46+gathered+kneeFold*.55+calfFold*.56+ankleFold*.81
      const opening=smooth(t,.025,.132)
      const press = .54*(1-opening)/(1-.5*opening)
        + smooth(t,.055,.19)*(.13-.11*smooth(t,.44,.77))
      const crease = bump(u,press,.08)*smooth(t,-.096,-.070)*(1-smooth(t,.808,.833))
      // Extra clearance over the obliques at the back of the elastic
      // keeps the leotard tucked underneath at the rear quarters.
      const ease = .0032*bump(f,-.65,.30)*(1-smooth(t,-.116,-.071))
      const waistband = bump(t,-.096,.004)
      const elasticFold = bump(t,.838,.003)
      const shadow = .20*waistband+.14*elasticFold+.18*Math.max(0,-u)**4*opening+
        .075*back*bump(t,.441,.05)
      return [shape+folds+.0007*crease+ease, 1-shadow+10*folds+.02*crease]
    }
  })
  const point=socks(ankle,s,helpers)
  return point?()=>{bend();point()}:bend
}
