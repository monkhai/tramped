#include <metal_stdlib>
using namespace metal;

// Local to a draw. The same pipeline can draw the live frame and a row
// of folded platforms, without expanding instances into separate meshes.
constant int mode [[function_constant(0)]];
constant bool femaleBody [[function_constant(1)]];
struct Frame {
    float4 shape[3], caps[2];
    float4 fit;          // instep, room, sleeve length, collar stand
    float4 ink;          // edge ink, printed kit
    float4 eye;          // camera position, fitted women's cut
    float4 contacts[44];
    float4 bones[96];    // 48 real/dual quaternion pairs, XYZW
};
struct Plate { float4 color, flags; };
struct Binding { uchar4 joint, a, b, c; int row; };
struct Finish { float4 a,b; };
struct Vertex {
    float4 clip [[position]];
    float3 position,normal;
    // Keep thin rail highlights inside the triangle on partially covered pixels.
    float4 color [[centroid_perspective]];
    float2 uv;
    float4 a,b,c;
    float3 local;
};
struct Banks { float3 key, sun, rim, fill, sky, ground; };
inline Banks lights(float room){
    const Banks gym=@GYM;
    const Banks eventLights=@EVENT;
    return room>0 ? eventLights : gym;
}

constexpr sampler linearMap(filter::linear,mip_filter::linear,address::clamp_to_edge);
constexpr sampler repeated(filter::linear,mip_filter::linear,address::repeat);
constexpr sampler detailMap(filter::linear,mip_filter::linear,s_address::repeat,t_address::clamp_to_edge,max_anisotropy(4));
constexpr sampler roomMap(filter::linear,mip_filter::linear,address::clamp_to_edge,max_anisotropy(4));
constant float PI2=6.28318530718,RECIPROCAL_PI=.31830988618;
float pow2(float x){return x*x;}
float mod(float x,float y){return x-y*floor(x/y);}
float2 flip(float2 st){return float2(st.x,1-st.y);}
float4 roomLod(texture2d<float> map,float2 p,float l){
    return map.sample(roomMap,flip(p),level(l));
}
float4 roomGrad(texture2d<float> map,float2 p,float2 x,float2 y){
    return map.sample(roomMap,flip(p),gradient2d(x*float2(1,-1),y*float2(1,-1)));
}
float4 repeatGrad(texture2d<float> map,float2 p,float2 x,float2 y){
    return map.sample(repeated,p,gradient2d(x,y));
}
float4 textureGrad(texture2d<float> map,float2 p,float2 x,float2 y){
    return map.sample(detailMap,p,gradient2d(x,y));
}
float4 textureLod(texture2d<float> map,float2 p,float l){
    return map.sample(detailMap,p,level(l));
}
float4 panelGrad(texture2d<float> map,float2 p,float2 x,float2 y){
    return map.sample(roomMap,p,gradient2d(x,y));
}
bool2 lessThan(float2 a,float2 b){return a<b;}
@RESPONSE

#define BED_POINTS 44
#define BED_DETAIL 16
struct Shadow {
    float4 bedCast,bedReceiver,bedFacing;
    float3 bedKey,bedFill;
    float bedCompetition;
    constant float4 *bedPoints;
    @SHADOW
    float3 incident(float3 outgoingLight){
        @CONTACT
        return outgoingLight;
    }
};

