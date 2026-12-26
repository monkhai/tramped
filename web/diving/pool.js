import * as T from 'three'
import {batch, geometry, paint, satin, shadowMap, decal, V} from '../dmt/materials.js'
import {flex, platform, springboard as boardSize} from './takeoff.js'
import {footfalls} from './hurdle.js'

const ink = 0x133c64, blue = 0x1463be, teal = 0x03a3bb, cream = 0xf7f6ee
const solid = color => new T.MeshBasicMaterial({color})
const print = map => new T.MeshBasicMaterial({map})

// One continuous glazed wall. Paint the distant hills into the glass so
// the mullions and the spectator seats still have their own parallax.
function windows() {
  return paint(2048,512,(c,w,h,random) => {
    const sky = c.createLinearGradient(0,0,0,h)
    sky.addColorStop(0,'#6ab5e3')
    sky.addColorStop(.66,'#effbff')
    sky.addColorStop(1,'#fff7d7')
    c.fillStyle = sky
    c.fillRect(0,0,w,h)
    for (let j=0; j<3; j++) {
      c.fillStyle = ['#c0dbe5','#98c3d4','#7ab4c3'][j]
      c.beginPath()
      c.moveTo(0,h)
      for (let x=0; x<=w; x+=4) {
        const y = 332 + 63*j + 53*Math.sin(x*.011+j*3) + 20*Math.cos(x*.033+j) + 6*random()
        c.lineTo(x,y)
      }
      c.lineTo(w,h)
      c.fill()
    }
    for (let i=0; i<40; i++) {
      c.fillStyle = 'rgba(255,255,255,' + random()*.2 + ')'
      c.fillRect(i*w/40,0,w/40,h)
    }
  })
}

function banner() {
  return paint(1536,192,(c,w,h) => {
    const wash = c.createLinearGradient(0,0,w,h)
    wash.addColorStop(0,'#102d70')
    wash.addColorStop(.48,'#195bb4')
    wash.addColorStop(1,'#04acb9')
    c.fillStyle = wash
    c.fillRect(0,0,w,h)
    for (let i=0; i<13; i++) {
      c.strokeStyle = '#65e4f644'
      c.lineWidth = 3
      c.beginPath()
      c.moveTo(0,36+i*9)
      c.bezierCurveTo(390,330-i*5,740,22-i*12,w,216-i*9)
      c.stroke()
    }
    c.fillStyle = '#fffaf0'
    c.font = 'italic 1000 106px Helvetica Neue,Arial,sans-serif'
    c.textAlign = 'center'
    c.fillText('TRAMPED',w/2,134)
  })
}

function deck(root) {
  const tiles = paint(512,512,(c,w,h,random) => {
    c.fillStyle = '#91b2c2'
    c.fillRect(0,0,w,h)
    for (let i=0; i<w; i+=32) for (let j=0; j<h; j+=32) {
      const value = Math.round(2 + random()*12)
      c.fillStyle = 'rgb('+(205+value)+','+(222+value)+','+(226+value)+')'
      c.fillRect(i,j,31,31)
    }
  })
  tiles.wrapS = tiles.wrapT = T.RepeatWrapping
  const surface = print(tiles)
  function floor(x,z,w,d) {
    const g = new T.PlaneGeometry(w,d).rotateX(-Math.PI/2).translate(x,.12,z)
    const {position,uv} = g.attributes
    for (let i=0;i<uv.count;i++) uv.setXY(i,position.getX(i)/8,position.getZ(i)/8)
    geometry(root,g,surface,false)
  }
  floor(-28,0,50,36)
  floor(22,-15,50,6)
  const shade = shadowMap()
  decal(root,shade,9,4.5,-5.2,.126,-.4,-Math.PI/2,.42)
  for (let i=0;i<10;i++) decal(root,shade,1.8,1,2.5*i,.126,-12.55,-Math.PI/2,.54)
}

