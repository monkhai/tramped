import {test} from 'node:test'
import assert from 'node:assert/strict'
import {samePixels} from './pixels.mjs'

test('a last-bit difference on a filtered edge can pass, a moved pixel or a changed dye cannot',()=>{
  const width=200,height=150
  const a={width,height,data:Buffer.alloc(4*width*height,111)}
  const b={width,height,data:Buffer.from(a.data)}
  assert.ok(samePixels(a,b))
  b.data[40]--
  assert.ok(samePixels(a,b))
  b.data[40]--
  assert.equal(samePixels(a,b),false)
  b.data.fill(110,40,49)
  assert.equal(samePixels(a,b),false)
  assert.equal(samePixels(a,{...a,width:height,height:width}),false)
})