inline float3 chartPoint(float3 p,float2 origin,float angle){
    float2 v=p.yz-origin;
    float c=cos(angle),s=sin(angle);
    return float3(p.x,origin+float2(c*v.x-s*v.y,s*v.x+c*v.y));
}
inline float3 sampleCap(const device short4 *data,float4 k){
    int i=2*int(k.x);
    return float3(data[i].xyz)*k.y+float3(data[i+2].xyz)*k.z+float3(data[12].xyz)*k.w;
}
inline void deform(thread float3 &p,thread float3 &n,Binding skin,float4 weight,
                   const device short4 *samples,constant Frame &frame){
    const float upper=smoothstep(.385f,.515f,p.y);
    if(skin.row!=0){
        const device short4 *data=samples+16*(abs(skin.row)-1);
        if(skin.row<0){
            p+=float3(data[14].xyz)*(frame.fit.x/12000.);
            n+=float3(data[15].xyz)*(frame.fit.x/63.);
        }else{
            float4 key=frame.caps[p.z>0?0:1];
            p+=sampleCap(data,key)/12000.;
            n=normalize(n+sampleCap(data+1,key)/63.);
        }
    }
    float4 r=0,d=0;
    for(int j=0;j<4;j++){
        int k=2*skin.joint[j];
        float w=weight[j];
        if(k==6){
            float ribs=w*upper;
            r+=ribs*frame.bones[94];
            d+=ribs*frame.bones[95];
            w-=ribs;
        }
        r+=w*frame.bones[k];
        d+=w*frame.bones[k+1];
    }
    float scale=2./max(dot(r,r),1.e-12);
    float3 u=cross(r.xyz,p)+d.xyz;
    p+=scale*(r.w*u+cross(r.xyz,u)-d.w*r.xyz);
    float3 v=cross(r.xyz,n);
    n=normalize(n+scale*(r.w*v+cross(r.xyz,v)));
}

vertex Vertex project(uint id [[vertex_id]],uint instance [[instance_id]],
    const device packed_float3 *position [[buffer(0)]],
    const device packed_float3 *normals [[buffer(1)]],
    const device void *colors [[buffer(2)]],
    const device float2 *uv [[buffer(3)]],
    const device float4x4 *instances [[buffer(4)]],
    constant float4x4 &model [[buffer(5)]],constant float4x4 &projection [[buffer(6)]],
    const device void *extras [[buffer(7)]],const device short4 *samples [[buffer(8)]],
    constant Frame &frame [[buffer(9)]],constant Plate &plate [[buffer(10)]]){
    Vertex v={};
    float3 p=position[id],n=float3(0,1,0);
    float4x4 world=model*instances[instance];
    float3x3 rotation=float3x3(world[0].xyz,world[1].xyz,world[2].xyz);
    if(mode==0||mode==2||mode==3||mode==4||mode==5||mode==6||mode==10||mode==11)n=normals[id];
    v.local=p;
    if(mode==3){
        Binding skin=((const device Binding*)extras)[id];
        float4 w=float4(((const device ushort4*)colors)[id])/65535.;
        float side=p.z<0?-1.:1.;
        v.a=((const device float4*)uv)[id];
        v.b.xyz=chartPoint(p,float2(.53,.188*side),.62831853072*side);
        v.c.xyz=chartPoint(p,float2(0.,.078*side),.12217304764*side);
        v.b.w=(dot(float4(skin.a),frame.shape[0])+dot(float4(skin.b),frame.shape[1])
             +dot(float4(skin.c),frame.shape[2]))/160.;
        v.c.w=dot(float2(skin.c.zw),max(float2(0),frame.shape[0].xy-frame.shape[2].zw))/160.;
        deform(p,n,skin,w,samples,frame);
    }else{
        v.color=((const device float4*)colors)[id];
        if(plate.flags.w>0)v.uv=uv[id];
        if(mode==0||mode==4||mode==5||mode==6||mode==10||(mode==9&&plate.flags.z>0)){
            Finish finish=((const device Finish*)extras)[id];
            v.a=finish.a;v.b=finish.b;
        }
        if(mode==4||mode==6)v.a.xyz=normalize(rotation*v.a.xyz);
        if(mode==2){
            Banks bank=lights(frame.fit.y);
            Shadow s;
            s.bedKey=bank.key;s.bedFill=bank.rim;
            s.bedCompetition=step(.5,frame.fit.y);
            s.bedPoints=frame.contacts;
            s.bedVisibility(p,n);
            v.a=s.bedCast;v.b=s.bedReceiver;v.c=s.bedFacing;
        }
    }
    float4 P=world*float4(p,1.);
    // The current side camera faces down -Z. Its court offset is zero.
    if(mode==9&&v.a.w>0){
        float3 ray=reflect(normalize(P.xyz-frame.eye.xyz),v.a.xyz);
        float lamps=1.-smoothstep(.025,.18,abs(ray.y-.24));
        float roof=smoothstep(.5,.88,ray.y);
        v.color.rgb+=float3(.72,.84,1.)*v.a.w*(lamps+.7*roof);
    }
    v.position=P.xyz;
    float3 inv=float3(dot(rotation[0],rotation[0]),dot(rotation[1],rotation[1]),dot(rotation[2],rotation[2]));
    v.normal=normalize(rotation*(n/max(inv,float3(1.e-12))));
    v.clip=projection*P;
    v.clip.z=.5*(v.clip.z+v.clip.w);
    return v;
}

