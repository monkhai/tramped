import {RepeatWrapping,Texture} from 'three'

// The maps contain signed data, including linear log reflectance, so
// never apply an sRGB transfer or flip the chart vertically on upload.
export function complexionMap(image){
  const map=new Texture(image)
  map.wrapS=RepeatWrapping
  map.flipY=false
  map.anisotropy=4
  map.needsUpdate=true
  return map
}
