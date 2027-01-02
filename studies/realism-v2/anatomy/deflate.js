import {BufferAttribute, BufferGeometry, Vector3} from 'three'
import {unpackAthlete} from '../../../web/cast/unpack.js'
import {capsuleLayout, clamp, smooth} from './skeleton-v2.js'

const SIN = Math.sin(7 * Math.PI / 180), COS = Math.cos(7 * Math.PI / 180)
const SIN_ARM = Math.sin(36 * Math.PI / 180), COS_ARM = Math.cos(36 * Math.PI / 180)
const WAIST_NORM = Math.hypot(.105,1,.010)
const TAU = 2 * Math.PI
const bell = x => Math.exp(-x*x)
const waist = (x,y,z) => .141 - y - .105*x + .010*z

// Chart coordinates and millimetre depths from slacks.py.
const YOKE = [
  [
    [38, 31, 56, 116, -5, 11, 3.5],
    [96, 34, 63, 145, 5, 13, 4.8],
    [115, 33, 101, 95, 1, 10, 3],
    [168, 31, 185, 110, -3, 11, 3.2],
    [293, 30, 308, 96, 4, 12, 2.7],
    [10, 196, 119, 156, 6, 14, 5.6],
    [14, 219, 92, 207, -5, 11, 4],
    [222, 162, 357, 258, 13, 15, 6],
    [270, 232, 369, 285, 6, 12, 4.6],
  ],
  [
    [20, 34, 14, 113, 3, 10, 2.8],
    [63, 30, 40, 141, 4, 12, 4.2],
    [77, 32, 74, 95, -3, 10, 2.5],
    [142, 32, 124, 124, 4, 11, 3.9],
    [236, 32, 259, 93, -2, 12, 3.1],
    [15, 158, 109, 134, -3, 14, 4.8],
    [8, 194, 118, 179, -6, 13, 5.5],
    [30, 220, 93, 217, -3, 11, 3.8],
    [242, 176, 381, 258, 10, 14, 6.5],
    [218, 214, 334, 283, 7, 13, 4.5],
  ],
]
const LEG = [
  [
    [89, 123, 171, 408, 8, 17, 5],
    [142, 146, 206, 302, -5, 14, 3.4],
    [-81, 303, 34, 245, 8, 13, 3.9],
    [-65, 378, 44, 339, 10, 13, 5],
    [32, 443, 132, 387, 9, 13, 4.5],
    [170, 353, 301, 434, 16, 14, 5.3],
    [198, 423, 289, 465, 9, 11, 4],
    [-63, 482, 67, 448, 12, 15, 6.8],
    [39, 501, 131, 479, 4, 12, 4.3],
    [-42, 576, 85, 525, 10, 14, 5.7],
    [107, 492, 155, 705, -9, 17, 3.8],
    [-88, 598, 16, 664, 8, 15, 5.6],
    [5, 711, 82, 660, 7, 13, 5.8],
    [125, 649, 207, 727, 9, 14, 4.2],
    [-87, 707, 39, 744, 9, 13, 6.4],
    [31, 777, 143, 728, -4, 12, 6.3],
    [174, 775, 285, 747, 8, 13, 5.4],
    [-52, 793, 49, 772, 5, 11, 5.1],
    [88, 797, 191, 782, 7, 11, 5.2],
  ],
  [
    [73, 135, 154, 355, 9, 15, 4.2],
    [129, 201, 191, 402, 4, 17, 5.4],
    [-73, 274, 26, 238, -5, 12, 3],
    [-61, 361, 33, 307, 9, 14, 4.7],
    [-71, 405, 51, 385, 10, 11, 4.8],
    [143, 327, 271, 422, 12, 14, 5.1],
    [159, 392, 267, 451, 10, 12, 4.7],
    [7, 436, 130, 486, 11, 15, 7.2],
    [41, 487, 101, 519, 6, 12, 5.3],
    [-84, 518, 12, 535, 7, 14, 5.1],
    [26, 528, -47, 663, -5, 15, 4.1],
    [147, 519, 169, 704, -9, 16, 3.4],
    [4, 659, 97, 602, -5, 13, 5.4],
    [-78, 650, 12, 704, 8, 14, 6.2],
    [59, 718, 141, 664, 9, 14, 4.6],
    [-37, 748, 72, 726, 9, 12, 5.7],
    [168, 715, 261, 775, 5, 13, 5.3],
    [-78, 762, 20, 787, 5, 11, 5.8],
    [48, 790, 169, 758, 8, 12, 6.7],
    [137, 801, 236, 785, 4, 11, 4.5],
  ],
]

