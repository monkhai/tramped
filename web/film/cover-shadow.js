import {ShaderChunk} from 'three'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'
import {platformPad} from '../arenas/platforms.js'

const {height,length,width,cornerRadius,padBase,endPadTop,padTop,endJoint,sideLip}=TRAMPOLINE
const seat=platformPad.y-platformPad.thickness/2-height
const varying='varying vec2 coverVisibility;\n'

// Work in metres from the unloaded bed. A glancing ray can enter through
// the edge of a pad even when it misses its underside. Project both faces
// and soften their silhouette by the angular size of the source.
const vertex=/* glsl */`
  uniform float competition;
  #if NUM_DIR_LIGHTS > 0
    struct DirectionalLight { vec3 direction; vec3 color; };
    uniform DirectionalLight directionalLights[NUM_DIR_LIGHTS];
  #endif

  float coverLight(vec3 p,vec3 direction,float radius){
    vec3 light=direction*mat3(viewMatrix);
    float invY=1./max(.05,light.y);
    vec2 slope=light.xz*invY;
    float spread=radius*invY;
    float gap=max(0.,${padBase}-p.y);
    vec2 base=abs(p.xz+gap*slope);
    vec2 top=abs(p.xz+max(vec2(0.),vec2(${endPadTop},${padTop})-p.y)*slope);
    // The long pads taper to 30 mm at the opening. The outer perimeter
    // follows the bend of the rail rather than a square bounding box.
    vec2 lip=vec2(top.x,abs(p.z+max(0.,${padBase+.030}-p.y)*slope.y));
    vec2 inner=max(base,lip)-vec2(${endJoint},${sideLip});
    vec2 outer=min(base,top)-vec2(${length/2},${width/2});
    float edge=min(max(outer.x,outer.y),-${cornerRadius})
      +length(max(outer+${cornerRadius},vec2(0.)));
    float blur=.014+gap*spread;
    float blocked=max(0.,smoothstep(-blur,blur,max(inner.x,inner.y))-smoothstep(-blur,blur,edge));

    // Most of the spring instances cannot see either end platform, even
    // from the far edge of the bank. Skip both deck projections there.
    float high=max(0.,${seat+platformPad.thickness}-p.y);
    if(competition>.5&&abs(p.x)+high*(abs(slope.x)+spread)>${platformPad.x-platformPad.length/2-.016}){
      // The deck is 234 mm thick. A ray entering the side sees a softer
      // edge than one meeting the cushion just above a pivot.
      float low=max(0.,${seat}-p.y);
      vec2 center=vec2(${platformPad.x},0.);
      vec2 size=vec2(${platformPad.length/2},${platformPad.width/2});
      vec2 a=abs(abs(p.xz+low*slope)-center)-size;
      vec2 b=abs(abs(p.xz+high*slope)-center)-size;
      vec2 deck=min(a/(.016+low*spread),b/(.016+high*spread));
      blocked=max(blocked,1.-smoothstep(-1.,1.,max(deck.x,deck.y)));
    }
    return 1.-blocked;
  }

  vec2 coverLights(vec3 point){
    vec2 visible=vec2(1.);
    #if NUM_DIR_LIGHTS > 0
      visible.x=coverLight(point,directionalLights[0].direction,mix(.252,.216,competition));
    #endif
    #if NUM_DIR_LIGHTS > 1
      visible.y=coverLight(point,directionalLights[1].direction,mix(.288,.275,competition));
    #endif
    return visible;
  }
`

// Limit just the two direct sources after Three's shadow lookup, before
// the BRDF. Where the tracking shadow map also sees a pad, take the darker
// visibility once. Leave the shared chunk, hemisphere and hall probe alone.
const lights=ShaderChunk.lights_fragment_begin
const source=lights.indexOf('getDirectionalLightInfo(')
const direct=lights.indexOf('RE_Direct(',source)
if(source<0||direct<0)throw Error('Expected the Three directional light loop')
const covered=lights.slice(0,direct)+/* glsl */`
    #if UNROLLED_LOOP_INDEX < 2
      directLight.color=min(directLight.color,directionalLight.color*coverVisibility[ UNROLLED_LOOP_INDEX ]);
    #endif
    `+lights.slice(direct)

export function coverShadow(shader,point){
  shader.vertexShader=varying+vertex+shader.vertexShader.replace('#include <project_vertex>',`
    coverVisibility=coverLights(${point});
    #include <project_vertex>
  `)
  shader.fragmentShader=varying+shader.fragmentShader.replace('#include <lights_fragment_begin>',covered)
}
