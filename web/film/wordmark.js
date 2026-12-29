import {MathUtils} from 'three'

// An oblique TRAMPED stencil in the final channel of the material tile.
// Fill the counters with the even/odd rule. The same mip chain that filters
// the grain also filters the print when the pads are only a few pixels high.
export function wordmark(data,size,rows=size,channels=4){
  const glyphs=[
    [0,[0,0,9,0,9,2.7,6.1,2.7,6.1,11,2.9,11,2.9,2.7,0,2.7]],
    [10,[0,0,7,0,9,1.9,9,5.4,7.1,7,9.3,11,5.8,11,4,7.4,3,7.4,3,11,0,11],
      [3,2.5,5.9,2.5,5.9,4.9,3,4.9]],
    [20,[0,11,3.4,0,7.1,0,10.5,11,7.4,11,6.9,9,3.5,9,3,11],
      [4.1,6.5,5.2,2.9,6.3,6.5]],
    [31.5,[0,11,0,0,3.4,0,5.4,4.5,7.5,0,10.8,0,10.8,11,8,11,8,5.7,5.4,10,2.8,5.7,2.8,11]],
    [43.7,[0,0,7,0,9,1.9,9,6,7,7.8,3,7.8,3,11,0,11],
      [3,2.5,5.9,2.5,5.9,5.2,3,5.2]],
    [54,[0,0,8,0,8,2.5,3,2.5,3,4.2,7.1,4.2,7.1,6.7,3,6.7,3,8.5,8,8.5,8,11,0,11]],
    [63.4,[0,0,6.7,0,9.5,2.5,9.5,8.4,6.7,11,0,11],
      [3,2.6,5.4,2.6,6.5,3.7,6.5,7.3,5.4,8.4,3,8.4]]
  ]
  const unit=size/85
  for(let row=0;row<rows;row++){
    const y=5.5+(rows/2-row-.5)/unit
    if(y<0||y>=11)continue
    for(const [origin,...paths] of glyphs){
      const intersections=[]
      for(const path of paths){
        for(let i=0,j=path.length-2;i<path.length;j=i,i+=2){
          const a=path[i+1],b=path[j+1]
          if((a>y)===(b>y))continue
          const x=MathUtils.lerp(path[i],path[j],(y-a)/(b-a))
          intersections.push(Math.round(unit*(5+origin+x+.2*(11-y))))
        }
      }
      intersections.sort((a,b)=>a-b)
      for(let i=0;i<intersections.length;i+=2){
        for(let x=intersections[i];x<intersections[i+1];x++)data[channels*(row*size+x+1)-1]=255
      }
    }
  }
}
