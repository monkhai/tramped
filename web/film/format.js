// Metres, with +Z toward the operator. These are the projection planes
// in scripts/venue/bake.py, independent of the size of the render.
export const interiors=['gym','bowl','drape','timber']
export function roomType(entry){
  if(!entry||entry.id==='gym')return 'gym'
  if(entry.art==='sunrise')return 'timber'
  return ['river','ribbons','bridge','loops','wave','spire'].includes(entry.art)?'drape':'bowl'
}

export const training={half:32,rear:13,near:16,top:11.5}
export const championship={half:29.375,rear:17.4375,near:20,top:12.5}

// Pixel rectangles exclude the replicated edge texels. Room and floor
// are separate so we can keep one finish for all the competition halls.
export const hallAtlas={
  width:4096,height:3072,
  front:[16,16,4064,832],left:[16,880,2016,784],right:[2064,880,2016,784],
  vault:[16,1696,4064,1360]
}
export const floorAtlas={
  width:4096,height:2048,
  court:[16,16,2048,928],carpet:[2096,16,1488,944],
  frame:[16,1024,1260,1008],event:[1312,1024,1260,1008],veneer:[2608,1008,1024,1024]
}

// A box face uses the conventional top-left pixel coordinates in the
// packer. The GPU samples WebGL textures measured from the lower left.
export function chart(atlas,key){
  const [x,y,w,h]=atlas[key]
  return [x/atlas.width,1-(y+h)/atlas.height,w/atlas.width,h/atlas.height]
}
