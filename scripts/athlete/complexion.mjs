// Register the four diffuse studies to the same cylinders as the rig.
// The first half of a map holds relative linear pigment in log space.
// The other half holds displacement as luminance and the difference
// between the red and blue channels as roughness. This keeps the fine
// relief in the full-resolution plane of a 4:2:0 WebP.
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {PNG} from 'pngjs'

const sources=[
  {name:'elbow',size:[512,960],height:.58,joint:.30,
    marks:[[54,556,1077],[55,585,1074],[55,592,1073],[55,546,1074]],
    directions:[1,-1,1,1]},
  {name:'womens-arm',size:[416,864],height:.58,joint:.30,
    marks:[[28,626,1191],[28,628,1191],[28,631,1191],[28,628,1191]],
    directions:[-1,-1,-1,-1]},
  {name:'knee',size:[640,1024],height:.676,joint:.296,
    marks:[[87,465,1182],[87,470,1182],[87,503,1182],[87,456,1182]],
    directions:[-1,-1,-1,-1]}
]

const logLinear=Float32Array.from({length:256},(_,i)=>
  2.4*Math.log((i/255+.055)/1.055))
const saturate=x=>Math.min(1,Math.max(0,x))
const byte=x=>Math.min(255,Math.max(0,Math.round(x)))

// Find the centre and width of the exposed limb, omitting any colour
// bleed from the background and costume. Smooth only the registration
// curve. Pores and fine arm hair stay in the source photographs.
function strip(image,view,[top,,bottom]){
  const {width,height,data}=image
  const first=Math.ceil(width*view/4),last=Math.floor(width*(view+1)/4)
  const lo=new Float32Array(height),hi=new Float32Array(height)
  const left=new Float32Array(height),right=new Float32Array(height)
  for(let y=top-5;y<=bottom+6;y++){
    let min=last,max=first,p=(width*y+first)*4
    for(let x=first;x<last;x++,p+=4){
      if(data[p]-data[p+2]>23&&data[p]-data[p+1]>10){
        min=Math.min(min,x)
        max=Math.max(max,x)
      }
    }
    if(max-min<58)throw Error('No limb in panel '+view+' at row '+y)
    lo[y]=min+4
    hi[y]=max-4
  }
  for(let y=top;y<=bottom+1;y++){
    for(let i=-5;i<=5;i++){
      left[y]+=lo[y+i]/11
      right[y]+=hi[y+i]/11
    }
  }
  return {left,right}
}

// At the cut along the front of the limb, the first and last columns of the
// texture are neighbours. Each photographic view loses weight towards
// its silhouette, where self-shadow and perspective error are greatest.
export function register(image,plate){
  const {size:[w,h],height,joint,marks,directions}=plate
  const {width,data}=image
  const channels=Array.from({length:3},()=>new Float32Array(w*h))
  const t=joint/height
  const views=marks.map((row,i)=>strip(image,i,row))
  for(let x=0;x<w;x++){
    let total=0
    const columns=[]
    for(let v=0;v<4;v++){
      const a=2*Math.PI*((x+.5)/w-v/4)
      const weight=Math.max(0,Math.cos(a))**6
      if(weight<.0001)continue
      columns.push({v,weight,u:.5+.487*Math.sin(a)*directions[v]})
      total+=weight
    }
    for(const {v,weight,u} of columns){
      const [start,hinge,end]=marks[v],{left,right}=views[v]
      for(let y=0;y<h;y++){
        const s=(y+.5)/h
        const py=s<t?start+(hinge-start)*s/t:hinge+(end-hinge)*(s-t)/(1-t)
        const j=Math.floor(py),fy=py-j
        const px=(left[j]*(1-u)+right[j]*u)*(1-fy)+(left[j+1]*(1-u)+right[j+1]*u)*fy
        const i=Math.floor(px),fx=px-i
        const k=(j*width+i)*4,b=k+4*width
        for(let c=0;c<3;c++){
          const a0=logLinear[data[k+c]]*(1-fx)+logLinear[data[k+4+c]]*fx
          const a1=logLinear[data[b+c]]*(1-fx)+logLinear[data[b+4+c]]*fx
          channels[c][y*w+x]+=(a0*(1-fy)+a1*fy)*weight/total
        }
      }
    }
  }
  return channels
}

// Two box passes give a triangular footprint. Wrap angularly and extend
// the end rows. The scales are measured in metres in the unbent pose.
function smooth(source,w,h,radius,height){
  let a=source.slice(),b=new Float32Array(a.length)
  const rx=Math.max(1,Math.round(radius*w/.377)),ry=Math.max(1,Math.round(radius*h/height))
  for(let pass=0;pass<2;pass++){
    for(let y=0;y<h;y++){
      const start=y*w
      let value=0
      for(let i=-rx;i<=rx;i++)value+=a[start+(w+i)%w]
      for(let x=0;x<w;x++){
        b[start+x]=value/(2*rx+1)
        value+=a[start+(x+rx+1)%w]-a[start+(x+w-rx)%w]
      }
    }
    for(let x=0;x<w;x++){
      let value=0
      for(let i=-ry;i<=ry;i++)value+=b[Math.max(0,i)*w+x]
      for(let y=0;y<h;y++){
        a[y*w+x]=value/(2*ry+1)
        value+=b[Math.min(h-1,y+ry+1)*w+x]-b[Math.max(0,y-ry)*w+x]
      }
    }
  }
  return a
}

