import {film,footageLink} from './references.js'
import {labels,pretty,title} from './experiments.js'
import {checkpoints,outcome,reading,takeoff} from './analysis.js'

function table(head,rows) {
  return '<table><thead><tr>'+head.map(h=>'<th>'+h+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
}
const fmt=(v,d=0)=>Number(v.toFixed(d))===0?(0).toFixed(d):v.toFixed(d)
const pair=(a,b,unit='')=>[a,b].map(v=>Math.round(v)+unit)
export function evidence() {
  const {depth,full,push,trials}=FILM_FIT
  const [,yan]=trials
  const ratio=TIMING_RATES.pike[0]/TIMING_RATES.straight[0]
  const athlete=(r,i)=>`<a href="${footageLink(film[i])}" target="_blank" rel="noopener">${r.observed.name} ↗</a>`
  return `<h3>How much faster is the fold?</h3>
    <p>On the same takeoff, the game’s Timing mode gives ${ratio.toFixed(2)}× for held pike versus straight.
    Our deepest model pike predicts ${full.toFixed(2)}×. Two side views suggest about 2× between folded and extended phases.</p>
    ${table(['Footage','Folded 360°','Extended 180°','Ratio'],trials.map((r,i)=>[
      athlete(r,i),...pair(r.observed.foldedMs,r.observed.extendedMs,' ms'),r.observed.ratio.toFixed(2)+'×']))}
    <p class="fine">Hand-timed from the World Gymnastics men’s trampoline final. Allow about two frames per mark at 50 fps, or up to 80 ms per interval. For Yan that alone gives a possible ratio of ${yan.observed.ratioBounds.map(x=>x.toFixed(2)).join('–')}×. A side view cannot resolve 3D twist speed.</p>
    <h3>How well does it predict another jump?</h3>
    <p>We used Wang’s two intervals to pick a ${depth}% fold and a push starting ${push} ms after contact. With those settings fixed, the only input from Yan was the preceding bounce time.</p>
    ${table(['Yan · ms','Film','Model','Gap'],[
      ['Bed contact','contactMs','contactMs'],['Air time','flightMs','equalHeightMs'],
      ['Folded 360°','foldedMs','foldedMs'],['Extended 180°','extendedMs','extendedMs']
    ].map(([name,a,b])=>{
      const v=yan.observed[a],p=yan.predicted[b]
      return [name,...pair(v,p),(p>v?'+':'')+Math.round(p-v)]
    }))}
    <p class="fine">The model assumes a steady pose for each interval and equal centre-of-mass heights on takeoff and return. It overestimates Yan’s airtime. The fitted inputs describe one possible motion. No one measured either athlete’s push start or fold depth.</p>
    <p>Using Yan’s measured folded time as well, the same shape ratio gives ${Math.round(yan.fittedMs)} ms for the extended half turn. The deepest pike would give ${Math.round(yan.fullMs)} ms.</p>
    <button id="fit">Compare ${depth}% and 100% folds</button>
    <h3>Current game · Timing</h3>
    ${table(['Flip speed','Before','Twisting','After'],Object.entries(TIMING_RATES).map(([name,r])=>[
      title(name),...r.map(x=>Math.round(x)+'°/s')]))}
    <p class="fine">Three fifth-bounce replays with full charge and two half-twist taps. We sampled 450, 800 and 1,400 ms after toe-off. These figures describe game mechanics. The model uses separate movements.</p>
    <h3>How the lab works</h3>
    <p>The bed pushes against the feet. The force and its distance from the centre of mass change angular momentum. In flight, 17 segments move around that centre while world angular momentum stays constant.</p>
    <p>Flip and twist follow the body frame, measured from upright at entry. The centre dot marks the centre of mass. The dial shows flip modulo 360°. Negative values show the opposite direction. The animation stops at estimated first touch.</p>
    <p>Choose <b>Torso speed · side</b> to track the line from hips to shoulders. As the spine bends, that line can turn faster or slower than the dial. Its chart uses the side projection even if you switch cameras.</p>
    <p class="fine">The model prescribes joint angles and assumes a 70 kg athlete. It leaves out muscle limits, air drag and landing control. Extreme movements can exceed human capabilities. Use this for game design.</p>
    <p class="fine"><a href="https://ojs.ub.uni-konstanz.de/cpa/article/download/6340/5709" target="_blank" rel="noopener">Burke, Yeadon &amp; Hiley · Takeoff</a> ·
    <a href="https://www.siam.org/publications/siam-news/articles/a-new-twisting-somersault/" target="_blank" rel="noopener">Dullin · Twisting dynamics</a> ·
    <a href="https://pubmed.ncbi.nlm.nih.gov/8336353/" target="_blank" rel="noopener">Yeadon · Tilt</a></p>`
}

function checkpointsTable(runs) {
  const times=checkpoints(runs[1])
  if(!times.length)return ''
  const rows=times.map(([k,ms])=>{
    const values=runs.map(r=>reading(r,ms))
    const show=(key,d)=>values.map(v=>v?fmt(v[key],d):'—').join(' / ')
    return [k+' · '+Math.round(ms),show('flipSpeed',0),show('flipDeg',0),show('tiltDeg',1)]
  })
  return `<h3>During the change · A / B</h3>
    ${table(['Time (ms)','Flip °/s','Turned °','Tilt °'],rows)}
    <p class="fine">Both trials use B’s times. We sample 25 ms before the change, halfway through the hold and 25 ms after the return. A dash means the trial has ended.</p>`
}

export function summary(runs) {
  const stats=runs.map(r=>({...takeoff(r),...outcome(r)}))
  const rows=[
    ['Time on bed (ms)','contactMs',0],['Shape start vs toe-off (ms)','shapeFromToeOffMs',0],
    ['Vertical speed (m/s)','vertical',2],['COM rise (m)','rise',2],
    ['Momentum gained (kg·m²/s)','gain',1],['Launch momentum (kg·m²/s)','momentum',1],
    ['Straight flip potential','straightTurns',2],
    ['Time to first touch (ms)','airMs',0],['Flip in flight (°)','flipDeg',1],
    ['Twist in flight (rev)','twistRev',2],['Max tilt (°)','peakTiltDeg',1]
  ]
  const data=rows.map(([name,key,d])=>[name,...stats.map(s=>fmt(s[key],d))])
  const params=Object.keys(runs[0].o).map(k=>[labels[k],...runs.map(r=>pretty(k,r.o[k]))])
  return `<p>Both trials align at toe-off. Negative start times mean the first shape began on the bed. The flight totals stop at estimated first touch.</p>
    ${table(['Outcome','A','B'],data)}
    <p class="fine">Straight flip potential estimates how many flips the launch would allow in a fixed straight pose, returning to the same height.</p>
    ${checkpointsTable(runs)}
    <h3>Inputs</h3>${table(['Parameter','A','B'],params)}
    <p class="fine">The chart uses simulation time. Playback speed affects only the viewer.</p>`
}
