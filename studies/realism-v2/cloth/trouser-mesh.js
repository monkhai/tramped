import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Sphere, Vector3 } from 'three'
import { rebindTwistWeights } from '../anatomy/skeleton-v2.js'

const TAU = 2 * Math.PI
const angle = 7 * Math.PI / 180
const sin = Math.sin(angle), cos = Math.cos(angle)
const hem = -.824
const waist = (x, z) => .141 - .105 * x + .010 * z
const unit = t => Math.max(0, Math.min(1, t))
const smooth = (a, b, x) => { const t = unit((x - a) / (b - a)); return t * t * (3 - 2 * t) }
const mix = (a, b, t) => a + (b - a) * t

// Bucket the actual cast points before taking cross-sections. Leg heights are
// measured in the same unspread frame as the original cutting pattern.
function crossSections(geometry) {
  const { position, cut } = geometry.attributes
  const buckets = Array.from({ length: 3 }, () => Array.from({ length: 256 }, () => []))
  const bin = y => Math.floor((y + 1) * 200)
  for (let i = 0; i < position.count; i++) {
    if (cut && cut.getZ(i) > .25) continue
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i)
    const s = z < 0 ? -1 : 1, lateral = s * z - .078
    const ly = cos * y - sin * lateral, lz = sin * y + cos * lateral + .078
    if (ly >= -.855 && ly <= -.115) buckets[s > 0 ? 1 : 2][bin(ly)].push(x, ly, lz)
    const depth = waist(x, z) - y
    if (depth > -.04 && depth < .25) buckets[0][bin(-depth)].push(x, -depth, z)
  }
  return function section(which, level) {
    const local = buckets[which]
    const points = []
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
    for (const width of [.009, .018, .035]) {
      for (let k = bin(level - width); k <= bin(level + width); k++) {
        const row = local[k]
        if (!row) continue
        for (let j = 0; j < row.length; j += 3) {
          if (Math.abs(row[j + 1] - level) > width) continue
          const x = row[j], z = row[j + 2]
          points.push(x, z)
          minX = Math.min(minX, x); maxX = Math.max(maxX, x)
          minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z)
        }
      }
      if (points.length > 48) break
    }
    if (!points.length) throw new Error('Missing deflated cast cross-section at ' + level)
    const cx = (minX + maxX) * .5, cz = which ? (minZ + maxZ) * .5 : 0
    const n = 64, profile = new Float64Array(n)
    for (let i = 0; i < points.length; i += 2) {
      const x = points[i] - cx, z = points[i + 1] - cz
      const k = (Math.round(Math.atan2(z, x) * n / TAU) + n) % n
      profile[k] = Math.max(profile[k], Math.hypot(x, z))
    }
    const fitted = profile.slice()
    for (let k = 0; k < n; k++) {
      if (profile[k]) continue
      let a = 1, b = 1
      while (!profile[(k - a + n) % n]) a++
      while (!profile[(k + b) % n]) b++
      fitted[k] = mix(profile[(k - a + n) % n], profile[(k + b) % n], a / (a + b))
    }
    return (theta, ease) => {
      const a = ((theta / TAU * n) % n + n) % n, k = Math.floor(a)
      const at = j => (fitted[(j + n - 1) % n] + 2 * fitted[j % n] + fitted[(j + 1) % n]) * .25
      const r = mix(at(k), at(k + 1), a - k) + ease
      return [cx + r * Math.cos(theta), cz + r * Math.sin(theta)]
    }
  }
}

