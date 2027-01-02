import {buildTrouserMesh} from '../cloth/trouser-mesh.js'
import {createContinuumClothSolverC} from '../cloth/gpu-cloth-c.js'
import {createCroppedDeltaSSS} from '../shaders/delta-sss.js'
import {createWebGLTheory} from './shared-env.js'
import {createAnatomyModel} from './theory-a.js'

export function createTheoryC(){
  return createWebGLTheory({
    id:'C',label:'Continuum StVK Cloth + Implicit Contact-Folding + Adaptive Cropped Delta-SSS',shortLabel:'C'
  },context=>createAnatomyModel(context,{
    resolution:'high',
    contactFolding:true,
    buildTrouserMesh,
    createSolver:createContinuumClothSolverC,
    createPass:createCroppedDeltaSSS
  }))
}
