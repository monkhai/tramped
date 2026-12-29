import {smooth} from '../dmt/course.js'

// A flat stroke already supplies the rolling sole height. Use it for
// both the warm-up and the live sheet, fading out as the feet lift.
export function dismountContact(g){
  if(g.phase!=='bed'||!g.flatStroke)return null
  // Allow half a millimetre for the knit between sampled sole vertices.
  return {level:g.footLevel-.0005,strength:smooth(-g.hullY/.04)}
}