// The maps contain physical data, not display RGB. The film shaders
// generate the cloth boundaries, skin, embroidery and weave in metres.
struct Surface {
    float3 color,normal,axis;
    float roughness,metalness,opacity,skin,crystals,warp;
};
struct Environment {
    texture2d<float> lightAtlas;
    float2 roomOrigin;
    float probeSize;
    @PROBE
};

struct Male {
    texture2d<float> panelMap,complexion,textile,legDetail;
    float3 vRest,vArm,vLeg,vViewPosition,edgeInk;
    float4 vCut;
    float vPoseVisibility,sleeveLength,collarStand;
    bool hasPrint;
    @CAST
    void apply(Vertex v,constant Frame &frame,thread Surface &surface){
        vRest=v.local;vArm=v.b.xyz;vLeg=v.c.xyz;vCut=v.a;
        vViewPosition=frame.eye.xyz-v.position;
        vPoseVisibility=v.b.w;
        edgeInk=frame.ink.xyz;hasPrint=frame.ink.w>0;
        sleeveLength=frame.fit.z;collarStand=frame.fit.w;
        float4 diffuseColor=float4(1);
        float3 normal=surface.normal;
        float roughnessFactor=.5;
        crystalArea=0;
        @DRESS
        surface.color=diffuseColor.rgb;
        surface.normal=normal;
        surface.roughness=roughnessFactor;
        surface.skin=castSkin;
        surface.crystals=crystalArea;
        surface.axis=threadAxis;
        surface.warp=warpHighlight;
    }
};
// @FEMALE

struct Nylon {
    texture2d<float> map;
    float2 vMapUv;
    float3 vViewPosition;
    float3x3 normalMatrix;
    @WEAVE
};

struct Court {
    texture2d<float> map,enclosure,feltMap;
    float3 floorTone,cameraPosition,courtWorld;
    float courtReach;
    @FLOOR
    float3 get(float2 uv,bool event){
        float4 paper=event?@CARPET:@COURT;
        float4 patch=event?@MEET:@FRAME;
        float2 p=courtWorld.xz;
        float3 indirect=map.sample(roomMap,flip(paper.xy+paper.zw*uv)).rgb;
        float3 colour=event?carpet(indirect,p):boards(indirect,p,normalize(courtWorld-cameraPosition));
        float2 base=clamp(.5+float2(.10,-.125)*(p-float2(0,.5)),0.,1.);
        return colour*map.sample(roomMap,flip(patch.xy+patch.zw*base)).rgb;
    }
};

#define TRAMPED_HALL
@HELPERS
float2 coverSlope(float3 p,float h){
    float2 slope=float2(dfdx(h),dfdy(h))/max(float2(length(dfdx(p)),length(dfdy(p))),float2(.00001));
    return slope*rsqrt(1.+25.*dot(slope,slope));
}
float3 perturbNormalArb(float3 p,float3 n,float2 slope,float face){
    float3 x=normalize(dfdx(p)),y=normalize(dfdy(p));
    float3 r=cross(y,n),s=cross(n,x);
    float det=dot(x,r);
    return normalize(max(abs(det),.0001)*n-sign(det)*(r*slope.x+s*slope.y));
}

