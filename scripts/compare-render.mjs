// Pixel comparison on the union of both body masks. Using the union counts
// displaced edges and prevents the empty studio background inflating a score.
import {readFileSync} from 'node:fs'
import {PNG} from 'pngjs'
import {angles,shot} from '../pose/turnaround.js'
const load=file=>{
  const {data,width,height}=PNG.sync.read(readFileSync(file))
  if(width!==shot.width || height!==shot.height)throw Error('Expected the original 1774 × 887 sheet')
  return data
}
const art=load(new URL('../design/concepts/character-card.png',import.meta.url))
const render=load(process.argv[2]||new URL('../design/renders/athlete.png',import.meta.url))
const newRow=()=>({both:0,total:0,error:0})
const all=newRow(),regions=[newRow(),newRow(),newRow()]
const describe=(name,row)=>console.log(name.padEnd(22),row.total.toString().padStart(7),
  (row.error/(3*row.total)).toFixed(2).padStart(10), (100*row.both/row.total).toFixed(2).padStart(10)+'%')
console.log('Region                  Pixels    RGB MAE   Mask IoU')
for(const [name,,,start,end] of angles){
  const view=newRow()
  // Exclude the featureless head above the shoulder line and the
  // socks/floor below the cuffs. Both use separate materials.
  for(let y=160;y<820;y++){
    for(let x=start;x<end;x++){
      const at=(y*shot.width+x)*4
      const fg=data=>data[at+1]<218 || data[at+2]<207
      const a=fg(art),b=fg(render)
      if(!a&&!b)continue
      const err=Math.abs(art[at]-render[at])+Math.abs(art[at+1]-render[at+1])+Math.abs(art[at+2]-render[at+2])
      for(const row of [view,all,regions[y<374?0:y<536?1:2]]){
        row.total++
        if(a&&b)row.both++
        row.error+=err
      }
    }
  }
  describe(name,view)
}
describe('All six views',all)
regions.forEach((row,i)=>describe(['Shoulders to waist','Waist to fingertips','Thighs to cuffs'][i],row))
