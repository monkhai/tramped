import * as T from 'three'
import {floorAtlas,hallAtlas,chart,training} from './format.js'
import {receiver} from './transmission.js'
import {felt,feltMap} from './felt.js'

const box=(atlas,name)=>'vec4('+chart(atlas,name).map(v=>v.toFixed(9)).join(',')+')'
const {half,rear,near,top}=training

const common=/* glsl */`
  varying vec3 courtWorld;
  uniform sampler2D enclosure;
  uniform vec3 floorTone;

  float hashBoard(vec2 p){
    vec3 a=fract(p.xyx*vec3(.1031,.1030,.0973));
    a+=dot(a,a.yzx+33.33);
    return fract((a.x+a.y)*a.z);
  }

  // Pixel-integrated coverage of a painted line of width 2h.
  float stripe(float distanceToLine,float h){
    float w=max(1.e-5,fwidth(distanceToLine));
    return clamp((h+.5*w-abs(distanceToLine))/w,0.,min(1.,2.*h/w));
  }
`

const maple=/* glsl */`
  // Intersect the reflected camera ray with the same walls and roof
  // that are visible behind the athlete. Fresnel and blur depend on
  // the local plank finish. No screen-space dependency at the edges.
  vec3 reflectHall(vec2 p,vec3 r,float polish){
    float sx=r.x>0.?1.:-1.;
    float dx=(${half}.-p.x*sx)/max(1.e-5,abs(r.x));
    float dz=(${rear}.+p.y)/max(1.e-5,-r.z);
    float dy=${top}/max(.00001,r.y);
    float t=min(min(dx,dz),dy);
    vec3 hit=vec3(p.x,0.,p.y)+r*t;
    vec2 uv;
    vec4 rect;
    if(t==dy){
      uv=vec2(.5+hit.x/${2*half}.,(hit.z+${rear}.)/${rear+near}.);
      rect=${box(hallAtlas,'vault')};
    }else if(t==dz){
      uv=vec2(.5+hit.x/${2*half}.,hit.y/${top});
      rect=${box(hallAtlas,'front')};
    }else{
      uv=vec2(.5+sx*(hit.z-${(near-rear)/2})/${rear+near}.,hit.y/${top});
      rect=sx<0.?${box(hallAtlas,'left')}:${box(hallAtlas,'right')};
    }
    float blur=clamp(log2(max(1.,t*(1.03+.36*polish))),2.15,4.7);
    // Only guard the footprint of the selected mip. A full-height
    // gutter would extend the wall paint through the rubber skirting.
    vec2 pad=vec2(.0008,.0006)+smoothstep(3.,4.7,blur)*vec2(.004,.009);
    vec3 hall=textureLod(enclosure,rect.xy+rect.zw*clamp(uv,pad,1.-pad),blur).rgb;
    return hall*(1.+3.15*smoothstep(.25,.81,max(max(hall.r,hall.g),hall.b)));
  }

  vec3 boards(vec3 colour,vec2 p,vec3 incident){
    // Stagger the tongue-and-groove joints independently on every row.
    float row=p.y/.096;
    float i=floor(row);
    float seed=hashBoard(vec2(i,3.));
    float size=1.21+.91*seed;
    float plank=p.x/size+seed*17.;
    vec2 index=vec2(floor(plank),i);
    vec2 edge=abs(fract(vec2(plank,row))-.5);
    float dye=hashBoard(index)-.5;
    float grade=hashBoard(index.yx+4.3)-.5;
    vec2 footprint=abs(dFdx(p))+abs(dFdy(p));
    float visible=1.-smoothstep(.034,.118,footprint.y);
    vec2 w=max(footprint,vec2(.0001));
    vec2 border=(.5-edge)*vec2(size,.096);
    vec2 joint=clamp((.00056+.5*w-border)/w,vec2(0.),min(vec2(1.),.00112/w));
    vec4 veneer=${box(floorAtlas,'veneer')};
    vec2 cut=p*vec2(.456,.72)+vec2(seed+dye,grade);
    vec2 pitch=vec2(.456,.72)*veneer.zw;
    vec3 timber=textureGrad(map,veneer.xy+fract(cut)*veneer.zw,
      dFdx(p)*pitch,dFdy(p)*pitch).rgb;
    float fibre=clamp((timber.g-.703)*.98,-.26,.21);
    float kiln=visible*(.148*dye+.068*grade+fibre-.72*max(joint.x,joint.y));
    colour*=1.+kiln*vec3(.77,1.,1.18);

    // Court paint lies beneath the continuous finish. Keep the centre
    // bay clear, as the equipment is routinely wheeled across this floor.
    float side=abs(p.x+.38);
    float white=max(stripe(side-4.53,.025),stripe(abs(p.y+1.29)-8.77,.025));
    float trainer=max(stripe(side-3.98,.019),stripe(abs(p.y+1.29)-8.18,.019));
    float blue=max(stripe(abs(p.x-12.5)-3.04,.024),stripe(abs(p.x+12.5)-3.04,.024));
    trainer*=1.-smoothstep(8.2,8.25,abs(p.y+1.29));
    blue*=1.-smoothstep(7.4,7.45,abs(p.y+1.29));
    colour=mix(colour,colour*vec3(.55,.073,.122),trainer*.91);
    colour=mix(colour,colour*vec3(.142,.357,.817),blue*.9);
    colour=mix(colour,colour*vec3(1.67,1.97,2.42),white*.8);

    // WINDOW_SHADOW
    float cosine=clamp(-incident.y,0.,1.);
    vec2 slope=vec2(.007*sin(p.x*4.57+p.y*.41),.005*sin(11.3*p.y+p.x*.71));
    slope+=visible*(vec2(dye,grade)*.006+vec2(.013,-.034)*fibre);
    vec3 reflected=reflect(incident,normalize(vec3(slope.x,1.,slope.y)));
    float varnish=.041+.67*pow(1.-cosine,5.);
    vec3 highlight=reflectHall(p,reflected,grade);
    // REFLECT_STORAGE
    // REFLECT_HARDWARE
    return mix(colour,highlight,varnish*(1.+.18*grade*visible));
  }
`

