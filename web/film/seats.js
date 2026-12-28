import {BufferAttribute,BufferGeometry,Color,DoubleSide,Group,MathUtils,Mesh,MeshBasicMaterial,SRGBColorSpace,Texture} from 'three'
import {spectators} from './audience.js'

// SEA1, written by scripts/venue/seating.py. The palette has already gone
// through the same AgX look and exposure as the plate. Interpolate it in
// linear light, including near-black samples on the undersides of the pans.
const linear=Uint16Array.from({length:256},(_,i)=>{
  const c=i/255
  return Math.round(65535*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4))
})

const luminance=(r,g,b)=>.2126*r+.7152*g+.0722*b

function fabrics(entry){
  // These two rooms already have the right upholstery in the Cycles pass.
  if(!entry?.seats?.length||entry.id==='birmingham-2023'||entry.id==='tokyo-2019')return
  return entry.seats
}

function swatch(hex){
  const c=new Color(hex)
  const y=luminance(c.r,c.g,c.b)
  return y>0?c.multiplyScalar(1/y):c.setScalar(1)
}

// Number the 8.4 m bays from the left return, around the back, to the
// right return. Split each corner fan along its actual 45 degree aisle.
function section(x,z){
  const end=Math.abs(x)-29.4,along=z+17.5
  if(end<=0)return 8+Math.round(x/8.4)
  const side=along<0?(end< -along?3:4):Math.min(8,4+Math.floor(along/8.4))
  return 8+Math.sign(x)*side
}

// The upper-tier shader supplies its own coverage and lighting. Return
// linear RGB at unit luminance, or undefined to leave the plate alone.
export function upholstery(entry,x,z){
  const seats=fabrics(entry)
  if(seats)return swatch(seats[section(x,z)%seats.length])
}

// In Baku the multicolour pattern is on individual pans. In Sochi
// broad stripes are laid across the rake, interrupted at the stairs.
function chairCover(entry,x,y,z,n){
  if(entry.stand==='baku'||entry.stand==='acrobats'){
    const key=Math.round(x*512)+Math.round(z*512)*1523+Math.round(y*512)*193
    return ((Math.imul(key^(key>>>16),0x85ebca6b)>>>8)%n)
  }
  if(entry.stand==='iceberg')return (Math.floor(y*1.24)+section(x,z))%n
  return section(x,z)%n
}

function coverPalettes(palette,kind,entry){
  const seats=fabrics(entry)
  if(!seats)return
  const {smoothstep}=MathUtils
  // Median pan shadows and lit backs in the bowl are about 8 and 33
  // display levels, versus 4 and 21 under the drape. Leave the underside
  // in shadow and protect both silver highlights and bright blue glints.
  const [shadow,body,glint,white]=(kind==='drape'?[4,18,64,134]:[8,27,100,170]).map(i=>linear[i])
  return seats.map(hex=>{
    const dye=swatch(hex).toArray()
    // The normalised dye alone cannot separate white seats from blue
    // ones in Sochi. Keep the original swatch's lightness for that step.
    const gain=entry.stand==='iceberg'?(luminance(...new Color(hex).toArray())>.5?6.5:1.93):
      entry.stand==='baku'||entry.stand==='acrobats'?2.45:
      entry.stand==='skk'?3.1:entry.stand==='pisuerga'?1.82:1
    const cover=palette.slice()
    for(let i=0;i<palette.length;i+=3){
      const light=luminance(palette[i],palette[i+1],palette[i+2])
      const peak=Math.max(2*light,palette[i],palette[i+1],palette[i+2])
      // Retain at least 18% of the original light for the blue in the room.
      const mix=.82*smoothstep(light,shadow,body)*(1-smoothstep(peak,glint,white))
      for(let j=0;j<3;j++){
        const c=palette[i+j]
        cover[i+j]=Math.min(65535,Math.round(c+mix*(light*gain*dye[j]-c)))
      }
    }
    return cover
  })
}