// Pre-bin the finite span of each fold and its Gaussian support.
// A cutoff at |q|=9 omits less than 10^-18 m of relief.
function compileChart(chart) {
  return chart.map(pattern => {
    const bins = Array.from({length:4096}, () => [])
    for (const [x,y,ex,ey,bow,width,depth] of pattern) {
      const a=ex-x, b=ey-y, length=Math.hypot(a,b), inverse=1/length
      const extent=Math.abs(bow)+9.2*width
      const row=[x,y,a,b,inverse*inverse,inverse,bow,width,depth]
      const reach=8*(Math.abs(a)+Math.abs(b))
      const u0=Math.max(0,Math.floor((Math.min(x,ex)-extent+256)/16))
      const u1=Math.min(63,Math.floor((Math.max(x,ex)+extent+256)/16))
      const v0=Math.max(0,Math.floor((Math.min(y,ey)-extent)/16))
      const v1=Math.min(63,Math.floor((Math.max(y,ey)+extent)/16))
      for (let v=v0; v<=v1; v++) for (let u=u0; u<=u1; u++) {
        const du=16*u-248-x, dv=16*v+8-y
        const along=du*a+dv*b, across=dv*a-du*b
        if (along+reach>0 && along-reach<length*length && Math.abs(across)<extent*length+reach)
          bins[64*v+u].push(row)
      }
    }
    return bins
  })
}

const legChart=compileChart(LEG), yokeChart=compileChart(YOKE)

function tucks(u,v,chart) {
  const rowIndex=Math.floor(v/16), column=Math.floor((u+256)/16)
  if (rowIndex<0 || rowIndex>63 || column<0 || column>63) return 0
  const rows=chart[64*rowIndex+column]
  let h = 0
  for (let i=0; i<rows.length; i++) {
    const row = rows[i]
    const du = u-row[0], dv = v-row[1]
    const t = (du*row[2]+dv*row[3])*row[4]
    if (t <= 0 || t >= 1) continue
    const curve = 4*t*(1-t)
    const cross = (dv*row[2]-du*row[3])*row[5]
    const q = (cross-row[6]*curve)/(row[7]*(.68+.24*curve+.16*t))
    if (q > -9 && q < 9) h += row[8]*curve*curve*(.52*bell((q+1.3)/1.24)-bell(q/.86))
  }
  return .001*h
}

function prepareLeg(d,hem,panel,row) {
  const calf=smooth(d,.406,.555)*(1-smooth(d,.615,.860))
  const gather=smooth(d,.755,.817)
  row[0]=.011*(1-smooth(d,.205,.455))-.020*calf
  row[1]=1/(.108-.032*smooth(d,.125,.480)-.018*smooth(d,.557,.745)-.010*gather)
  const breadth=.087-.027*smooth(d,.12,.46)+.002*bell((d-.56)/.074)
    -.011*smooth(d,.57,.786)-.008*gather
  row[2]=1/breadth
  row[3]=breadth+.002
  row[4]=1000*d
  row[5]=10+3*Math.sin(9*d)
  row[6]=.34*bell((d-.313)/.152)
  row[7]=smooth(d,.428,.321)
  row[8]=smooth(hem,.016,.041)
  row[9]=.00235*bell((hem-.039)/.032)
  row[10]=panel*1.4+18*d
  row[11]=19*d
  row[12]=.0027*bell((hem-.008)/.006)-.0017*bell((hem-.017)/.004)
  row[13]=smooth(hem,-.010,.008)
  row[14]=panel
}

function legOffset(x,z,row,folded,out) {
  const fx=x-row[0], ux=z-row[3]
  const radius=Math.max(.020,Math.sqrt(fx*fx+ux*ux))
  const f=fx/radius, u=ux/radius
  const a=f*row[1], b=u*row[2]
  const cut=1/Math.max(1,Math.sqrt(a*a+b*b))
  const gap=cut-radius-.003
  let ease=.003+.43*(gap+Math.sqrt(gap*gap+.004**2))
  const excess=ease-.024
  ease-=.5*(excess+Math.sqrt(excess*excess+.003**2))
  if (folded) {
    let angle=Math.atan2(u,f)
    if (angle< -Math.PI/2) angle+=TAU
    const arc=80*angle
    const folds=tucks(arc,row[4],legChart[row[14]])+.0013*bell((arc-row[5])/11)
    const tension=(.16+row[6]*bell(arc/117))*row[7]
    const bunch=Math.sin(.253*arc+row[10])+.52*Math.sin(.443*arc-row[11])
    ease+=(1.30-tension)*folds*row[8]+bunch*row[9]
  }
  ease+=row[12]
  let lateral=ease*u
  lateral+=.004*Math.log1p(Math.exp((.0008-z-lateral)/.004))
  out[0]=row[13]*ease*f
  out[1]=row[13]*lateral
}

