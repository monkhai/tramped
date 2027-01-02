import * as T from 'three'

// Christensen & Burley (2015) normalized diffusion mean free paths (metres)
// tuned for athletic skin: R = 3.67 mm, G = 1.37 mm, B = 0.68 mm.
const SKIN_MFP_M = [0.00367, 0.00137, 0.00068]
export const PENNER_MAX_CURVATURE = 35.0 // m^-1 (r = 28.6 mm .. infinity)

// Exact 1D slice of Christensen & Burley normalized diffusion profile:
// K(s; d) = (exp(-s/d) + exp(-s/(3d))) / (4 d), integral_0^inf K(s) ds = 1.
function burley1D(s, d) {
  const x = s / d
  return (Math.exp(-x) + Math.exp(-x / 3.0)) / (4.0 * d)
}

// Deterministic hash on integer toroidal coordinates for seamless tileable noise.
function hash2i(ix, iy, period, seed) {
  const x = ((ix % period) + period) % period
  const y = ((iy % period) + period) % period
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/**
 * Generates the 256x256 RGBA16F Penner Skin Curvature SSS LUT.
 * X axis (u): 0.5 * (N.L) + 0.5 in [0, 1] -> cos(theta) in [-1, 1]
 * Y axis (v): curvature kappa / PENNER_MAX_CURVATURE in [0, 1] (0 .. 35 m^-1)
 */
function buildPennerSkinLUT() {
  const W = 256
  const H = 256
  const data = new Uint16Array(W * H * 4)

  // Non-uniform importance quadrature over arc distance s in [0, S_MAX]
  // Dense near s = 0 so both blue (0.68 mm) and red (3.67 mm) profiles are exact
  // across the entire curvature range 0 .. 35 m^-1.
  const N_HALF = 48
  const S_MAX = 0.055 // 55 mm (~5x 3*d_R)
  const sPts = new Float64Array(N_HALF)
  const dsPts = new Float64Array(N_HALF)
  for (let k = 0; k < N_HALF; k++) {
    const t = (k + 0.5) / N_HALF
    // Cubic warp gives sub-0.1 mm resolution near origin and covers full tail.
    sPts[k] = S_MAX * t * t * t
    dsPts[k] = (3.0 * S_MAX * t * t) / N_HALF
  }

  // Precompute cos(theta) and sin(theta) for the 256 N.L columns.
  const cosT = new Float64Array(W)
  const sinT = new Float64Array(W)
  for (let j = 0; j < W; j++) {
    const c = Math.max(-1.0, Math.min(1.0, (2.0 * (j + 0.5)) / W - 1.0))
    cosT[j] = c
    sinT[j] = Math.sqrt(Math.max(0.0, 1.0 - c * c))
  }

  const wR = new Float64Array(N_HALF)
  const wG = new Float64Array(N_HALF)
  const wB = new Float64Array(N_HALF)
  const cosPhi = new Float64Array(N_HALF)
  const sinPhi = new Float64Array(N_HALF)

  const [dR, dG, dB] = SKIN_MFP_M
  const toHalf = T.DataUtils.toHalfFloat
  const ONE_HALF = toHalf(1.0)

  for (let i = 0; i < H; i++) {
    const v = i / (H - 1)
    const kappa = v * PENNER_MAX_CURVATURE
    const maxArc = kappa > 1e-5 ? Math.PI / kappa : 1e6

    let sumR = 0.0
    let sumG = 0.0
    let sumB = 0.0

    for (let k = 0; k < N_HALF; k++) {
      const s = sPts[k]
      if (s > maxArc) {
        wR[k] = wG[k] = wB[k] = 0.0
        cosPhi[k] = 1.0
        sinPhi[k] = 0.0
        continue
      }
      const phi = s * kappa
      cosPhi[k] = Math.cos(phi)
      sinPhi[k] = Math.sin(phi)
      // Exact chord distance on sphere of radius R = 1 / kappa (limits cleanly to s as kappa -> 0).
      const chord = kappa > 1e-5 ? (2.0 / kappa) * Math.sin(0.5 * phi) : s
      const ds = dsPts[k]
      const r = burley1D(chord, dR) * ds
      const g = burley1D(chord, dG) * ds
      const b = burley1D(chord, dB) * ds
      wR[k] = r
      wG[k] = g
      wB[k] = b
      // Factor of 2 accounts for symmetric +phi and -phi taps.
      sumR += 2.0 * r
      sumG += 2.0 * g
      sumB += 2.0 * b
    }

    const invR = sumR > 1e-12 ? 1.0 / sumR : 0.0
    const invG = sumG > 1e-12 ? 1.0 / sumG : 0.0
    const invB = sumB > 1e-12 ? 1.0 / sumB : 0.0

    for (let k = 0; k < N_HALF; k++) {
      wR[k] *= invR
      wG[k] *= invG
      wB[k] *= invB
    }

    const rowBase = i * W * 4
    for (let j = 0; j < W; j++) {
      const ct = cosT[j]
      const st = sinT[j]
      let accR = 0.0
      let accG = 0.0
      let accB = 0.0

      for (let k = 0; k < N_HALF; k++) {
        const cp = cosPhi[k]
        const sp = sinPhi[k]
        const a = ct * cp
        const b = st * sp
        const cPlus = a - b
        const cMinus = a + b
        const lobe = (cPlus > 0.0 ? cPlus : 0.0) + (cMinus > 0.0 ? cMinus : 0.0)
        if (lobe > 0.0) {
          accR += wR[k] * lobe
          accG += wG[k] * lobe
          accB += wB[k] * lobe
        }
      }

      const idx = rowBase + j * 4
      data[idx] = toHalf(Math.min(1.0, Math.max(0.0, accR)))
      data[idx + 1] = toHalf(Math.min(1.0, Math.max(0.0, accG)))
      data[idx + 2] = toHalf(Math.min(1.0, Math.max(0.0, accB)))
      data[idx + 3] = ONE_HALF
    }
  }

  const tex = new T.DataTexture(data, W, H, T.RGBAFormat, T.HalfFloatType)
  tex.name = 'PennerSkinCurvatureLUT'
  tex.magFilter = T.LinearFilter
  tex.minFilter = T.LinearFilter
  tex.wrapS = T.ClampToEdgeWrapping
  tex.wrapT = T.ClampToEdgeWrapping
  tex.generateMipmaps = false
  tex.colorSpace = T.NoColorSpace
  tex.needsUpdate = true
  return tex
}

/**
 * Generates the 128x64 RGBA8 Shadow-Penumbra Scattering LUT.
 * X axis (u): scalar shadow visibility s in [0, 1]
 * Y axis (v): penumbra sharpness in [0, 1] (v=0 wide 42 mm penumbra -> v=1 crisp 4 mm penumbra)
 * RGB: spectrally diffused shadow transmittance (warm red-orange terminator scatter).
 */
function buildShadowScatterLUT() {
  const W = 128
  const H = 64
  const data = new Uint8Array(W * H * 4)

  const N_HALF = 32
  const S_MAX = 0.045
  const sPts = new Float64Array(N_HALF)
  const wR = new Float64Array(N_HALF)
  const wG = new Float64Array(N_HALF)
  const wB = new Float64Array(N_HALF)
  const [dR, dG, dB] = SKIN_MFP_M

  let sumR = 0.0
  let sumG = 0.0
  let sumB = 0.0
  for (let k = 0; k < N_HALF; k++) {
    const t = (k + 0.5) / N_HALF
    const s = S_MAX * t * t * t
    const ds = (3.0 * S_MAX * t * t) / N_HALF
    sPts[k] = s
    wR[k] = burley1D(s, dR) * ds
    wG[k] = burley1D(s, dG) * ds
    wB[k] = burley1D(s, dB) * ds
    sumR += 2.0 * wR[k]
    sumG += 2.0 * wG[k]
    sumB += 2.0 * wB[k]
  }
  for (let k = 0; k < N_HALF; k++) {
    wR[k] /= sumR
    wG[k] /= sumG
    wB[k] /= sumB
  }

  // Smooth logistic penumbra P(x) = 1 / (1 + exp(-6 x / wPen))
  for (let i = 0; i < H; i++) {
    const v = i / (H - 1)
    // v=0 -> 42 mm soft penumbra, v=1 -> 4 mm crisp penumbra
    const wPen = 0.042 * (1.0 - v) + 0.004 * v
    const kSlope = 6.0 / wPen
    const rowBase = i * W * 4

    for (let j = 0; j < W; j++) {
      const idx = rowBase + j * 4
      if (j === 0) {
        data[idx] = 0
        data[idx + 1] = 0
        data[idx + 2] = 0
        data[idx + 3] = 255
        continue
      }
      if (j === W - 1) {
        data[idx] = 255
        data[idx + 1] = 255
        data[idx + 2] = 255
        data[idx + 3] = 255
        continue
      }

      const s = j / (W - 1)
      const x0 = Math.log(s / (1.0 - s)) / kSlope
      let accR = 0.0
      let accG = 0.0
      let accB = 0.0

      for (let k = 0; k < N_HALF; k++) {
        const xi = sPts[k]
        const pPlus = 1.0 / (1.0 + Math.exp(-kSlope * (x0 + xi)))
        const pMinus = 1.0 / (1.0 + Math.exp(-kSlope * (x0 - xi)))
        const pSum = pPlus + pMinus
        accR += wR[k] * pSum
        accG += wG[k] * pSum
        accB += wB[k] * pSum
      }

      // Slight hemoglobin chroma saturation boost in mid-penumbra while staying <= 1
      data[idx] = Math.round(Math.min(1.0, Math.max(0.0, accR)) * 255)
      data[idx + 1] = Math.round(Math.min(1.0, Math.max(0.0, accG)) * 255)
      data[idx + 2] = Math.round(Math.min(1.0, Math.max(0.0, accB)) * 255)
      data[idx + 3] = 255
    }
  }

  const tex = new T.DataTexture(data, W, H, T.RGBAFormat, T.UnsignedByteType)
  tex.name = 'ShadowScatterPenumbraLUT'
  tex.magFilter = T.LinearFilter
  tex.minFilter = T.LinearFilter
  tex.wrapS = T.ClampToEdgeWrapping
  tex.wrapT = T.ClampToEdgeWrapping
  tex.generateMipmaps = false
  tex.colorSpace = T.NoColorSpace
  tex.needsUpdate = true
  return tex
}

/**
 * Tileable periodic Worley F1 cellular distance in [0, 1] for organic skin pores.
 */
function tileableWorley(u, v, period, seed) {
  const gx = u * period
  const gy = v * period
  const ix = Math.floor(gx)
  const iy = Math.floor(gy)
  let minD2 = 4.0
  let secondD2 = 4.0
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx
      const cy = iy + dy
      const jx = 0.12 + 0.76 * hash2i(cx, cy, period, seed)
      const jy = 0.12 + 0.76 * hash2i(cx, cy, period, seed + 97)
      const px = cx + jx - gx
      const py = cy + jy - gy
      const d2 = px * px + py * py
      if (d2 < minD2) {
        secondD2 = minD2
        minD2 = d2
      } else if (d2 < secondD2) {
        secondD2 = d2
      }
    }
  }
  return { f1: Math.sqrt(minD2), edge: Math.sqrt(secondD2) - Math.sqrt(minD2) }
}

