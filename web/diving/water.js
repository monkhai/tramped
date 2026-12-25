import * as T from 'three'

// World-space ripples keep the reflections, pool markings and entry rings
// in the same place while the camera follows a dive or rewinds a replay.
const water = `
  varying vec3 point;
  uniform float time, age, impact, strength;

  float hash(vec2 p) {
    vec3 q = fract(p.xyx * vec3(.1031,.1030,.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
      mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
  }
  float waves(vec2 p) {
    return noise(p*vec2(2.,5.)+time*.48)*.6 +
      noise(p*vec2(5.,13.)-time*.84)*.28 + noise(p*vec2(13.,27.)+time)*.12;
  }
  void main() {
    vec2 p = point.xz;
    vec3 eye = normalize(cameraPosition-point);
    float w = waves(p);
    vec2 ripple = vec2(w, waves(p.yx*.76+11.))-.5;
    float radius = length(p-vec2(impact,0.)) + .13*ripple.x;
    float crest = radius - age*(1.65+strength);
    float wake = exp(-8.*abs(crest)) * (1.-smoothstep(.26,1.1,age));
    ripple += wake*.21*sin(crest*36.);
    vec3 normal = normalize(vec3(ripple.x*.24, 1., ripple.y*.24));
    vec3 ray = reflect(-eye, normal);

    // Look through the water towards a tiled floor. Bright caustics and
    // the dark T marks distort together but the mirror image moves faster.
    vec3 through = refract(-eye,normal,.75);
    vec2 floorAt = p - 4.6*through.xz/through.y + .26*ripple;
    float lane = abs(mod(floorAt.x+1.25,2.5)-1.25);
    float bar = min(lane, max(abs(floorAt.y+6.5),lane-.42));
    float mark = 1.-smoothstep(.08,.13,bar);
    vec2 tile = abs(fract(floorAt*2.)-.5);
    float seam = smoothstep(.47,.50,max(tile.x,tile.y));
    float glimmer = noise(floorAt*3. + ripple) - noise(floorAt.yx*4. - time*.3);
    vec3 blue = mix(vec3(.002,.135,.48),vec3(.004,.64,.78),.34+.4*w+.19*glimmer);
    blue *= 1.-.37*mark-.05*seam;
    blue += vec3(.046,.14,.16) * pow(max(0.,1.-abs(glimmer)*5.),3.);
    float wall = 15. / max(.2,-ray.z);
    vec2 mirror = p + ray.xy*wall;
    float pane = smoothstep(4.,8.,ray.y*wall) * smoothstep(.015,.12,abs(fract(mirror.x*.22)-.5));
    float fresnel = pow(1.-clamp(dot(normal,eye),0.,1.),3.);
    vec3 reflected = mix(vec3(.018,.19,.39),vec3(.8,.97,1.),pane);
    vec3 color = mix(blue,reflected, .055+.57*fresnel);
    color += vec3(.64,.78,.84)*smoothstep(.77,.89,w);
    color *= .72+.28*smoothstep(-2.85,-1.45,p.x);
    float foam = (1.-smoothstep(.16,.38+age*.86,radius))*(1.-smoothstep(.06,.92,age));
    float white = strength*(.9*foam+1.2*wake)*(.46+w);
    color = mix(color,vec3(.91,.995,1.),clamp(white,0.,1.));
    gl_FragColor = vec4(color, min(1.,.80+.19*fresnel+.24*white));
    #include <colorspace_fragment>
  }
`

export function poolWater(scene) {
  const uniforms = {time:{value:0}, age:{value:0}, impact:{value:0}, strength:{value:0}}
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
  surface.rotation.x = -Math.PI/2
  surface.position.set(18,0,5)
  scene.add(surface)

  // Fixed trajectories make the same individual drops visible on a seek.
  const drops = new T.InstancedMesh(new T.SphereGeometry(1,6,4),
    new T.MeshBasicMaterial({color:0xe3fbff, transparent:true, opacity:.85}), 180)
  drops.frustumCulled = false
  drops.renderOrder = 1
  scene.add(drops)
  const drop = new T.Object3D()
  return g => {
    const {t} = g
    const impact = g.phase === 'water' ? g.impact : null
    uniforms.time.value = g.total
    uniforms.impact.value = impact?.x ?? 0
    uniforms.age.value = impact ? t : 0
    const size = impact ? (impact.splash+.24)*Math.sqrt(impact.speed/11) : 0
    uniforms.strength.value = size
    drops.visible = !!impact
    if (!impact) return
    let count = 0
    for (let i=0; i<180; i++) {
      const age = t - (i%9)*.016
      const theta = i*2.39996
      const speed = (1.45 + (i*73%97)/30) * Math.sqrt(size)
      const y = age*(speed - 4.9*age)
      if (age < 0 || y <= 0) continue
      const distance = .06 + (.53+(i*43%83)/56)*size*age
      drop.position.set(impact.x + age*.31 + Math.cos(theta)*distance, y, Math.sin(theta)*distance)
      const width = (.009+.024*(i%11)/10)*Math.sqrt(size)/(1+age)
      drop.scale.set(width, width*(1+Math.abs(speed-9.8*age)*.48), width)
      drop.updateMatrix()
      drops.setMatrixAt(count++, drop.matrix)
    }
    drops.count = count
    drops.instanceMatrix.needsUpdate = true
  }
}
