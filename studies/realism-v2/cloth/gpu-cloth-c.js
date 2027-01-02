import { createXPBDClothSolver } from './xpbd-solver.js'

export function createContinuumClothSolverC(trouserMesh, renderer, options = {}) {
  // Three's garment material reads dynamic BufferAttributes. Run the
  // continuum solve in the same memory rather than synchronizing a float
  // framebuffer with the CPU before every geometry update.
  const solver = createXPBDClothSolver(trouserMesh, { ...options, continuum: true })
  const telemetry = solver.getTelemetry()
  telemetry.backendUsed = 'stvk-hinge-soa'
  return { ...solver, dispose() {} }
}
