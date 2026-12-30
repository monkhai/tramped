import {WebGLRenderer} from 'three'
import {performanceAthlete,lighting} from './visuals/athlete.js'
import {createTrampoline} from '../studies/trampoline/model.js'
import {createView,mountGym,playStage} from './play-stage.js'

export async function stage(canvas,exporting=false,arenas,athlete=arenas?.athlete,look){
  const renderer=new WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:exporting,powerPreference:look?'high-performance':'default'})
  const view=createView(canvas,renderer,arenas,look)
  // Let texture loading overlap construction of the court and apparatus.
  const gymnast=performanceAthlete(athlete,view)
  const trampoline=createTrampoline()
  look?.trampoline(trampoline)
  const gym=mountGym(trampoline,arenas,look)
  const aim=lighting(view.scene,renderer,exporting,look?.keyPosition)
  return playStage(view,trampoline,gym,await gymnast,aim)
}
