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
export const root=fileURLToPath(new URL('../',import.meta.url))

export async function withRelease(check,extra=[]){
  verifyWasm()
  const directory=mkdtempSync(join(tmpdir(),'tramped-release-'))
  try{
    const tar=execFileSync('git',['archive',release,'package.json',
      'pose/*.js','pose/*.json','web/*.js','web/*.json','transition/*.js',
      'design/poses/*.json','studies/decomp/sim/*.js','studies/trampoline/*.js',...extra],
      {cwd:root,maxBuffer:32*1024*1024})
    execFileSync('tar',['-x','-C',directory],{input:tar})
    symlinkSync(join(root,'node_modules'),join(directory,'node_modules'),'junction')
    await check(directory)
  }finally{
    rmSync(directory,{recursive:true,force:true})
  }
}
