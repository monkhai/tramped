#include <metal_stdlib>
using namespace metal;
// Compile out unrelated materials, texture reads and vertex attributes.
// Each draw has exactly one surface type, including the transparent bed.
constant int mode [[function_constant(0)]];
constant bool hasPoint = mode!=1 && mode!=9;
constant bool hasNormal = mode==0 || (mode>=2 && mode<=6);
constant bool hasUV = mode==1 || mode==2 || (mode>=4 && mode<=7) || mode==9;
constant bool hasBind = mode>=2 && mode<=5;
constant bool hasDetail = mode==3 || mode==4 || mode==6;
struct Extra { uint4 light; float4 bind; float4 detail; };
struct Light {
    float4 weights[3], shape, study[3], eye, limbs[30];
};
struct Varying {
    float4 clip [[position]];
    float3 rgb;
    float3 point [[function_constant(hasPoint)]];
    float3 normal [[function_constant(hasNormal)]];
    float2 uv [[function_constant(hasUV)]];
    float4 bind [[function_constant(hasBind)]];
    float4 detail [[function_constant(hasDetail)]];
};
float3 safeUnit(float3 n){ return n * rsqrt(max(dot(n,n),1.e-20f)); }

inline float bedLight(float3 position,constant float4* limbs) {
    float soft=// @CONTACT
    return (1.-soft)*(1.-nearContact);
}

vertex Varying project(uint i [[vertex_id]],uint j [[instance_id]],
    device const packed_float3* pos [[buffer(0)]],device const packed_float3* norms [[buffer(1)]],
    device const packed_float3* rgb [[buffer(2)]],device const float2* uv [[buffer(3)]],
    device const float4x4* instances [[buffer(4)]],constant float4x4& model [[buffer(5)]],
    constant float4x4& vp [[buffer(6)]],device const Extra* data [[buffer(7)]],
    constant Light& light [[buffer(9)]]) {
    float4x4 m=model;
    if(mode==0)m=model*instances[j];
    float4 world=m*float4(float3(pos[i]),1);
    float4 clip=vp*world;
    clip.z=(clip.w+clip.z)*.5;
    Varying o;
    o.clip=clip;
    o.rgb=float3(rgb[i]);
    if(hasPoint)o.point=world.xyz;
    if(hasNormal)o.normal=safeUnit((m*float4(float3(norms[i]),0)).xyz);
    if(hasUV)o.uv=uv[i];
    if(mode==2){
        o.bind=float4(float3(pos[i]),bedLight(float3(pos[i]),light.limbs));
    }else if(mode>=3&&mode<=6){
        Extra a=data[i];
        if(hasBind)o.bind=a.bind;
        if(hasDetail)o.detail=a.detail;
        if(mode!=5){
            float ao=0;
            for(int k=0;k<3;k++)ao+=dot(float4(as_type<uchar4>(a.light[k])),light.weights[k]);
            o.rgb*=ao*(1.59375/255.);
        }
    }
    return o;
}

float stroke(float p,float w){
    float a=max(.00004,.55*fwidth(p)),r=max(w,a);
    return w/r*(1.-smoothstep(r-a,r+a,abs(p)));
}
float dash(float d){
    return mix(.65,smoothstep(-.77,-.13,sin(720.*d)),1.-smoothstep(.0024,.006,fwidth(d)));
}
float seam(float p,float w){return stroke(p,w);}
float rib(float phase){return cos(phase)*(1.-smoothstep(1.4,3.7,fwidth(phase)));}
float threadWave(float phase){return cos(phase)*(1.-smoothstep(1.1,3.1,fwidth(phase)));}
float edge(float x,float w){return 1.-smoothstep(-w,w,x);}
float roundedMin(float a,float b,float k){
    float t=max(k-abs(a-b),0.);
    return min(a,b)-t*t*.25/k;
}
float noiseAt(float2 p){
    float3 q=fract(p.xyx*float3(.1031,.103,.0973));
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
}
constexpr sampler repeated(address::repeat,filter::linear,mip_filter::linear,max_anisotropy(4));
constexpr sampler atlas(address::clamp_to_edge,filter::linear,mip_filter::linear);
float studyAt(texture2d<float> weave,float2 px,constant Light& light){
    float2 st=px/float2(3072.,2304.);
    float detail=0.;
    for(int i=0;i<3;i++){
        float3 map=light.study[i].xyz;
        detail+=(weave.sample(atlas,st+map.xy).r-.50196)*map.z;
    }
    return detail*.69863;
}
float grainAt(texture2d<float> fiber,float2 p){
    return (fiber.sample(atlas,p/float2(1792.,1920.)).r-.50196)*.54839;
}

