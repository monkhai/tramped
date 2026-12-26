import * as T from 'three'
import {smooth} from '../dmt/course.js'

// Move from the first point of contact to where the torso displaces
// water. A glancing entry lays a longer footprint along the flight path.
function source(hit,t) {
  const {travel,delay} = hit.water
  return hit.x + travel*smooth(t/delay)
}

export function splashAt(hit,t) {
  const {strength,spread,delay,z} = hit.water
  const filled = smooth(t/delay)
  const u = Math.min(1,t/(.21+.39*strength))
  const rise = t-delay
  return {
    x:source(hit,t), z:z*(1-filled), strength, spread,
    length:spread*.61*filled,
    width:.055+(.12+.39*strength)*filled + t*(.21+.71*strength),
    height:(.06+1.06*strength)*4*u*(1-u),
    breakup:smooth(u), bubbles:smooth((t-delay*.55)/.19),
    // A thin neck of foam closes around the heels as they go through.
    throat:(1-spread)*smooth((rise+.08)/.09)*(1-smooth((rise-.07)/.26))
  }
}

// The lip of the displaced water lifts as one connected sheet. Thin it
// towards a torn, irregular rim, then leave the separated drops in flight.
function crown(scene,map) {
  const shape = new T.Vector4()
  const material = new T.ShaderMaterial({
    uniforms:{shape:{value:shape}, detail:{value:map}},
    transparent:true, depthWrite:false, side:T.DoubleSide,
    vertexShader:`
      uniform vec4 shape;
      varying vec2 sheet;
      varying float light;
      void main() {
        float a = 6.2831853*uv.x, v = uv.y;
        vec2 dir = vec2(cos(a),sin(a));
        float tongue = .76+.21*sin(5.*a+1.)+.17*sin(9.*a-.7)+.11*cos(17.*a)+.085*sin(29.*a);
        float rim = v*v*(.51+.37*shape.w);
        float radius = shape.x*(.72+rim)*(.81+.28*tongue+.09*sin(13.*a+3.*shape.w));
        vec3 p = vec3(dir.x*(radius+shape.y),shape.z*tongue*v,dir.y*radius);
        sheet = vec2(uv.x, v);
        light = .62+.25*dir.y-.13*dir.x+.14*cos(27.*a);
        gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
      }
    `,
    fragmentShader:`
      uniform vec4 shape;
      uniform sampler2D detail;
      varying vec2 sheet;
      varying float light;
      void main() {
        float h = sheet.y;
        vec4 grain = texture2D(detail,sheet*vec2(3.,.41)+vec2(0.,shape.w*.16));
        float lace = .52*grain.x+.31*grain.z+.17*grain.w;
        float opacity = 1.-smoothstep(.54,1.05,h*.68+shape.w*.4+lace*.73);
        vec3 tint = mix(vec3(.042,.43,.66),vec3(.96,1.,1.),clamp(light+lace-.48,0.,1.));
        gl_FragColor = vec4(tint,opacity*(.58+.32*grain.w)*(1.-shape.w*shape.w));
        #include <colorspace_fragment>
      }
    `
  })
  material.forceSinglePass = true
  const rim = new T.Mesh(new T.PlaneGeometry(1,1,192,8),material)
  rim.name = 'Breaking water'
  rim.frustumCulled = false
  rim.renderOrder = 1
  scene.add(rim)
  return wave => {
    rim.visible = !!wave && wave.height > .001
    if (!rim.visible) return
    rim.position.set(wave.x,0,wave.z)
    shape.set(wave.width,wave.length,wave.height,wave.breakup)
  }
}

// Fixed low-discrepancy launch directions. Some spray is ejected on
// impact, then a much narrower jet rises as the submerged cavity closes.
const count = 768
const drops = Array.from({length:count},(_,i) => {
  const angle = i*2.39996323
  return {x:Math.cos(angle), z:Math.sin(angle), jet:i%5===0,
    lag:(i*31%83)/83, reach:(i*271%389)/389, size:(i*43%113)/113,
    speed:((i*79+113)%173)/173}
})

