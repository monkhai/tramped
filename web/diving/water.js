import * as T from 'three'
import {entrySplash} from './splash.js'

// One small seamless texture shared by water, bubbles and spray. The
// first two channels store wave slopes. The last two carry the bright
// edges of refracted cells and fine grain for the edge of the foam.
function waterDetail() {
  const size = 128, pixels = new Uint8Array(size*size*4)
  let seed = 185
  function random() {
    seed = Math.imul(1664525,seed)+1013904223 >>> 0
    return seed/4294967296
  }
  const cells = Array.from({length:64},() => [random(),random()])
  for (let y=0, i=0;y<size;y++) {
    for (let x=0;x<size;x++) {
      const u = x*2*Math.PI/size, v = y*2*Math.PI/size
      const a = Math.sin(2*u+3*v)+Math.cos(3*u-4*v)
      const b = Math.sin(6*u-v)+Math.sin(3*u-9*v+a)
      const c = Math.cos(2*u+6*v-b*.72)+Math.cos(u-5*v)
      const px = x*8/size+a*.09, py = y*8/size+c*.09
      let nearest = 9, second = 9
      for (let j=Math.floor(py)-1;j<=Math.floor(py)+1;j++) {
        for (let k=Math.floor(px)-1;k<=Math.floor(px)+1;k++) {
          const [ox,oy] = cells[(j&7)*8+(k&7)]
          const dist = (k+ox-px)**2+(j+oy-py)**2
          second = Math.min(second,Math.max(nearest,dist))
          nearest = Math.min(nearest,dist)
        }
      }
      pixels[i++] = 128+39*a+22*b
      pixels[i++] = 128+40*c-19*b
      pixels[i++] = 255*Math.exp(-14*(second-nearest))
      pixels[i++] = 255*random()
    }
  }
  const map = new T.DataTexture(pixels,size,size)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return map
}

// Reflect the moving silhouette without a second scene draw. Project
// each limb onto z=0 as seen from below the water. The shader intersects
// the wave-distorted sight line with that plane.
function projectDiver(bones,waterline,rig,camera) {
  const {x,y,z} = camera.position
  let i = 0
  let left = Infinity, right = -Infinity, back = Infinity, front = -Infinity
  function limb(a,b,radius) {
    const p = a.matrixWorld.elements, q = b.matrixWorld.elements
    const s = z/(z-p[14]), t = z/(z-q[14])
    bones[i++].set(x+(p[12]-x)*s,(p[13]+y)*s-y,x+(q[12]-x)*t,(q[13]+y)*t-y)
    // Intersect each capsule with the surface. Track the current
    // cross-section separately from the wake at first contact.
    if (!waterline || Math.min(p[13],q[13])>=radius || Math.max(p[13],q[13])<=-radius) return
    const dy = q[13]-p[13]
    const u = dy ? T.MathUtils.clamp(-p[13]/dy,0,1) : .5
    const r = Math.sqrt(Math.max(0,radius*radius-(p[13]+u*dy)**2))
    const span = dy ? r/Math.abs(dy) : 1
    for (const f of [Math.max(0,u-span),Math.min(1,u+span)]) {
      const x = p[12]+(q[12]-p[12])*f, z = p[14]+(q[14]-p[14])*f
      left = Math.min(left,x-r)
      right = Math.max(right,x+r)
      back = Math.min(back,z-r)
      front = Math.max(front,z+r)
    }
  }
  const {head,neck,hip} = rig.joints
  limb(head,neck,.105)
  limb(neck,hip,.13)
  for (const side of rig.sides) {
    const {thigh,knee,ankle,toe,shoulder,elbow,wrist,hand} = side
    limb(thigh,knee,.082)
    limb(knee,ankle,.05)
    limb(ankle,toe,.038)
    limb(shoulder,elbow,.055)
    limb(elbow,wrist,.039)
    limb(wrist,hand,.037)
  }
  if (waterline) {
    if (right>left) waterline.set((right+left)/2,(front+back)/2,(right-left)/2,(front-back)/2)
    else waterline.set(0,0,0,0)
  }
}

