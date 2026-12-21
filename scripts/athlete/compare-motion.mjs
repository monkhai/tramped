// Stack the slow takes from two Free Play builds on a phone-sized frame.
// Both builds use the same camera script and the same simulation ticks.
import {renderer} from './offscreen.mjs'
import {execFileSync} from 'node:child_process'
import {mkdir,writeFile,access} from 'node:fs/promises'
import {join} from 'node:path'

const before=process.argv[2]
if(!before)throw Error('Pass the earlier design/renders/frames directory')
const root='design/renders',current=join(root,'frames'),bars=join(current,'captions')
const takes=[
  // Pose, first review frame, length, caption
  ['tuck',113,150,'Triple tuck   ·   35% speed'],
  ['twist',92,77,'Straight twist   ·   31% speed'],
  ['seat',125,151,'Seat drop   ·   22% speed']
]
const output=join(root,'before-after.mp4')
const args=['-nostdin','-y','-loglevel','error'],filters=[],cuts=[]
let length=0
await mkdir(bars,{recursive:true})
await renderer('visuals/review.js',async invoke=>{
  for(const [i,[name,start,count,title]] of takes.entries()){
    const rows=[]
    for(const [k,folder] of [before,current].entries()){
      const n=4*i+k*2,pattern=join(folder,name+'-motion','%03d.jpg')
      for(let j=start;j<start+count;j++)
        await access(pattern.replace('%03d',String(j).padStart(3,'0')))
      const png=await invoke('motionLabel',k?'Updated 3D':'Earlier 3D',title)
      const bar=join(bars,name+'-'+k+'.png')
      await writeFile(bar,Buffer.from(png,'base64'))
      args.push('-loop','1','-framerate','30','-i',bar,
        '-framerate','30','-start_number',String(start),'-i',pattern)
      const common='out_range=tv:out_color_matrix=bt709,format=yuv420p,setsar=1'
      filters.push('['+n+':v]scale=960:64:'+common+'[h'+n+']')
      filters.push('['+(n+1)+':v]scale=960:840:flags=lanczos:in_range=pc:in_color_matrix=bt601:'+common+'[v'+n+']')
      rows.push('[h'+n+'][v'+n+']')
    }
    filters.push(rows.join('')+'vstack=inputs=4:shortest=1,trim=end_frame='+count+',setpts=PTS-STARTPTS[cut'+i+']')
    cuts.push('[cut'+i+']')
    length+=count
  }
})
filters.push(cuts.join('')+'concat=n='+cuts.length+':v=1:a=0[out]')
execFileSync('ffmpeg',[...args,'-filter_complex',filters.join(';'),'-map','[out]','-an',
  '-c:v','libx264','-preset','medium','-crf','19','-maxrate','6100k','-bufsize','7200k',
  '-pix_fmt','yuv420p','-movflags','+faststart',
  '-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',output])
const frames=execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries',
  'stream=nb_frames','-of','default=nw=1:nk=1',output],{encoding:'utf8'})
if(Number(frames)!==length)throw Error('Expected '+length+' frames in '+output)
console.log(output,length,'frames')
