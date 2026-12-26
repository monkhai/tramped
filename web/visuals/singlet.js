import {MathUtils,Vector2,DataTexture,RepeatWrapping,RedFormat,LinearMipmapLinearFilter,LinearFilter} from 'three'
import {reliefField} from './relief.js'
const {clamp,smoothstep:s}=MathUtils
const bell=(x,w)=>Math.exp(-x*x/(w*w))
const columns=1024,rows=512
let knit

// Lay out the compression jersey by distance about the ribs and height
// above the pelvis. The sides meet at the back. One shared pattern
// crosses the print, so changing the dye never changes the fit.
function cutJersey(){
  const {field,across,along}=reliefField(columns,rows,-80)
  // Short pulls where the lower edge is tucked under the elastic.
  across(3.6,5.1,[[-213,151],[-147,155,.84],[-106,145],[-25,161,.58],[21,145,.8],[92,144,.32],[178,156]])
  across(4.2,5.4,[[-211,212],[-155,184,.79],[-96,168,.86],[-12,177,.29],[73,171,.76],[152,194]])
  across(3.5,4.1,[[-195,207],[-141,190],[-92,188,.79],[-29,201]])
  across(3.96,4.8,[[-22,195],[37,194,.64],[97,183],[164,194,.79],[197,202]])
  across(3.5,4.9,[[-151,258],[-99,236,.85],[-23,216,.42],[67,210,.81],[112,217],[178,252]])
  across(3.4,4.6,[[16,202],[92,221,.55],[137,232,.76],[194,227,.91],[223,241]])
  across(3.7,6.8,[[-234,253],[-181,260,.69],[-136,248],[-82,246,.46],[-31,260]])
  across(3.1,4.9,[[-200,279],[-137,278,.68],[-92,266],[15,259]])
  // The underarm pulls outwards, making fine branches under the chest.
  across(2.4,4.3,[[-117,314],[-70,331,.72],[-7,337,.28],[74,331,.43],[119,325]])
  across(3.1,4.6,[[-207,344],[-148,319,.91],[-107,301,.94],[-37,282]])
  across(3.2,4.5,[[-179,361],[-127,339,.7],[-79,342,.74],[-35,352]])
  across(3.4,4.8,[[31,299],[82,304,.72],[115,323],[182,344]])
  across(2.6,4.4,[[58,355],[117,340],[139,340,.85],[195,357]])
  // Long tension down the shoulder straps tapers into the chest.
  along(1.7,4.2,[[-57,396],[-104,458,.83],[-122,503],[-144,562]],1)
  along(1.7,4.8,[[75,405],[112,461,.92],[126,518],[142,559]])
  across(3.8,4.8,[[275,170],[360,174,.8],[422,155],[490,169,.45],[571,145,.61],[652,171],[745,179]])
  across(4.5,5.3,[[277,192],[354,196,.57],[402,184],[496,192,.58],[576,176],[628,192,.88],[686,201,.36],[746,189]])
  across(3.5,4.3,[[329,241],[388,211,.88],[436,202,.69],[490,217]])
  across(3.4,5.7,[[393,228],[453,223,.71],[503,228,.96],[566,206,.73],[646,209],[733,232]])
  across(2.88,6.5,[[339,242],[411,249,.58],[490,266,.83],[550,249,.34],[655,241,.79],[714,262]])
  along(1.25,8.8,[[425,223],[437,298],[462,410,.8],[420,501]])
  along(1.27,10.4,[[606,196],[612,230,.47],[599,287],[548,406]])
  const data=new Uint8Array(field.length)
  for(let i=0;i<data.length;i++)data[i]=128+Math.round(clamp(field[i]*24,-127,127))
  const map=new DataTexture(data,columns,rows,RedFormat)
  map.wrapS=RepeatWrapping
  map.generateMipmaps=true
  map.minFilter=LinearMipmapLinearFilter
  map.magFilter=LinearFilter
  map.anisotropy=4
  map.needsUpdate=true
  return {field,map}
}

export function fitSinglet(mesh,joints,state,bind){
  knit??=cutJersey()
  mesh.material.userData.jersey=knit.map
  const tension=mesh.material.userData.shirtTension=new Vector2(0,1)
  // The one-piece suit is stretched lengthwise even at rest. Scale the
  // baked fold offsets and the shader's relief by the same amount.
  const slack=state.female?.24:state.bareLegs?0:1
  const {bindPoint:b,position:p}=mesh.geometry.attributes
  const profile=[]
  for(let i=0;i<b.count;i++){
    const x=b.getX(i),h=b.getY(i),z=b.getZ(i),arm=b.getW(i)
    if(h<.106||h>.574||arm>.32)continue
    const az=Math.abs(z),side=Math.sign(z)
    const amount=(1-s(arm,.02,.32))*s(h,.106,.15)
    const front=s(x,.018,.096),back=s(-x,.025,.091)
    const chest=bell(h-.412+.095*az,.063)*bell(az-.07,.066)
    const sternum=bell(h-.411,.086)*bell(az,.019)
    const under=bell(h-.337-1.1*az*az,.018)*bell(az-.066,.067)
    const waist=bell(h-.257,.077)
    const strap=bell(h-.495,.051)*bell(az-.117,.028)
    const chestDepth=.0094*chest-.0036*under+.0022*sternum-.0052*waist+.0028*strap
    const shoulderBlade=bell(h-.431+.32*(az-.062),.062)*bell(az-.089,.041)
    const lat=bell(h-.359,.088)*bell(az-.109,.047)
    const spine=bell(az,.017)*bell(h-.352,.143)
    const blade=.0086*shoulderBlade+.0044*lat-.0016*spine
    // Drape over the pectorals and scapulae without adhering to every
    // small indentation in the body underneath.
    const trunk=s(az,.076,.137)*(1-s(h,.394,.473))
    const zOffset=trunk*(.0065*bell(h-.354,.079)-.0039*waist)
    b.setXYZ(i,x+amount*(front*chestDepth-back*blade),h,z+side*amount*zOffset)
    if(h>.45)continue
    const angle=Math.atan2(z,x-.01),u=Math.round(columns*angle/(2*Math.PI))
    const row=Math.round(h*1000)-80
    const at=(dx,dy)=>knit.field[(row+dy)*columns+((u+dx)&(columns-1))]
    const ridge=.28*at(0,0)+.18*(at(0,4)+at(0,-4)+at(7,0)+at(-7,0))
    const lift=.00067*slack*amount*ridge
    if(Math.abs(lift)<.000015)continue
    const node=h<.22?joints.lumbar:h<.33?joints.middle:joints.chest
    profile.push({j:3*i,node,x:Math.cos(angle)*lift,z:Math.sin(angle)*lift,back})
  }
  function setTension(){
    const {grab=0,cradle=0,hold=0,reach=0,ankle=0,hip=0}=state
    const arc=Math.max(grab,cradle)
    const stretch=s(ankle,12,70)*(1-s(hip,2,71))
    const release=(1-.81*stretch)*(1-.51*reach-.46*hold)
    tension.set(arc,slack*release)
    return release
  }
  if(bind)Object.assign(bind,{jersey:profile,setTension})
  return ()=>{
    const release=setTension(),arc=tension.x
    const a=p.array
    for(const {j,node,x,z,back} of profile){
      const w=release*(1+arc*(.32-1.21*back))
      const m=node.matrixWorld.elements
      a[j]+=w*(x*m[0]+z*m[8])
      a[j+1]+=w*(x*m[1]+z*m[9])
      a[j+2]+=w*(x*m[2]+z*m[10])
    }
  }
}