function slacksOffset(x,y,z,sign,front,back,folded,bridgeLimit,out,section) {
  // z is mirrored into the right-side cutting frame for either panel.
  const uz = z*sign
  const ly = COS*y-SIN*(uz-.078), lz = .078+SIN*y+COS*(uz-.078)
  const d = -ly, hem = ly+.824, belt = waist(x,y,z)/WAIST_NORM
  const leg = smooth(d,.067,.194), panel = sign > 0 ? 1 : 0
  let dx = 0, dy = 0, dz = 0
  if (leg < 1 && belt > -.009) {
    const span = (1-smooth(uz,.030,.128))*smooth(y,-.142,-.033)*(1-smooth(y,.038,.103))
    const target = (x > 0 ? front : back)*(1-.34*(uz/.160)**2)
    const bridge = Math.min(bridgeLimit,span*smooth(Math.abs(x),.012,.076)*(x > 0 ? .92 : .68))
    const drop = -.017*bell(uz/.054)*bell((y+.073)/.066)
    const lateral = .76*uz, anterior = x-.005
    const radius = Math.sqrt(lateral*lateral+anterior*anterior)
    const angle = folded ? Math.atan2(lateral,anterior) : 0
    const folds = folded ? tucks(130*angle,1000*belt,yokeChart[panel])*smooth(uz,.004,.020) : 0
    let ease = .0035+.0048*smooth(belt,.034,.096)
    ease += .002*bell((belt-.005)/.008)-.0014*bell((belt-.019)/.009)
    ease += .0017*bell((belt-.032)/.007)+1.32*folds*smooth(belt,.033,.047)
    ease *= smooth(belt,-.009,.007)*smooth(radius,.010,.072)/Math.max(1e-12,radius)
    dx = (ease*anterior+bridge*(target-x))*(1-leg)
    dy = drop*(1-leg)
    dz = ease*lateral*(1-leg)
  }
  if (leg > 0 && hem > -.010) {
    prepareLeg(d,hem,panel,section)
    legOffset(x,lz,section,folded,out)
    dx+=leg*out[0]
    dy+=leg*SIN*out[1]
    dz+=leg*COS*out[1]
  }
  out[0] = dx
  out[1] = dy
  out[2] = dz*sign
}

function cloneSurface(geometry) {
  // BufferGeometry.clone serializes userData, including DataTexture.
  // Copy attributes directly and share the original GPU sculpt texture.
  const result = new BufferGeometry()
  result.setIndex(geometry.index.clone())
  for (const [name,attr] of Object.entries(geometry.attributes)) result.setAttribute(name,attr.clone())
  result.userData = {...geometry.userData}
  result.boundingSphere = geometry.boundingSphere?.clone() ?? null
  result.boundingBox = geometry.boundingBox?.clone() ?? null
  return result
}

function neighbors(index, count) {
  const starts = new Uint32Array(count+1), adjacent = new Uint32Array(index.length)
  for (let i=0; i<index.length; i++) starts[index[i]+1]++
  for (let i=1; i<=count; i++) starts[i] += starts[i-1]
  const cursors = starts.slice()
  for (let i=0; i<index.length; i+=3) {
    const a=index[i], b=index[i+1], c=index[i+2]
    adjacent[cursors[a]++] = b
    adjacent[cursors[b]++] = c
    adjacent[cursors[c]++] = a
  }
  return {starts,adjacent}
}

function curvature(p,index,adjacency) {
  const lap = new Float32Array(p.length), area = new Float32Array(p.length/3)
  function edge(i,j,w) {
    const x = (p[j]-p[i])*w, y = (p[j+1]-p[i+1])*w, z = (p[j+2]-p[i+2])*w
    lap[i]+=x; lap[i+1]+=y; lap[i+2]+=z
    lap[j]-=x; lap[j+1]-=y; lap[j+2]-=z
  }
  for (let k=0; k<index.length; k+=3) {
    const ai=index[k], bi=index[k+1], ci=index[k+2], a=3*ai, b=3*bi, c=3*ci
    const ux=p[b]-p[a], uy=p[b+1]-p[a+1], uz=p[b+2]-p[a+2]
    const vx=p[c]-p[a], vy=p[c+1]-p[a+1], vz=p[c+2]-p[a+2]
    const cx=uy*vz-uz*vy, cy=uz*vx-ux*vz, cz=ux*vy-uy*vx
    const twice=Math.sqrt(cx*cx+cy*cy+cz*cz)
    if (twice <= 1e-13) continue
    const dot=ux*vx+uy*vy+uz*vz
    edge(b,c,dot/twice)
    edge(c,a,(ux*ux+uy*uy+uz*uz-dot)/twice)
    edge(a,b,(vx*vx+vy*vy+vz*vz-dot)/twice)
    const share=twice/6
    area[ai]+=share; area[bi]+=share; area[ci]+=share
  }
  let values = new Float32Array(area.length), pass = new Float32Array(area.length)
  for (let i=0,j=0; i<area.length; i++,j+=3) {
    const x=lap[j], y=lap[j+1], z=lap[j+2]
    values[i]=Math.min(180,.5*Math.sqrt(x*x+y*y+z*z)/Math.max(area[i],1e-12))
  }
  const {starts, adjacent} = adjacency
  for (const amount of [.40,-.42,.40,-.42]) {
    for (let i=0; i<area.length; i++) {
      const a=starts[i], b=starts[i+1]
      let sum=0
      for (let k=a; k<b; k++) sum+=values[adjacent[k]]
      pass[i]=b>a ? values[i]+amount*(sum/(b-a)-values[i]) : values[i]
    }
    const swap=values
    values=pass
    pass=swap
  }
  return values
}

