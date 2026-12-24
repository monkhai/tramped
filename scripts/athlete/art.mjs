import {PNG} from 'pngjs'
import {readFileSync} from 'node:fs'
import {MathUtils} from 'three'
import {camera,soften} from './project.mjs'
import {angles} from '../../web/visuals/stills.js'

const {clamp,lerp}=MathUtils
const tall=new Set(['standing','takeoff','straight','twist'])
export const zone=(r,g,b)=>{
  // Warm paper, curls and changeable singlet dye never become skin.
  if(r>226&&g>216&&b>202&&r-b>=9)return 0
  if(b>g*1.14&&b>r*1.38&&b>38)return 4
  if(r>130&&g>52&&b<g*.43)return 5
  if(g<62||b<48)return 0
  if(r-g>20&&r>106&&b>.49*g&&r-b>31&&g>r*.48)return 1
  if(r-b<7&&r>162&&b>178&&b-g>1)return 3
  if(Math.abs(r-g)<27&&Math.abs(g-b)<20&&r>83&&g<224)return 2
  return 0
}

export function tile(image,column,row,columns,rows,classify=zone){
  const {width:w,height:h,data}=image
  const left=Math.round(column*w/columns),top=Math.round(row*h/rows)
  const W=Math.round((column+1)*w/columns)-left,H=Math.round((row+1)*h/rows)-top
  const lum=new Float32Array(W*H),type=new Uint8Array(W*H)
  const lo=new Int32Array(H).fill(W),hi=new Int32Array(H).fill(-1)
  const Y=new Uint16Array(H),X=new Uint16Array(W)
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const q=((y+top)*w+x+left)*4
    const r=data[q],g=data[q+1],b=data[q+2]
    if(r>232&&g>220&&b>206&&r-b>10)continue
    const i=x+y*W
    if(r<226||g<217||b<200||b-r>=1){
      lo[y]=Math.min(lo[y],x);hi[y]=Math.max(hi[y],x)
      X[x]++;Y[y]++
    }
    lum[i]=.28*r+.64*g+.08*b
    type[i]=classify(r,g,b,y)
  }
  const l=X.findIndex(n=>n>=3),t=Y.findIndex(n=>n>=3)
  const r=X.findLastIndex(n=>n>=3),b=Y.findLastIndex(n=>n>=3)
  if(l<0||r<=l||b<=t)throw Error('Missing silhouette in '+column+', '+row)
  const rect=[l+left,t+top,r-l+1,b-t+1]
  const stride=W+1
  const layers=[1,2,3,4,5].map(k=>{
    const sum=new Float32Array(stride*(H+1)),count=new Uint32Array(sum.length)
    for(let y=0;y<H;y++){
      let s=0,n=0
      for(let x=0;x<W;x++){
        const i=x+y*W,j=x+1+(y+1)*stride
        if(type[i]===k){s+=lum[i];n++}
        sum[j]=sum[j-stride]+s;count[j]=count[j-stride]+n
      }
    }
    return {sum,count}
  })
  function average(layer,x,y,radius,minimum){
    const {sum,count}=layer
    const x0=Math.max(x-radius,0),x1=Math.min(x+radius+1,W)
    const y0=Math.max(y-radius,0)*stride,y1=Math.min(y+radius+1,H)*stride
    const a=x0+y0,b=x1+y0,c=x0+y1,d=x1+y1
    const n=count[a]+count[d]-count[b]-count[c]
    return n<minimum?0:(sum[a]+sum[d]-sum[b]-sum[c])/n
  }
  function detail(u,v,kind){
    const x=Math.round(l+u*(r-l)),y=Math.round(t+v*(b-t))
    const i=x+W*y
    if(type[i]!==kind)return
    const layer=layers[kind-1]
    const large=Math.round(Math.max(r-l,b-t)/27)
    const small=average(layer,x,y,1,6)
    const middle=average(layer,x,y,Math.max(3,large>>1),14)
    const base=average(layer,x,y,large,28)
    if(!small||!middle||!base)return
    // High and mid frequencies only. Preserve fine muscle bellies and
    // cloth tucks without painting any directional light onto the rig.
    const micro=.55*(lum[i]-small)+(small-middle)
    return clamp((micro+.62*(middle-base))/Math.max(80,base),-.20,.20)
  }
  return {detail,rect,l,t,r,b,lum,type,layers,average,W,H}
}

// The two rear diagonals on the tuck sheet are painted in the opposite
// order. Keep one mapping for the viewer, the contact bake and the UVs.
export function viewTile(image,name,index){
  const columns=tall.has(name)?8:4
  const cell=name==='tuck'&&[5,7].includes(index)?12-index:index
  return tile(image,cell%columns,Math.floor(cell/columns),columns,8/columns)
}

export function transfer(name,model){
  const image=PNG.sync.read(readFileSync(new URL('../../design/reference-turns/'+name+'.png',import.meta.url)))
  const rects=[],view=camera(model,768)
  const {count,kind}=model
  const values=new Float32Array(count),weights=values.slice()
  for(const [index,angle] of angles.entries()){
    const tileData=viewTile(image,name,index)
    const {width,height,u,v,face,gap,scale}=view(angle*Math.PI/180)
    rects.push(tileData.rect)
    for(let i=0;i<count;i++){
      const k=kind[i]
      if(!k||k>3||face[i]<.18||gap(i)>.0018+.85/(face[i]*scale))continue
      const grain=tileData.detail((u[i]-2)/width,(v[i]-2)/height,k)
      if(grain===undefined)continue
      const w=face[i]**3
      values[i]+=grain*w;weights[i]+=w
    }
  }
  const found=[0,0,0],all=[0,0,0]
  for(let i=0;i<count;i++){
    if(kind[i]===0||kind[i]>3)continue
    all[kind[i]-1]++
    if(weights[i])found[kind[i]-1]++
    values[i]/=Math.max(.46,weights[i])
  }
  const coverage=found.map((n,i)=>Math.round(100*n/all[i]))
  return {detail:soften(values,model,1),coverage,
    registration:{size:[image.width,image.height],rects}}
}