export function buildTrouserMesh(deflatedMaleResult, { resolution = 'portable' } = {}) {
  if (resolution !== 'portable' && resolution !== 'high') throw new RangeError('Unknown trouser resolution')
  const high = resolution === 'high'
  const n = high ? 32 : 24, legRows = high ? 42 : 36
  const outside = n * 3 / 4, gussetCount = n - outside
  const slice = crossSections(deflatedMaleResult.deflatedGeometry)
  const p = [], chart = [], tailor = [], pin = [], regions = [], medial = []
  const indices = [], panels = []
  const ringDepths = high ? [0, .018, .036, .062, .090, .118, .146, .176, .206] :
    [0, .018, .036, .070, .104, .138, .172, .206]
  const rise = ringDepths.at(-1)

  function vertex(x, y, z, u, v, cut, panel, seam, tuck, weight, region, shield = 0) {
    const i = p.length / 3
    p.push(x, y, z); chart.push(u, v); tailor.push(cut, panel, seam, tuck)
    pin.push(weight); regions.push(region); medial.push(shield)
    return i
  }
  function strip(a, b, flip, panelOf) {
    for (let j = 0; j < a.length; j++) {
      const next = (j + 1) % a.length
      if (flip) indices.push(a[j], b[j], a[next], a[next], b[j], b[next])
      else indices.push(a[j], a[next], b[j], a[next], b[next], b[j])
      const panel = panelOf(j)
      panels.push(panel, panel)
    }
  }

  // The two halves of each yoke ring are also the outside arcs of the
  // corresponding leg mouths. The medial arc below is a shared sewn gusset.
  let last
  for (const depth of ringDepths) {
    const section = slice(0, -depth)
    const ring = []
    const circumference = .74
    for (let j = 0; j < outside * 2; j++) {
      const theta = Math.PI * j / outside
      const hipEase = .009 * smooth(.036, .12, depth) * smooth(.05, .90, Math.cos(theta))
      const [x, z] = section(theta, mix(.004, .012, smooth(.036, .14, depth)) + hipEase)
      const arc = j % outside / outside
      const band = depth <= .036
      const panel = j < outside ? +(arc >= .5) : 2 + +(arc < .5)
      ring.push(vertex(x, waist(x, z) - depth, z, depth, .5 * circumference * Math.min(arc, 1 - arc),
        depth, panel, Math.min(Math.abs(depth - .036), .5 * circumference * Math.min(arc, Math.abs(arc - .5), 1 - arc)),
        0, band ? (depth === 0 ? .94 : depth === .018 ? .70 : .30) : 0, 4 | (band ? 64 : 0)))
    }
    if (last) strip(last, ring, false, j => tailor[4 * ring[j] + 1])
    last = ring
  }
  const front = last[0], back = last[outside], gusset = []
  for (let j = 1; j < gussetCount; j++) {
    const t = j / gussetCount
    const x = mix(p[3 * back], p[3 * front], t)
    const drop = .098 * Math.sin(Math.PI * t)
    const y = mix(p[3 * back + 1], p[3 * front + 1], t) - drop
    gusset.push(vertex(x, y, 0, rise + drop, .14 * Math.min(t, 1 - t), rise, +(t < .5), 0, 0, 0, 4, 1))
  }

  for (let side = 0; side < 2; side++) {
    const sign = side === 0 ? 1 : -1
    let prev = Array.from({ length: outside + 1 }, (_, j) => last[(sign * j + last.length) % last.length]).concat(gusset)
    for (let row = 0; row < legRows; row++) {
      // Keep exact elastic limits while providing several rows immediately
      // above the cuff and a shorter span for the transition out of the rise.
      const ly = row >= legRows - 3 ? [hem + .018, hem + .009, hem][row - (legRows - 3)]
        : mix(-.181, hem + .032, row / (legRows - 4))
      const section = slice(side + 1, ly), ring = []
      const ease = mix(mix(.017, .024, smooth(.24, .47, -ly)), .011, smooth(.56, .75, -ly))
      const cuff = ly <= hem + .018 + 1e-8
      const width = cuff ? .0045 : mix(.0045, ease, smooth(hem + .018, hem + .045, ly))
      const fitted = []
      for (let j = 0; j < n; j++) {
        const theta = (j - n / 8) * TAU / n
        const inset = smooth(.40, .98, -Math.sin(theta))
        const tuck = Math.exp(-Math.pow(Math.sin(theta) / .21, 2)) * smooth(.185, .245, -ly)
        const kneeEase = .008 * Math.exp(-((ly + .438) ** 2) / .008) * (1 - .55 * inset)
        const [x, z] = section(theta, Math.min(width, ease) * (1 - .52 * inset) + .0015 * tuck + kneeEase)
        const offset = z - .078
        fitted.push([x, ly * cos + offset * sin, sign * Math.max(.001, -ly * sin + offset * cos + .078)])
      }
      // Flatten the weft coordinate by accumulated section lengths. Fold the
      // render chart at the two sewing seams so its physical vertex stays welded.
      const quarter = n / 8, seam = n / 4 + quarter
      const length = new Float64Array(n + 1)
      for (let j = 0; j < n; j++) {
        const a = fitted[j], b = fitted[(j + 1) % n]
        length[j + 1] = length[j] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
      }
      for (let j = 0; j < n; j++) {
        let [x, y, z] = fitted[j]
        if (row < 5) {
          const blend = smooth(0, 5, row + 1), k = 3 * prev[j]
          // Preserve the top ring's noncircular rise and let it transition
          // gradually to the deflated thigh section.
          x = mix(p[k], x, .40 + .60 * blend)
          z = mix(p[k + 2], z, .40 + .60 * blend)
          y = mix(p[k + 1] - .015, y, .15 + .85 * blend)
        }
        const theta = (j - quarter) * TAU / n
        const panel = 2 * side + +(Math.cos(theta) < -1e-8)
        const tuck = Math.exp(-Math.pow(Math.sin(theta) / .21, 2)) * smooth(.185, .255, -ly) * smooth(hem, hem + .036, ly)
        const v = j <= seam ? length[seam] - length[j] : Math.min(length[j] - length[seam], length[n] - length[j] + length[seam])
        const inseam = (seam + n / 2) % n
        const seamDist = Math.min(Math.abs(length[j] - length[seam]), Math.abs(length[j] - length[inseam]),
          Math.abs(ly - (hem + .018)), .18)
        const region = (side ? 1 : 2) | (ly > -.48 && ly < -.38 ? 8 : 0) |
          (ly <= -.39 && ly >= -.775 ? 16 : 0) | (cuff ? 32 : 0)
        const cutDistance = Math.min(ly - hem, (waist(x, z) - y) / Math.hypot(1, .105, .010))
        ring.push(vertex(x, y, z, rise - ly - .13, v, cutDistance, panel, seamDist, tuck,
          cuff ? mix(.72, .30, unit((ly - hem) / .018)) : 0, region, smooth(.25, .95, -Math.sin(theta))))
      }
      strip(prev, ring, side === 1, j => 2 * side + +(Math.cos((j + .5 - quarter) * TAU / n) < 0))
      prev = ring
    }
  }
  const trouser = finishMesh(p, chart, tailor, pin, regions, medial, indices, panels)
  attachSkinReferences(trouser, deflatedMaleResult.deflatedGeometry)
  return trouser
}