function spray(scene,map) {
  const mesh = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(2,2))
  const data = () => new T.InstancedBufferAttribute(new Float32Array(count*4),4).setUsage(T.DynamicDrawUsage)
  const center = data(), motion = data()
  mesh.setAttribute('drop',center)
  mesh.setAttribute('motion',motion)
  const material = new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{detail:{value:map}},
    vertexShader:`
      attribute vec4 drop, motion;
      varying vec2 coord;
      varying float opacity, mist;
      void main() {
        vec4 eye = modelViewMatrix*vec4(drop.xyz,1.);
        vec2 speed = (modelViewMatrix*vec4(motion.xyz,0.)).xy;
        vec2 axis = normalize(speed+vec2(0.,.0001));
        coord = position.xy;
        opacity = motion.w;
        mist = step(drop.w,0.);
        float width = abs(drop.w);
        eye.xy += vec2(axis.y,-axis.x)*coord.x*width
          + axis*coord.y*(width+(.004+.018*mist)*length(speed));
        gl_Position = projectionMatrix*eye;
      }
    `,
    fragmentShader:`
      varying vec2 coord;
      varying float opacity, mist;
      uniform sampler2D detail;
      void main() {
        float d = dot(coord,coord);
        float edge = 1.-smoothstep(.24,1.,d);
        vec3 tint = mix(vec3(.54,.86,1.), vec3(1.),smoothstep(-.9,.35,coord.y));
        if (mist>.5) {
          vec4 grain = texture2D(detail,coord*.24);
          edge = (1.-smoothstep(.04,1.,d))*(.39+grain.w*.47+grain.z*.47);
          tint = mix(vec3(.28,.72,.88),vec3(1.),.5+.43*coord.y);
        }
        gl_FragColor = vec4(tint,edge*opacity);
        #include <colorspace_fragment>
      }
    `
  })
  const cloud = new T.Mesh(mesh,material)
  cloud.name = 'Entry spray'
  cloud.renderOrder = 2
  cloud.frustumCulled = false
  scene.add(cloud)
  return (hit,t) => {
    cloud.visible = false
    mesh.instanceCount = 0
    if (!hit || t >= 1.04) return
    const {strength,spread,delay,drift,z} = hit.water
    const total = Math.floor(128+(count-128)*strength)
    let n = 0
    for (let i=0;i<total;i++) {
      const d = drops[i]
      const launch = d.jet ? delay+.07*d.lag : (.045+.11*strength)*d.lag
      const age = t-launch
      if (age <= 0) continue
      const lift = d.jet ? (1.92+6.05*strength)*(1.28-.68*spread) : 1.08+7.05*strength
      const up = lift*(.33+.67*d.speed)
      // Linear air drag. Integrate from the launch time, never from the
      // previous displayed frame, so slow motion and seeks agree.
      const drag = 1.4+.7*(1-d.size)
      const decay = Math.exp(-drag*age)
      const travel = (1-decay)/drag
      const y = (up+9.8/drag)*travel-9.8*age/drag
      if (y <= 0) continue
      const out = (.45+3.8*strength)*(.27+.9*d.reach)*(d.jet ? .32 : 1)
      const vx = d.x*out*(1+.35*spread)+drift*.21, vz = out*d.z
      const front = smooth(launch/delay)
      const x = source(hit,launch) + (.045+spread*.63*front)*d.x
      // A delayed column of aerated water rises in the centre. For a
      // flat landing it breaks up across the full length of the body.
      const mist = (d.jet && i%2===0) || i%13===1
      const r = mist ? -(.052+.13*d.reach)*(.75+.62*strength)*(.62+age) :
        (.005+.019*d.size**2)*(.57+.62*strength)*(1-.48*age)
      const fade = (1-smooth((t-.48)/.56))*smooth(y/.04)
      center.setXYZW(n,x+vx*travel,y,z*(1-front)+.055*d.z+vz*travel,r)
      const alpha = mist ? (.26+.53*d.size)*(1-smooth(age/.52)) : .46+.51*d.size
      motion.setXYZW(n,vx*decay,up*decay-9.8*travel,vz*decay,fade*alpha)
      n++
    }
    mesh.instanceCount = n
    cloud.visible = n > 0
    if (n) center.needsUpdate = motion.needsUpdate = true
  }
}

export function entrySplash(scene,map) {
  const rim = crown(scene,map)
  const cloud = spray(scene,map)
  return (hit,t) => {
    const wave = hit && splashAt(hit,t)
    rim(wave)
    cloud(hit,t)
    return wave
  }
}