// Each source view lights a rounded limb from the front. After wrapping
// the four views, this makes both a long falloff and four repeated bright
// bands. Fit only the low angular frequencies that persist for several
// centimetres up the limb. The mean of each ring and its RGB ratios stay
// intact, so a local freckle or a flushed joint survives this step.
function removeStudioLight(luma,w,h,height){
  const basis=new Float64Array(w),values=new Float64Array(h)
  const radius=Math.max(1,Math.round(.085*h/height))
  for(let k=1;k<=4;k++)for(const wave of [Math.cos,Math.sin]){
    for(let x=0;x<w;x++)basis[x]=wave(2*Math.PI*k*(x+.5)/w)
    for(let y=0;y<h;y++){
      let projection=0
      for(let x=0;x<w;x++)projection+=basis[x]*luma[y*w+x]
      values[y]=2*projection/w
    }
    for(let y=0;y<h;y++){
      let sum=0,total=0
      for(let j=Math.max(0,y-radius);j<=Math.min(h-1,y+radius);j++){
        const weight=1-Math.abs(j-y)/(radius+1)
        sum+=weight*values[j]
        total+=weight
      }
      const correction=(k===4?.87:.78)*sum/total
      for(let x=0;x<w;x++)luma[y*w+x]-=correction*basis[x]
    }
  }
}

// A large change shared by the three log channels usually belongs to
// the studio light. Preserve the smaller marks at full resolution and
// limit the soft shadow in the elbow and behind the knee.
const shoulder=(value,width)=>value/Math.sqrt(1+(value/width)**2)

export function develop(channels,{size:[w,h],height}){
  const image=new PNG({width:w,height:2*h})
  const n=w*h,[r,g,b]=channels
  const luma=Float32Array.from(r,(v,i)=>.27*v+.63*g[i]+.10*b[i])
  const mean=arr=>arr.reduce((sum,x)=>sum+x,0)/n
  const centre=mean(luma)
  const neutral=channels.map(arr=>mean(arr)-centre)
  removeStudioLight(luma,w,h,height)
  const band=metres=>smooth(luma,w,h,metres,height)
  const fine=band(.0016),pore=band(.005),shape=band(.016),light=band(.056)
  const {data}=image
  for(let i=0;i<n;i++){
    const speck=luma[i]-fine[i],line=fine[i]-pore[i],mark=pore[i]-shape[i]
    const plane=shoulder(shape[i]-light[i],.27)
    const tone=.93*speck+.85*line+.68*mark+.35*plane+.09*shoulder(light[i]-centre,.25)

    // Separate warm and flushed patches using channel ratios. Both are
    // independent of exposure. A dark fold with less green can otherwise
    // turn violet under blue return light. Reconstruct at the same log
    // luminance as the filtered image (.27 R + .63 G + .10 B).
    const red=shoulder(r[i]-g[i]-neutral[0]+neutral[1],.225)
    const gold=shoulder(g[i]-b[i]-neutral[1]+neutral[2]+.32*Math.max(0,red),.195)
    const green=tone-.27*red+.10*gold
    const pixel=i*4
    data[pixel]=byte(128+150*(green+red))
    data[pixel+1]=byte(128+150*green)
    data[pixel+2]=byte(128+150*(green-gold))
    data[pixel+3]=255

    // The photograph is not a height measurement. Infer only shallow,
    // band-limited relief. Do not turn freckles into pits. Pressure and
    // the broad joint folds are supplied by the live mesh and material.
    const surface=.00025*Math.tanh(speck*2.1)+.00102*line+.00232*mark+.00138*plane
    // Keep a reflection on the kneecap. Colour alone is a weak
    // predictor of roughness, particularly for warm, exposed joints.
    const gloss=clampChroma(.135*red-.19*mark+.11*Math.abs(line)+.064*Math.abs(speck))
    const j=(n+i)*4
    const value=128+surface*72000
    data[j]=byte(value+gloss)
    data[j+1]=byte(value-.32*gloss)
    data[j+2]=byte(value-gloss)
    data[j+3]=255
  }
  return image
}

function clampChroma(delta){
  return 76*(2*saturate(.5+delta/.32)-1)
}

export async function maps(){
  for(const plate of sources){
    const input=new URL('../../design/materials/'+plate.name+'.png',import.meta.url)
    const output=new URL('../../web/visuals/'+plate.name+'.webp',import.meta.url)
    const source=PNG.sync.read(await readFile(input))
    const map=develop(register(source,plate),plate)
    const dir=await mkdtemp(join(tmpdir(),'tramped-map-'))
    try{
      const png=join(dir,'map.png')
      await writeFile(png,PNG.sync.write(map))
      execFileSync('cwebp',['-quiet','-q','87','-sharp_yuv',png,'-o',fileURLToPath(output)])
    }finally{
      await rm(dir,{recursive:true,force:true})
    }
  }
}
if(process.argv[1]===fileURLToPath(import.meta.url))await maps()