void vinyl(Vertex v,float3 vViewPosition,texture2d<float> bumpMap,thread Surface &surface){
    float2 padUV=v.uv;
    float3 padSeam=v.a.xyz,padFinish=float3(v.a.w,2.*v.b.x,v.b.y);
    bool endPiece=padSeam.y>2.5;
    float2 side=endPiece?v.local.zx:v.local.xz;
    float inward=(endPiece?2.6:1.525)-abs(side.y)+min(0.,v.local.y-(endPiece?.051:.075));
    float3 padFold=float3(side.x*sign(side.y),inward,v.local.y);
    float4 diffuseColor=float4(surface.color,1.);
    float roughnessFactor=.398,faceDirection=1.;
    float3 normal=surface.normal;
    @PAD
    surface.color=diffuseColor.rgb;
    surface.normal=normal;
    surface.roughness=roughnessFactor;
}
void deck(Vertex v,float3 vViewPosition,texture2d<float> bumpMap,texture2d<float> deckLabel,thread Surface &surface){
    float2 vBumpMapUv=v.uv;
    float4 deckSurface=v.a,edgeCut=v.b;
    float3 deckPoint=v.local;
    float4 diffuseColor=float4(surface.color,1.);
    float roughnessFactor=.49,faceDirection=1.;
    float3 normal=surface.normal;
    @DECK
    surface.color=diffuseColor.rgb*light;
    surface.normal=normal;
    surface.roughness=roughnessFactor;
}
float4 groom(Vertex v,float3 vViewPosition,texture2d<float> map,texture2d<float> alphaMap,
             bool gl_FrontFacing,bool swept,thread Surface &surface){
    float2 vMapUv=v.uv;
    float4 vLock=v.a;
    float2 vEdge=v.b.xy;
    float4 diffuseColor=v.color;
    float3 normal=surface.normal;
    float roughnessFactor=.80;
    @HAIR
    surface.color=diffuseColor.rgb;surface.opacity=diffuseColor.a;
    surface.normal=normal;surface.roughness=roughnessFactor;
    return float4(strandAxis,lockVisibility);
}

// Evaluate direct light from a bank of luminaires. The joint-space
// visibility bake acts on the skin and cloth, never the room or equipment.
float3 illuminate(Surface s,float3 L,float3 radiance,float extent,float3 V,float3 smoothN,float3 F0,float4 locks){
    float3 n=s.normal;
    float nl=dot(n,L);
    float3 width=extent+s.skin*float3(.22,.09,.05);
    float3 cosine=nl+(dot(smoothN,L)-nl)*s.skin*float3(.68,.40,.27);
    float3 edge=max(width-abs(cosine),float3(0.));
    float3 diffuse=(max(cosine,float3(0.))+.25*edge*edge/width)/(1.+width*width/3.);
    float3 h=L+V;
    float h2=dot(h,h),w2=extent*extent;
    float3 H=h*rsqrt(max(h2,w2));
    float nh=saturate(dot(n,H)),vh=saturate(.5*sqrt(h2+.5*w2)),nl0=saturate(nl);
    float a2=min(1.,powr(s.roughness,4.)+w2/(h2+w2));
    float3 reflection=F0+(1.-F0)*powr(1.-vh,5.);
    float nv=sqrt(mix(powr(saturate(dot(n,V)),2.),1.,.5*w2));
    float d=nh*nh*(a2-1.)+1.;
    float ggx=RECIPROCAL_PI*a2*.5/max(.00001,d*d*(
        nl0*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl0*nl0*(1.-a2)+a2)));
    float u=dot(s.axis,H),w=dot(cross(n,s.axis),H);
    ggx*=1.+s.warp*(w*w-u*u)/max(.001,a2+w*w+u*u);
    float3 spec=reflection*(nl0*ggx);
    if(mode==6||mode==4){
        float tilt=dot(locks.xyz,H)+.13;
        spec=locks.w*(.026*exp(-23.*tilt*tilt)+.014*exp(-5.*tilt*tilt))*max(0.,nl+.24);
    }
    return radiance*(diffuse*s.color*RECIPROCAL_PI*(1.-F0)*(1.-s.metalness)+spec);
}

