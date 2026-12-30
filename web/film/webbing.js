import {DataTexture,LinearFilter,LinearMipmapLinearFilter} from 'three'
import {TRAMPOLINE} from '../../studies/trampoline/dimensions.js'

// One control point per crossing, with room for the entire bed. RG locate
// the two tapes, BA carry their individual variations in gauge and colour.
// A strand keeps its character from end to end with a little local drift.
const columns=256,rows=128
function loom(){
  const data=new Uint8Array(columns*rows*4)
  let seed=81241
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
  const tape=()=>({offset:random(),gauge:random(),drift:random()})
  const warp=Array.from({length:columns},tape)
  for(let j=0,k=0;j<rows;j++){
    const weft=tape()
    for(const end of warp){
      end.drift+=.21*(random()-end.drift)
      weft.drift+=.21*(random()-weft.drift)
      data[k++]=255*(.54*end.offset+.46*end.drift)
      data[k++]=255*(.54*weft.offset+.46*weft.drift)
      data[k++]=255*(.67*end.gauge+.33*random())
      data[k++]=255*(.67*weft.gauge+.33*random())
    }
  }
  const map=new DataTexture(data,columns,rows)
  map.name='Landing bed · loom registration'
  map.magFilter=LinearFilter
  map.minFilter=LinearMipmapLinearFilter
  map.generateMipmaps=true
  map.anisotropy=4
  map.needsUpdate=true
  return map
}

