import {MathUtils} from 'three'

const {smoothstep:s}=MathUtils
const bell=(x,w)=>Math.exp(-x*x/(w*w))

// The fit is in metres in the standing bind pose, before the skinning
// packets are built. Keep the skeleton, finger targets and soles intact.
export function fitFemaleUpper(mesh){
  const b=mesh.geometry.attributes.bindPoint
  for(let i=0;i<b.count;i++){
    const x=b.getX(i),h=b.getY(i),z=b.getZ(i),az=Math.abs(z)
    const arm=s(b.getW(i),.06,.84),torso=1-arm
    const waist=bell(h-.206,.106)
    const rib=bell(h-.392,.118)
    const midriff=bell(h-.155,.060)
    const neck=s(h,.514,.61)
    const bust=bell(h-.393+.09*az,.079)*bell(az-.054,.078)*s(x,.024,.107)
    const volume=arm*s(h,-.028,.076)
    const cap=s(h,.214,.492)
    const axis=.186-.012*bell(h-.365,.108)
    const taper=.207+.129*cap
    const depth=x*(1-torso*(.106*waist+.10*rib+.12*neck+.092*midriff))+torso*(.023*bust+.009*bell(h-.112,.044)*s(x,.016,.087))
      -volume*(x+.008)*taper
    const width=az*(1-torso*(.175*waist+.114*rib+.106*neck+.025*midriff))
      -volume*((az-axis)*taper+.021*cap)+torso*az*.068*bell(h-.079,.052)
    b.setXYZ(i,depth,h-.009*volume*cap,Math.sign(z)*width)
  }
  const mat=mesh.material
  mat.userData.surface=competitionKit(mat.userData.surface,'true')
  mat.userData.competition=true
  mat.customProgramCacheKey=()=>'competition-sleeves'
}

// The torso and pelvis overlap as the hip folds. Use one satin finish
// across that junction so neither mesh casts a waistband onto the other.
export const waistFinish=`
  vec3 waistLight(vec3 colour,vec3 n,vec3 v,float strength){
    float light=.82+.28*dot(n,normalize(vec3(-.38,.63,.67)));
    float gloss=pow(clamp(dot(n,v),0.,1.),3.);
    vec3 satin=vec3(.011,.022,.065)*light+.004*gloss;
    return mix(colour,satin,strength);
  }
`
export const bodiceFinish='outgoingLight=waistLight(outgoingLight,normal,geometryViewDir,(1.-smoothstep(.12,.223,h))*(1.-smoothstep(.06,.34,limb)));'
export const hipFinish='outgoingLight=waistLight(outgoingLight,normal,geometryViewDir,smoothstep(-.01,.061,fit.y));'

// A high crew neck, close sleeves and a cut that continues onto the
// pelvis. Both renderers use the same dye and crystal coordinates.
export function competitionKit(surface,female){
  return {...surface,
    opening:surface.opening+`
      if(${female}){
        opening=mix(.21,h-.003,smoothstep(.32,.74,limb));
        scoop=.554-.017*front+.033*pow(az/.074,2.)-h;
      }
    `,
    trim:`(${female} ? mix(.009,.018,smoothstep(.1,.8,limb)) : ${surface.trim})`,
    panels:surface.panels+`
      if(${female}){wrap=.1;shoulder=.1;flank=.1;}
    `,
    waist:`
      if(${female}){
        vec3 midnight=vec3(.008,.021,.079);
        vec3 sapphire=vec3(.019,.095,.314);
        vec3 blue=vec3(.047,.265,.621);
        vec3 ice=vec3(.595,.793,.983);
        float sleeve=smoothstep(.18,.65,limb);
        float path=.248+.82*az+1.9*az*az+.22*z;
        float arc=h-path;
        float soft=max(.00048,.54*fwidth(arc));
        float lightPanel=smoothstep(-.145,.05,arc);
        vec3 suit=mix(midnight,sapphire,smoothstep(.14,.365,h));
        suit=mix(suit,blue,.87*lightPanel);
        // Nested satin and silver bands tuck into the side panels.
        float cutaway=.130-az-.32*abs(h-.277);
        float underarm=smoothstep(.238,.33,h)*(1.-smoothstep(.433,.51,h));
        float panelEdge=smoothstep(-.006,.011,-cutaway)*underarm;
        suit=mix(suit,midnight,panelEdge*.79);
        float band=edge(abs(arc)-.019,soft);
        float trim=edge(abs(arc-.025)-.0023,soft)+edge(abs(arc+.038)-.0017,soft);
        float collar=.535-h-.65*(az-.074);
        float yoke=smoothstep(-.005,.005,-collar)*smoothstep(.064,.095,az);
        suit=mix(suit,vec3(.09,.422,.766),band);
        suit=mix(suit,ice,min(1.,trim));
        suit=mix(suit,midnight,yoke);
        float wave=h-.193+.78*x+.35*(az-.173);
        vec3 arms=mix(midnight,vec3(.045,.132,.331),.37+.62*smoothstep(.07,.478,h));
        arms=mix(arms,blue,.74*edge(abs(wave)-.014,max(.0003,.5*fwidth(wave))));
        arms=mix(arms,ice,edge(abs(wave-.021)-.002,max(.0003,.55*fwidth(wave))));
        textile=mix(suit,arms,sleeve);
        // Pinpoints of silver along staggered curved rays. Filter the
        // stones away as the model recedes to the gameplay camera.
        float winding=atan(x+.008,az-.174);
        vec2 grid=mix(vec2(.112*angle+.073*z*arc,h-.64*az-.18*z),
                      vec2(.044*winding,h+.31*x),sleeve);
        grid*=vec2(69.,91.);
        grid.y+=.5*step(.5,fract(.5*floor(grid.x)));
        vec2 dotXY=fract(grid)-.5;
        float glitter=noiseAt(floor(grid));
        float fade=mix(smoothstep(-.055,.053,arc)*(1.-yoke),
                       smoothstep(.034,.094,h)*(1.-smoothstep(.285,.427,h)),sleeve);
        float footprint=max(.034,.51*length(fwidth(grid)));
        float radius=(.115+.092*glitter)*fade;
        float bead=edge(length(dotXY)-radius,footprint)*min(1.,radius/footprint);
        float flash=pow(abs(sin(.091*floor(grid.x)+glitter*8.4)),7.);
        textile=mix(textile,ice*(.91+.77*flash),bead);
        textile=mix(textile,midnight,binding);
        textile*=1.+.082*weave-.28*hem+.09*cord-.22*join;
        textile*=1.+.13*exp(-pow(abs(h-.413)/.094,2.))*front;
      }
    `}
}