function fittedCapsules(female) {
  const xy = new Vector3(1,0,0)
  const fit = capsuleLayout(female)
  const origins = Array.from({length:17}, () => new Vector3())
  const angles = new Float32Array(17)
  origins[1].y=.155
  origins[3].y=.37
  origins[4].y=.59
  for (let i=0; i<2; i++) {
    const s=1-2*i, a=5+6*i, l=a+3
    angles[a]=angles[a+1]=angles[a+2]=-s*36*Math.PI/180
    angles[l]=angles[l+1]=angles[l+2]=-s*7*Math.PI/180
    origins[a].set(0,.53,s*.188)
    origins[a+1].set(0,-.30,0).applyAxisAngle(xy,angles[a]).add(origins[a])
    origins[l].set(0,0,s*.078)
    origins[l+1].set(0,-.445,-s*.021).applyAxisAngle(xy,angles[l]).add(origins[l])
    origins[l+2].set(0,-.43,-s*.016).applyAxisAngle(xy,angles[l]).add(origins[l+1])
  }
  return fit.map(({bone,a,b,r0,r1}) => {
    a.applyAxisAngle(xy,angles[bone]).add(origins[bone])
    b.applyAxisAngle(xy,angles[bone]).add(origins[bone]).sub(a)
    const length=b.length(), dr=r1-r0
    return [a.x,a.y,a.z,b.x,b.y,b.z,1/(length*length),r0,dr,
      dr/(length*Math.sqrt(Math.max(1e-12,length*length-dr*dr)))]
  })
}

function region(x,y,z,arm,ly,ay) {
  const side = z > 0 ? 0 : 1
  if (arm > .47) return (ay > .44 ? 5 : ay > .229 ? 7 : 9)+side
  if (ly < -.10) return (ly > -.218 ? 11 : ly > -.445 ? 13 : ly > -.80 ? 15 : 17)+side
  if (y < .045 && x < -.052) return 19+side
  if (y < .045 && x > .040) return 21+side
  if (y > .688) return 4
  if (y > .553) return 3
  if (y > .275) return x > .079 && Math.abs(z) < .065 ? 23 : 2
  return y > .126 ? 1 : 0
}

function capsuleDistance(row,x,y,z) {
  const dx=x-row[0], dy=y-row[1], dz=z-row[2]
  const h=(dx*row[3]+dy*row[4]+dz*row[5])*row[6]
  const u=dx-h*row[3], w=dy-h*row[4], q=dz-h*row[5]
  const axisDistance=Math.sqrt(u*u+w*w+q*q)
  const t=clamp(h+axisDistance*row[9])
  const a=dx-t*row[3], b=dy-t*row[4], d=dz-t*row[5]
  return Math.sqrt(a*a+b*b+d*d)-row[7]-t*row[8]
}

function capsuleCell(cells,fit,cx,cy,cz) {
  const key=(cx+64)*16384+(cy+64)*128+cz+64
  let ids=cells.get(key)
  if (ids) return ids
  const x=(cx+.5)/16, y=(cy+.5)/16, z=(cz+.5)/16
  const distance=fit.map(row=>capsuleDistance(row,x,y,z))
  const ordered=distance.slice().sort((a,b)=>a-b)
  // Distances are 1-Lipschitz. Even when the nearest capsule is
  // excluded, this bound retains every possible top-four candidate.
  const range=ordered[4]+Math.sqrt(3)/16
  ids=Uint8Array.from(distance.flatMap((d,i)=>d<=range ? [i] : []))
  cells.set(key,ids)
  return ids
}

