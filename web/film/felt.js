import {DataTexture,LinearFilter,LinearMipmapLinearFilter,RepeatWrapping,RGFormat} from 'three'

const size=512
let stock

// A 3 × 9 m piece of needle felt. The camera sees bundles of fibres at
// this distance. Lay down overlapping patches of different lengths and
// widths, with no regular grid of interpolation knots. Each sweep sums
// across one axis and transposes for the next, wrapping at the selvedge.
function sweep(source,target,radius){
  const mask=size-1
  for(let row=0;row<size;row++){
    const start=row*size
    let sum=0
    for(let i=-radius;i<=radius;i++)sum+=source[start+(i&mask)]
    for(let x=0;x<size;x++){
      target[x*size+row]=sum
      sum+=source[start+((x+radius+1)&mask)]-source[start+((x-radius)&mask)]
    }
  }
}

function needleFelt(){
  let seed=29371
  const noise=()=>((seed=Math.imul(seed,1664525)+1013904223|0)/2147483648)
  const field=new Float32Array(size*size),scratch=new Float32Array(field.length)
  const pile=new Float32Array(2*field.length)
  function layer(rx,rz,dye,nap){
    for(let i=0;i<field.length;i++)field[i]=noise()
    sweep(field,scratch,rx)
    sweep(scratch,field,rz)
    // Keep the rms contrast independent of the area of a patch.
    const scale=Math.sqrt(3/((2*rx+1)*(2*rz+1)))
    for(let i=0;i<field.length;i++){
      const v=scale*field[i]
      pile[2*i]+=dye*v
      pile[2*i+1]+=nap*v
    }
  }
  layer(1,1,20,0)    // short tufts
  layer(8,4,9,-8)    // denser patches hold more dye
  layer(4,19,0,25)   // fibres combed along the roll
  layer(39,3,0,13)   // pressure across the roller

  // Split the narrow join between the two outer texels so each mip
  // retains its integrated width. The last few cm of either edge lift
  // unevenly, tipping the nap towards and away from the key light.
  const bytes=new Uint8ClampedArray(pile.length)
  for(let z=0,i=0;z<size;z++)for(let x=0;x<size;x++,i+=2){
    const edge=Math.min(x,size-1-x)
    const lip=Math.max(0,1-edge/7)
    const curl=Math.max(.08,Math.min(1,.54+.014*pile[i+1]))
    bytes[i]=127.5+pile[i]+37*noise()-6*lip-(edge===0?65:0)
    bytes[i+1]=127.5+pile[i+1]+(x<size/2?82:-82)*lip*lip*curl
  }
  return new Uint8Array(bytes.buffer)
}

// Share the immutable stock between meets. Keep each GPU texture on
// the material so releaseGraphics can retire it with the rest of the hall.
export function feltMap(material){
  if(material.feltMap)return material.feltMap
  stock??=needleFelt()
  const map=new DataTexture(stock,size,size,RGFormat)
  map.name='Championship felt · density and nap'
  map.wrapS=map.wrapT=RepeatWrapping
  map.magFilter=LinearFilter
  map.minFilter=LinearMipmapLinearFilter
  map.generateMipmaps=true
  map.anisotropy=4
  map.needsUpdate=true
  material.feltMap=map
  return map
}

export const felt=/* glsl */`
  uniform sampler2D feltMap;
  uniform float courtReach;

  vec3 carpet(vec3 colour,vec2 p){
    // Stagger the lengths and turn some rolls end for end. Use the
    // continuous floor footprint even when a quad straddles two cuts.
    vec2 roll=vec2((p.x+.73+.0031*cos(1.62*p.y+.63*p.x))/3.,p.y/9.);
    float strip=floor(roll.x);
    float lot=fract(strip*(.147+strip*.137)+.487)-.5;
    vec2 lay=vec2(1.,lot<0.?-1.:1.);
    vec2 uv=roll*lay+vec2(0.,.381966*strip+.23*lot);
    vec2 pile=textureGrad(feltMap,uv,dFdx(roll)*lay,dFdy(roll)*lay).rg-.5;

    // The walk along the back of the mats compresses the loft. Detail
    // softens here and a little more of the undyed fibre shows through.
    float path=p.y+3.84+.057*p.x+.71*pile.g;
    float wear=1.-smoothstep(.14,1.49,abs(path));
    vec3 eye=normalize(cameraPosition-courtWorld);
    // Project the view along the 4:6 key direction in each cut.
    float rake=dot(eye.xz*lay,vec2(.555,.832));
    float nap=.56*pile.r+(.223+.048*rake)*pile.g;
    float shade=1.+.076*lot+(1.15-.31*wear)*nap-.058*wear;

    // Keep the baked field light. The last bank falls off towards the
    // seats, sharing the pools of light on the ribbon at z = -11.8 m.
    vec3 wash=colour/vec3(.156,.265,.391);
    float rear=smoothstep(1.4,13.+courtReach,-p.y);
    float bank=cos(.82*p.x-.6+.12*(p.y+11.8));
    // The edge of each elliptical light pool meets the next on the
    // walk behind the landing mats. Keep the running lane evenly lit.
    float edge=abs(p.y+1.28*bank+.85);
    float key=1.-smoothstep(2.1+.78*courtReach,6.8+courtReach,edge);
    wash*=.38+.56*key+(.05+.097*rear)*bank;
    wash*=mix(vec3(1.045,1.,.972),vec3(.67,.81,1.23),rear);

    float value=dot(floorTone,vec3(.213,.715,.072));
    vec3 dye=mix(floorTone,vec3(value),.133+.025*wear);
    float grazing=1.-eye.y;
    vec3 fuzz=vec3(1.,1.036,1.066)*(.003+.012*grazing*grazing);
    return (dye+fuzz)*wash*shade;
  }
`