float3 finishSurface(Vertex v,Surface s,float3 V,Banks bank,Environment env,float4 locks){
    float3 n=s.normal;
    float4 lamps=1;
    float competition=step(.5,env.roomOrigin.x);
    float3 hemisphere=mix(bank.ground,bank.sky,n.y*.5+.5)*RECIPROCAL_PI;
    float3 indirect=hemisphere;
    float ao=1.,gain=1.;
    if(mode==3||mode==4||mode==6){
        float3 bounce=env.roomBounce(n,v.position.xy,lamps);
        indirect=mix(hemisphere,bounce,.64+s.skin*(.06+.08*competition));
        if(mode==3){
            ao=clamp(v.b.w,.14,1.);
            gain=1./mix(1.,ao,(.52-.12*s.skin)*(1.-smoothstep(.09,.64,v.c.w)));
            float cool=smoothstep(.025,.29,bounce.b-bounce.r);
            indirect*=1.+s.skin*(float3(.045,.025,.015)+(1.-ao)*float3(.21,.08,.03)+cool*float3(.27,.075,-.09));
        }
    }
    float3 F0=mix(float3(.04),s.color,s.metalness);
    if(mode==3)F0=F0*mix(.58,.70,s.skin)+.036*s.crystals;
    float3 key=bank.key*lamps.xzx,rim=bank.rim*lamps.ywy;
    float3 direct=illuminate(s,normalize(key),bank.sun*length(key),mix(.55,.30,competition),V,v.normal,F0,locks)
                 +illuminate(s,normalize(rim),bank.fill*length(rim),mix(.34,.30,competition),V,v.normal,F0,locks);
    float3 outColor=direct*gain+indirect*s.color*(1.-s.metalness)*(1.-F0);
    if(mode!=2&&mode!=11){
        float3 r=reflect(-V,n);
        float3 reflection=env.hallLight(r,1.);
        if(mode==0||mode==5||mode==10)reflection=mix(env.hallLight(r,0.),reflection,smoothstep(.28,.58,s.roughness));
        float3 fresnel=F0+(1.-F0)*powr(1.-saturate(dot(V,n)),5.)*(1.-s.roughness);
        outColor+=reflection*fresnel*ao;
    }
    return outColor;
}

