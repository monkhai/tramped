// The rig supplies linear reflectance, pore/weave normals and a pose bake.
// Three supplies the actual light direction and colour after its shadow
// lookup. Both L and N are in the same basis, so rotating the camera cannot
// rotate the key across the gymnast. Only the reflected ray depends on V.
const direct=`
  #ifdef TRAMPED_HALL
  #define TRAMPED_SKIN_LIGHT
  varying float vPoseVisibility,vGripShadow;

  // Half the relative change of surface area under a normal offset gives
  // mean curvature in inverse metres. Use the smooth mesh here. Bump-map
  // derivatives would turn individual pores into tiny scattering centres.
  float skinCurvature(vec3 p,vec3 n){
    vec3 x=dFdx(p),y=dFdy(p);
    vec3 area=cross(x,y);
    vec3 change=cross(dFdx(n),y)+cross(x,dFdy(n));
    return saturate(.009*dot(area,change)/max(dot(area,area),1.e-18));
  }

  void athleteDirect(IncidentLight source,vec3 n,vec3 v,PhysicalMaterial surface,
                     vec3 smoothNormal,float skin,vec3 spread,vec4 lamps,float apertureRadius,
                     inout ReflectedLight light){
    vec3 l=source.direction;
    // The large side/front source (+Z) covers a wider solid angle
    // than the high windows behind the apparatus. Both event lights
    // represent banks of overhead luminaires.
    float side=dot(l,viewMatrix[2].xyz);
    // Scale the horizontal and vertical irradiance separately in world
    // space. Normalize for the glossy lobe and keep the change in flux.
    vec2 gain=side>0.?lamps.xz:lamps.yw;
    vec3 up=viewMatrix[1].xyz;
    l=l*gain.x+up*((gain.y-gain.x)*dot(l,up));
    float flux=length(l);
    source.color*=flux;
    l/=flux;
    float nl=dot(n,l);
    float front=smoothstep(-.2,.7,side);
    float extent=apertureRadius>0.?apertureRadius:mix(.34+.21*front,.30,competition);

    // Integrate max(N.L,0) over a finite interval of incident cosines.
    // Its integral on [-1,1] is .5 + width^2/6. Normalize each channel
    // so a broader red terminator redistributes light without adding any.
    vec3 width=extent+spread;
    // Scattered light samples more than the local height gradient,
    // especially at longer wavelengths. Keep the full slope for GGX.
    vec3 cosine=nl+(dot(smoothNormal,l)-nl)*skin*vec3(.68,.40,.27);
    vec3 edge=max(width-abs(cosine),vec3(0.));
    vec3 diffuse=(max(cosine,vec3(0.))+.25*edge*edge/width)/(1.+width*width/3.);
    light.directDiffuse+=source.color*diffuse*BRDF_Lambert(surface.diffuseColor)
      *(1.-surface.specularColor);

    // Convolve the rough dielectric lobe with the source in half-vector
    // space. The same window subtends a wider angle there as L approaches
    // -V. This also keeps an exactly backlit silhouette finite.
    vec3 h=l+v;
    float h2=dot(h,h),size2=extent*extent;
    vec3 halfDir=h*inversesqrt(max(h2,size2));
    float nh=saturate(dot(n,halfDir));
    float vh=saturate(.5*sqrt(h2+.5*size2));
    float alpha=sqrt(min(1.,pow4(surface.roughness)+size2/(h2+size2)));
    // Smooth the grazing masking term over the projected source. The
    // unfiltered point-light limit otherwise peaks on the last edge pixel.
    float nv=saturate(dot(n,v)),incident=saturate(nl);
    float projectedView=sqrt(mix(nv*nv,1.,.5*size2));
    float ggx=D_GGX(alpha,nh)*V_GGX_SmithCorrelated(alpha,incident,projectedView);
    // Satin is wider across the yarns. Conserve its average strength.
    vec3 transverse=cross(n,threadAxis);
    float u=dot(threadAxis,halfDir),w=dot(transverse,halfDir);
    ggx*=1.+warpHighlight*(w*w-u*u)/max(.001,alpha*alpha+w*w+u*u);
    vec3 fresnel=F_Schlick(surface.specularColor,surface.specularF90,vh);
    light.directSpecular+=source.color*fresnel*(incident*ggx);
  }

  #undef RE_Direct
  #define RE_Direct(L,P,N,V,C,M,R) athleteDirect(L,N,V,M,nonPerturbedNormal,filmSkin,filmSpread,filmBanks,0.,R)
  #endif
`

