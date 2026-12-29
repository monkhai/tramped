import {DataUtils} from 'three'
import {bankResponse} from './banks.js'
import {interiors} from './format.js'

// All rooms share this small transfer. Keep the RGBE panoramas first,
// followed by their corresponding diffuse grids in the same room order.
const panoramaBytes=128*64*4
export function splitLighting(bytes){
  const count=interiors.length
  if(bytes.length!==count*(panoramaBytes+columns*rows*terms*8))throw Error('Invalid room lighting data')
  return {
    probes:interiors.map((_,i)=>bytes.subarray(i*panoramaBytes,(i+1)*panoramaBytes)),
    field:bytes.subarray(count*panoramaBytes)
  }
}

// Append the 11 × 5 spatial grid to the reflection texture. One row
// contains nine harmonic coefficients at eleven runway positions. The
// same half-float sampler can interpolate both directions and positions.
const columns=11,rows=5,terms=9
export function extendAtlas({pixels,size},field){
  const width=(size+2)*3,offset=(size+2)*interiors.length
  const n=rows*interiors.length,stride=columns*terms*4
  if(pixels.length!==4*width*offset||field.byteLength!==n*stride*2||width<columns*terms)throw Error('Invalid hall light grid')
  const data=new Uint16Array(width*(offset+n)*4)
  data.set(pixels)
  const src=new DataView(field.buffer,field.byteOffset,field.byteLength)
  const key=[bankResponse(false,true),bankResponse(true,true)]
  const rim=[bankResponse(false,false),bankResponse(true,false)]
  for(let r=0;r<n;r++){
    const dst=4*width*(offset+r)
    for(let i=0;i<stride;i++){
      const value=src.getUint16(2*(r*stride+i),true)
      if((value&0x7c00)===0x7c00||((i&3)===3&&value!==0x3c00))throw Error('Incomplete hall light grid')
      data[dst+i]=value
    }
    // The first four alpha lanes were integrity tags on disk. Use them
    // for the lamp gains so indirect and direct light interpolate
    // identically at no additional texture or shader sampling cost.
    const event=r>=rows?1:0
    const y=.65+2*(r%rows)
    for(let i=0;i<columns;i++){
      const x=3*i-21,k=dst+4*i+3
      const [front,top]=key[event](x,y),[back,above]=rim[event](x,y)
      data[k]=DataUtils.toHalfFloat(front)
      data[k+4*columns]=DataUtils.toHalfFloat(back)
      data[k+8*columns]=DataUtils.toHalfFloat(top)
      data[k+12*columns]=DataUtils.toHalfFloat(above)
    }
  }
  return {data,width,height:offset+n}
}

export const irradiance=/* glsl */`
  // X is distance along the course. Y is height above the actual
  // floor, which is lower than the unloaded trampoline surface.
  vec3 roomBounce(vec3 n,vec2 p,out vec4 banks){
    vec2 grid=vec2((p.x+21.)/3.,(p.y+roomOrigin.y-.65)*.5);
    vec2 origin=vec2(.5,.5+${interiors.length}.*(probeSize+2.)+5.*roomOrigin.x);
    vec2 texel=1./vec2(textureSize(lightAtlas,0));
    vec2 at=(origin+clamp(grid,vec2(0.),vec2(10.,4.)))*texel;
    vec2 stepUV=vec2(11.*texel.x,0.);
    // scripts/venue/irradiance.py folds the cosine integral into the
    // coefficients. Each bilinear sample blends four adjacent stations.
    vec4 a=texture2D(lightAtlas,at),b=texture2D(lightAtlas,at+stepUV);
    vec4 c=texture2D(lightAtlas,at+2.*stepUV),d=texture2D(lightAtlas,at+3.*stepUV);
    banks=vec4(a.a,b.a,c.a,d.a);
    vec3 energy=a.rgb+n.x*b.rgb+n.y*c.rgb+n.z*d.rgb
           +n.x*n.y*texture2D(lightAtlas,at+4.*stepUV).rgb
           +n.y*n.z*texture2D(lightAtlas,at+5.*stepUV).rgb
           +(3.*n.z*n.z-1.)*texture2D(lightAtlas,at+6.*stepUV).rgb
           +n.z*n.x*texture2D(lightAtlas,at+7.*stepUV).rgb
           +(n.x*n.x-n.y*n.y)*texture2D(lightAtlas,at+8.*stepUV).rgb;
    return max(vec3(0.),energy);
  }
`
