// Publish only the standalone pages, using the same URLs as npm run play.
import {mkdir,copyFile} from 'node:fs/promises'

for(const event of ['','dmt/','tumbling/']){
  await import('./'+event+'build.mjs')
  await mkdir('dist/'+event,{recursive:true})
  await copyFile('web/'+event+'index.html','dist/'+event+'index.html')
}
await copyFile('web/turntable.html','dist/turntable.html')