function attachSkinReferences({ geometry, simData: d }, source) {
  const { position, normal, cut, castIndex, castWeight } = source.attributes
  if (!castIndex || !castWeight || !normal) return
  const size = .025, cells = new Map()
  const key = (x, y, z) => (x + 64) * 16384 + (y + 64) * 128 + z + 64
  for (let i = 0; i < position.count; i++) {
    if (cut && cut.getZ(i) > .25) continue
    const y = position.getY(i)
    if (y < -.92 || y > .22) continue
    const k = key(Math.floor(position.getX(i) / size), Math.floor(y / size), Math.floor(position.getZ(i) / size))
    if (!cells.has(k)) cells.set(k, [])
    cells.get(k).push(i)
  }
  const count = d.vertexCount
  const sourceVertexIds = new Int32Array(count), restSkinPos = new Float32Array(3 * count)
  const restSkinNormal = new Float32Array(3 * count), bindOffset = new Float32Array(3 * count)
  const skinIndices = new Uint8Array(4 * count), packedWeights = new Uint16Array(4 * count)
  const maxSlack = new Float32Array(count), gripMask = new Uint8Array(count)
  const rest = d.restPositions
  for (let i = 0, j = 0; i < count; i++, j += 3) {
    const x = rest[j], y = rest[j + 1], z = rest[j + 2], region = d.regionMasks[i]
    const cx = Math.floor(x / size), cy = Math.floor(y / size), cz = Math.floor(z / size)
    const side = region & 1 ? -1 : region & 2 ? 1 : 0
    let nearest = -1, best = Infinity
    for (let r = 0; r <= 6; r++) {
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++) {
        if (Math.max(Math.abs(a), Math.abs(b), Math.abs(c)) !== r) continue
        const bucket = cells.get(key(cx + a, cy + b, cz + c))
        if (!bucket) continue
        for (const v of bucket) {
          const pz = position.getZ(v)
          if (pz * side < 0) continue
          const dx = x - position.getX(v), dy = y - position.getY(v), dz = z - pz
          const len2 = dx * dx + dy * dy + dz * dz
          if (len2 >= best) continue
          best = len2; nearest = v
        }
      }
      // Every unvisited cell is at least r * size from this point.
      if (best <= (r * size) ** 2) break
    }
    if (nearest < 0) throw new Error('No skin reference for trouser vertex ' + i)
    sourceVertexIds[i] = nearest
    const k = 3 * nearest
    for (let o = 0; o < 3; o++) {
      restSkinPos[j + o] = position.array[k + o]
      restSkinNormal[j + o] = normal.array[k + o]
      bindOffset[j + o] = rest[j + o] - restSkinPos[j + o]
    }
    for (let o = 0; o < 4; o++) {
      skinIndices[4 * i + o] = castIndex.getComponent(nearest, o)
      packedWeights[4 * i + o] = Math.round(castWeight.getComponent(nearest, o) * 65535)
    }
    maxSlack[i] = region & (32 | 64) ? .006 : region & 8 ? .014 : region & 4 ? .045 : .028 + .017 * (1 - d.airShield[i])
    gripMask[i] = +(!!(region & 16))
  }
  // Rebind with the exact sampled body positions. The source cast and its
  // attributes are shared with optics and stay immutable.
  const bindings = new BufferGeometry()
  bindings.setAttribute('position', new BufferAttribute(restSkinPos, 3))
  bindings.setAttribute('castIndex', new BufferAttribute(skinIndices, 4))
  bindings.setAttribute('castWeight', new BufferAttribute(packedWeights, 4, true))
  if (!source.userData.reboundTwistV2) rebindTwistWeights(bindings, false)
  const skinWeights = Float32Array.from(packedWeights, weight => weight / 65535)
  geometry.setAttribute('skinIndices', bindings.attributes.castIndex)
  geometry.setAttribute('skinWeights', new BufferAttribute(skinWeights, 4))
  geometry.setAttribute('bindOffset', new BufferAttribute(bindOffset, 3))
  geometry.setAttribute('restSkinPos', bindings.attributes.position)
  geometry.setAttribute('restSkinNormal', new BufferAttribute(restSkinNormal, 3))
  bindings.dispose()
  Object.assign(d, { sourceVertexIds, skinIndices, skinWeights, restSkinPos, restSkinNormal, bindOffset, maxSlack, gripMask })
}