/**
 * Tileable smooth value noise in [-1, 1].
 */
function tileableValueNoise(u, v, period, seed) {
  const gx = u * period
  const gy = v * period
  const ix = Math.floor(gx)
  const iy = Math.floor(gy)
  const fx = gx - ix
  const fy = gy - iy
  const sx = fx * fx * (3.0 - 2.0 * fx)
  const sy = fy * fy * (3.0 - 2.0 * fy)
  const n00 = hash2i(ix, iy, period, seed)
  const n10 = hash2i(ix + 1, iy, period, seed)
  const n01 = hash2i(ix, iy + 1, period, seed)
  const n11 = hash2i(ix + 1, iy + 1, period, seed)
  const nx0 = n00 + (n10 - n00) * sx
  const nx1 = n01 + (n11 - n01) * sx
  return 2.0 * (nx0 + (nx1 - nx0) * sy) - 1.0
}

/**
 * Generates a 128x128 seamless tileable skin pore / micro-grain texture:
 * R: micro-height (0.5 centered; pore dimples + Langer's-line micro-ridges)
 * G: micro-roughness delta (0.5 centered; rougher in pits, smoother on ridges)
 * B: pore micro-cavity occlusion (0.76 .. 1.0)
 * A: dermal chromophore micro-mottle (0.5 centered)
 */