function surface(walls,finish,entry,sport,transmission,reflection,reach){
  const event=!!entry
  const material=new T.MeshBasicMaterial({map:finish,toneMapped:false,fog:false})
  material.name=event?'Championship felt':'Varnished maple'
  material.customProgramCacheKey=()=>material.name+sport
  const light=box(floorAtlas,event?'carpet':'court')
  const patch=box(floorAtlas,event?'event':'frame')
  material.onBeforeCompile=shader=>{
    if(event){
      shader.uniforms.feltMap={value:feltMap(material)}
      shader.uniforms.courtReach={value:reach}
    }
    shader.uniforms.enclosure={value:walls}
    shader.uniforms.floorTone={value:new T.Color(entry?.floor??0xffffff)}
    shader.vertexShader='varying vec3 courtWorld;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      courtWorld=(modelMatrix*vec4(position,1.)).xyz;
    `)
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_pars_fragment>',
      '#include <map_pars_fragment>\n'+common+(event?felt:maple)).replace('#include <map_fragment>',`
      vec2 p=courtWorld.xz;
      vec3 indirect=texture2D(map,${light}.xy+${light}.zw*vMapUv).rgb;
      diffuseColor.rgb=${event?'carpet(indirect,p)':'boards(indirect,p,normalize(courtWorld-cameraPosition))'};
      ${sport==='trampoline'?`
        vec2 frameUV=vec2(.5)+vec2(.1,-.125)*(p-vec2(0.,.5));
        vec3 shelter=texture2D(map,${patch}.xy+${patch}.zw*clamp(frameUV,0.,1.)).rgb;
        diffuseColor.rgb*=shelter;
      `:''}
    `)
    transmission?.install(shader)
    if(!event)reflection?.install(shader)
  }
  return material
}

export function court(space,walls,finish,entry,sport,transmission,reflection,plan){
  const {half,near,rear}=space
  const geometry=transmission?receiver(space):new T.PlaneGeometry(2*half,near+rear).rotateX(-Math.PI/2)
  if(plan){
    // Only the outer ring moves. Keep the receiver's central grid and
    // UV metric fixed in the same metres as the moving shadow window.
    const {position:p}=geometry.attributes
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),z=p.getZ(i)
      if(Math.abs(x)>half-.01)p.setX(i,plan.mid+Math.sign(x)*plan.half)
      if(Math.abs(z)>(near+rear)/2-.01)p.setZ(i,(z>0?plan.near:-plan.rear)-(near-rear)/2)
    }
  }
  const reach=plan?Math.max(0,plan.rear-rear):0
  const mesh=new T.Mesh(geometry,surface(walls,finish,entry,sport,transmission,reflection,reach))
  mesh.position.z=(near-rear)*.5
  mesh.name=mesh.material.name
  return mesh
}

export {common as floorCommon,maple}