function finishMesh(p, chart, tailor, pins, regions, medial, faces, panels, tightShell = false) {
  const geometry = new BufferGeometry(), rest = new Float32Array(p), vertexCount = rest.length / 3
  const indices = Int32Array.from(faces), trianglePanels = Uint8Array.from(panels)
  const DmInv = new Float32Array(panels.length * 4), restAreas = new Float32Array(panels.length)
  const restC = new Float32Array(panels.length * 3), area = new Float32Array(vertexCount)
  const panelIds = new Uint8Array(vertexCount), edgesByKey = new Map()
  const edge = [], edgeLength = [], edgeAlpha = [], edgeKind = []
  const hinge = [], hingeAngles = [], widths = []
  const adjacency = Array.from({ length: vertexCount }, () => [])
  const x = new Vector3(), y = new Vector3(), n = new Vector3(), u = new Vector3(), v = new Vector3()
  const q = new Vector3(), r = new Vector3(), axis = new Vector3()
  const point = (vector, i) => vector.fromArray(rest, i * 3)

  for (let t = 0; t < panels.length; t++) {
    const a = faces[t * 3], b = faces[t * 3 + 1], c = faces[t * 3 + 2]
    point(q, a); point(x, b).sub(q); point(y, c).sub(q)
    n.crossVectors(x, y)
    const twiceArea = n.length()
    const ru = chart[b * 2] - chart[a * 2], su = chart[c * 2] - chart[a * 2]
    const rv = chart[b * 2 + 1] - chart[a * 2 + 1], sv = chart[c * 2 + 1] - chart[a * 2 + 1]
    const chartDet = ru * sv - su * rv
    // The triangle's flat rest metric is its isometric unfolding. Orient its
    // warp toward increasing pattern U while preserving each sewn edge length.
    if (Math.abs(chartDet) > 1e-8) u.copy(x).multiplyScalar(sv / chartDet).addScaledVector(y, -rv / chartDet)
    else u.copy(x).multiplyScalar(ru).addScaledVector(y, su)
    if (u.lengthSq() < 1e-10) u.copy(x)
    u.normalize()
    v.crossVectors(n, u).normalize()
    if (chartDet < 0) v.negate()
    const ux = u.dot(x), uy = u.dot(y), vx = v.dot(x), vy = v.dot(y)
    const det = ux * vy - uy * vx
    if (Math.abs(det) < 1e-12) throw new Error('Degenerate rest triangle')
    const d = t * 4
    const tension = tightShell ? .94 : 1
    DmInv[d] = vy / (det * tension); DmInv[d + 1] = -uy / (det * tension)
    DmInv[d + 2] = -vx / (det * tension); DmInv[d + 3] = ux / (det * tension)
    restAreas[t] = twiceArea * .5 * tension * tension
    restC[t * 3] = 1; restC[t * 3 + 2] = 1
    area[a] += restAreas[t] / 3; area[b] += restAreas[t] / 3; area[c] += restAreas[t] / 3
    const triangle = [a, b, c]
    for (let j = 0; j < 3; j++) {
      const i = triangle[j], k = triangle[(j + 1) % 3], o = triangle[(j + 2) % 3]
      const key = Math.min(i, k) * vertexCount + Math.max(i, k)
      const prior = edgesByKey.get(key)
      if (prior) {
        const [a0, b0, c0, length, restArea] = prior
        point(q, a0); point(axis, b0).sub(q).normalize()
        point(x, c0).sub(q); point(y, o).sub(q)
        n.crossVectors(axis, x).normalize(); r.crossVectors(y, axis).normalize()
        const theta = Math.atan2(axis.dot(x.crossVectors(n, r)), n.dot(r))
        hinge.push(a0, b0, c0, o); hingeAngles.push(theta); widths.push((restArea + restAreas[t]) / length)
        continue
      }
      const length = point(q, i).distanceTo(point(r, k))
      edgesByKey.set(key, [i, k, o, length, restAreas[t]])
      const du = Math.abs(chart[2 * i] - chart[2 * k])
      const dv = Math.abs(chart[2 * i + 1] - chart[2 * k + 1])
      const kind = du < .22 * length ? 1 : dv < .29 * length ? 0 : 2
      const elastic = (regions[i] & regions[k] & (32 | 64)) !== 0
      edge.push(i, k); edgeLength.push(length * (tightShell ? .94 : elastic && kind === 1 ? .986 : 1))
      edgeKind.push(kind); edgeAlpha.push(elastic ? .00032 : [.00012, .00023, .00078][kind])
      adjacency[i].push(k); adjacency[k].push(i)
    }
  }
  const invMass = Float32Array.from(area, a => a > 0 ? 1 / (.24 * a) : 0)
  const tetherAnchors = new Int32Array(vertexCount).fill(-1), tetherLengths = new Float32Array(vertexCount).fill(Infinity)
  const heap = []
  function insert(vertex, length) {
    let i = heap.length
    heap.push([vertex, length])
    while (i && heap[(i - 1) >> 1][1] > length) {
      heap[i] = heap[(i - 1) >> 1]
      i = (i - 1) >> 1
    }
    heap[i] = [vertex, length]
  }
  for (let i = 0; i < vertexCount; i++) {
    panelIds[i] = tailor[i * 4 + 1]
    if (pins[i] >= .70) {
      tetherAnchors[i] = i
      tetherLengths[i] = 0
      insert(i, 0)
    }
  }
  while (heap.length) {
    const [i, distance] = heap[0], end = heap.pop()
    if (heap.length) {
      let j = 0, child = 1
      while (child < heap.length) {
        if (child + 1 < heap.length && heap[child + 1][1] < heap[child][1]) child++
        if (heap[child][1] >= end[1]) break
        heap[j] = heap[child]; j = child; child = j * 2 + 1
      }
      heap[j] = end
    }
    if (distance > tetherLengths[i] + 1e-7) continue
    point(q, i)
    for (const neighbor of adjacency[i]) {
      const d = Math.fround(distance + point(r, neighbor).distanceTo(q))
      if (d >= tetherLengths[neighbor]) continue
      tetherLengths[neighbor] = d; tetherAnchors[neighbor] = tetherAnchors[i]
      insert(neighbor, d)
    }
  }
  for (let i = 0; i < vertexCount; i++) tetherLengths[i] = 1.04 * tetherLengths[i] + .008

  const strain = new Float32Array(vertexCount * 4), contact = new Float32Array(vertexCount * 2)
  for (let i = 0; i < vertexCount; i++) {
    strain[4 * i] = strain[4 * i + 2] = 1
    contact[2 * i] = .04
  }
  geometry.setIndex(new BufferAttribute(Uint16Array.from(faces), 1))
  geometry.setAttribute('position', new BufferAttribute(rest.slice(), 3).setUsage(DynamicDrawUsage))
  geometry.computeVertexNormals()
  geometry.attributes.normal.setUsage(DynamicDrawUsage)
  geometry.setAttribute('aChart', new BufferAttribute(Float32Array.from(chart), 2))
  geometry.setAttribute('aRest', new BufferAttribute(rest.slice(), 3))
  geometry.setAttribute('aTailor', new BufferAttribute(Float32Array.from(tailor), 4))
  geometry.setAttribute('aStrain', new BufferAttribute(strain, 4).setUsage(DynamicDrawUsage))
  geometry.setAttribute('aContact', new BufferAttribute(contact, 2).setUsage(DynamicDrawUsage))
  // Simulation is always cast-local. This conservative bound also covers deep
  // tuck/pike, where the bind-pose box ceases to describe the garment.
  geometry.boundingSphere = new Sphere(new Vector3(), 1.5)
  return { geometry, simData: {
    vertexCount, restPositions: rest, invMass, area, pinWeights: Float32Array.from(pins),
    regionMasks: Uint8Array.from(regions), panelIds, airShield: Float32Array.from(medial),
    indices, DmInv, restAreas, restC, trianglePanels,
    edges: Int32Array.from(edge), edgeRestLengths: Float32Array.from(edgeLength),
    edgeCompliance: Float32Array.from(edgeAlpha), edgeType: Uint8Array.from(edgeKind),
    hinges: Int32Array.from(hinge), hingeRestAngles: Float32Array.from(hingeAngles),
    hingeDualWidths: Float32Array.from(widths), tetherAnchors, tetherLengths, tightShell
  } }
}