function bank(batch,bytes,material){
  const {vertices,elements,parts}=batch
  const positions=new Float32Array(vertices*3),colors=new Uint16Array(vertices*3)
  const indices=vertices>65535?new Uint32Array(elements):new Uint16Array(elements)
  // A constant UV samples white for the rails and unoccupied seats.
  const coords=material.map&&new Uint16Array(vertices*2)
  let base=0,element=0
  for(const {points,faces,x,y,z,yaw,light,palette,uv,tint} of parts){
    const c=Math.cos(yaw),s=Math.sin(yaw)
    for(let i=0;i<faces.length;i++)indices[element++]=base+faces[i]
    for(let i=0;i<points.length;i+=3){
      const j=3*base+i
      positions[j]=x+c*points[i]+s*points[i+2]
      positions[j+1]=y+points[i+1]
      positions[j+2]=z-s*points[i]+c*points[i+2]
    }
    if(uv){
      for(let i=0;i<uv.length;i++)coords[2*base+i]=Math.round(uv[i]*65535)
      for(let i=0;i<points.length;i+=3)colors.set(tint,3*base+i)
      base+=points.length/3
      continue
    }
    // Each pair of vertices has two little-endian 12-bit palette indices.
    for(let i=0,k=light;i<points.length;i+=6,k+=3){
      const a=3*(bytes[k]|((bytes[k+1]&15)<<8))
      const b=3*((bytes[k+1]>>4)|(bytes[k+2]<<4))
      if(a>=palette.length||b>=palette.length)throw new Error('Invalid seating colour')
      const j=3*base+i
      for(let channel=0;channel<3;channel++){
        colors[j+channel]=palette[a+channel]
        colors[j+3+channel]=palette[b+channel]
      }
    }
    base+=points.length/3
  }
  const geometry=new BufferGeometry()
  geometry.setIndex(new BufferAttribute(indices,1))
  geometry.setAttribute('position',new BufferAttribute(positions,3))
  geometry.setAttribute('color',new BufferAttribute(colors,3,true))
  if(coords)geometry.setAttribute('uv',new BufferAttribute(coords,2,true))
  const mesh=new Mesh(geometry,material)
  mesh.name='Lower seats and rails'
  return mesh
}

export function seating(bytes,kind,entry,gallery,sport){
  if(!(bytes instanceof Uint8Array)||bytes.length<16)throw new Error('Missing seating header')
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  if(data.getUint32(0)!==0x53454131)throw new Error('Unknown seating format')
  const colors=data.getUint16(4,true),shapes=data.getUint16(6,true)
  const vertices=data.getUint32(8,true),elements=data.getUint32(12,true)
  let offset=16+3*colors
  if(!shapes||!colors||colors>4096||offset>bytes.length)throw new Error('Invalid seating header')
  const palette=Uint16Array.from(bytes.subarray(16,offset),c=>linear[c])
  const covers=coverPalettes(palette,kind,entry)
  const spectator=gallery&&spectators(kind,(entry?.year??0)*64+(entry?.edition??0),entry?.stand,sport)
  const batches=new Map()
  let pointsRead=0,indicesRead=0
  for(let shape=0;shape<shapes;shape++){
    if(offset+6>bytes.length)throw new Error('Missing seating prototype')
    const count=data.getUint16(offset,true),length=data.getUint16(offset+2,true)
    const copies=data.getUint16(offset+4,true),record=8+3*count/2
    offset+=6
    if(!count||count%2||count>256||!length||length%3||!copies||
       offset+count*6+length+record*copies>bytes.length){
      throw new Error('Invalid seating prototype')
    }
    const points=new Float32Array(3*count)
    for(let i=0;i<points.length;i++,offset+=2)points[i]=data.getInt16(offset,true)/4096
    const faces=bytes.subarray(offset,offset+length)
    if(faces.some(i=>i>=count))throw new Error('Seating index out of range')
    offset+=length
    // Both poses of competition._chair have two 5×5 sheets with two
    // flange vertices each. SEA1 hardware uses 8, 10, 12 or 180 vertices.
    const chair=count===54
    for(let i=0;i<copies;i++,offset+=record){
      const x=data.getInt16(offset,true)/512,y=data.getInt16(offset+2,true)/512
      const z=data.getInt16(offset+4,true)/512,yaw=data.getInt16(offset+6,true)*Math.PI/32768
      // The tied covers occupy full rows on the long side in Baku.
      // Keep the aisle rails and the seat banks around the corner.
      if(chair&&z< -17&&z> -24.22&&entry?.covers?.some(centre=>
        Math.abs(x-centre)<entry.coverWidth/2+.14))continue
      // Two 8.4 m bays per cell. The DMT camera can cull the other end
      // without per-chair draws, per-frame updates or a custom shader.
      const key=Math.round(x/16.8)+16*Math.floor((z+29.4)/16.8)
      let batch=batches.get(key)
      if(!batch){
        batch={parts:[],vertices:0,elements:0}
        batches.set(key,batch)
      }
      const figure=chair&&spectator&&spectator(x,y,z)
      const shades=chair&&covers?covers[chairCover(entry,x,y,z,covers.length)]:palette
      const part=figure?{...figure,x,y,z,yaw}:{points,faces,x,y,z,yaw,light:offset+8,palette:shades}
      batch.parts.push(part)
      batch.vertices+=part.points.length/3
      batch.elements+=part.faces.length
    }
    pointsRead+=count*copies
    indicesRead+=length*copies
  }
  if(offset!==bytes.length||pointsRead!==vertices||indicesRead!==elements){
    throw new Error('Invalid seating size')
  }
  const root=new Group()
  root.name='Lower tier'
  const material=new MeshBasicMaterial({vertexColors:true,side:DoubleSide,toneMapped:false,fog:false})
  if(gallery){
    material.map=new Texture(gallery)
    material.map.colorSpace=SRGBColorSpace
    material.map.needsUpdate=true
    material.alphaTest=.44
  }
  material.color.setScalar(kind==='drape'?1.03:1.26)
  for(const batch of batches.values())root.add(bank(batch,bytes,material))
  return root
}
