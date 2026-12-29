import * as T from 'three'
import {matLength,matWidth} from '../dmt/course.js'
import {interiors} from './format.js'

// One cut of vinyl over three inserts. Each texel spans about 12 mm on
// both axes. The sheet's UVs run along +X and -Z, with row zero nearest
// the operator. Only the shading uses this relief, never the contact mesh.
const cols=512,rows=256,maxSlope=.32
const {sin,cos,abs,min,max,floor,ceil,sqrt}=Math
const bell=t=>{const s=max(0,1-t*t);return s*s}
const smooth=t=>t*t*(3-2*t)

function press(width,depth){
  const dx=width/cols,dy=depth/rows
  const x0=(matLength-width+dx)/2,y0=(dy-depth)/2
  const sheet=new Float32Array(cols*rows)
  let seed=0x6d7c382
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  // Place a tapered dart or hollow by its centre line. The footprint is
  // bounded, including the bow, so small pulls cost very few samples.
  function fold(x,y,angle,length,radius,bow,rise){
    const c=cos(angle),s=sin(angle),wide=radius+abs(bow)
    const rx=abs(c)*length+abs(s)*wide,ry=abs(s)*length+abs(c)*wide
    const left=max(0,ceil((x-rx-x0)/dx)),right=min(cols-1,floor((x+rx-x0)/dx))
    const first=max(0,ceil((y-ry-y0)/dy)),last=min(rows-1,floor((y+ry-y0)/dy))
    for(let j=first;j<=last;j++){
      const v=y0+j*dy-y
      for(let i=left;i<=right;i++){
        const u=x0+i*dx-x,t=(c*u+s*v)/length
        if(abs(t)>=1)continue
        const d=(c*v-s*u-bow*(1-t*t))/radius
        sheet[i+j*cols]+=rise*bell(t)*bell(d)
      }
    }
  }

  // Slumped foam, a shallow hollow where feet land, and longer flutes
  // drawn sideways by the bindings. Distances and amplitudes in metres.
  fold(.98,-.13,-.19,.95,1.19,.067,-.008)
  fold(2.87,.21,.33,1.04,1.13,-.104,-.009)
  fold(5.09,-.22,.1,.91,1.24,.087,-.006)
  fold(1.76,.04,-.12,.72,.44,-.046,-.0075)
  fold(1.20,-.29,.18,.70,.101,-.043,.0065)
  fold(1.57,.27,-.28,.61,.087,.053,-.007)
  fold(2.64,-.11,-.19,.76,.119,.086,.0074)
  fold(3.21,.56,.29,.81,.103,-.034,-.0077)
  for(let i=0;i<74;i++){
    const length=.18+.52*random(),r=.078+.18*random()
    fold(matLength*random(),matWidth*(random()-.5),1.54*random()-.77,length,r,
      r*(random()-.5),(.003+.004*random())*(i%2?1:-1))
  }
  // Pairs of short creases fan inwards from a stitch or a pinched edge.
  function pull(x,y,angle){
    const span=.11+.26*random(),r=.046+.049*random()
    for(const side of [-1,1]){
      const a=angle+side*(.088+.19*random())
      fold(x+span*.74*cos(a),y+span*.74*sin(a),a,span,r,
        side*r*(.13+.42*random()),side*(.0031+.0035*random()))
    }
  }
  for(const sign of [-1,1]){
    for(const x of [.7,3.2])pull(x,.50*sign,x<1?.6*sign:Math.PI-.6*sign)
    for(let i=0;i<14;i++)pull(matLength*random(),1.46*sign,-sign*(.29+2.51*random()))
    for(const x of [0,2,4,6]){
      if(x===0&&sign<0||x===6&&sign>0)continue
      for(let i=0;i<6;i++)pull(x,2.87*(random()-.5),(sign>0?0:Math.PI)+2.4*random()-1.2)
    }
  }

  // The pressed channels cross the printed zones without a break. Ease
  // the relief into the existing turned lip, which already drops 12 mm.
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const x=x0+i*dx,y=abs(y0+j*dy),k=i+j*cols
    const joint=min(abs(x-2),abs(x-4))
    const hem=min(x,matLength-x,matWidth*.5-y)
    // Welded borders lie a millimetre below the stretched face. The
    // foam joint reads more softly where the sheet is already depressed.
    const red=max(abs(x-1.95)-1.25,y-.50),gold=max(x-4,y-1)
    const weld=.00125*bell(min(abs(red),abs(gold))/.041)
    const taut=max(.62,min(1.22,1+38*sheet[k]))
    const sink=(.0046*bell(joint/.066)+.0023*bell(joint/.175))*taut+weld
    const edge=smooth(min(1,hem/.14))
    sheet[k]=(sheet[k]-sink)*edge-.0019*bell(hem/.071)
  }

  // RG store the tangent normal divided by its up component. Store the
  // squared slope too so filtering can transfer lost detail to roughness.
  // Never differentiate across opposite edges, even in the outermost row.
  const bytes=new Uint8ClampedArray(4*sheet.length)
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const k=i+j*cols,left=i?1:0,right=i<cols-1?1:0
    const near=j?1:0,far=j<rows-1?1:0
    const u=(sheet[k-left]-sheet[k+right])/(dx*(left+right))
    const v=(sheet[k-near*cols]-sheet[k+far*cols])/(dy*(near+far))
    const power=u*u+v*v,scale=1/sqrt(maxSlope*maxSlope+power)
    bytes[4*k]=128+127*u*scale
    bytes[4*k+1]=128+127*v*scale
    bytes[4*k+2]=255*power*scale*scale
    bytes[4*k+3]=128+sheet[k]*6800+34*(random()-.5)
  }
  return new Uint8Array(bytes.buffer)
}