function attributes(geometry,female,adjacency,updated) {
  const {position,cut,castIndex,castWeight} = geometry.attributes
  const p=position.array, n=position.count, c=cut.array
  const index=geometry.index.array
  const k=curvature(p,index,adjacency ?? neighbors(index,n))
  const skin=updated ? geometry.attributes.aSkinGeom.array : new Float32Array(2*n)
  const capIds=updated ? geometry.attributes.aCapNeighbors.array : new Float32Array(4*n)
  const mask=updated ? geometry.attributes.aAnatMask.array : new Float32Array(4*n)
  const fit=fittedCapsules(female), nearest=new Float64Array(4), cells=new Map()
  for (let i=0,j=0; i<n; i++,j+=3) {
    skin[2*i]=Math.max(0,k[i])
    if (updated && !updated[i]) continue
    const v=4*i, x=p[j], y=p[j+1], z=p[j+2], az=Math.abs(z), arm=c[v+2]
    const ly=COS*y-SIN*(az-.078), lz=.078+SIN*y+COS*(az-.078)
    const ay=.53+COS_ARM*(y-.53)-SIN_ARM*(az-.188)
    const armZ=.188+SIN_ARM*(y-.53)+COS_ARM*(az-.188)
    const id=region(x,y,z,arm,ly,ay)
    let finger=0
    if (arm > .5 && ay < .015)
      for (let t=0; t<4; t++) {
        const bone=castIndex.array[v+t]
        if (bone>=17 && bone<47) finger+=castWeight.getComponent(i,t)
      }
    const web=smooth(ay,-.052,-.120)*smooth(ay,-.206,-.150)*smooth(arm,.6,.92)
    const ears=smooth(az,.064,.092)*smooth(y,.665,.714)*smooth(y,.821,.775)
    const achilles=smooth(ly,-.872,-.846)*smooth(ly,-.686,-.729)*smooth(-x,.028,.054)
      *smooth(Math.abs(lz-.045),.048,.015)
    skin[2*i+1]=clamp(Math.max(finger,web*.90,ears,achilles*.82))

    const ridge = smooth(x,.016,.042)*smooth(Math.abs(lz-(.057-.034*smooth(-ly,.46,.83))),.030,.013)
    const knee = smooth(Math.abs(ly+.434),.054,.022)*smooth(x,.015,.042)
      *smooth(Math.abs(lz-.057),.051,.027)
    const shin = ridge*smooth(ly,-.875,-.833)*smooth(ly,-.453,-.493)
    const ankle = smooth(Math.abs(ly+.865),.039,.016)
    const elbow = smooth(-x,.011,.034)*smooth(Math.abs(ay-.228),.040,.016)
    const wrist = smooth(Math.abs(ay+.025),.025,.010)
    const acromion = smooth(Math.abs(ay-.521),.049,.022)*smooth(armZ,.187,.219)
    const clavicle = smooth(Math.abs(y-.537-.14*az),.019,.008)*smooth(x,.019,.044)
      *smooth(az,.005,.031)*smooth(az,.186,.144)
    const asis = smooth(Math.abs(y-.021),.045,.018)*smooth(Math.abs(az-.112),.038,.014)
      *smooth(x,.023,.056)
    const bonePin = clamp(Math.max(
      arm>.28 ? Math.max(elbow,wrist,acromion,finger)*smooth(arm,.28,.6) : 0,
      arm<.25 && ly<-.38 ? Math.max(knee,shin,ankle) : 0,
      arm<.6 ? Math.max(clavicle,asis) : 0,
      smooth(y,.676,.703)*(1-ears)))
    const crease=arm>.5 ? smooth(Math.abs(ay-.230),.025,.060)
      : ly<-.14 ? smooth(Math.abs(ly+.445),.025,.065) : smooth(Math.abs(ly+.030),.025,.070)
    mask[v]=bonePin
    mask[v+1]=crease*(1-bonePin)
    mask[v+2]=id
    mask[v+3]=c[v]>0 ? (!female && ly<-.16 ? 1 : .61) : 0

    nearest.fill(Infinity)
    const candidates=capsuleCell(cells,fit,Math.floor(16*x),Math.floor(16*y),Math.floor(16*z))
    for (let k=0; k<candidates.length; k++) {
      const t=candidates[k]
      if (t===id) continue
      const distance=capsuleDistance(fit[t],x,y,z)
      if (distance>=nearest[3]) continue
      let slot=3
      while (slot>0 && distance<nearest[slot-1]) {
        nearest[slot]=nearest[slot-1]
        capIds[v+slot]=capIds[v+slot-1]
        slot--
      }
      nearest[slot]=distance
      capIds[v+slot]=t
    }
  }
  geometry.setAttribute('aSkinGeom',new BufferAttribute(skin,2))
  geometry.setAttribute('aCapNeighbors',new BufferAttribute(capIds,4))
  geometry.setAttribute('aAnatMask',new BufferAttribute(mask,4))
}

export function unpackCastGeometry(bytes, female) {
  const geometry=unpackAthlete(bytes, female)
  attributes(geometry,female)
  return geometry
}

function taubinYoke(p,mask,{starts,adjacent}) {
  const copy=new Float32Array(p.length)
  for (const gain of [.4,-.42,.4,-.42]) {
    copy.set(p)
    for (let i=0,j=0; i<mask.length; i++,j+=3) {
      if (!mask[i]) continue
      const a=starts[i], b=starts[i+1]
      if (a===b) continue
      let x=0,y=0,z=0
      for (let k=a; k<b; k++) {
        const at=3*adjacent[k]
        x+=copy[at]; y+=copy[at+1]; z+=copy[at+2]
      }
      const amount=gain*mask[i]
      p[j]+=amount*(x/(b-a)-copy[j])
      p[j+1]+=amount*(y/(b-a)-copy[j+1])
      p[j+2]+=amount*(z/(b-a)-copy[j+2])
    }
  }
}

