// Light the same woven surfaces as the original fitting study. A large
// diffuse key keeps the shoulder and forearm on one continuous gradient.
// Keep the small skin relief but limit the white strip reflections on it.
const skin=`
  vec3 keyDirection=normalize(vec3(-.41,.68,.66));
  float incidence=dot(normal,keyDirection);
  float scatter=smoothstep(-.79,1.,incidence);
  float floorLight=clamp(-.57*normal.y+.57,0.,1.);
  float card=pow(max(0.,dot(normal,normalize(vec3(-.36,.63,.68)))),9.);
  float receiver=clamp(.86*vColor.r+.06,.18,1.);
  vec3 daylight=vec3(.39,.326,.296)+vec3(.865,.878,.807)*scatter;
  vec3 tissue=diffuseColor.rgb*daylight*(.74+.26*receiver);
  tissue+=receiver*card*vec3(.051,.054,.055);
  tissue+=diffuseColor.rgb*vec3(.04,.027,.02)*floorLight;
  vec3 tone=mix(outgoingLight,tissue,.64)*vec3(1.023,.977,.976);
`

const canvas=`
  float facingCloth=clamp(dot(normal,geometryViewDir),0.,1.);
  vec3 brushed=diffuseColor.rgb*(.34+.92*smoothstep(-.72,1.,
    dot(normal,normalize(vec3(-.42,.71,.56)))));
  brushed+=diffuseColor.rgb*(.13+.108*pow(1.-facingCloth,2.));
  vec3 tone=mix(outgoingLight,brushed,.38)*vec3(.96,.961,.966);
  tone*=exp(clamp(creaseHeight*(creaseHeight<0.?111.:44.),-.51,.13));
  tone*=1.-.094*smoothstep(.18,.76,-normal.y);
`

function finishShader(m){
  if(m.geometry.attributes.bindPoint)return skin+`
    float shadeUnder=1.-smoothstep(-.82,.16,normal.y);
    float outerArm=smoothstep(.156,.22,az)*(1.-fabric);
    float capValley=gauss(h-.385-.21*x,.017)*gauss(theta-.013,.13);
    float biceps=gauss(h-.333,.054)*gauss(theta-.068,.16);
    float upperLight=pow(max(.0,dot(normal,normalize(vec3(-.55,.66,.54)))),17.);
    tone*=1.-.108*forearm+.012*hands-.119*shadeUnder;
    tone*=1.+outerArm*(.08*biceps-.14*capValley-.22*crook+.12*roll);
    tone*=1.+.155*ridge+.027*pores+.052*gripBand*backHand+.055*spaces;
    tone+=vec3(.042,.043,.046)*upperLight*outerArm;
    tone*=mix(vec3(1.),vec3(1.19,1.21,1.25),nail);
    // Roll off the broad shoulder highlight and soften the small
    // bands painted into the dorsal tendons under the moving key.
    tone*=1.-.113*smoothstep(.68,1.33,tone.r)*outerArm;
    tone*=1.-hands*(.49*bone+.08*jointCrests);
    // A narrow grazing light describes the top of the shoulder. It
    // follows the surface normal through the reach and fades in the pit.
    float shoulderCap=armArea*smoothstep(.328,.411,h);
    float windowLight=max(0.,dot(normal,normalize(vec3(-.66,.49,.55))));
    float grazing=pow(clamp(1.-dot(normal,geometryViewDir),0.,1.),2.8);
    float sideLight=pow(windowLight,26.)+.88*grazing*max(0.,normal.y-normal.x);
    tone+=vec3(.15,.137,.119)*sideLight*receiver*(.28*outerArm+.72*shoulderCap);
    tone*=1.+outerArm*(.058*medial+.061*brachialis-.054*distal-.033*creaseUnder);
    tone=mix(tone,outgoingLight*mix(vec3(.9,.928,1.02),vec3(1.09,1.12,1.07),max(ink,binding)),fabric);
    tone*=1.-.24*gauss(cut+.0016,.0024)*(1.-fabric);
  `
  if(m.name==='Featureless study head'||m.name==='Ear')return skin
  if(m.material.name.startsWith('Silver'))return canvas
  if(m.material.name.startsWith('Rib'))return `
    float edge=1.-clamp(dot(normal,geometryViewDir),0.,1.);
    vec3 tone=outgoingLight*vec3(.956,.935,.998)*(1.-.19*edge);
  `
  if(m.name==='Curls')return `
    float gloss=pow(max(0.,dot(normal,normalize(vec3(-.43,.58,.68)))),10.);
    vec3 tone=outgoingLight*vec3(.74,.672,.62)+vec3(.112,.088,.067)*gloss;
  `
}

export function finish(rig){
  const active={value:1}
  rig.root.traverse(m=>{
    if(!m.isMesh)return
    const part=finishShader(m)
    if(!part)return
    const mat=m.material,compile=mat.onBeforeCompile,key=mat.customProgramCacheKey()
    if(m.geometry.attributes.bindPoint){
      const kit=mat.userData.surface
      mat.userData.surface={...kit,
        opening:kit.opening+`
          opening+=paintFinish*(.006-.010*overheadReach)*smoothstep(.31,.38,h);
        `,
        panels:kit.panels+`
          float collar=.541-.58*(az-.085)-h;
          float yokeTop=.541-.46*(raised.z-.087)-raised.y;
          float strap=mix(collar,yokeTop,overheadReach);
          shoulder=mix(shoulder,max(strap,.443-h),paintFinish);
          flank-=paintFinish*(.005+.018*smoothstep(.325,.436,h));
        `,
        trim:'mix('+kit.trim+',mix(.0045,.016,1.-smoothstep(.001,.019,opening-scoop)),paintFinish)'
      }
    }
    mat.customProgramCacheKey=()=>key+'-sculpt'
    mat.onBeforeCompile=(shader,renderer)=>{
      compile.call(mat,shader,renderer)
      shader.uniforms.paintFinish=active
      // Remove the static hand shadow on the trousers. The depth pass
      // shades the moving grip, wherever it actually meets the cloth.
      if(mat.name.startsWith('Silver')){
        shader.vertexShader='uniform float paintFinish;\n'+shader.vertexShader.replace(
          'dot(shadeC,shapeC)', 'dot(shadeC,shapeC) + paintFinish * dot(shadeC.zw, shapeA.xy-shapeC.zw)')
      }
      shader.fragmentShader='uniform float paintFinish;\n'+shader.fragmentShader
        .replace('#include <opaque_fragment>',`{
          ${part}
          outgoingLight=mix(outgoingLight,tone,paintFinish);
        }
        #include <opaque_fragment>`)
    }
  })
  return original=>{active.value=+!original}
}
