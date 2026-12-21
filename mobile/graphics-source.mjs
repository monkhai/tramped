// Read the approved graphics from Git, without switching the game's branch
// or copying build products over the user's web or studio worktrees.
import {execFileSync} from 'node:child_process'
import {mkdirSync,existsSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
export const revision='94bf3ac07b0f6b70c23b29e1b9a865b7558f8a69'
export const graphics=resolve('.expo','art-'+revision)
if(!existsSync(resolve(graphics,'.ready'))){
  mkdirSync(graphics,{recursive:true})
  const data=execFileSync('git',['archive',revision,'web','pose','studies/trampoline',
    'design/poses','transition','studies/decomp','package.json'],{cwd:'..',maxBuffer:128*1024*1024})
  execFileSync('tar',['-x','-C',graphics],{input:data})
  writeFileSync(resolve(graphics,'.ready'),revision)
}