// The standing atlas contains front, profile and rear views. The
// deformed normal lights the surface, the original normal selects it.
float fittedStudy(texture2d<float> fiber,float3 p,float lateral,float front){
    float scale=1024./1.30,row=(.99-p.y)*scale;
    float col=mix(1280.+p.z*scale,256.-p.z*scale,front);
    float2 size=float2(1536.,2048.);
    float face=fiber.sample(atlas,float2(col,row)/size).r;
    float profile=fiber.sample(atlas,float2(768.+p.x*scale,row)/size).r;
    return (mix(face,profile,lateral)-.50196)*.54839;
}

// @WAIST
// @EMBOSS
float3 warmSkin(float3 c){
    float3 light=float3(.374,.174,mix(-.018,.108,smoothstep(.061,.165,c.b)));
    float shadows=1.-smoothstep(.10,.73,c.g);
    return c+c*max(float3(0.),1.-c)*(light+float3(.251,.247,.238)*shadows);
}
float3 studio(float3 c,float3 n,float3 V,float roughness,float occ,float skin){
    const float3 window=normalize(float3(-.583,.752,.58));
    const float3 bounce=normalize(float3(.89,.38,.23));
    const float3 back=normalize(float3(-.82,.52,-.49));
    const float3 key=normalize(float3(3.3,4.4,2.8));
    const float3 rim=normalize(float3(-3.,4.,-3.));
    float lamp=pow(max(0.,.21+.79*dot(n,window)),1.65);
    float bouncePower=pow(max(0.,.19+.81*dot(n,bounce)),1.4);
    float edgeLight=max(0.,dot(n,back));
    float3 sky=mix(float3(1.,.827,.715),float3(1.,.96,.92),.5+.5*n.y)*.668;
    float3 sun=float3(.589,.538,.49)*saturate(dot(n,key))+float3(.35,.31,.279)*saturate(dot(n,rim));
    float3 fill=(.128+.514*lamp)*float3(1.,1.,1.018)+.224*bouncePower*float3(.94,.977,1.)
        +.30*edgeLight*edgeLight*float3(1.,.93,.796);
    float3 R=reflect(-V,n);
    float shine=(1.-roughness)*(1.-roughness);
    float spec=.346*pow(saturate(dot(R,window)),3.4+22.*shine)
        +.72*pow(saturate(dot(R,back)),5.+17.*shine)
        +.24*pow(saturate(dot(R,bounce)),5.+16.*shine);
    float3 hi=float3(1.,.966,.935)*spec*shine*occ;
    float3 result=c*(sun*.66+sky*.46+fill*(.72+.28*occ))+hi;
    if(skin>0.){
        float a=dot(n,normalize(float3(-.66,.31,.73))),b=dot(n,normalize(float3(.74,.18,.61)));
        float3 ambient=.27*pow(saturate(.45+.55*a),2.)*float3(1.,.935,.855)
            +.124*pow(saturate(.28+.72*b),3.)*float3(1.,.964,.902);
        float3 d=n-normalize(float3(-.732,.247,.68)),e=n-normalize(float3(.576,.333,.758));
        float card=.144*exp(-dot(d*d,float3(54,6,30)))+.142*exp(-dot(e*e,float3(59,7,33)));
        float3 tone=c*(sun*.295+sky*.277+(fill*.825+ambient*.87)*(.72+.28*occ))
            +hi*.76+float3(1.,.931,.887)*card*occ;
        result=mix(result,warmSkin(tone),skin);
    }
    return result;
}

