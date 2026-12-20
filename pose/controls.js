import {groups,limits} from './poses.js'
import {icon} from './icons.js'

// Both studios use the same mirrored joint names, ranges and edit gestures.
export function makeControls({container,inputs,getPose,change,finish,getScene,begin=()=>{}}){
  const axes=['','Bend','Sideways','Twist']
  for(const [name,art,labels] of groups){
    const group=document.createElement('section')
    group.className='group'
    group.innerHTML='<h2><i>'+icon(art,18)+'</i>'+name+'</h2>'
    container.append(group)
    for(const rowDef of labels)for(let i=1;i<=3;i++){
      const k=rowDef[i],label=i===1&&k==='lean'?'Pelvic tilt':i===1&&k==='ankle'?'Toe point':rowDef[0]
      const caption=label+' · '+axes[i]
      const row=document.createElement('div')
      row.className='adjust'
      const [lo,hi]=limits[k]
      row.innerHTML='<label for="'+k+'">'+label+'</label><input type="range" min="'+lo+'" max="'+hi+'" step="0.1" id="'+k+'"><span class="value"><input type="number" min="'+lo+'" max="'+hi+'" step="0.1" aria-label="'+label+' in degrees">°</span>'
      group.append(row)
      const [range,number]=row.querySelectorAll('input')
      inputs[k]={row,range,number,mode:i}
      row.hidden=i!==1
      range.setAttribute('aria-label',caption)
      number.setAttribute('aria-label',caption+' in degrees')
      range.onpointerdown=begin
      number.addEventListener('focus',begin)
      range.addEventListener('keydown',begin)
      range.oninput=()=>change({...getPose(),[k]:Number(range.value)})
      range.onchange=range.onblur=finish
      range.onkeydown=e=>{
        if(['ArrowUp','ArrowRight','ArrowDown','ArrowLeft'].includes(e.key)){
          e.preventDefault()
          const dir=['ArrowUp','ArrowRight'].includes(e.key)?1:-1
          const v=getPose()[k]+dir*(e.shiftKey?5:1)
          change({...getPose(),[k]:Math.max(lo,Math.min(hi,Math.round(v*10)/10))})
        }
      }
      range.onkeyup=finish
      number.onfocus=()=>number.select()
      number.onkeydown=e=>{
        if(e.key==='Enter')number.blur()
        if(e.key==='Escape'){number.value=getPose()[k];number.blur()}
      }
      number.onchange=()=>{
        if(number.value!==''&&Number.isFinite(number.valueAsNumber)){
          const v=Math.round(Math.max(lo,Math.min(hi,number.valueAsNumber))*10)/10
          change({...getPose(),[k]:v})
          finish()
        }
        number.value=getPose()[k]
      }
      row.onpointerenter=()=>getScene()?.mark(k)
      row.onpointerleave=()=>getScene()?.mark('')
    }
  }
}