export const weave=/* glsl */`
  uniform mat3 normalMatrix;
  const vec2 bedSize=vec2(${TRAMPOLINE.bedLength},${TRAMPOLINE.bedWidth});

  // Integral of a soft pixel kernel across a strip. Subtracting both
  // edges conserves the area even when the strip is much less than 1 px.
  float webBand(float d,float halfWidth,float radius){
    return smoothstep(-radius,radius,d+halfWidth)-smoothstep(-radius,radius,d-halfWidth);
  }
  vec2 webBand(vec2 d,vec2 halfWidth,vec2 radius){
    return smoothstep(-radius,radius,d+halfWidth)-smoothstep(-radius,radius,d-halfWidth);
  }

  // Between two and four pixels per pitch only the fundamental fits.
  // Integrate 1 + gain*cos(2*pi*x) over the tape. This kernel is positive
  // and has unit area, so even a displaced sidewall stays inside its tape
  // without clipping the wave and increasing the average opacity.
  vec2 webTape(vec2 d,vec2 halfWidth,vec2 radius,vec2 gain,vec2 resolved){
    vec2 first=RECIPROCAL_PI*sin(PI2*halfWidth)*cos(PI2*d);
    return mix(2.*halfWidth+gain*first,webBand(d,halfWidth,radius),resolved);
  }

  // The outer rectangle continues through the hem. The two inner lines
  // stop at the rectangle and the 700 mm cross is centred on the loom.
  float webInk(vec2 p,vec2 blur){
    vec2 outer=webBand(p-vec2(1.065,.530),vec2(.010),blur);
    float square=webBand(p.x-.529,.011,blur.x)*webBand(p.y,.530,blur.y);
    vec2 mark=webBand(p,vec2(.012),blur)*webBand(p.yx,vec2(.350),blur.yx);
    vec2 lines=max(max(outer,mark),vec2(square,0.));
    return lines.x+lines.y-lines.x*lines.y;
  }

  // Offset along the binding from the actual hook. The 37 long-side
  // mounts are centred, the 18 end mounts straddle zero. Each rail also
  // has a separately spaced, heavier spring at either corner.
  float webHook(float t,bool side){
    float pitch=side?.108:.106;
    float first=side?0.:.053;
    float last=side?1.944:.901;
    float corner=(side?bedSize.x:bedSize.y)*.5-.061;
    float anchor=min(last,first+floor((t-first)/pitch+.5)*pitch);
    return t-(t>.5*(last+corner)?corner:anchor);
  }

  void webSurface(inout vec4 cloth,inout vec3 N,inout float rough,float face){
    // The original UVs are material coordinates. They remain fixed to
    // the moving nodes during an off-centre compression and recoil.
    vec2 rest=(vMapUv-.5)*bedSize*vec2(1.,-1.);
    vec2 p=abs(rest),border=.5*bedSize-p;
    vec2 dx=dFdx(rest),dy=dFdy(rest);
    vec2 pixel=max(vec2(.00001),sqrt(dx*dx+dy*dy));
    bool side=border.y<border.x;
    float margin=min(border.x,border.y);
    float along=side?p.x:p.y;
    float hook=webHook(along,side);
    float pull=1.-smoothstep(.020,.142,margin);
    float gather=1.-smoothstep(.0,.051,abs(hook));
    vec2 axis=side?vec2(1.,0.):vec2(0.,1.);
    vec2 point=rest+axis*sign(rest)*(.21*hook*gather*pull);

    // Twenty-seven openings separate the centre and each inner line.
    // Split the slight difference in pitch over the next 27 cells, so
    // all the stencilled lines straddle pairs of 4 mm nylon tapes.
    vec2 density=vec2(abs(point.x)<.529?27./.529:27./.536,27./.530);
    vec2 grid=point*density;
    grid.x+=sign(point.x)*(27.-.529*density.x);
    vec4 yarn=texture2D(map,.5+grid/vec2(${columns}.,${rows}.))*2.-1.;
    grid+=yarn.rg*.032;
    vec2 q=fract(grid)-.5;
    vec2 footprint=pixel*density;
    // Treat the two axes independently under foreshortening. Lose the
    // fundamental at two pixels, restore the full profile from four to six.
    vec2 gain=1.-smoothstep(.30,.50,footprint);
    vec2 resolved=1.-smoothstep(1./6.,.25,footprint);

    // Project the rectangular section of each tape into the tangent
    // plane. The near edge hides more floor when viewed along the bed.
    vec3 V=normalize(vViewPosition);
    float incidence=dot(V,N);
    vec3 lateral=V-N*incidence;
    vec2 ray=vec2(dot(lateral,normalMatrix[0]),dot(lateral,normalMatrix[2]))/max(.14,abs(incidence));
    vec2 gauge=density*(.002+.00012*yarn.ba);
    vec2 width=min(vec2(.32),gauge+density*.00059*abs(ray));
    vec2 radius=min(.5-width,.84*footprint);

    // One tape rises over the crossing while the other dips below it.
    // Differentiate the rounded ramp along the length of each tape.
    float parity=(2.*mod(floor(grid.x)+floor(grid.y),2.)-1.)*face;
    vec2 order=vec2(parity,-parity);
    vec2 ramp=clamp((abs(q.yx)-.065)/.435,0.,1.);
    vec2 arch=1.-ramp*ramp*(3.-2.*ramp);
    float detail=resolved.x*resolved.y;
    vec2 rise=order*arch*detail;
    vec2 run=-.44*order*sign(q.yx)*ramp*(1.-ramp)*detail*arch.yx;
    // Keep both filtered edges within the cell even at grazing incidence.
    vec2 travel=min(vec2(.10),.5-width-radius);
    q+=clamp(.031*rise*ray,-travel,travel);

    vec2 cover=webTape(q,width,radius,gain,resolved);
    vec2 top=.5+.5*rise*arch.yx;
    vec2 visible=cover-cover.x*cover.y*(1.-top);
    float area=visible.x+visible.y;
    vec2 weight=visible/max(.0001,area);

    // The projected sidewalls face the camera. Account for the part
    // of each pixel they occupy, even after the gaps are unresolved.
    vec2 wall=webTape(q-sign(ray)*gauge,width-gauge,radius,gain,resolved);
    wall/=max(cover,vec2(.0001));

    // The rolled edges and longitudinal bundles are much finer than the
    // crossings. Keep the average occlusion as their normals fade away.
    vec2 bevel=clamp(q/width,-1.,1.);
    vec2 crisp=1.-smoothstep(.08,.25,footprint);
    vec2 roll=bevel*bevel*crisp;
    vec2 fibre=sin(6.283185*(q*24.+yarn.ba*.29))
      *(1.-smoothstep(vec2(.19),vec2(.49),footprint*24.));
    vec2 across=-.31*bevel*roll+.087*fibre-.43*sign(ray)*wall;
    vec2 slope=across*weight+run.yx*weight.yx;
    vec2 tuck=mix(vec2(.20),arch*(.5-.5*order),detail);
    vec2 tone=1.+.062*yarn.ba-.11*roll-.036*(1.-crisp)-.25*tuck+.042*fibre-.12*wall;
    // The most-used strips near the cross collect lint and lose a little
    // pigment. The paint changes the fibres without closing any openings.
    float wear=1.-smoothstep(.01,1.,dot(point,point*vec2(1.15,3.4)));
    wear*=.53+.27*yarn.r+.20*yarn.a;
    float ink=webInk(abs(point),.72*pixel);
    vec3 nylon=vec3(.965,.954,.922)*(1.-.054*wear);
    vec3 dye=vec3(.59,.029,.022)+vec3(.017,.027,.021)*(wear+.26*yarn.b);
    vec3 colour=mix(nylon,dye,ink)*dot(weight,tone);
    rough-=.105*ink+.034*wear;

    // Double-folded binding over the sewn-in anchor bar. A scallop
    // between hooks, compressed thread channels and twin rows of lock
    // stitches catch the light around the perimeter as the bed tips.
    if(margin<.145){
      float stepAlong=dot(axis,pixel);
      float edgeBlur=.77*dot(axis.yx,pixel);
      float seam=margin+.0028*(gather-.5);
      float binding=1.-smoothstep(.036-edgeBlur,.036+edgeBlur,seam);
      float sleeve=1.-smoothstep(.026-edgeBlur,.026+edgeBlur,seam);
      float loop=webBand(hook,.016,.77*stepAlong);
      float slot=webBand(hook,.006,.77*stepAlong)*webBand(seam-.007,.004,edgeBlur);
      float thread=webBand(seam-.018,.00075,edgeBlur)+webBand(seam-.030,.00075,edgeBlur);
      float dash=mix(.64,smoothstep(-.68,-.16,sin(along*1047.2)),1.-smoothstep(.0013,.003,stepAlong));
      float groove=webBand(seam-.024,.0015,edgeBlur)+webBand(seam-.034,.0012,edgeBlur);
      vec3 trim=mix(vec3(.66,.69,.68),vec3(.023,.069,.18),sleeve);
      trim*=1.-.44*groove+.16*loop-.68*slot;
      trim=mix(trim,vec3(.74,.78,.79),thread*dash);
      trim*=mix(vec3(1.),dye,ink);
      area=mix(area,1.,binding);
      float fraction=binding/max(area,.0001);
      colour=mix(colour,trim,fraction);
      slope=mix(slope,axis.yx*sign(rest)*(.21*groove-.095*thread),fraction);
      colour*=1.-pull*(.215+.105*gather);
    }
    // Project rest-space height derivatives onto the deformed tangent
    // plane. Keep the geometric normal intact for the contact shader.
    vec3 gradient=normalMatrix[0]*slope.x+normalMatrix[2]*slope.y;
    N=normalize(N-(gradient-N*dot(N,gradient)));
    cloth.rgb*=colour;
    cloth.a*=area;
  }
`

export function weaveBed({bed}){
  // Keep the same mesh, Standard material and draw call. The trampoline
  // already owns and disposes textures attached to its materials.
  const mat=bed.material
  mat.map?.dispose()
  mat.bumpMap?.dispose()
  mat.map=loom()
  mat.bumpMap=null
  mat.name='Landing bed · interlaced nylon'
  mat.roughness=.86
  mat.depthWrite=false
  mat.customProgramCacheKey=()=> 'film-woven-nylon'
  mat.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <map_pars_fragment>','#include <map_pars_fragment>\n'+weave)
      .replace('#include <map_fragment>','')
      .replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        webSurface(diffuseColor,normal,roughnessFactor,faceDirection);
      `)
  }
  mat.needsUpdate=true
}