export function hall(scene) {
  const root = new T.Group()
  scene.add(root)
  const {box, rod, tube, add, flush} = batch(root)
  const white = solid(0xf1f4ef), stone = solid(0xb5ccd8), steel = satin(0x97b3c1)
  const navy = solid(ink), edge = solid(blue), stripe = solid(teal)
  const glass = print(windows()), branding = print(banner())
  // Coping, overflow gutter and the far row of starting blocks.
  box(0,-4.7,0,130,.2,130,solid(0x136194))
  deck(root)
  box(19,-2.3,-12.05,44,4.82,.1,edge)
  box(-3.05,-2.3,3,.1,4.82,30,edge)
  box(19,.082,-12.04,44,.12,.11,white)
  box(19,.124,-12.25,44,.02,.14,stone)
  box(-3.04,.082,3,.11,.12,30,white)
  box(-3.25,.124,3,.14,.02,30,stone)
  for (const z of [-8.4,-7.8]) {
    tube([new V(-3.56,.12,z),new V(-3.56,.62,z),new V(-3.43,.76,z),
      new V(-3.01,.76,z),new V(-2.84,.52,z),new V(-2.84,-1.45,z)],.034,steel,32)
  }
  for (let j=0;j<5;j++) box(-2.84,.18-.34*j,-8.1,.12,.045,.61,steel)
  for (let i=0; i<10; i++) {
    const x = 2.5*i
    box(x,.33,-12.5,.38,.45,.4,stone)
    box(x,.615,-12.43,.62,.14,.72,white)
    box(x,.696,-12.43,.63,.04,.73,edge)
    box(x,.38,-12.29,.23,.30,.025,navy)
    for (const s of [-1,1]) rod(new V(x+s*.23,.46,-12.1),new V(x+s*.23,.24,-12.1),.018,steel)
  }
  // The spectator tiers below the glazing are kept low contrast behind the diver.
  const seats = [0x14548a,0x1b689f,0x1c78a1,0x2686a7,0x166498].map(color => satin(color))
  box(0,1,-15.2,110,1.9,.4,navy)
  box(0,1.9,-14.98,110,.12,.16,stripe)
  for (let j=0; j<7; j++) {
    const y = 1.96+j*.43, z = -15.45-j*.74
    box(0,y,z,110,.43,.86,stone)
    box(0,y+.18,z+.42,110,.035,.03,white)
    for (let i=-65; i<66; i++) {
      if (Math.abs(i)%12 < 2) continue
      const seat = seats[Math.abs((i*7+j*37+i*j)%seats.length)]
      box(i*.62,y+.43,z,.5,.4,.095,seat)
      box(i*.62,y+.28,z+.14,.5,.078,.36,seat)
      box(i*.62,y+.235,z+.145,.51,.025,.39,navy)
    }
  }
  for (let i=-3; i<=3; i++) {
    add(new T.PlaneGeometry(17,1.85).translate(i*17+4,1,-14.97), branding)
  }
  box(0,5.34,-20.65,110,.64,.55,navy)
  box(0,5.68,-20.35,110,.11,.22,stripe)
  add(new T.PlaneGeometry(110,13).translate(0,12,-21.2),glass)
  const frame = satin(0xe6eef0)
  for (let x=-47.6; x<50; x+=2.4) {
    box(x,12,-21,.095,13,.10,stone)
    if (Math.round((x+26)/2.4)%3 !== 0) continue
    box(x,11.5,-20.5,.26,13,1.1,frame)
    // End the roof at the dive plane. In portrait the Follow camera
    // backs up above the rafters at the top of a platform dive.
    box(x,17.55,-10.5,.3,.82,21,frame)
    rod(new V(x,11,-20.1),new V(x,17.25,-15),.115,frame)
  }
  for (const y of [8,10.5,13,15.5]) box(0,y,-21,110,.08,.14,stone)
  box(0,18,-11,110,.14,22,white)
  const wood = solid(0xe4c5a2)
  for (let z=-20; z<0; z+=1.6) box(0,17.84,z,110,.27,.76,wood)
  flush()
  root.traverse(obj => {obj.castShadow = obj.receiveShadow = false})
}

function plaque(height) {
  return print(paint(512,128,(c,w,h) => {
    c.fillStyle = '#113762'
    c.fillRect(0,0,w,h)
    c.fillStyle = '#ffbb4b'
    c.fillRect(w-14,0,14,h)
    c.fillStyle = '#f6f7ef'
    c.textAlign = 'right'
    c.font = 'italic 900 94px Helvetica Neue,Arial,sans-serif'
    c.fillText(height+' m',w-43,98)
    for (let i=0; i<3; i++) {
      c.fillStyle = i===2 ? '#79eff1' : '#438bb6'
      c.beginPath()
      c.moveTo(32+i*29,99)
      c.lineTo(66+i*29,30)
      c.lineTo(84+i*29,30)
      c.lineTo(50+i*29,99)
      c.fill()
    }
  }))
}

