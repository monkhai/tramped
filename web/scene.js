import {WebGLRenderer} from 'three'
import {performanceAthlete,lighting} from './visuals/athlete.js'
import {createTrampoline} from '../studies/trampoline/model.js'
import {createView,mountGym,playStage} from './play-stage.js'

export async function stage(canvas,exporting=false,arenas,athlete=arenas?.athlete){
  const renderer=new WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:exporting})
  const view=createView(canvas,renderer,arenas)
  // Let texture loading overlap construction of the court and apparatus.
  const gymnast=performanceAthlete(athlete,view)
  const aim=lighting(view.scene,renderer,exporting)
  const trampoline=createTrampoline()
  if(arenas)await arenas.prepare()
  const gym=mountGym(trampoline,arenas)
  return playStage(view,trampoline,gym,await gymnast,aim)
}
