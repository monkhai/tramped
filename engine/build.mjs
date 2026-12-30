import {execFileSync} from 'node:child_process'
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {sourceStamp,verifyWasm} from './source.mjs'

const root=fileURLToPath(new URL('./',import.meta.url))
const tmp=mkdtempSync(join(tmpdir(),'tramped-wasm-'))
const cxx=process.env.WASM_CXX||'clang++'
const linkEnv={...process.env}
function linker(){
  if(process.env.WASM_LD)return process.env.WASM_LD
  try{
    execFileSync('wasm-ld',['--version'],{stdio:'ignore'})
    return 'wasm-ld'
  }catch{
    // Apple's clang can emit Wasm even when Xcode ships no wasm-ld.
    // A standard rustup toolchain also includes LLVM's linker.
    try{
      const dir=execFileSync('rustc',['--print','target-libdir'],{encoding:'utf8'}).trim()
      const path=resolve(dir,'../bin/gcc-ld/wasm-ld')
      if(existsSync(path)){
        const key=process.platform==='darwin'?'DYLD_LIBRARY_PATH':'LD_LIBRARY_PATH'
        linkEnv[key]=[resolve(dir,'../../..'),linkEnv[key]].filter(Boolean).join(':')
        return path
      }
    }catch{}
    throw Error('Install LLVM wasm-ld or set WASM_LD to its absolute path.')
  }
}
try{
  const obj=join(tmp,'engine.o'),output=join(tmp,'tramped.wasm')
  const flags=['--target=wasm32-unknown-unknown','-std=c++17','-O3','-ffp-contract=off',
    '-fno-fast-math','-ffreestanding','-nostdlib','-fno-exceptions','-fno-rtti','-mbulk-memory',
    '-Wall','-Wextra','-Werror','-c','engine.cpp','-o',obj]
  execFileSync(cxx,flags,{cwd:root,stdio:'inherit'})
  const entries=['arenaStep','arenaMass','arenaSupport','arenaMesh','arenaTorso',
    'arenaNormalLayout','arenaNormals','arenaBoundNormals','arenaBounds']
  execFileSync(linker(),[obj,'--no-entry','--export-memory','--stack-first','-z','stack-size=131072',
    '--strip-all','--export=__heap_base',...entries.map(n=>'--export='+n),'-o',output],{stdio:'inherit',env:linkEnv})
  // Custom section: id, payload length, name length, name and raw digest.
  // Each length is under 128 and is encoded as a single LEB128 byte.
  const stamp=sourceStamp(),name=Buffer.from('sources')
  const bytes=Buffer.concat([readFileSync(output),Buffer.from([0,1+name.length+stamp.length,name.length]),name,stamp])
  const module=new WebAssembly.Module(bytes)
  new WebAssembly.Instance(module,{Math})
  writeFileSync(join(root,'tramped.wasm'),bytes)
  verifyWasm()
  console.log('Built shared engine · '+bytes.length+' bytes · '+stamp.toString('hex').slice(0,12))
}finally{
  rmSync(tmp,{recursive:true,force:true})
}
