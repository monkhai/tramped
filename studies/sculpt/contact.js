import * as T from 'three'

// Fill the gaps between the precomputed nine ambient-light poses. The
// camera is orthographic, so a depth difference and a pixel offset both
// convert directly to metres. A short horizon search finds contacts on
// the current deformed surfaces, including subframes between game ticks.
const fragment=`
  varying vec2 sampleAt;
  uniform sampler2D beauty, depth;
  uniform vec2 texel;
  uniform float pixelSize, range;

  float heightAt(vec2 p) {
    return -texture2D(depth, p).x * range;
  }

  // Use the nearer derivative on a silhouette. Taking the difference
  // across a fingertip and a far leg would make a dark outline in air.
  float slope(vec2 d, float h) {
    float a = h - heightAt(sampleAt - d), b = heightAt(sampleAt + d) - h;
    return abs(a) < abs(b) ? a : b;
  }

  float horizon(vec2 dir, float radius, vec3 n, float h) {
    vec2 offset = round(dir * max(1.5, radius / pixelSize));
    float dz = heightAt(sampleAt + offset * texel) - h;
    vec3 ray = vec3(offset * pixelSize, dz);
    float len = length(ray);
    float cosine = dot(n, ray) / len;
    return max(0., cosine - .082) * (1. - smoothstep(.023, .164, len));
  }

  void main() {
    vec4 surface = texture2D(beauty, sampleAt);
    if (surface.a == 0.) discard;
    // The MSAA resolve includes the transparent samples. Do the light
    // calculation unassociated and premultiply again after the transfer.
    vec3 color = surface.rgb / surface.a;
    float h = heightAt(sampleAt);
    vec3 n = normalize(vec3(-slope(vec2(texel.x, 0.), h),
                           -slope(vec2(0., texel.y), h), pixelSize));
    float shade = 0.;
    const int directions = 12;
    for (int i = 0; i < directions; ++i) {
      float a = (float(i)+.2) * 6.2831853 / float(directions);
      vec2 dir = vec2(cos(a), sin(a));
      float near = max(horizon(dir, .0034, n, h), horizon(dir, .0093, n, h));
      float far = max(horizon(dir, .024, n, h), horizon(dir, .061, n, h));
      shade += max(near, .76 * far);
    }
    float ao = exp(-1.96 * shade / float(directions));
    color *= mix(vec3(.075, .039, .023), vec3(1.), ao);
    gl_FragColor = vec4(color, surface.a);
    #include <colorspace_fragment>
    gl_FragColor.rgb *= gl_FragColor.a;
  }
`

export function contactLight(renderer){
  const target=new T.WebGLRenderTarget(1,1,{
    samples:4,depthTexture:new T.DepthTexture(1,1),colorSpace:T.SRGBColorSpace
  })
  const uniforms={
    beauty:{value:target.texture},depth:{value:target.depthTexture},
    texel:{value:new T.Vector2()},pixelSize:{value:1},range:{value:1}
  }
  const pass=new T.ShaderMaterial({
    uniforms,depthTest:false,depthWrite:false,
    vertexShader:`
      varying vec2 sampleAt;
      void main(){sampleAt=uv;gl_Position=vec4(position,1.);}
    `,
    fragmentShader:fragment
  })
  const screen=new T.Mesh(new T.PlaneGeometry(2,2),pass)
  screen.frustumCulled=false
  const eye=new T.Camera()
  return (scene,camera,width,height)=>{
    target.setSize(width,height)
    uniforms.texel.value.set(1/width,1/height)
    uniforms.pixelSize.value=(camera.top-camera.bottom)/height
    uniforms.range.value=camera.far-camera.near
    renderer.setRenderTarget(target)
    renderer.render(scene,camera)
    renderer.setRenderTarget(null)
    renderer.render(screen,eye)
  }
}
