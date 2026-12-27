import {Texture,SRGBColorSpace,MirroredRepeatWrapping} from 'three'

// The court and the window wall share one coordinate system, including
// each repeated runway bay. Project the panes along a low afternoon sun
// and grow the penumbra with distance from the masonry.
function shade(material,source){
  const original=material.onBeforeCompile,key=material.customProgramCacheKey()
  material.customProgramCacheKey=()=>key+'-daylight'
  material.onBeforeCompile=function(shader,renderer){
    original.call(this,shader,renderer)
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',
      source+'\n#include <opaque_fragment>')
  }
}

export function daylight(trees,gym,room,box,trim,lane){
  const {windowCentres:[a,b],ground,back,windowHeight,sill,roomWidth,door}=room
  const floor=gym.getObjectByName('Maple court').material
  const wall=gym.getObjectByName('Wall').material
  const glass=gym.getObjectByName('Clerestory glazing').material
  shade(floor,`
    {
      float depth=roomPoint.z-(${back});
      float wallX=roomPoint.x+depth*.398;
      float footprint=fwidth(wallX);
      ${lane?'wallX=mod(wallX+15.,30.)-15.;':''}
      float col=min(abs(abs(wallX)-${a}),abs(abs(wallX)-${b}));
      float row=depth*.565-${(sill-ground).toFixed(3)};
      float fuzz=.018+.007*depth+max(fwidth(row),footprint);
      vec2 frame=vec2(col/1.36,row/${windowHeight});
      float opening=(1.-smoothstep(1.36-fuzz,1.36+fuzz,col))
        *smoothstep(-fuzz,fuzz,row)*(1.-smoothstep(${windowHeight}-fuzz,${windowHeight}+fuzz,row));
      vec2 bars=abs(fract(frame*vec2(2.,8.)+.5)-.5)*vec2(.68,.635);
      float panes=1.-min(1.,.046/fuzz)*(1.-smoothstep(.0,.023+fuzz,min(bars.x,bars.y)));
      vec3 wood=diffuseColor.rgb;
      vec3 reflected=max(vec3(0.),outgoingLight-wood)*diffuseColor.a;
      // A reflected ray may hit the ceiling before it reaches the
      // clerestories. Broaden the paired light bars with distance.
      float travel=9.39/max(.05,-sight.y);
      vec2 hit=roomPoint.xz+sight.xz*travel;
      float defocus=.14+travel*.044;
      float fixture=abs(mod(hit.y-(${back})-2.1+1.75,3.5)-1.75);
      float reach=max(0.,abs(abs(hit.x)-4.2)-1.14);
      vec2 miss=vec2(reach,fixture)/defocus;
      float inside=smoothstep(-.4,.55,hit.y-(${back}));
      reflected+=vec3(.13,.15,.18)*exp(-dot(miss,miss))*inside*diffuseColor.a;
      float diffuse=.40+.23*smoothstep(1.,16.,depth)+.16*sky;
      float sun=opening*(.16+.84*panes);
      outgoingLight=wood*diffuse*vec3(.78,1.01,1.29)+wood*sun*vec3(.97,1.03,1.14);
      outgoingLight+=reflected*vec3(.74,.82,.96)+vec3(.08,.072,.05)*sun;
      outgoingLight=outgoingLight/(1.+.17*outgoingLight);
    }
  `)
  shade(wall,`
    {
      vec2 point=(vMapUv-vec2(.5,0.))*vec2(${roomWidth.toFixed(1)},12.);
      float x=abs(point.x);
      float dx=min(abs(x-${a}),abs(x-${b}));
      float dy=point.y-${(sill-ground).toFixed(2)};
      vec2 outside=max(vec2(dx-1.36,abs(dy-2.54)-2.54),vec2(0.));
      float scatter=exp(-length(outside)*1.38);
      float plaster=.42+.22*exp(-.21*dx*dx)+.15*scatter;
      plaster*=.55+.45*smoothstep(0.,3.6,point.y);
      plaster*=1.-.49*smoothstep(6.7,10.2,point.y);
      float bay=abs(abs(point.x)-4.67);
      plaster*=1.-.33*exp(-max(0.,bay-.105)*9.);
      vec2 rack=max(abs(point-vec2(-3.31,1.31))-vec2(.93,1.23),vec2(0.));
      plaster*=1.-.33*exp(-length(rack)*6.);
      float mortar=abs(fract(point.y*4.8+.5)-.5);
      plaster*=1.-.063*(1.-smoothstep(.0,.05+fwidth(point.y)*3.,mortar));
      outgoingLight*=plaster*vec3(.69,.91,1.13);
      outgoingLight+=vec3(.05,.066,.085)*scatter;
    }
  `)
  // Intersect the camera ray with the treeline beyond the building.
  // Every pane looks onto the same landscape, even across runway bays.
  glass.map=new Texture(trees)
  glass.map.colorSpace=SRGBColorSpace
  glass.map.wrapS=MirroredRepeatWrapping
  glass.map.needsUpdate=true
  glass.onBeforeCompile=shader=>{
    const varying='varying vec3 pane;\n'
    shader.vertexShader=varying+shader.vertexShader.replace('#include <begin_vertex>',
      'pane=(modelMatrix*vec4(position,1.)).xyz;\n#include <begin_vertex>')
    shader.fragmentShader=varying+shader.fragmentShader.replace('#include <map_fragment>',`
      vec3 ray=pane-cameraPosition;
      vec2 p=pane.xy+ray.xy*(12./max(.2,-ray.z));
      vec2 windowUV=vMapUv*vec2(4.,8.);
      vec2 u=abs(fract(windowUV+.5)-.5);
      vec2 ripple=.0009*sin(62.*windowUV.yx+2.*sin(13.*windowUV));
      vec3 outside=texture2D(map,p/vec2(34.,20.)+vec2(.5,.365)+ripple,1.1).rgb;
      float mist=.21+.12*smoothstep(.05,.91,vMapUv.y);
      vec3 transmission=mix(outside*vec3(1.34,1.42,1.56),vec3(.86,.94,1.),mist);
      diffuseColor.rgb=transmission*(.78+.22*smoothstep(.0,.09,min(u.x,u.y)));
    `)
  }
  shade(trim,`
    {
      float height=roomPoint.y-(${ground});
      float window=min(abs(abs(roomPoint.x)-${a}),abs(abs(roomPoint.x)-${b}));
      float reflected=smoothstep(2.3,2.83,height)*(1.-smoothstep(1.4,1.98,window));
      float exposure=.44+.18*reflected+.14*smoothstep(0.,2.8,height);
      exposure*=1.-.43*smoothstep(7.55,10.7,height);
      outgoingLight*=exposure*vec3(.76,.94,1.06);
      if(height>9.1&&outgoingLight.g>.42)outgoingLight*=3.4;
    }
  `)

  // Recessed columns, acoustic vents, service trays and paired strip
  // lights all go into the existing joinery batch.
  for(const sign of [-1,1]){
    for(const x of [4.67,8.51,12.47]){
      box(sign*x,4.34,.09,.23,8.52,.18,0x9d9b8f)
      box(sign*x,4.34,.193,.267,8.52,.034,0xbab7ad)
      box(sign*x,4.34,.207,.189,8.52,.014,0xd6cfbf)
    }
    const x=sign*3.48
    box(x,5.9,.018,1.46,.67,.036,0xb4b3a9)
    box(x,5.9,.05,1.36,.57,.03,0x3d4143)
    for(let i=0;i<10;i++)box(x,5.65+.055*i,.077,1.35,.026,.05,0x9fa3a1)
    for(let z=2.1;z<28;z+=3.5){
      for(const dx of [-1,1])box(sign*4.2+dx,8.99,z,.019,1.38,.019,0x61717b)
      box(sign*4.2,8.31,z,2.37,.105,.32,0x62666c)
      box(sign*4.2,8.246,z,2.29,.04,.29,0xe4f5ff)
    }
  }
  // Two maple wall-bar bays stand just proud of the crash padding.
  // Keep the flight path clear against the centre of the wall.
  for(const x of [-3.78,-2.84]){
    for(const s of [-1,1]){
      box(x+s*.427,ground+1.30,.313,.068,2.42,.123,0xb67a41,.009)
      for(const h of [.24,1.86,2.41]){
        box(x+s*.426,ground+h,.158,.051,.104,.309,0x414755)
        box(x+s*.426,ground+h,.377,.021,.022,.012,0x61564e)
      }
      box(x+s*.426,ground+2.42,.38,.067,.078,.14,0xb67a41,.006)
    }
    for(let j=0;j<14;j++){
      const z=j===13?.411:.316
      box(x,ground+.211+.17*j,z,.81,.042,.039,0xd9a666,.015)
    }
  }
  // Diagonal webs between rafters are visible near the top of a jump.
  for(let z=0;z<28;z+=3.5){
    box(0,9.88,z,roomWidth,.094,.112,0x6e777d)
    for(let i=0;i<30;i++)box(i-14.5,9.44,z,1.355,.053,.064,0x7d8281,0,i%2?.756:-.756)
  }
  for(const h of [7.34,7.49]){
    box(0,h,.15,roomWidth,.044,.065,0xa6a192)
    for(let x=-13;x<=13;x+=2)box(x,h,.16,.03,.081,.083,0x4b5052)
  }
  box(door,1.255,.14,.49,.184,.12,0x343a3e)
  box(door,1.255,.205,.456,.15,.02,0x2db882)
  box(door,1.259,.22,.118,.086,.011,0xe5fff2)
}
