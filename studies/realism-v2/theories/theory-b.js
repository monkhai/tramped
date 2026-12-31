import {buildTrouserMesh} from '../cloth/trouser-mesh.js'
import {createXPBDClothSolver} from '../cloth/xpbd-solver.js'
import {createWebGLTheory} from './shared-env.js'
import {createAnatomyModel} from './theory-a.js'

export function createTheoryB(){
  return createWebGLTheory({
    id:'B',label:'Split-Shell Co-Rotational XPBD Cloth + Biomechanical Muscle Hybrid',shortLabel:'B'
  },context=>createAnatomyModel(context,{
    resolution:'portable',
    buildTrouserMesh,
    createSolver:asset=>createXPBDClothSolver(asset)
  }))
}