// The entire board bends, including the thin underside and the end cap.
function springboard(root) {
  const {length,thickness,width} = boardSize
  const board = new T.BoxGeometry(length,thickness,width,48).translate(-length/2,-thickness/2,0)
  // Paint the beats onto the flexible mesh so the stripes stay under
  // each planted foot in every camera, including a side-on replay.
  const map = paint(1024,8,(c,w,h) => {
    c.fillStyle = '#5dc8bd'
    c.fillRect(0,0,w,h)
    function band(x,width,color) {
      c.fillStyle = color
      c.fillRect(w*(1+(x-width/2)/length),0,width*w/length,h)
    }
    const [first,second,plant] = footfalls
    band(first,.045,'#e3fff7')
    band(second,.045,'#e3fff7')
    band(plant,.32,'#103d54')
    band(plant,.26,'#83f3d4')
    band(plant,.045,'#ffffff')
  })
  const surface = geometry(root,board,satin(0xffffff,{map}))
  const points = board.attributes.position
  for (let i=0; i<points.count; i++) board.attributes.uv.setX(i,1+points.getX(i)/length)
  const rest = points.array.slice()
  const weights = Array.from({length:points.count}, (_,i) => flex(points.getX(i)))
  surface.frustumCulled = false
  let previous
  return depth => {
    if (depth === previous) return
    previous = depth
    for (let i=0; i<points.count; i++) points.setY(i,rest[3*i+1]-depth*weights[i])
    points.needsUpdate = true
    board.computeVertexNormals()
  }
}

export function tower(scene, start) {
  const {height, spring} = start
  const root = new T.Group()
  scene.add(root)
  const {box, rod, tube, add, flush} = batch(root)
  const white = satin(cream), trim = satin(blue), dark = satin(ink), steel = satin(0xb3c8cd,{metalness:.26})
  const offset = spring ? -2.56 : 0
  const top = height - (spring ? .32 : 0)
  const width = spring ? 1.64 : platform.width
  // Taper the front of the cantilever and keep the support clear of the water.
  const pillar = top-.31
  box(-4.65,pillar/2,0,1.31,pillar,1.46,white,.06)
  box(-4.65,pillar/2,.74,.66,pillar,.065,trim)
  box(-4.65,pillar/2,.78,.10,pillar,.04,dark)
  if (spring && top>2) box(-3.66,top-1.03,0,2.1,.46,1.34,white,.06,.79)
  if (!spring) box(-3.28,top-1.46,0,3.26,.46,1.34,white,.06,.79)
  const deckX = (offset-platform.length)/2
  box(deckX,top-.2,0,platform.length+offset,platform.thickness-.04,width,white,.04)
  box(deckX,top-.04,0,platform.length+offset,.08,width+.015,trim,.014)
  box(-3.54+offset/2,top-.39,0,6.7+offset,.07,width-.26,dark,.022)
  add(new T.PlaneGeometry(1.12,.28).translate(offset-.588,top-.204,width/2+.002),plaque(height))
  for (const s of [-1,1]) {
    const z = s*(width/2-.075)
    const railEnd = offset - (spring ? .13 : 1.53)
    for (let x=railEnd; x>-7; x-=1.34) {
      rod(new V(x,top,z),new V(x,top+.94,z),.031,steel)
      box(x,top+.025,z,.136,.05,.12,dark,.014)
    }
    for (const above of [.46,.94]) {
      tube([new V(-7,top+above,z),new V(railEnd-.13,top+above,z),
        new V(railEnd-.025,top+above-.022,z),new V(railEnd,top+above-.14,z)],.032,steel,36)
    }
  }
  if (spring) {
    box(-3.7,height-.23,0,2.1,.16,.43,white,.025)
    rod(new V(-2.8,height-.15,-.34),new V(-2.8,height-.15,.34),.08,dark,24)
    for (const z of [-.32,.32]) {
      box(-2.8,height-.23,z,.3,.18,.08,steel,.022)
      rod(new V(-2.8,height-.15,z),new V(-2.8,height-.15,1.3*z),.047,steel)
    }
  }
  if (!spring) {
    for (const s of [-1,1]) box(-3.55,top+.001,s*(width/2-.045),7,.003,.025,white)
    box(-.085,top+.001,0,.024,.003,width-.11,white)
  }
  flush()
  if (!spring) return () => {}
  const hinge = new T.Group()
  hinge.position.y = height
  root.add(hinge)
  return springboard(hinge)
}