const water = `
  varying vec3 point;
  uniform float time, age, strength, bubbles, throat;
  uniform vec4 footprint, diver, waterline;
  uniform vec2 origin;
  uniform vec4 limb[14];
  uniform sampler2D detail;

  float distanceTo(vec2 p, vec4 segment) {
    vec2 a = p-segment.xy, b = segment.zw-segment.xy;
    return length(a-b*clamp(dot(a,b)/max(dot(b,b),.00001),0.,1.));
  }
  vec3 reflected(vec2 p, vec3 ray) {
    // Glazing, mullions, stands and roof of the hall opposite the board.
    vec2 slope = ray.xy / max(.02,-ray.z);
    vec2 wall = vec2(p.x,0.) + slope*(p.y+21.2);
    vec2 grid = (wall-vec2(.4,.5))/vec2(2.4,2.5);
    vec2 bars = abs(fract(grid+.5)-.5);
    // The mullions can cross a whole pixel in a small fraction of a
    // frame. Blend into the average pane coverage at that distance.
    vec2 coverage = mix(smoothstep(vec2(.012),vec2(.064),bars),vec2(.924),
      smoothstep(vec2(.025),vec2(.22),fwidth(grid)));
    float pane = coverage.x*coverage.y;
    float glass = smoothstep(5.5,6.,wall.y)*(1.-smoothstep(17.4,18.,wall.y));
    vec3 sky = mix(vec3(.22,.52,.73),vec3(.88,1.05,1.14),smoothstep(5.6,10.,wall.y));
    vec3 stands = mix(vec3(.006,.053,.16),vec3(.07,.22,.34),smoothstep(1.9,3.,wall.y));
    vec3 hall = mix(stands,vec3(.44,.55,.63),smoothstep(15.,18.,wall.y));
    vec3 result = mix(hall,sky,glass*(.45+.55*pane));

    vec2 q = vec2(p.x,0.)+slope*p.y;
    if (p.y>0. && q.y>0.) {
      if (q.x<0. && abs(q.y-diver.z)<diver.w) result *= .17;
      if (distance(q,diver.xy)<1.6) {
        float d = min(distanceTo(q,limb[0])-.106,distanceTo(q,limb[1])-.13);
        for (int i=2;i<14;i+=6) {
          d = min(d,distanceTo(q,limb[i])-.082);
          d = min(d,distanceTo(q,limb[i+1])-.05);
          d = min(d,distanceTo(q,limb[i+2])-.038);
          d = min(d,distanceTo(q,limb[i+3])-.055);
          d = min(d,distanceTo(q,limb[i+4])-.039);
          d = min(d,distanceTo(q,limb[i+5])-.037);
        }
        vec3 skin = mix(vec3(.034,.052,.08),vec3(.58,.30,.18),
          smoothstep(.1,.21,distance(q,limb[1].zw)));
        result = mix(result,skin,1.-smoothstep(-.025,.025,d));
      }
    }
    return result;
  }

  void main() {
    vec2 p = point.xz;
    vec3 eye = normalize(cameraPosition-point);
    vec2 wind = time*vec2(.062,.034);
    vec4 a = texture2D(detail,p*vec2(.18,.32)+wind);
    vec4 b = texture2D(detail,p.yx*vec2(.56,.29)-wind*1.31);
    vec4 c = texture2D(detail,p*vec2(.81,1.63)+wind.yx*2.1);
    vec2 slope = (a.xy-.5)*.127+(b.yx-.5)*.073+(c.xy-.5)*.046;
    float froth = 0., cloud = 0.;
    float glitter = smoothstep(.058,.098,slope.y+.061*(c.w-.5));
    if (strength>0.) {
      // The displaced patch follows the body. Faster ripples escape the
      // patch, leaving a smaller broken ring and entrained air behind.
      vec2 at = p-footprint.xy;
      vec2 delta = vec2(sign(at.x)*max(0.,abs(at.x)-footprint.z),at.y);
      float r = length(delta);
      float width = footprint.w;
      vec2 wake = mix(p-origin,delta,smoothstep(0.,.56,footprint.z));
      float front = length(wake)-(.05+age*(1.47+strength));
      float train = exp(-abs(front)*4.2)*smoothstep(0.,.065,age)*(1.-smoothstep(.48,1.27,age));
      float phase = front*30.+3.2*a.x+1.9*b.x;
      slope += wake/max(.02,length(wake))*sin(phase)*train*(.053+.26*strength)*(.45+b.y);
      vec4 whirl = texture2D(detail,at/(width+.35)+slope+.08*b.yx);
      float noise = (a.z-.23)*.18+(b.w-.5)*.15+(c.x-.5)*.32+(whirl.y-.5)*.44;
      float edge = r/width+noise;
      float ring = (1.-smoothstep(.01,.33,abs(edge-.97)))*(1.-smoothstep(.3,1.42,age));
      float churn = (1.-smoothstep(.22,1.13,edge))*(1.-smoothstep(.1,.8,age));
      float radius = .09+.30*bubbles+.48*strength+.36*age;
      cloud = bubbles*(1.-smoothstep(.06,1.,r/radius+noise))*(1.-.55*age);
      float fleck = smoothstep(.28,.88,.36*whirl.z+.43*whirl.w+.36*c.x+.31*b.z);
      float crest = train*smoothstep(.3,.95,cos(phase))*b.w;
      float neck = throat*(1.-smoothstep(.15,1.,r/(.28+.11*strength)+noise));
      froth = clamp((.58*churn+.73*ring+.5*crest)*(.25+.73*strength)*(.28+1.13*fleck)
        +cloud*(.08+.74*fleck)+neck*(.65+.55*fleck),0.,1.);
      if (waterline.z>0.) {
        vec2 around = (p-waterline.xy)/(waterline.zw+.046);
        float radius = length(around);
        float foam = (1.-smoothstep(.72,1.62,radius+noise))*smoothstep(0.,.028,waterline.z);
        froth = max(froth,foam*(.34+.61*fleck));
        slope -= around*.17*foam;
      }
      slope += (c.xy-.5)*froth*.44;
    }
    vec3 normal = normalize(vec3(slope.x,1.,slope.y));
    vec3 ray = reflect(-eye,normal);
    vec3 through = refract(-eye,normal,.75);
    vec2 floorAt = p - 4.6*through.xz/through.y;
    float lane = abs(mod(floorAt.x+1.25,2.5)-1.25);
    float bar = min(lane, max(abs(floorAt.y+6.5),lane-.42));
    float mark = 1.-smoothstep(.07,.14,bar);
    vec2 tile = abs(fract(floorAt*2.)-.5);
    float seam = smoothstep(.44,.50,max(tile.x,tile.y))*(1.-smoothstep(.01,.07,length(fwidth(floorAt))));
    float sun = texture2D(detail,floorAt*.21+wind*.35+slope*.44).z;
    float light = texture2D(detail,floorAt.yx*.32-wind*.21+slope.yx*.33).z;
    float view = clamp(dot(eye,normal),0.,1.);
    vec3 blue = mix(vec3(.001,.138,.52),vec3(.0,.47,.72),smoothstep(.08,.71,view));
    blue += vec3(.052,.19,.24)*(.8*sun+1.2*light*sun+.43*light);
    blue *= (1.-.54*mark-.04*seam)*(.62+.38*smoothstep(-2.86,-.38,p.x));
    blue = mix(blue,vec3(.25,.76,.89),cloud*.82);
    float fresnel = .047+.81*pow(1.-view,3.55);
    vec3 color = mix(blue,reflected(p,ray),fresnel);
    color += vec3(.85,1.,1.)*glitter*(1.-smoothstep(.45,.86,view));
    color = mix(color,vec3(.88,.985,1.),froth);
    // Light from the submerged diver attenuates along the sight line.
    float deep = smoothstep(.38,2.35,-diver.y);
    vec2 below = vec2(p.x,0.)-eye.xy*p.y/max(.01,eye.z);
    deep *= 1.-smoothstep(1.35,2.3,distance(below,diver.xy));
    gl_FragColor = vec4(color,min(1.,.82+.18*fresnel+.31*froth+.18*cloud+.16*deep));
    #include <colorspace_fragment>
  }
`

