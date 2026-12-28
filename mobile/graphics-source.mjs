// Read the approved graphics from Git, without switching the game's branch
// or copying build products over the user's web or studio worktrees.
import {execFileSync} from 'node:child_process'
import {mkdirSync,existsSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'

function pinnedArt(commit,...paths){
  const dir=resolve('.expo','art-'+commit)
  if(!existsSync(resolve(dir,'.ready'))){
    mkdirSync(dir,{recursive:true})
    const data=execFileSync('git',['archive',commit,'package.json',...paths],
      {cwd:'..',maxBuffer:128*1024*1024})
    execFileSync('tar',['-x','-C',dir],{input:data})
    writeFileSync(resolve(dir,'.ready'),commit)
  }
  return dir
}

export const revision='94bf3ac07b0f6b70c23b29e1b9a865b7558f8a69'
export const graphics=pinnedArt(revision,'web','pose','studies/trampoline',
  'design/poses','transition','studies/decomp')

// Competition kits arrived after the rig. Keep the picker and Metal shader
// on the same cut and print layout until the phone supports the web wardrobe.
export const wardrobe=pinnedArt('51d72d8b473746039d0c87a00797e2c5afcdcdce',
  'web/arenas/leotards.js','web/visuals/female.js','web/visuals/team-kit.js')