fragment float4 shade(Vertex v [[stage_in]],bool front [[front_facing]],
    constant Frame &frame [[buffer(1)]],constant float4 &pad [[buffer(2)]],constant Plate &plate [[buffer(3)]],
    texture2d<float> map [[texture(0)]],texture2d<float> textile [[texture(1)]],
    texture2d<float> detail [[texture(2)]],texture2d<float> leg [[texture(3)]],
    texture2d<float> atlas [[texture(4)]],texture2d<float> enclosure [[texture(5)]],
    texture2d<float> second [[texture(6)]]){
    float4 color=v.color;
    if(mode==1||mode==9){
        float4 tex=plate.flags.y>0?map.sample(roomMap,flip(v.uv)):float4(1.);
        if(mode==9&&tex.a<.44)discard_fragment();
        color.rgb*=tex.rgb;
        if(plate.flags.x>0){
            float3 lit=tex.rgb*plate.flags.x;
            float3 lum=float3(.2126,.7152,.0722);
            float blue=smoothstep(.003,.031,lit.b-2.1*lit.r-.75*lit.g);
            float energy=dot(lit,lum);
            float3 bank=mix(lit,energy*plate.color.xyz,plate.color.w);
            color.rgb=bank+.75*blue*(energy*v.color.rgb-dot(v.color.rgb,lum)*bank);
        }
    }else if(mode==7){
        Court court;
        court.map=map;court.enclosure=enclosure;court.feltMap=second;
        court.floorTone=plate.color.xyz;court.courtReach=plate.color.w;
        court.cameraPosition=frame.eye.xyz;court.courtWorld=v.position;
        color.rgb=court.get(v.uv,frame.fit.y>0);
    }else if(mode!=8){
        float3 view=frame.eye.xyz-v.position;
        Surface surface={v.color.rgb,normalize(v.normal),float3(0),.65,0.,v.color.a,0.,0.,0.};
        float4 locks=0;
        if(mode==3){
            surface.opacity=1.;
            if(femaleBody){
                Female cloth;
                cloth.panelMap=map;cloth.complexion=detail;cloth.textile=textile;cloth.legDetail=leg;
                cloth.apply(v,frame,surface);
            }else{
                Male cloth;
                cloth.panelMap=map;cloth.complexion=detail;cloth.textile=textile;cloth.legDetail=leg;
                cloth.apply(v,frame,surface);
            }
        }else if(mode==4||mode==6){
            locks=groom(v,view,map,second,front,frame.eye.w>0,surface);
        }else if(mode==2||mode==11){
            Nylon nylon;
            nylon.map=map;nylon.vMapUv=v.uv;nylon.vViewPosition=view;nylon.normalMatrix=float3x3(1.);
            float4 web=float4(1.);
            surface.roughness=.86;
            if(!front)surface.normal=-surface.normal;
            nylon.webSurface(web,surface.normal,surface.roughness,front?1.:-1.);
            surface.color=web.rgb;surface.opacity=web.a;
        }else if(mode==5){
            if(pad.w>0&&v.a.y>0)surface.color=pad.xyz;
            vinyl(v,view,map,surface);
        }else if(mode==10){
            if(plate.flags.z>0)deck(v,view,map,second,surface);
            else{
                surface.roughness=v.a.y;surface.metalness=v.a.z;
                surface.color*=v.a.x;
            }
        }else if(mode==0){
            surface.roughness=v.a.x;surface.metalness=v.a.y;
            surface.color*=v.a.z;
            if(!front)surface.normal=-surface.normal;
        }
        Environment env={atlas,float2(frame.fit.y,1.15),64.};
        float3 result=finishSurface(v,surface,normalize(view),lights(frame.fit.y),env,locks);
        if(mode==2){
            Shadow s;
            s.bedCast=v.a;s.bedReceiver=v.b;s.bedFacing=v.c;
            s.bedPoints=frame.contacts;
            result=s.incident(result);
        }
        color=float4(result,surface.opacity);
    }
    // Opaque scenery carries reciprocal depth. A fully covered cast
    // sample has zero alpha. The other surfaces retain their coverage.
    if(mode==3||mode==6)color.a=0.;
    else if(mode!=2&&mode!=4&&mode!=8&&mode!=11)color.a=min(1.12,.90+v.clip.w);
    return color;
}

// The sensor follows the web shader's bottom-left pixel convention.
// Only texture access crosses into Metal's top-left framebuffer space.
struct Exposure {
    float2 pitch,focus;
    float4 cameraStep;
    float4x4 priorEye,olderEye;
    float4 athleteBounds,landmarks[20];
};
struct Ray {
    float4 clip [[position]];
    float2 at;
    float3 priorRay,olderRay;
};
vertex Ray throughLens(uint id [[vertex_id]],constant Exposure &sensor [[buffer(0)]]){
    Ray v;
    v.at=float2((id<<1)&2,id&2);
    v.clip=float4(v.at*2.-1.,0.,1.);
    float4 ray=float4(v.clip.xy*sensor.cameraStep.zw,-1.,0.);
    v.priorRay=(sensor.priorEye*ray).xyw;
    v.olderRay=(sensor.olderEye*ray).xyw;
    return v;
}

constexpr sampler lensMap(filter::linear,address::clamp_to_edge);
@OPTICS
struct Camera {
    texture2d<float> frame;
    constant Exposure *sensor;
    float2 pitch,focus,at;
    float3 priorRay,olderRay;
    float4 gl_FragCoord,gl_FragColor;
    @SENSOR
};
fragment float4 photograph(Ray v [[stage_in]],texture2d<float> frame [[texture(0)]],
                           constant Exposure &sensor [[buffer(0)]]){
    Camera c;
    c.frame=frame;
    c.sensor=&sensor;
    c.pitch=sensor.pitch;
    c.focus=sensor.focus;
    c.at=v.at;
    c.priorRay=v.priorRay;
    c.olderRay=v.olderRay;
    c.gl_FragCoord=float4(v.clip.x,float(frame.get_height())-v.clip.y,0.,1.);
    c.capture(frame.read(uint2(v.clip.xy)));
    return c.gl_FragColor;
}