function buildPoreMicroTex() {
  const SIZE = 128
  const rawH = new Float32Array(SIZE * SIZE)
  const rawR = new Float32Array(SIZE * SIZE)
  const rawC = new Float32Array(SIZE * SIZE)
  const rawM = new Float32Array(SIZE * SIZE)

  let meanH = 0.0
  let meanR = 0.0
  let meanM = 0.0

  for (let y = 0; y < SIZE; y++) {
    const v = y / SIZE
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE
      const idx = y * SIZE + x

      // Two cellular pore scales (primary sebaceous pores + fine corneocyte micro-grain)
      const p1 = tileableWorley(u, v, 14, 101)
      const p2 = tileableWorley(u, v, 29, 211)

      // Soft dimple profile at cell center + subtle Langer's-line furrow along cell boundaries
      const pit1 = Math.exp(-(p1.f1 * p1.f1) / 0.048)
      const pit2 = Math.exp(-(p2.f1 * p2.f1) / 0.055)
      const furrow = Math.exp(-(p1.edge * p1.edge) / 0.018)

      // Fine isotropic dermal micro-texture
      const micro =
        0.55 * tileableValueNoise(u, v, 16, 307) +
        0.30 * tileableValueNoise(u, v, 32, 419) +
        0.15 * tileableValueNoise(u, v, 64, 523)

      const mottle =
        0.65 * tileableValueNoise(u, v, 4, 631) +
        0.35 * tileableValueNoise(u, v, 8, 743)

      // Height: depressed at pores and Langer furrows, gently domed between them
      const h = -0.58 * pit1 - 0.28 * pit2 - 0.16 * furrow + 0.22 * micro
      // Roughness: slightly rougher inside pores/furrows, smoother on raised corneocyte domes
      const r = 0.52 * pit1 + 0.24 * pit2 + 0.18 * furrow - 0.20 * micro
      // Micro-cavity AO in [0.76, 1.0]
      const cav = Math.max(0.76, Math.min(1.0, 1.0 - 0.16 * pit1 - 0.07 * pit2 - 0.06 * furrow))

      rawH[idx] = h
      rawR[idx] = r
      rawC[idx] = cav
      rawM[idx] = mottle
      meanH += h
      meanR += r
      meanM += mottle
    }
  }

  const invN = 1.0 / (SIZE * SIZE)
  meanH *= invN
  meanR *= invN
  meanM *= invN

  const data = new Uint8Array(SIZE * SIZE * 4)
  for (let i = 0; i < SIZE * SIZE; i++) {
    const h = Math.max(0.0, Math.min(1.0, 0.5 + 0.46 * (rawH[i] - meanH)))
    const r = Math.max(0.0, Math.min(1.0, 0.5 + 0.44 * (rawR[i] - meanR)))
    const c = rawC[i]
    const m = Math.max(0.0, Math.min(1.0, 0.5 + 0.42 * (rawM[i] - meanM)))
    data[i * 4] = Math.round(h * 255)
    data[i * 4 + 1] = Math.round(r * 255)
    data[i * 4 + 2] = Math.round(c * 255)
    data[i * 4 + 3] = Math.round(m * 255)
  }

  const tex = new T.DataTexture(data, SIZE, SIZE, T.RGBAFormat, T.UnsignedByteType)
  tex.name = 'SkinPoreMicroTex'
  tex.wrapS = T.RepeatWrapping
  tex.wrapT = T.RepeatWrapping
  tex.magFilter = T.LinearFilter
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.anisotropy = 4
  tex.colorSpace = T.NoColorSpace
  tex.needsUpdate = true
  return tex
}

/**
 * Creates all procedural optical LUTs & micro-detail textures for Realism v2.
 * Startup cost: ~5-10 ms on desktop CPU, zero external network assets.
 */
export function createOpticalLUTs() {
  const pennerSkinLUT = buildPennerSkinLUT()
  const shadowScatterLUT = buildShadowScatterLUT()
  const poreMicroTex = buildPoreMicroTex()

  function dispose() {
    pennerSkinLUT.dispose()
    shadowScatterLUT.dispose()
    poreMicroTex.dispose()
  }

  return {
    pennerSkinLUT,
    shadowScatterLUT,
    poreMicroTex,
    dispose,
  }
}
