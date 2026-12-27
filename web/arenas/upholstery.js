import {Vector2} from 'three'
import {satin,vinyl,paint} from '../dmt/materials.js'

// The safety decks, rolled edges and throw-in mat share a textured PVC
// finish. The height field is evaluated in panel UVs. Folds originate at
// the stitching and relax across the centre of a stretched cover.
export function upholstery(color,bedX,bedZ,top){
  const mat=satin(color,{bumpMap:vinyl(),bumpScale:.002,roughness:top?.56:.45})
  mat.customProgramCacheKey=()=> 'padded-deck'
  mat.onBeforeCompile=shader=>{
    const vary='varying vec2 panelUV;varying vec3 deck;\n'
    shader.uniforms.bedOrigin={value:new Vector2(bedX,bedZ)}
    shader.vertexShader='uniform vec2 bedOrigin;\n'+vary+shader.vertexShader.replace('#include <begin_vertex>',`
      panelUV=uv;
      deck=position-vec3(bedOrigin.x,0.,bedOrigin.y);
      #include <begin_vertex>
    `)
    shader.fragmentShader=vary+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec2 side=.5-abs(panelUV-.5);
      float border=min(side.x,side.y);
      float aa=max(.0005,fwidth(border));
      float seam=1.-smoothstep(.001,.002+aa,abs(border-.021));
      float u=side.x<side.y?panelUV.y:panelUV.x;
      float phase=83.*u+3.3*sin(29.*u)+16.*border;
      float ridges=sin(phase)+.52*sin(2.13*phase)+.34*cos(4.84*phase);
      float pull=exp(-border*12.)*(1.-smoothstep(.4,3.,fwidth(phase)));
      float fold=pull*ridges;
      float loft=.89+.12*smoothstep(.0,.19,border);
      float dye=.038*sin(12.*panelUV.x+2.*sin(7.*panelUV.y))+.028*cos(17.*panelUV.y);
      float contact=max(abs(deck.x)-4.46,abs(deck.z)-1.46);
      float shade=1.-.39*exp(-max(.0,contact)*2.8)*(1.-smoothstep(.22,.55,deck.y));
      diffuseColor.rgb*=shade*(loft+dye+.12*fold-.24*seam*min(1.,.003/aa));
    `).replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      normal=perturbNormalArb(-vViewPosition,normal,coverSlope(vViewPosition,fold*.00165),faceDirection);
    `).replace('#include <opaque_fragment>',`
      float rim=pow(1.-saturate(dot(normal,geometryViewDir)),2.);
      float piping=exp(-abs(border-.034)*83.);
      outgoingLight+=vec3(.10,.15,.24)*rim*(.31+.62*piping+.33*fold);
      #include <opaque_fragment>
    `)
  }
  return mat
}

// The judging riser has concertina folds. The floor receives the low
// blue spill from the perimeter screens, with a falloff over two metres.
export function skirt({plane},x){
  const cloth=paint(1024,128,(c,w,h,r)=>{
    const grad=c.createLinearGradient(0,0,0,h)
    grad.addColorStop(0,'#0a0f1d')
    grad.addColorStop(.14,'#243254')
    grad.addColorStop(.89,'#151f35')
    grad.addColorStop(1,'#0a1021')
    c.fillStyle=grad;c.fillRect(0,0,w,h)
    for(let i=0;i<w;i+=10){
      const shade=c.createLinearGradient(i,0,i+10,0)
      shade.addColorStop(0,'#06091a96')
      shade.addColorStop(.46,'#8297c1'+Math.round(16+r()*25).toString(16))
      shade.addColorStop(1,'#06091a96')
      c.fillStyle=shade;c.fillRect(i,0,10,h)
    }
    // Signal cables drop from the panel and loop along the skirt.
    for(let j=0;j<3;j++){
      c.lineWidth=2.1-j*.28
      c.strokeStyle=['#060d1b','#39405b','#0e172c'][j]
      c.beginPath();c.moveTo(12,6)
      for(let x=12;x<1000;x+=200){
        c.quadraticCurveTo(x+104,62+38*r()+8*j,x+200,8+3*j)
      }
      c.stroke()
    }
  })
  plane(cloth,x,.59,-10.729,11.5,1.18)
}

export function spill(c,w,h,entry){
  const grad=c.createLinearGradient(0,h*10/48,0,h*12.45/48)
  grad.addColorStop(0,entry.colors[1]+'c4')
  grad.addColorStop(.28,entry.colors[1]+'59')
  grad.addColorStop(1,entry.colors[1]+'00')
  c.fillStyle=grad;c.fillRect(0,h*10/48,w,h*2.45/48)
  const field=c.createRadialGradient(w/2,h/2,h*.08,w/2,h/2,h*.52)
  field.addColorStop(0,'#d6f0ff0d');field.addColorStop(.31,'#10255218');field.addColorStop(1,'#061233bb')
  c.fillStyle=field;c.fillRect(0,0,w,h)
}