function surfaceNormals(geometry) {
  const p=geometry.attributes.position.array, tris=geometry.index.array
  const attr=geometry.attributes.normal, n=attr.array
  n.fill(0)
  for (let k=0; k<tris.length; k+=3) {
    const a=3*tris[k], b=3*tris[k+1], c=3*tris[k+2]
    const ux=p[b]-p[a], uy=p[b+1]-p[a+1], uz=p[b+2]-p[a+2]
    const vx=p[c]-p[a], vy=p[c+1]-p[a+1], vz=p[c+2]-p[a+2]
    const x=uy*vz-uz*vy, y=uz*vx-ux*vz, z=ux*vy-uy*vx
    n[a]+=x; n[a+1]+=y; n[a+2]+=z
    n[b]+=x; n[b+1]+=y; n[b+2]+=z
    n[c]+=x; n[c+1]+=y; n[c+2]+=z
  }
  for (let i=0; i<n.length; i+=3) {
    const x=n[i], y=n[i+1], z=n[i+2]
    const reciprocal=1/Math.sqrt(Math.max(1e-30,x*x+y*y+z*z))
    n[i]*=reciprocal; n[i+1]*=reciprocal; n[i+2]*=reciprocal
  }
  attr.needsUpdate=true
}

function triangleAlignment(rest,p,a,b,c) {
  const x=rest[b]-rest[a], y=rest[b+1]-rest[a+1], z=rest[b+2]-rest[a+2]
  const u=rest[c]-rest[a], v=rest[c+1]-rest[a+1], w=rest[c+2]-rest[a+2]
  const dx=p[b]-p[a], dy=p[b+1]-p[a+1], dz=p[b+2]-p[a+2]
  const du=p[c]-p[a], dv=p[c+1]-p[a+1], dw=p[c+2]-p[a+2]
  return (y*w-z*v)*(dy*dw-dz*dv)+(z*u-x*w)*(dz*du-dx*dw)+(x*v-y*u)*(dx*dv-dy*du)
}

function preserveWinding(rest,p,index,active) {
  const flagged = new Uint8Array(p.length/3)
  for (let pass=0; pass<=12; pass++) {
    let flips=0
    flagged.fill(0)
    for (let i=0; i<index.length; i+=3) {
      const a=index[i], b=index[i+1], c=index[i+2]
      if (!(active[a] || active[b] || active[c])) continue
      if (triangleAlignment(rest,p,a*3,b*3,c*3)<0) {
        flagged[a]=flagged[b]=flagged[c]=1
        flips++
      }
    }
    if (!flips || pass===12) return flips
    const amount=pass<8 ? .5 : 1
    for (let i=0; i<flagged.length; i++) if (flagged[i])
      for (let k=i*3; k<i*3+3; k++) p[k]+=amount*(rest[k]-p[k])
  }
}

function quantile(values,fraction) {
  const target=Math.floor(values.length*fraction)
  let lo=0, hi=values.length-1
  while (lo<hi) {
    const pivot=values[(lo+hi)>>1]
    let a=lo,b=hi
    while (a<=b) {
      while (values[a]<pivot) a++
      while (values[b]>pivot) b--
      if (a<=b) {
        const swap=values[a]
        values[a++]=values[b]
        values[b--]=swap
      }
    }
    if (target<=b) hi=b
    else if (target>=a) lo=a
    else break
  }
  return values[target] ?? 0
}

function buildUnderTrouserIndex(index,positions,belowWaist) {
  const buried=new Uint8Array(belowWaist.length)
  for (let i=0; i<buried.length; i++) buried[i]=belowWaist[i] && positions[3*i+1]>-.73
  const visible=new index.constructor(index.length)
  let length=0
  for (let i=0; i<index.length; i+=3) {
    const a=index[i], b=index[i+1], c=index[i+2]
    if (buried[a] && buried[b] && buried[c]) continue
    visible[length++]=a; visible[length++]=b; visible[length++]=c
  }
  return new BufferAttribute(visible.slice(0,length),1)
}

