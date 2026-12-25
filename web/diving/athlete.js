import * as T from 'three'
import {displayRig} from '../visuals/rig.js'
import {waistSection} from '../visuals/female.js'
import {leotardArt} from '../arenas/leotards.js'
import {fitDivingArms} from './twist.js'
import {windowShadow} from '../visuals/window-shadow.js'

const {smoothstep:s,lerp} = T.MathUtils
const bell = (x,w) => Math.exp(-(x*x)/(w*w))

// Join the bare torso to the pelvis profile. Shape the ribs, centre line
// and obliques in the bind pose so they follow every spine articulation.
function fitBody(mesh,female) {
  if (female) return
  const {bindPoint:b,color} = mesh.geometry.attributes
  for (let i=0;i<b.count;i++) {
    if (b.getW(i) > .15) continue
    const h = b.getY(i), x = b.getX(i), z = b.getZ(i), side = Math.abs(z)
    const waist = waistSection(h)
    const a = Math.atan2(z*.695,x-.012)
    const join = 1-s(h,.108,.19), inset = 1-.14*(1-s(h,.031,.085))
    const front = s(x,.025,.105)
    const abdomen = bell(h-.236,.107)
    const core = front*abdomen*(.006*bell(side-.036,.029)-.003*bell(side,.009))
    const ribs = front*bell(h-.304+side*.64,.018)*s(side,.046,.108)
    const cut = front*(.0041*bell(h-.344-side*.12,.012)*bell(side-.062,.065) +
      .0019*abdomen*bell(side,.069)*Math.cos(89*(h-.248)) + .0027*bell(side,.01)*bell(h-.412,.082))
    const navel = front*bell(side,.007)*bell(h-.15,.008)
    const depth = lerp(x,waist.center+waist.depth*inset*Math.cos(a),join)
    const width = lerp(z,waist.width*inset*Math.sin(a),join)
    b.setXYZ(i,depth+core-cut+.002*ribs-.004*navel,h,width)
    const tone = lerp(color.getX(i),1,join)+2.8*core-7*cut-.31*navel
    color.setXYZ(i,tone,tone,tone)
  }
}

// Signed distances in the standing mesh, in metres. The leg cut and
// diagonal side panels continue over both halves of the pelvis. The
// straps run around the shoulders and converge between the blades.
const swimsuit = `
  vec3 p = suitPoint.xyz;
  float arm = suitPoint.w;
  float h = p.y, side = abs(p.z);
  float front = smoothstep(-.036,.071,p.x);
  float outer = smoothstep(.023,.168,side);
  float leg = -h-mix(.145,.106,front)+outer*(onePiece ? .111 : .089);
  float waist = h-.077-.012*outer+.008*front;
  float neck = h-.449-.17*pow(min(1.,side/.10),2.2);
  float straps = abs(side-(.041+.057*smoothstep(.36,.585,h)))-.018;
  float back = min(h-.247-.048*outer,straps);
  float armhole = side-.147+.035*smoothstep(.345,.536,h);
  float top = max(max(mix(back,neck,front),armhole),h-.601);
  float edge = max(leg,onePiece ? top : waist);
  float width = max(.00055,.6*fwidth(edge));
  float cloth = (1.-smoothstep(-width,width,edge))*(1.-smoothstep(.08,.14,arm));
  float pipe = smoothstep(-.009-width,-.009+width,edge);
  float angle = atan(p.z,max(abs(p.x),.00001));
  float arc = abs(angle)*.637;
  float stripe = arc-.56+.155*sin(8.*h+1.2)+.29*smoothstep(.42,.56,h);
  float aa = max(.005,.5*fwidth(stripe));
  vec3 navy = vec3(.006,.016,.067);
  vec3 blue = mix(vec3(.012,.054,.30),vec3(.015,.24,.88),smoothstep(-.13,.49,h));
  vec3 suit = mix(blue,navy,smoothstep(-aa,aa,stripe));
  float ribbon = abs(stripe-.23-1.03*h)-.074;
  suit = mix(suit,vec3(.014,.86,.83),1.-smoothstep(-aa,aa,ribbon));
  suit = mix(suit,vec3(.87,.96,1.),1.-smoothstep(.014-aa,.014+aa,abs(ribbon-.05)));
  if (printed) {
    float v = onePiece ? (.58-h)*1.36 : (.105-h)*3.4;
    vec2 uv = vec2(.5-angle/3.141593,clamp(v,0.,1.));
    suit = texture2D(team,uv).rgb;
  }
  suit = mix(suit,navy,pipe*.87);
  float seam = abs(edge+.011);
  suit *= 1.-.29*(1.-smoothstep(.0008,.002+width,seam));
  vec3 skin = vec3(.675,.309,.147);
  float palm = arm*(1.-smoothstep(-.058,.029,h));
  skin += palm*vec3(.046,.018,.021);
  diffuseColor.rgb *= mix(skin,suit,cloth);
`

