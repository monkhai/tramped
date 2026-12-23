// 112.5 bpm. Every beat is an integer number of samples, even after
// splitting it into sixteenths. The four parts share a downbeat.
const rate=24000,beat=12800,tau=2*Math.PI

// Render a single note, then reuse it at different velocities and lengths.
// A fast-decaying modulator gives the keys and mallets a brighter attack.
function tone(instrument,midi){
  const bass=instrument==='bass',keys=instrument==='keys'
  const hz=440*2**((midi-69)/12)
  const samples=new Float32Array(rate*(bass?1:2))
  for(let i=0;i<samples.length;i++){
    const t=i/rate,p=tau*hz*t
    const attack=1-Math.exp(-t*(keys?105:360))
    const bite=Math.exp(-t*(bass?15:8))
    let voice
    if(bass){
      const q=p+.42*(1-bite)
      voice=Math.sin(q)+(.32+.28*bite)*Math.sin(2*q)+.17*Math.sin(3*q)
    }else if(keys){
      voice=.64*Math.sin(p+(.14+.84*bite)*Math.sin(2*p))+
        .36*Math.sin(p*1.003)+.21*Math.sin(2*p)*Math.exp(-3*t)
    }else{
      const q=p+.09*Math.sin(5*tau*t)
      voice=Math.sin(q+.71*bite*Math.sin(3*q))+.21*Math.sin(2*q)+.22*bite*Math.sin(4.01*q)
    }
    samples[i]=voice*attack*Math.exp(-t*(bass?3.5:keys?2.25:4.8))
  }
  return samples
}

function drum(kind,random){
  const samples=new Float32Array(rate/2)
  let low=0
  for(let i=0;i<samples.length;i++){
    const t=i/rate,noise=random()*2-1
    low+=.42*(noise-low)
    const high=noise-low
    let voice
    if(kind==='kick'){
      const sweep=2.4*(1-Math.exp(-44*t))
      voice=Math.sin(tau*(54*t+sweep))*Math.exp(-14*t)+.18*high*Math.exp(-140*t)
    }else if(kind==='clap'){
      // Three little flams before the tail, like hands hitting together.
      const slap=t<.027?t%.009:t-.027
      voice=(.48*high+low)*Math.exp(-slap*(t<.027?180:24))+.5*Math.sin(tau*198*t)*Math.exp(-28*t)
    }else voice=high*Math.exp(-55*t)
    samples[i]=voice*Math.min(1,t*950)
  }
  return samples
}

// Print a little room into the loops, with no reverb running during play.
function room(part){
  for(const [delay,level] of [[.031,.16],[.047,.13],[.083,.11],[.144,.08]]){
    const lag=Math.round(delay*rate)
    const tail=part.slice(-lag)
    for(let i=part.length-1;i>=lag;i--)part[i]+=level*part[i-lag]
    for(let i=0;i<lag;i++)part[i]+=level*tail[i]
  }
}

export function compose(seed){
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const pick=items=>items[Math.floor(random()*items.length)]
  const bars=n=>new Float32Array(n*4*beat)
  // Different phrase lengths realign after 120 bars. All pitched parts
  // follow the same four-bar harmony, including across the loop seam.
  const keys=bars(8),bass=bars(4),drums=bars(6),lead=bars(20)
  const bank=new Map()
  function note(part,name,pitch,at,level,beats){
    const id=name+pitch
    if(!bank.has(id))bank.set(id,pitch?tone(name,pitch):drum(name,random))
    const sound=bank.get(id),start=Math.round(at*beat)
    const length=Math.min(sound.length,Math.round(beats*beat))
    // Let late notes and echoes ring into the first bar. Dampen the
    // keys more slowly than the bass to keep some overlap between chords.
    const release=rate*(name==='keys' ? .22 : .045)
    for(let i=0;i<length;i++){
      part[(start+i)%part.length]+=sound[i]*level*Math.min(1,(length-i)/release)
    }
  }

  // Dmaj9, E6, C#m7, F#m9. Keep the upper voices close between chords.
  const chords=[[50,57,61,64,66],[52,56,59,61,64],[49,56,59,64,68],[54,57,61,64,68]]
  for(let bar=0;bar<8;bar++){
    const chord=chords[bar%4],start=bar*4
    const answer=pick([1.5,1.5,1.75,2.5])
    for(const [i,pitch] of chord.entries()){
      const roll=.009*i
      note(keys,'keys',pitch,start+roll,.059-i*.004,2.75)
      if(i>0)note(keys,'keys',pitch,start+answer+roll,.034,1.3)
    }
    const high=pick(chord.slice(2))+12
    note(keys,'keys',high,start+3,.032,1.6)
    note(keys,'keys',high,start+3.75,.009,1.25)
    if(bar>=4)note(keys,'keys',chord[2]+12,start+.54,.031,.82)
  }
  for(const [bar,chord] of chords.entries()){
    const root=chord[0]-12,start=bar*4
    note(bass,'bass',root,start,.155,1.2)
    note(bass,'bass',root+12,start+1.54,.087,.38)
    note(bass,'bass',root,start+2,.128,.9)
    note(bass,'bass',root+pick([7,12]),start+3.54,.094,.37)
  }
  for(let bar=0;bar<6;bar++){
    const start=bar*4
    for(const pos of [0,bar%2?1.54:1.75,2.54])note(drums,'kick',0,start+pos,.21,.84)
    for(const pos of [1,3])note(drums,'clap',0,start+pos+.018,.094,.65)
    for(let i=0;i<8;i++){
      const off=i%2===1
      note(drums,'hat',0,start+i/2+(off ? .04 : 0),off ? .055 : .026,.32)
    }
    if(bar%2)note(drums,'hat',0,start+2.79,.037,.2)
    if(bar%3===2)note(drums,'clap',0,start+3.75,.044,.3)
  }

  // A call and response in A major pentatonic. Reuse the rhythm and
  // change the answer between phrases instead of picking unrelated notes.
  const scale=[69,71,73,76,78,81]
  const call=pick([[2,3,4,3],[3,2,1,2],[2,4,3,2]])
  for(let bar=0;bar<20;bar++){
    const answer=bar%2===1
    const motif=answer?pick([[4,3,2,0],[3,1,2,1],[5,4,3,2]]):call
    const rhythm=answer?[0,.79,1.54,2.54]:[.54,1.29,2,3.54]
    for(const [i,pos] of rhythm.entries()){
      const pitch=scale[motif[i]],at=bar*4+pos
      note(lead,'bell',pitch,at,i===0 ? .077 : .067,i===1 ? .72 : 1.45)
      note(lead,'bell',pitch,at+.75,.019,1.1)
      note(lead,'bell',pitch,at+1.5,.007,1.1)
    }
  }
  room(keys)
  room(lead)
  return {rate,beat:beat/rate,parts:[keys,bass,drums,lead]}
}