export function buildDeflatedMaleBody(maleGeometry) {
  const source=maleGeometry.attributes.position.array
  const cut=maleGeometry.attributes.cut.array
  const index=maleGeometry.index.array
  const normal=maleGeometry.attributes.normal.array
  const n=source.length/3, adjacency=neighbors(index,n)
  const deflatedGeometry=cloneSurface(maleGeometry)
  const smoothTrouserSurface=cloneSurface(maleGeometry)
  const inner=deflatedGeometry.attributes.position.array
  const trouser=smoothTrouserSurface.attributes.position.array
  const bodyCut=deflatedGeometry.attributes.cut.array
  const waistPlaneMask=new Float32Array(n), yoke=new Float32Array(n), active=new Uint8Array(n)
  // Use the fitted high hip as an estimate of the two original supports.
  let front=.102, back=-.115
  for (let i=0,j=0; i<n; i++,j+=3) {
    const y=source[j+1], z=Math.abs(source[j+2])
    if (cut[4*i+2]<.05 && z>.035 && z<.092 && y>-.035 && y<.032) {
      front=Math.max(front,source[j])
      back=Math.min(back,source[j])
    }
  }
  front+=.005
  back-=.003

  let legVerts=0, overlapSockVerts=0
  const errors=[]
  const delta=new Float64Array(3), section=new Float64Array(15)
  for (let i=0,j=0; i<n; i++,j+=3) {
    const x=source[j], y=source[j+1], z=source[j+2], side=z>0 ? 1 : -1
    const mirroredZ=Math.abs(z), ly=COS*y-SIN*(mirroredZ-.078), belt=waist(x,y,z)
    const at=4*i, arm=cut[at+2]
    if (belt>0 && arm<.25) {
      waistPlaneMask[i]=1
      bodyCut[at]=Math.min(bodyCut[at],-belt/WAIST_NORM)
      if (cut[at]>0) active[i]=1
    }
    if (cut[at]>0 && cut[at+1]>0) overlapSockVerts++
    if (arm>=.05 || y>=.22 || ly<=-.910 || belt<-.012) continue
    const leg=ly<=-.194
    if (leg) legVerts++
    if (ly<=-.834) {
      errors.push(0)
      continue
    }
    active[i]=1
    let error=0
    if (leg) {
      // A leg offset has zero Y component in the unspread frame.
      // Evaluate its chart constants once, then invert only X and Z.
      const lz=.078+SIN*y+COS*(mirroredZ-.078)
      prepareLeg(-ly,ly+.824,side>0 ? 1 : 0,section)
      legOffset(x,lz,section,true,delta)
      const dx=delta[0], dz=delta[1], dd=dx*dx+dz*dz
      let a=x,c=lz
      if (dd>4e-8) {
        // Seed the slow radial fixed point with a local secant estimate.
        legOffset(x-dx,lz-dz,section,true,delta)
        const factor=1/(1-clamp(((delta[0]-dx)*dx+(delta[1]-dz)*dz)/dd,0,.72))
        const start=Math.min(factor,.028/Math.sqrt(dd))
        a-=dx*start; c-=dz*start
      }
      for (let step=0; step<20; step++) {
        legOffset(a,c,section,true,delta)
        const ex=x-a-delta[0], ez=lz-c-delta[1]
        error=ex*ex+ez*ez
        if (error<4e-12 || step===19) break
        a+=.55*ex; c+=.55*ez
      }
      inner[j]=a
      inner[j+1]=y+SIN*(c-lz)
      inner[j+2]=z+side*COS*(c-lz)
      const fx=delta[0], fz=delta[1]
      legOffset(a,c,section,false,delta)
      trouser[j]=x+delta[0]-fx
      trouser[j+1]=y+SIN*(delta[1]-fz)
      trouser[j+2]=z+side*COS*(delta[1]-fz)
    } else {
      let a=x,b=y,c=z
      yoke[i]=smooth(belt,-.009,.016)*smooth(ly,-.194,-.153)
      for (let step=0; step<20; step++) {
        slacksOffset(a,b,c,side,front,back,true,.45,delta,section)
        const dx=x-a-delta[0], dy=y-b-delta[1], dz=z-c-delta[2]
        error=dx*dx+dy*dy+dz*dz
        if (error<4e-12 || step===19) break
        a+=.55*dx; b+=.55*dy; c+=.55*dz
      }
      inner[j]=a; inner[j+1]=b; inner[j+2]=c
      const fx=delta[0], fy=delta[1], fz=delta[2]
      slacksOffset(a,b,c,side,front,back,false,.45,delta,section)
      trouser[j]=x+delta[0]-fx
      trouser[j+1]=y+delta[1]-fy
      trouser[j+2]=z+delta[2]-fz
    }
    errors.push(1000*Math.sqrt(error))
  }
  taubinYoke(inner,yoke,adjacency)
  for (let i=0,j=0; i<n; i++,j+=3) {
    const at=4*i
    if (cut[at+1]<=-.003 || cut[at]<=-.014) continue
    // Stockings suppressed this layer where the trouser cut was positive.
    const thickness=.00145*smooth(cut[at+1],-.003,0)*smooth(cut[at],-.014,0)
    active[i]=1
    inner[j]+=thickness*normal[j]
    inner[j+1]+=thickness*normal[j+1]
    inner[j+2]+=thickness*normal[j+2]
  }
  const flippedTris=preserveWinding(source,inner,index,active)+preserveWinding(source,trouser,index,active)
  // Rendering can omit the buried skin on a separate mesh. The full
  // surface supplies raycasts, bounds and the cloth fitting geometry.
  deflatedGeometry.userData.underTrouserIndex=buildUnderTrouserIndex(index,inner,waistPlaneMask)
  surfaceNormals(deflatedGeometry)
  surfaceNormals(smoothTrouserSurface)
  attributes(deflatedGeometry,false,adjacency,maleGeometry.attributes.aSkinGeom ? active : undefined)
  const p50Mm=quantile(errors,.50)
  const p95Mm=quantile(errors,.95)
  return {deflatedGeometry,smoothTrouserSurface,waistPlaneMask,
    stats:{p50Mm,p95Mm,flippedTris,legVerts,overlapSockVerts}}
}