function suitMaterial(onePiece,team) {
  const m = new T.MeshStandardMaterial({vertexColors:true,roughness:.51})
  m.name = onePiece ? 'Racing one-piece' : 'Diving briefs'
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,{onePiece:{value:onePiece},printed:{value:!!team},team:{value:team}})
    shader.vertexShader = 'attribute vec4 swim; varying vec4 suitPoint;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\nsuitPoint=swim;')
    shader.fragmentShader = 'varying vec4 suitPoint; uniform bool onePiece, printed; uniform sampler2D team;\n'+shader.fragmentShader
      .replace('#include <color_fragment>','#include <color_fragment>\n'+swimsuit)
      .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=mix(.51,.40,cloth);')
  }
  return m
}

// The head and hair keep their fitted surfaces. Use a fine procedural
// grain in place of the gym's garment and pose-specific texture atlas.
const grain = `
  float skinSample(vec3 p,vec3 n,float weight) {
    vec3 grain=fract(floor(p*1150.)*vec3(.193,.121,.137));
    return .066*(fract(dot(grain,grain.yzx+17.8))-.5)*weight;
  }
`
// Two wide poolside reflections bring out the turn of the shoulder and
// the shin. Soften shadows over neighbouring limbs at sporting distance.
function poolLight(material) {
  const compile = material.onBeforeCompile
  const key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => key+'-pool'
  material.onBeforeCompile = (shader,renderer) => {
    compile.call(material,shader,renderer)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <shadowmap_pars_fragment>',windowShadow)
      .replace('#include <opaque_fragment>',`
        float poolKey = max(0.,dot(normal,normalize(vec3(-.56,.76,.54))));
        float poolRim = max(0.,dot(normal,normalize(vec3(.88,.28,-.4))));
        float poolStrip = pow(max(0.,dot(normal,normalize(vec3(-.61,.38,.76)))),36.);
        outgoingLight *= .71+.31*poolKey+.19*poolRim;
        outgoingLight += vec3(.98,.96,.92)*(.13*poolStrip+.092*poolRim*poolRim);
        #include <opaque_fragment>
      `)
  }
}
export function divingAthlete(athlete,entry) {
  const rig = displayRig(athlete,{barefoot:true,fitBody,arms:fitDivingArms})
  let team = null
  if (entry && entry.id !== 'gym') {
    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 320
    team = new T.CanvasTexture(leotardArt(canvas,entry))
    team.flipY = false
    team.colorSpace = T.SRGBColorSpace
  }
  const suit = suitMaterial(rig.female,team)
  const foot = new T.MeshStandardMaterial({vertexColors:true,roughness:.54})
  foot.color.setRGB(.675,.309,.147)
  foot.name = 'Bare feet'
  poolLight(suit)
  poolLight(foot)
  rig.root.traverse(m => {
    if (!m.isMesh) return
    const {bindPoint,cutPoint,position} = m.geometry.attributes
    if (bindPoint || cutPoint) {
      let rest = bindPoint
      if (!rest) {
        rest = new T.Float32BufferAttribute(new Float32Array(4*position.count),4)
        for (let i=0;i<position.count;i++) rest.setXYZW(i,position.getX(i),-cutPoint.getX(i),position.getZ(i),0)
      }
      m.geometry.setAttribute('swim',rest)
      m.material = suit
    } else if (m.material.name === 'Rib knit socks') {
      m.material = foot
    } else if (m.name === 'Featureless study head' || m.name === 'Competition bun') {
      const compile = m.material.onBeforeCompile
      m.material.customProgramCacheKey = () => 'diving-'+m.name
      m.material.onBeforeCompile = (shader,renderer) => {
        compile.call(m.material,shader,renderer)
        shader.fragmentShader = grain+shader.fragmentShader
      }
      poolLight(m.material)
    } else if (m.name === 'Ear') {
      poolLight(m.material)
    }
  })
  return rig
}