const prepare=`
  #ifdef TRAMPED_HALL
    vec4 filmBanks;
    vec2 place=cameraPosition.xy-(vViewPosition*mat3(viewMatrix)).xy;
    vec3 filmRoom=roomBounce(inverseTransformDirection(normal,viewMatrix),place,filmBanks);
    float filmSkin=saturate(castSkin);
    float convex=skinCurvature(-vViewPosition,nonPerturbedNormal);
    vec3 filmSpread=filmSkin*(vec3(.177,.068,.035)+vec3(.185,.070,.035)*convex);
    // The new Cycles bake contains visibility only. Pigment and skin
    // reflectance are calibrated independently from the clothing.
    material.specularColor*=mix(.58,.70,filmSkin);
    #ifdef FEMALE_CAST
      // Mipmapped stone coverage increases the dielectric reflection
      // locally, without flashing single pixels at gameplay distance.
      material.specularColor+=vec3(.036)*crystalArea;
    #endif
    // Filter squared GGX width by the variance of normals within a pixel.
    // The maximum step alone wipes out highlights on curved skin.
    vec3 filmDx=dFdx(nonPerturbedNormal),filmDy=dFdy(nonPerturbedNormal);
    float filmVariance=(dot(filmDx,filmDx)+dot(filmDy,filmDy))/12.;
    float filmWidth=max(.35,roughnessFactor*.96);
    float filmLobe=pow4(filmWidth)+filmVariance;
    material.roughness=mix(material.roughness,sqrt(sqrt(min(1.,filmLobe))),filmSkin);
    material.specularF90=max(.12,1.-material.roughness);
  #endif
  #include <lights_fragment_begin>
`

const indirect=`
  #include <lights_fragment_end>
  #ifdef TRAMPED_HALL
  {
    vec3 room=filmRoom;
    // The local field and the hemisphere estimate the same indirect light.
    vec3 bounce=mix(reflectedLight.indirectDiffuse,material.diffuseColor*room,.64+filmSkin*(.06+.08*competition));
    // Vertex colour already contains the fitted contact and ambient
    // visibility. Recover a fraction for the live shadowed direct term.
    // Retain contact under the fingers, chin and folded legs.
    float ao=clamp(vPoseVisibility,.14,1.);
    // The difference between open and closed bakes isolates the part of
    // the shin actually covered by fingers. Keep that shadow at contact.
    float grip=smoothstep(.09,.64,vGripShadow);
    reflectedLight.directDiffuse/=mix(1.,ao,(.52-.12*filmSkin)*(1.-grip));
    // A short secondary path through skin returns more red in the
    // hollows of the neck and joints. Feed it only from local irradiance
    // so the return follows the room and vanishes with the light.
    // The low-order room field blends light from blue carpet with the
    // adjacent white bed. Bound the colour shift of the diffuse return
    // using the local hemisphere. Keep the blue reflection intact.
    float coolFill=smoothstep(.025,.29,room.b-room.r);
    vec3 returned=vec3(.045,.025,.015)+(1.-ao)*vec3(.21,.08,.03);
    returned+=coolFill*vec3(.27,.075,-.09);
    bounce*=1.+filmSkin*returned;

    // The coarse reflection lobe integrates the broad sources across
    // moving cloth and skin. Fade rays that point into the smooth mesh.
    vec3 r=reflect(-geometryViewDir,normal);
    float horizon=saturate(1.+dot(r,nonPerturbedNormal));
    vec3 broad=hallLight(inverseTransformDirection(r,viewMatrix),1.);
    vec3 field=mix(broad,room,smoothstep(.43,.92,material.roughness));
    // Lobe one is already prefiltered. Keep sharp features such as the
    // crests of the folds in the direct term.
    float probeRoughness=max(.46,material.roughness);
    vec3 fresnel=EnvironmentBRDF(normal,geometryViewDir,material.specularColor,
      min(.54,material.specularF90),probeRoughness);
    reflectedLight.indirectDiffuse=bounce*(1.-fresnel);
    reflectedLight.indirectSpecular=field*fresnel*(ao*horizon*horizon);
    reflectedLight.directSpecular*=ao;
  }
  #endif
`

export function athleteLight(shader){
  shader.fragmentShader=shader.fragmentShader
    .replace('#include <lights_physical_pars_fragment>','#include <lights_physical_pars_fragment>\n'+direct)
    .replace('#include <lights_fragment_begin>',prepare)
    .replace('#include <lights_fragment_end>',indirect)
}