export function buildTightShellMesh(sourceGeometry, female, garmentType) {
  if (garmentType !== 'singlet' && garmentType !== 'leotard') throw new RangeError('Unknown tight garment type')
  const { position, normal, cut } = sourceGeometry.attributes
  const input = sourceGeometry.index.array
  const binding = [], faces = [], panels = [], p = [], chart = [], tailor = [], pin = [], regions = [], medial = []
  const cells = new Map(), remap = new Int32Array(position.count).fill(-1), done = new Set()
  const cellSize = female ? .032 : .029
  const along = i => waist(position.getX(i), position.getZ(i)) - position.getY(i)
  for (let i = 0; i < position.count; i++) {
    if ((cut && cut.getX(i) < 0) || (garmentType === 'singlet' && along(i) > .020)) continue
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i)
    const key = [Math.floor(x / cellSize), Math.floor(y / cellSize), Math.floor(z / cellSize),
      Math.sign(normal.getX(i))].join(',')
    let j = cells.get(key)
    if (j === undefined) {
      j = cells.size
      cells.set(key, j); binding.push(i)
      p.push(x + .002 * normal.getX(i), y + .002 * normal.getY(i), z + .002 * normal.getZ(i))
      chart.push(.60 - y, z)
      const sdf = cut ? cut.getX(i) : .02
      tailor.push(sdf, +(x < 0), Math.max(0, sdf), 0)
      pin.push(sdf < .014 || (garmentType === 'singlet' && Math.abs(along(i)) < .028) ? .85 : .18)
      regions.push(4); medial.push(0)
    }
    remap[i] = j
  }
  for (let i = 0; i < input.length; i += 3) {
    const a = remap[input[i]], b = remap[input[i + 1]], c = remap[input[i + 2]]
    if (a < 0 || b < 0 || c < 0 || a === b || b === c || c === a) continue
    const key = [a, b, c].sort((x, y) => x - y).join(',')
    if (done.has(key)) continue
    const abx = p[3 * b] - p[3 * a], aby = p[3 * b + 1] - p[3 * a + 1], abz = p[3 * b + 2] - p[3 * a + 2]
    const acx = p[3 * c] - p[3 * a], acy = p[3 * c + 1] - p[3 * a + 1], acz = p[3 * c + 2] - p[3 * a + 2]
    if (Math.hypot(aby * acz - abz * acy, abz * acx - abx * acz, abx * acy - aby * acx) < 1e-9) continue
    done.add(key); faces.push(a, b, c); panels.push(+(p[3 * a] + p[3 * b] + p[3 * c] < 0))
  }
  const shell = finishMesh(p, chart, tailor, pin, regions, medial, faces, panels, true)
  shell.simData.sourceVertexIds = Int32Array.from(binding)
  for (const name of ['castIndex', 'castWeight']) {
    const attr = sourceGeometry.attributes[name]
    if (!attr) continue
    const copy = new attr.array.constructor(binding.length * attr.itemSize)
    for (let i = 0; i < binding.length; i++) {
      const src = binding[i] * attr.itemSize
      for (let j = 0; j < attr.itemSize; j++) copy[i * attr.itemSize + j] = attr.array[src + j]
    }
    shell.geometry.setAttribute(name, new BufferAttribute(copy, attr.itemSize, attr.normalized))
  }
  return shell
}
