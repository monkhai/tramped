import * as T from 'three'

// The sun, west wall, and its two rows of windows are shared with
// scripts/venue/{bake,walls}.py. Directions point toward the source.
// The other windows project behind the apparatus or off the court.
const axis=new T.Vector3(-1,.18,.284).normalize()
// Match a diffuse white garment to the display shoulder of the AgX hall.
// The daylight solver uses a linear input with a fixed exposure.
const energy=10*2**(-.39)*0.545
const halfWidth=1.53
const resolution=768
const west=32.2075

// Only the first and second bays intersect the path of either gymnast.
// The margin encloses the raised hand, full extension and solar disc.
function inLight(p,height){
  const d=(p.x+west)/-axis.x
  const u=p.z+axis.z*d,v=p.y+height+axis.y*d
  return (Math.abs(u-9)<3.75&&v>7&&v<14.2)||
    (Math.abs(u-4)<3.75&&v>3.18&&v<9.9)
}

export function sunlight(rig,room){
  const w=halfWidth
  const lens=new T.OrthographicCamera(-w,w,w,-w,.1,3.7)
  const depth=new T.DepthTexture(resolution,resolution)
  depth.minFilter=depth.magFilter=T.LinearFilter
  depth.compareFunction=T.LessEqualCompare
  const target=new T.WebGLRenderTarget(resolution,resolution,{depthTexture:depth,format:T.RedFormat})
  const flat=new T.MeshDepthMaterial({colorWrite:false,side:T.BackSide})
  // The moving nylon and aluminium have no line of sight to the sun.
  // Only opaque parts of the athlete block it. Exclude stray fibres.
  lens.layers.set(2)
  // Fit and groom are installed after the lights. Collect the opaque
  // group on first use, including hair but excluding fine strands.
  const casters=[]
  let ready=false
  function collect(mesh){
    if(!mesh.isMesh||mesh.material.transparent)return
    mesh.layers.enable(2)
    if(mesh.customDepthMaterial)casters.push({mesh,original:mesh.material})
  }
  const matrix=new T.Matrix4(),centre=new T.Vector3()
  // WebGL validates sampler2DShadow even when the light is off. Before
  // the first sunny frame (and again after context loss), Three's null
  // fallback has no allocated depth storage. Keep a valid 1×1 binding
  // without allocating the full athlete map in a competition hall.
  const inactive=new T.DepthTexture(1,1)
  inactive.compareFunction=T.LessEqualCompare
  inactive.needsUpdate=true
  const sunGrid={value:inactive},sunStrength={value:0}
  const uniforms={sunGrid,sunStrength,sunMatrix:{value:matrix},sunAxis:{value:axis}}
  function render(renderer,scene){
    sunStrength.value=0
    if(room.x!==0)return
    centre.setFromMatrixPosition(rig.joints.hip.matrixWorld)
    if(!inLight(centre,room.y))return
    if(!ready){
      rig.root.traverse(collect)
      ready=true
    }
    lens.position.copy(centre).addScaledVector(axis,1.9)
    lens.lookAt(centre)
    lens.updateMatrixWorld()
    matrix.multiplyMatrices(lens.projectionMatrix,lens.matrixWorldInverse)
    const shadows=renderer.shadowMap.enabled
    const previous=renderer.getRenderTarget()
    const face=renderer.getActiveCubeFace(),level=renderer.getActiveMipmapLevel()
    const before=scene.overrideMaterial
    const clear=renderer.autoClear,clearDepth=renderer.autoClearDepth
    try{
      renderer.autoClear=renderer.autoClearDepth=true
      renderer.shadowMap.enabled=false
      scene.overrideMaterial=flat
      for(const caster of casters)caster.mesh.material=caster.mesh.customDepthMaterial
      renderer.setRenderTarget(target)
      renderer.render(scene,lens)
      sunGrid.value=depth
      sunStrength.value=energy
    }finally{
      for(const caster of casters)caster.mesh.material=caster.original
      renderer.setRenderTarget(previous,face,level)
      renderer.autoClear=clear
      renderer.autoClearDepth=clearDepth
      renderer.shadowMap.enabled=shadows
      scene.overrideMaterial=before
    }
  }
  function athlete(shader){
    Object.assign(shader.uniforms,uniforms)
    shader.fragmentShader=declarations+shader.fragmentShader
      .replace('#include <lights_fragment_end>','#include <lights_fragment_end>\n'+incident)
  }
  function court(shader){
    Object.assign(shader.uniforms,uniforms,{roomOrigin:{value:room}})
    shader.fragmentShader='uniform vec2 roomOrigin;\n'+declarations+floorCast+shader.fragmentShader
      .replace('// WINDOW_SHADOW','colour*=lightOnMaple(courtWorld);')
  }
  function dispose(){
    sunGrid.value=inactive
    inactive.dispose()
    sunStrength.value=0
    target.dispose()
    flat.dispose()
  }
  return {render,athlete,court,dispose}
}

