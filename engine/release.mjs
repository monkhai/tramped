import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {verifyWasm} from './source.mjs'

// Last four-game release before moving native math into the browser.
// Read the source from Git without switching branches. The visual check
// also opts into the standalone release and its texture files.
export const release='d342b22206fda02f4eb14158e6411698fec8fc89'
// Last build with the approved flights behind optional links.
export const tunedRelease='d0f25a5d8a63b786e2b378d4efd15c2ae519100a'
// First release with the new hall, athlete and spare apparatus together.
export const galleryRelease='d533c76a420a247c3868179091ffe1f142e57f54'
export const root=fileURLToPath(new URL('../',import.meta.url))

export async function withRelease(check,extra=[],revision=release){
  verifyWasm()
  const directory=mkdtempSync(join(tmpdir(),'tramped-release-'))
  try{
    const tar=execFileSync('git',['archive',revision,'package.json',
      'pose/*.js','pose/*.json','web/*.js','web/*.json','transition/*.js',
      'design/poses/*.json','studies/decomp/sim/*.js','studies/trampoline/*.js',...extra],
      {cwd:root,maxBuffer:48*1024*1024})
    execFileSync('tar',['-x','-C',directory],{input:tar})
    symlinkSync(join(root,'node_modules'),join(directory,'node_modules'),'junction')
    return await check(directory)
  }finally{
    rmSync(directory,{recursive:true,force:true})
  }
}