function pull(d, run, width=.013) {
  const tip=Math.max(0,1-run*run)
  const cross=d/(width*(.72+.28*tip))
  return tip*tip*(bell(cross)-.68*bell((cross+1.24)/.81))
}

function bodiceFolds(x,y,z,female) {
  const az=Math.abs(z), side=clamp(z/.12,-1,1)
  const front=smooth(x,.022,.084), back=smooth(-x,.018,.074)
  const u=.132*Math.atan2(x+.006,az), pit=y-.385+.006*side
  let gather=.0042*pull(pit+(.51+.17*side)*u+1.6*u*u,(u-.052)/.078)
  gather+=.0031*pull(pit+.031+.17*u,(u-.036+.009*side)/.063,.011)
  gather+=.0035*pull(pit-.53*u-.009,(u+.048)/.074)
  if (!female) {
    gather*=.68
    gather+=.0056*front*bell((y-.356)/.062)
      +.0026*front*pull(y-.187-.09*z-.003*Math.sin(36*z),(z-.056)/.104)
      +.0024*front*pull(.224-y+.27*z+1.1*z*z,(z+.106)/.069,.009)
      +.0027*back*pull(y-.157+.128*z-.006*Math.sin(24*z),(z-.013)/.151,.008)
  }
  gather+=(.0029+.0006*side)*pull(y-.223+.29*u+.009*side-1.8*u*u,(u+.015*side)/.093,.015)
  const l=z+.063, r=z-.048
  const roll=female ? y-.168-.068*z-1.25*z*z+.007*Math.sin(38*z+.41)
    : y-.173+.13*z-.008*bell(l/.048)
  const turn=female ? .029-roll-.14*z+.72*z*z : .196-y+.21*r+1.12*r*r
  const high=female ? y-.224+.46*l-1.28*l*l : y-.215+.31*l-1.07*l*l
  gather+=back*(.0059*pull(roll,(z+.019)/.158,.014)+.0045*pull(turn,r/.109,.012)+.0036*pull(high,l/.096,.014))
  if (female) {
    const bias=y+.103-(1.18+.064*side)*az+3.45*(az-.056)**2
    gather+=smooth(x,.012,.073)*((.00188-.00049*side)*pull(bias,(az-.089+.013*side)/.068,.014)
      +(.00118+.00068*side)*pull(bias+.025+(.17+.25*side)*(az-.109),(az-.109+.009*side)/.050,.010))
    gather+=smooth(-x,.024,.076)*.0033*pull(y-.091-.13*z-.56*z*z,(z+.036)/.133)
    const fold=y-.184-.242*z-.006*side+.21*z*z
    gather+=smooth(x,.019,.078)*(.0023*pull(fold,(z+.086)/.086,.014)+.0028*pull(.024-fold-.087*z,(z+.105)/.067,.009))
  }
  return gather
}

export function buildUnwrinkledGeometry(geometry, female, deflatedMaleResult) {
  const result=female ? cloneSurface(geometry)
    : cloneSurface((deflatedMaleResult ?? buildDeflatedMaleBody(geometry)).smoothTrouserSurface)
  const {position,cut,normal}=geometry.attributes
  const p=position.array, out=result.attributes.position.array
  const moved=new Uint8Array(position.count)
  for (let i=0,j=0; i<position.count; i++,j+=3) {
    const at=4*i, d=cut.array[at], arm=cut.array[at+2]
    if (d<=.007 || arm>.82 || p[j+1]>.55 || (!female && p[j+1]<.14)) continue
    const x=p[j], y=p[j+1], z=p[j+2]
    const pit=bell(x/.045)*bell((y-.432)/.054)*bell((Math.abs(z)-.175)/.043)
    const garment=female ? (1-smooth(arm,.025,.82))*smooth(y,.535,.410)
      *(y>.30 ? smooth(y,.465,.346)*smooth(arm,.45,.04) : 1) : smooth(y,.14,.161)
    const gain=1.47*(1-.77*pit)*smooth(d,.007,.023)*garment
    let a=x,b=y,c=z
    for (let k=0; k<5; k++) {
      const h=bodiceFolds(a,b,c,female)*gain
      a=x-h*normal.array[j]
      b=y-h*normal.array[j+1]
      c=z-h*normal.array[j+2]
    }
    out[j]+=a-x; out[j+1]+=b-y; out[j+2]+=c-z
    moved[i]=1
  }
  preserveWinding(p,out,result.index.array,moved)
  surfaceNormals(result)
  attributes(result,female)
  return result
}
