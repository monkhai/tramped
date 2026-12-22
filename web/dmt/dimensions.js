import {bedLength,corner,flatHeight,incline} from './course.js'

// Eurotramp Double-Minitramp Ultimate 23200, in metres.
// https://www.eurotramp.com/en/products/ultimate-dmt-6x6/
// https://www.eurotramp.com/en/products/ultimate-dmt-6x6/spare-parts/
export const frameLength=3.50,frameWidth=1.90,padThickness=.032
// The fabric extends beyond the marker-to-marker scoring span.
export const fabricLength=2.92,hem=(fabricLength-bedLength)/2

// Overhangs, tube centres and bends are scaled from the product and
// anti-slip plate drawings. Positive x points towards the landing mat.
export const front=-.30,rear=front+frameLength,railZ=frameWidth/2-.033
export const railLevel=x=>flatHeight+Math.min(0,x-corner)*Math.tan(incline)
export const feet=[
  {x:-.075,z:.642,pivotX:.224,cover:.96,tilt:-.57},
  {x:1.10,z:.34,pivotX:1.343,cover:.50,tilt:0,center:true},
  {x:2.71,z:.717,pivotX:2.49,cover:1.06,tilt:.23}
]