const declarations=/* glsl */`
  uniform float sunStrength;
  uniform vec3 sunAxis;
  uniform mat4 sunMatrix;
  uniform highp sampler2DShadow sunGrid;
  // Coverage of an edge by a disc source with a 0.011 rad diameter.
  vec3 discEdge(vec3 t){
    t=clamp(t,-1.,1.);
    return .5+t*(.64-t*t*(.10+.04*t*t));
  }
  float lightThroughGlass(vec3 p,float height){
    vec2 slope=-sunAxis.zy/sunAxis.x;
    float distance=p.x+${west};
    vec2 projected=vec2(p.z,p.y+height)+slope*distance;
    float origin=projected.x>6.5?8.6:4.78;
    float lengthY=projected.x>6.5?4.:3.51;
    projected-=vec2(projected.x>6.5?9.:4.,origin);
    vec2 radius=.0055*distance*sqrt(vec2(1.)+slope*slope)/(-sunAxis.x);
    if(abs(projected.x)>2.02+radius.x||abs(projected.y-.5*lengthY)>.5*lengthY+radius.y)return 0.;
    vec3 u=vec3(projected.x),v=vec3(projected.y);
    vec3 clear=discEdge((u-vec3(-1.99,-.65,.75))/radius.x)
              -discEdge((u-vec3(-.75,.65,1.99))/radius.x);
    vec3 top=v-lengthY;
    vec3 low=discEdge((v-.10)/radius.y)-discEdge((top+.91)/radius.y);
    vec3 high=discEdge((top+vec3(.83,.792,.83))/radius.y)
             -discEdge((top+vec3(.10,.135,.10))/radius.y);
    return clamp(dot(clear,low+high),0.,1.);
  }
  float solarVisibility(vec3 p,vec3 n){
    vec3 q=(sunMatrix*vec4(p+n*.002,1.)).xyz*.5+.5;
    q.z-=.00025;
    vec2 r=vec2(.62,.30)/vec2(textureSize(sunGrid,0));
    vec2 s=vec2(-r.y,r.x);
    return .25*(texture(sunGrid,vec3(q.xy-r,q.z))+texture(sunGrid,vec3(q.xy+r,q.z))+
          texture(sunGrid,vec3(q.xy-s,q.z))+texture(sunGrid,vec3(q.xy+s,q.z)));
  }
`

const incident=/* glsl */`
  if(sunStrength>0.){
    vec3 world=cameraPosition-vViewPosition*mat3(viewMatrix);
    float shaft=lightThroughGlass(world,roomOrigin.y);
    if(shaft>0.){
      IncidentLight sun;
      sun.direction=mat3(viewMatrix)*sunAxis;
      sun.color=vec3(1.,.868,.698)*sunStrength*shaft*
        solarVisibility(world,nonPerturbedNormal*mat3(viewMatrix));
      sun.visible=true;
      #ifdef TRAMPED_SKIN_LIGHT
        PhysicalMaterial tissue=material;
        tissue.roughness=max(tissue.roughness,.5*filmSkin);
        athleteDirect(sun,geometryNormal,geometryViewDir,tissue,nonPerturbedNormal,filmSkin,
           filmSpread,vec4(1.),.0055,reflectedLight);
      #else
        RE_Direct(sun,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
      #endif
    }
  }
`

const floorCast=/* glsl */`
  // The sun reaches the floor well away from the bed. Its footprint
  // appears briefly behind the runner and in the steep cross-court view.
  // At that distance the solar disc casts a much wider penumbra. Test
  // the silhouette at the far plane, before adding the floor reflection.
  vec3 lightOnMaple(vec3 p){
    if(sunStrength==0.)return vec3(1.);
    vec3 q=(sunMatrix*vec4(p,1.)).xyz*.5+.5;
    if(any(greaterThan(abs(q.xy-.5),vec2(.59))))return vec3(1.);
    float beam=lightThroughGlass(p,roomOrigin.y);
    if(beam<=0.)return vec3(1.);
    float r=.0055*3.6*max(0.,q.z-.5)/${2*halfWidth};
    vec2 axis=vec2(r,0.);
    float light=0.;
    for(int i=0;i<16;i++){
      vec2 uv=q.xy+axis*sqrt((float(i)+.5)/16.);
      light+=texture(sunGrid,vec3(uv,.9999));
      axis=mat2(-.737369,.675490,-.675490,-.737369)*axis;
    }
    return 1.-vec3(.39,.34,.28)*beam*(1.-light/16.);
  }
`
