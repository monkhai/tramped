// Use the same turns and slow shots as the individual exports. Reading
// the uncompressed PNGs and source JPEGs avoids a second H.264 encode.
import {execFileSync} from 'node:child_process'
import {accessSync} from 'node:fs'
import {join} from 'node:path'

const root='design/renders'
const paper='pad=max(iw\\,ih):max(iw\\,ih):(ow-iw)/2:(oh-ih)/2:color=0xfcf3ea'
const gym='crop=1008:1008:72:0'
const edits=[
  // Source, first frame, frame count, framing
  ['tuck',8,96,paper],
  ['tuck-motion',113,150,gym],
  ['twist-motion',94,77,gym],
  ['twist',3,94,'crop=648:648:60:12'],
  ['pike',300,60,paper],
  ['seat-motion',133,136,'crop=1008:1008:90:0']
]
const args=['-nostdin','-y','-loglevel','error']
const filters=[],parts=[]
let frames=0
for(const [i,[pose,first,count,framing]] of edits.entries()){
  const jpeg=pose.endsWith('-motion')
  const input=join(root,'frames',pose,jpeg?'%03d.jpg':'%03d.png')
  for(let j=first;j<first+count;j++)accessSync(input.replace('%03d',String(j).padStart(3,'0')))
  args.push('-framerate','30','-start_number',String(first),'-i',input)
  const matrix=jpeg?':in_color_matrix=bt601':''
  const scale='scale=1008:1008:flags=lanczos:in_range=pc:out_range=tv:out_color_matrix=bt709'+matrix
  filters.push('['+i+':v]trim=end_frame='+count+',setpts=PTS-STARTPTS,'+framing+','+scale+
    ',setsar=1,format=yuv420p[v'+i+']')
  parts.push('[v'+i+']')
  frames+=count
}
const output=join(root,'showcase.mp4')
filters.push(parts.join('')+'concat=n='+edits.length+':v=1:a=0[out]')
execFileSync('ffmpeg',[...args,'-filter_complex',filters.join(';'),'-map','[out]','-an',
  '-c:v','libx264','-preset','medium','-crf','19','-maxrate','4700k','-bufsize','5500k',
  '-pix_fmt','yuv420p','-movflags','+faststart',
  '-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',output])
const result=execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries',
  'stream=nb_frames','-of','default=nw=1:nk=1',output],{encoding:'utf8'})
if(Number(result)!==frames)throw Error('Incomplete video, expected '+frames+' frames')
console.log(output,frames,'frames')