// Reuse the sampled sheet between venues. Each scene still owns and
// disposes its own texture object when the player changes competition.
let cut
export function landingNormals({width,height}){
  if(!cut||cut.width!==width||cut.height!==height)cut={width,height,bytes:press(width,height)}
  const map=new T.DataTexture(cut.bytes,cols,rows)
  map.name='Double Mini · pressed landing cover'
  map.wrapS=map.wrapT=T.ClampToEdgeWrapping
  map.flipY=false
  map.minFilter=T.LinearMipmapLinearFilter
  map.magFilter=T.LinearFilter
  map.generateMipmaps=true
  map.anisotropy=4
  map.needsUpdate=true
  return map
}

// Keep the tangent frame from Three so a contact dent tilts the finish
// with the surface. Three gives both axes a common scale. Here the UV
// rectangle is twice as long as it is wide, but the slopes are in metres.
export const landingRelief=/* glsl */`
  vec4 press=texture2D(normalMap,vNormalMapUv);
  vec2 slope=(press.rg*255.-128.)*${maxSlope/127};
  normal=normalize(normal+normalize(tbn[0])*slope.x+normalize(tbn[1])*slope.y);
  float lost=max(0.,press.b*${maxSlope*maxSlope}-dot(slope,slope));
  float dull=press.a*2.-1.;
  float finish=roughnessFactor+.044*dull-.046*polish+.035*crease;
  roughnessFactor=sqrt(sqrt(pow4(finish)+.58*lost));
`

// The hall probe supplies the windows and broad illumination. Restore
// just the small bright cores lost when a lamp is averaged over the probe
// lobe. Coordinates follow scripts/venue/competition.py in (x,z,-y).
// W is the effective intensity of a cluster in scene-linear units.
// Broaden GGX by its projected half-metre aperture in half-vector space.
const glint=/* glsl */`
  #ifdef TRAMPED_HALL
    vec3 dmtGlint(vec4 lamp,vec3 v,vec3 n,PhysicalMaterial surface){
      vec3 delta=lamp.xyz-dmtPanel;
      float invR2=1./dot(delta,delta);
      vec3 l=mat3(viewMatrix)*delta*sqrt(invR2);
      vec3 h=l+v;
      float aperture=.25*invR2/max(.01,dot(h,h));
      surface.roughness=sqrt(sqrt(min(1.,pow4(surface.roughness)+aperture)));
      return BRDF_GGX(l,v,n,surface)*(lamp.w*invR2*saturate(dot(n,l)));
    }
  #endif
`

const reflections=/* glsl */`
  #ifdef TRAMPED_HALL
    if(competition>.5&&roomOrigin.x!=${interiors.indexOf('gym')}.){
      vec3 v=geometryViewDir;
      vec3 lights;
      vec3 tint=vec3(.90,.956,1.);
      if(roomOrigin.x==${interiors.indexOf('drape')}.){
        // Stage bridge and right tower.
        lights=dmtGlint(vec4(5.68,14.17,-18.31,47.),v,normal,material)
              +dmtGlint(vec4(11.87,9.18,-18.56,22.),v,normal,material);
      }else{
        // The low balcony strip is shared by both seated interiors.
        lights=dmtGlint(vec4(6.8,6.45,-25.96,14.),v,normal,material);
        if(roomOrigin.x==${interiors.indexOf('bowl')}.){
          // Field-facing lamps on the right wing of the flying rig.
          lights+=dmtGlint(vec4(8.04,10.60,-15.90,34.),v,normal,material)
                 +dmtGlint(vec4(15.32,10.60,-16.92,32.),v,normal,material);
        }else{
          // Warmer concourse strips in the timber hall.
          tint=vec3(1.,.87,.72);
          lights+=dmtGlint(vec4(15.1,6.55,-27.066,16.),v,normal,material);
        }
      }
      reflectedLight.indirectSpecular+=lights*tint*smoothstep(0.,.12,dot(normal,v));
    }
  #endif
`

// Add the reflected lamps before footContact attenuates the room and
// before the shared hall coating and contact shadows are applied.
export function lightLanding(shader){
  shader.fragmentShader=shader.fragmentShader
    .replace('#include <lights_physical_pars_fragment>','#include <lights_physical_pars_fragment>\n'+glint)
    .replace('#include <lights_fragment_end>',reflections+'\n#include <lights_fragment_end>')
}