fragment float4 shade(Varying in [[stage_in]],texture2d<float> tex [[texture(0)]],
    texture2d<float> fabricDetails [[texture(1)]],texture2d<float> fiber [[texture(2)]],
    constant Light& light [[buffer(1)]], constant float4& padTint [[buffer(2)]]) {
    const float3 cameraPosition=light.eye.xyz,roomPoint=hasPoint?in.point:float3(0);
    const bool female=light.eye.w>.5;
    const float3 vViewPosition=cameraPosition-roomPoint,geometryViewDir=safeUnit(vViewPosition);
    float3 normal=hasNormal?safeUnit(in.normal):float3(0);
    float4 diffuseColor=float4(in.rgb,1);
    // @REPEAT
    if(mode==1 || mode==2 || mode==6 || mode==7)
        diffuseColor*=tex.sample(repeated,in.uv*(mode==2?bedRepeat:float2(1)));
    float3 outgoingLight=diffuseColor.rgb;
    if(mode==1)return float4(outgoingLight,1);
    if(mode==9){
        constexpr sampler canvas(filter::linear,mip_filter::linear,address::clamp_to_edge);
        float4 art=tex.sample(canvas,in.uv);
        if(art.a<.4)discard_fragment();
        return float4(outgoingLight*art.rgb,1);
    }
    if(mode==7){
        // @FLOOR
        return float4(outgoingLight,1);
    }
    if(mode==8){
        // @WOOD
        return float4(outgoingLight,1);
    }
    if(mode==2){
        float2 bedRest=in.bind.xz;
        // @BED
        float occlusion=in.bind.w;
        float3 reflection=mix(float3(.76,.84,.99),float3(1.),occlusion)*occlusion;
        float3 bed=diffuseColor.rgb*reflection*float3(1.36,1.38,1.41);
        float opacity=diffuseColor.a;
        float grazing=1.-abs(dot(normal,geometryViewDir));
        opacity+=opacity*(1.-opacity)*.64*grazing;
        return float4(bed,opacity);
    }
    if(mode==5){
        float3 casing=in.bind.xyz;
        if(padTint.a>0. && casing.y>0.)diffuseColor.rgb=padTint.rgb;
        float2 cutUV=in.uv;
        // @CUSHION
        outgoingLight=studio(diffuseColor.rgb,normal,geometryViewDir,.58,.7,0.);
        // @GLOSS
        return float4(outgoingLight,1);
    }
    // Both parts of the suit use a one-pixel placeholder for the home kit.
    bool hasPrint=tex.get_width()>1;
    if(mode==3){
        float3 rest=in.bind.xyz;
        float limb=in.bind.w,overheadReach=light.shape.x,hemDistance=in.detail.x;
        float4 raised=float4(0.,in.detail.zw,in.detail.y);
        float patternIndex=hasPrint?2.:0.;
        // @DYES
        // @KIT
        float triceps=clamp(1.-abs(h-.37)/.107,0.,1.);
        float armTurn=.5+atan2(x+.006+.010*triceps,az-.186+.015*triceps)/6.2831853;
        float2 armUV=float2(z>0.?444.:608.,4.)+float2(armTurn,saturate((.575-h)/.636))*float2(156.,408.);
        float2 coreUV=float2(444.,420.)+float2(.5+atan2(z,x)/6.2831853,saturate((.702-h)/.65))*float2(320.,344.);
        float mask=smoothstep(.32,.62,limb)*smoothstep(-.062,.012,h)*(1.-smoothstep(.521,.575,h));
        float detail=studyAt(fabricDetails,armUV+.5,light)*mask
             +studyAt(fabricDetails,coreUV+.5,light)*(1.-smoothstep(.12,.31,limb))*.42;
        if(female){
            float3 fit=in.detail.xyz;
            float lateral=smoothstep(.27,.93,in.detail.w*sign(fit.z))*smoothstep(.28,.77,limb);
            float photo=fittedStudy(fiber,fit,lateral,step(0.,x));
            normal=emboss(roomPoint,normal,.00132*photo+.001*stones+kitRelief);
            diffuseColor.rgb*=exp(clamp(1.26*photo,-.22,.215));
        }else{
            float grainBody=grainAt(fiber,float2(868.+x*766.496,766.496*(.914-h)));
            diffuseColor.rgb*=exp(clamp(detail,-.17,.15)*mix(1.34,1.035,fabric)+grainBody*.42);
        }
        outgoingLight=studio(diffuseColor.rgb,normal,geometryViewDir,mix(.53,female?.59:.78,fabric),saturate(in.rgb.r),1.-fabric);
        float lit=smoothstep(.013,.043,dot(outgoingLight,float3(.25,.65,.10)));
        float3 reflected=outgoingLight*float3(1.11,.96,.858)+lit*(.009+outgoingLight*float3(.127,.183,.286));
        outgoingLight=mix(outgoingLight,reflected,fabric*(1.-max(ink,binding)));
        if(female){
            // @BODICE
        }
        return float4(outgoingLight,1);
    }
    if(mode==4){
        float2 clothUV=in.uv,jointFold=light.shape.yz;
        float3 fit=in.detail.xyz;
        float legSign=in.bind.w;
        if(female){
            float legSkin,legRelief;
            float3 hipDye;
            // @LEOTARD
            normal=emboss(roomPoint,normal,legRelief);
            outgoingLight=studio(diffuseColor.rgb,normal,geometryViewDir,
                mix(.68,.55,legSkin),saturate(in.rgb.r),legSkin);
            // @HIP
            return float4(outgoingLight,1);
        }
        // @WEAVE
        float relief=studyAt(fabricDetails,in.bind.xy,light);
        float fil=grainAt(fiber,float2(1010.+fit.x*903.8,1080.-908.*fit.y));
        diffuseColor.rgb*=exp(clamp(relief+.45*fil,-.35,.27));
        outgoingLight=studio(diffuseColor.rgb,normal,geometryViewDir,.61,saturate(in.rgb.r/.54),0.);
        float rim=1.-saturate(dot(normal,geometryViewDir));
        outgoingLight*=.901-.156*rim;
        outgoingLight+=diffuseColor.rgb*.16*rim*rim;
        return float4(outgoingLight*float3(1.06,1.019,.993)*1.126,1);
    }
    if(mode==6){
        if(in.detail.w<0.){
            float2 strands=in.uv;
            float3 p=in.detail.xyz;
            if(strands.y>1.)p=(p-float3(-.088,.286,0.))*1.19+float3(-.086,.305,0.);
            float3 axis=safeUnit(p-(strands.y>1.?float3(-.086,.305,0.):float3(.014,.177,0.)));
            float detail=fittedStudy(fiber,p+float3(0.,.59,0.),smoothstep(.27,.93,abs(axis.z)),step(0.,axis.x));
            outgoingLight=studio(diffuseColor.rgb,normal,geometryViewDir,.57,saturate(in.rgb.r/.214),0.);
            // @HAIR
            return float4(outgoingLight,1);
        }
        float skin=in.detail.w;
        float3 c=studio(diffuseColor.rgb,normal,geometryViewDir,.61,saturate(in.rgb.r/.69),skin);
        if(in.detail.z>0.)c+=c*max(float3(0.),1.-c)*float3(.49,.45,.53);
        return float4(c,1);
    }
    float k=max(0.,dot(normal,normalize(float3(3.5,8,2.4))));
    float r=max(0.,dot(normal,normalize(float3(-3,4,-3))));
    float glint=pow(saturate(dot(reflect(-geometryViewDir,normal),normalize(float3(-.53,.67,.55)))),18.);
    diffuseColor.rgb*=float3(.67,.61,.56)+.08*normal.y+float3(.52,.49,.45)*k+.28*r;
    return float4(diffuseColor.rgb+.19*glint,1);
}
