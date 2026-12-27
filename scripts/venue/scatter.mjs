// The glow depends on angular distance from the actual visible emitters,
// independent of how the four off-axis projections cut the hall. Bake it
// here while the walls are still uncompressed. No extra live texture.
const width=2048,height=1024,word=65535
const decode=Uint16Array.from({length:256},(_,n)=>{
  const c=n/255
  return Math.round(word*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4))
})
const encode=Uint8ClampedArray.from({length:word+1},(_,n)=>{
  const c=n/word
  return 255*(c<=.0031308?12.92*c:1.055*c**(1/2.4)-.055)
})

export function scatter(bytes,{half,top,rear,near},gain){
  if(bytes.length!==width*height*6)throw Error('Invalid light source panorama')
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const field=new Uint16Array(bytes.length/2)
  for(let i=0;i<field.length;i++)field[i]=view.getUint16(2*i,true)
  const toTexel=height/Math.PI
  // Pixel centres, with the zenith in row zero. Longitude zero points
  // at the far wall. See the camera and face axes in bake.py.
  function add(pixel,i,x,y,z){
    x-=1.8;y-=3.85;z-=11
    const u=width*.5-.5+Math.atan2(x,-z)*toTexel
    const v=Math.max(0,Math.min(height-1,.5*height-.5-Math.atan2(y,Math.sqrt(x*x+z*z))*toTexel))
    const col=Math.floor(u),row=Math.floor(v)
    const a=u-col,b=v-row
    const nw=3*(row*width+((col+width)%width))
    const ne=3*(row*width+((col+1)%width))
    const step=row<height-1?3*width:0
    for(let j=0;j<3;j++){
      const high=(1-a)*field[nw+j]+a*field[ne+j]
      const low=(1-a)*field[nw+step+j]+a*field[ne+step+j]
      const halo=gain*((1-b)*high+b*low)
      const c=decode[pixel[i+j]]
      // Roll the shoulder into existing light rather than clipping
      // each highlighted emitter to an opaque disc of white.
      const radiance=c+halo*(1-c/word)
      pixel[i+j]=encode[Math.round(radiance)]
    }
  }
  return function expose(ctx,[left,start,w,h],face){
    const image=ctx.getImageData(left,start,w,h)
    for(let j=0,i=0;j<h;j++){
      const v=(j+.5)/h
      for(let k=0;k<w;k++,i+=4){
        const u=(k+.5)/w,x=half*(2*u-1),y=top*(1-v)
        if(face==='front')add(image.data,i,x,y,-rear)
        // Image row zero is at the top of the chart. The roof camera
        // points up with its local +Y toward the near wall (+Z in game).
        else if(face==='vault')add(image.data,i,x,top,near-(near+rear)*v)
        else if(face==='left')add(image.data,i,-half,y,near-(near+rear)*u)
        else add(image.data,i,half,y,(near+rear)*u-rear)
      }
    }
    ctx.putImageData(image,left,start)
  }
}