export function poolWater(scene) {
  const detail = waterDetail()
  const splash = entrySplash(scene,detail)
  const bones = Array.from({length:14},() => new T.Vector4())
  const uniforms = {time:{value:0}, age:{value:0}, strength:{value:0}, bubbles:{value:0}, throat:{value:0},
    footprint:{value:new T.Vector4()}, diver:{value:new T.Vector4()},
    origin:{value:new T.Vector2()}, waterline:{value:new T.Vector4()},
    limb:{value:bones}, detail:{value:detail}}
  const material = new T.ShaderMaterial({
    uniforms, transparent:true, depthWrite:false,
    vertexShader:`
      varying vec3 point;
      void main() {
        point = (modelMatrix*vec4(position,1.)).xyz;
        gl_Position = projectionMatrix*viewMatrix*vec4(point,1.);
      }
    `,
    fragmentShader:water
  })
  const surface = new T.Mesh(new T.PlaneGeometry(42,34), material)
  surface.name = 'Pool surface'
  surface.rotation.x = -Math.PI/2
  surface.position.set(18,0,5)
  scene.add(surface)
  return (g,rig,camera) => {
    const hit = g.phase === 'water' ? g.impact : null
    projectDiver(bones,hit && uniforms.waterline.value,rig,camera)
    // Flat palms touch a little later than the scoring rig's extended
    // fingertips. Start the spray at the visible surface crossing.
    const above = hit && g.pose.clasp && g.airY>0 && !uniforms.waterline.value.z
    const wave = splash(above ? null : hit,g.t)
    uniforms.time.value = g.total
    uniforms.age.value = hit ? g.t : 0
    uniforms.strength.value = wave?.strength ?? 0
    if (wave) {
      uniforms.origin.value.set(hit.x,hit.water.z)
      uniforms.footprint.value.set(wave.x,wave.z,wave.length,wave.width)
      uniforms.bubbles.value = wave.bubbles
      uniforms.throat.value = wave.throat
    }
    uniforms.diver.value.set(g.x,g.airY,g.start.height-g.depth,g.start.spring ? .08 : .31)
  }
}
