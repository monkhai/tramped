import {readFile} from 'node:fs/promises'
import {ids} from './motion.js'
import {validClip} from './clips.js'

// Both web games use the same clip overrides from Transition Studio.
export async function savedClips(){
  const saved={}
  for(const id of ids){
    const file=new URL('../design/transitions/'+id+'.json',import.meta.url)
    try{
      const clip=JSON.parse(await readFile(file,'utf8'))
      if(!validClip(clip,id))throw Error('Invalid saved transition '+id)
      saved[id]=clip
    }catch(error){if(error.code!=='ENOENT')throw error}
  }
  return saved
}
