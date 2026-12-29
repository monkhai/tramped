// Measure yarn and fold response from the two clothing studies.
// Only the dressed panels below the neck enter the data. Neither the
// source images nor their broad studio lighting are used in the game.
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {PNG} from 'pngjs'

// Piecewise measurements across each pattern at a reference width of
// 818. Each row is [height, screen left, screen right]. Work inside the
// outline so seams do not inherit the warmth of the surrounding skin.
const panels=[
  [[156,111,205],[190,104,214],[231,98,220],[265,95,220],[306,101,212],[344,102,213],[358,109,208]],
  [[156,621,722],[186,620,725],[236,606,733],[262,607,733],[305,615,725],[343,613,726],[351,616,723]],
  [[151,128,183],[165,111,198],[186,90,221],[229,96,217],[268,97,214],[299,103,210],
    [332,98,213],[371,93,219],[410,90,225],[437,87,227]],
  [[151,644,703],[169,628,716],[200,607,736],[230,606,738],[273,614,731],[305,622,722],
    [327,620,725],[366,607,736],[413,600,743],[443,600,741]],
  [[181,79,91],[207,66,88],[243,60,90],[280,62,90],[310,58,87],[338,55,80],
    [382,51,72],[410,50,68]],
  [[185,594,606],[217,580,601],[245,576,602],[275,576,604],[307,575,603],
    [337,569,595],[378,565,584],[410,561,579]],
  [[350,104,211],[377,100,217],[423,92,221],[457,92,221],[509,97,218],[564,102,209],
    [613,101,209],[670,107,199],[705,112,194],[747,127,186]],
  [[345,616,726],[390,606,732],[429,603,735],[464,608,733],[514,611,730],[571,618,723],
    [620,620,717],[667,627,713],[704,631,705],[745,638,697]]
]
const W=256,H=512,cm=.01
const clamp=(x,limit=1)=>Math.min(limit,Math.max(0,x))
const byte=x=>Math.round(clamp(128+127*x,255))
function sample({data,width,height},k){
  const guide=panels[k],light=k>=6,arm=k===4||k===5
  const w=W,h=H
  const a=new Float32Array(w*h),support=new Float32Array(w*h)
  const span=guide.at(-1)[0]-guide[0][0]
  for(let y=0,m=0;y<h;y++){
    const v=guide[0][0]+span*y/(h-1)
    while(guide[m+1][0]<v)m++
    const [t,l,r]=guide[m],[b,ll,rr]=guide[m+1]
    const f=(v-t)/(b-t),left=l+f*(ll-l),right=r+f*(rr-r)
    for(let x=0;x<w;x++){
      const u=left+(right-left)*(x+.5)/w
      const cx=u*width/818,cy=v*height/818
      const i=Math.floor(cx),j=Math.floor(cy),sx=cx-i,sy=cy-j
      const ch=q=>{
        const p=4*(j*width+i)+q,g=p+4*width
        return (data[p]*(1-sx)+data[p+4]*sx)*(1-sy)+(data[g]*(1-sx)+data[g+4]*sx)*sy
      }
      const red=ch(0),green=ch(1),blue=ch(2),index=y*w+x
      // Reject the openings, outer backdrop and shadows between legs.
      let weight=light?clamp((blue-red-1)/8)*clamp((blue-115)/54)
        :clamp((blue-red-6)/16)*clamp((blue-green-2)/10)
      if(k===0&&v<196&&Math.abs(u-158)<38)weight=0
      if(k===1&&v<174&&Math.abs(u-671)<34)weight=0
      if(light&&v>430){
        const centre=k===6?158-(v-430)*.012:669
        const gap=Math.max(3,(v-451)*.027)
        weight*=clamp((Math.abs(u-centre)-gap)/3)
      }
      const dom=light?.35*red+.48*green+.17*blue:.15*red+.40*green+.45*blue
      a[index]=2.35*Math.log((dom+14)/269)
      support[index]=weight
    }
  }
  const dx=(arm?.125:light?.51:.425)/W,dy=[.45,.45,.752,.752,.556,.556,.965,.965][k]/H
  // Mask-normalised low passes at physical scales. A broad illumination
  // change survives neither subtraction. A pressed channel survives both.
  const smooth=(field,dx,dy)=>{
    const result=new Float32Array(field)
    function axis(stride,alpha){
      for(let n=0;n<2;n++){
        for(let i=0;i<result.length;i++){
          if(stride===1?i%w===0:i<w)continue
          result[i]+=alpha*(result[i-stride]-result[i])
        }
        for(let i=result.length-1;i>=0;i--){
          if(stride===1?(i+1)%w===0:i>=result.length-w)continue
          result[i]+=alpha*(result[i+stride]-result[i])
        }
      }
    }
    axis(1,Math.exp(-dx))
    axis(w,Math.exp(-dy))
    return result
  }
  const weighted=a.map((v,i)=>v*support[i])
  const plane=scale=>{
    const a=smooth(weighted,2*dx/scale,2*dy/scale)
    const s=smooth(support,2*dx/scale,2*dy/scale)
    return a.map((v,i)=>v/Math.max(.00001,s[i]))
  }
  const low=plane(2.4*cm),mid=plane(.48*cm),fine=plane(.09*cm)
  const slope=fine.map((v,i)=>Math.tanh(2.1*(v-.79*low[i]-.21*mid[i]))*support[i])
  // Integrate the alternating light and dark flanks of each fold with
  // an exponential falloff. The result is a local height, not a lit decal.
  const heightMap=new Float32Array(w*h)
  const falloff=Math.exp(-dy/.0085)
  for(let x=0;x<w;x++){
    let up=0,down=0
    for(let y=1;y<h;y++){
      const i=y*w+x,j=(h-y-1)*w+x
      up=falloff*up+.5*(slope[i]+slope[i-w])
      down=falloff*down+.5*(slope[j]+slope[j+w])
      heightMap[i]+=dy*.5*up
      heightMap[j]-=dy*.5*down
    }
  }
  return {support,a,low,mid,fine,heightMap}
}
async function prepare(dir){
  const refs=await Promise.all(['man','woman'].map(async who=>
    PNG.sync.read(await readFile(join(dir,'competition-'+who+'.png')))))
  const atlas=new PNG({width:W*8,height:H})
  panels.forEach((band,k)=>{
    const {a,support,low,mid,fine,heightMap}=sample(refs[Number(k>=2&&k<6)],k)
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      const i=y*W+x,p=4*(y*W*8+k*W+x)
      const mask=clamp(Math.min(x,W-1-x,y,H-1-y)/12)*support[i]
      const crest=fine[i]-mid[i],wrinkle=mid[i]-low[i],grain=a[i]-fine[i]
      // Greyscale packs the height at full resolution. Red and blue
      // differences encode reflectance and roughness at half resolution.
      const relief=mask*.79*Math.tanh(heightMap[i]/.0028)
      const tone=mask*.49*Math.tanh(3.7*crest+2.25*wrinkle+4.8*grain)
      const yarn=mask*.31*Math.tanh(4.5*(crest+grain))
      atlas.data[p]=byte(relief+tone-.44*yarn)
      atlas.data[p+1]=byte(relief-.509*tone)
      atlas.data[p+2]=byte(relief+yarn+.64*tone)
      atlas.data[p+3]=255
    }
  })
  const tmp=await mkdtemp(join(tmpdir(),'tramped-textile-'))
  try{
    const png=join(tmp,'atlas.png')
    await writeFile(png,PNG.sync.write(atlas))
    execFileSync('cwebp',['-quiet','-q','92','-sharp_yuv','-m','5',png,'-o',
      fileURLToPath(new URL('../../../web/cast/textile.webp',import.meta.url))])
  }finally{await rm(tmp,{recursive:true,force:true})}
}
await prepare(process.argv[2])
