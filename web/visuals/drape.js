import {DataTexture,LinearFilter,LinearMipmapLinearFilter,RepeatWrapping} from 'three'
import {smoothstep as s,clamp,lerp} from 'three/src/math/MathUtils.js'
import {reliefField} from './relief.js'

// The trousers are cut around each leg, with a shared centre seam above
// the fork. Each quarter turn along the pattern spans 128 units. The
// front is 0, the outside 128, the back 256 and the inseam 384 or -128.
// The horizontal creases run up into the seams where the cloth is held.
// These are short, tapered tucks, with long clear panels between groups.
const width=512,height=1024,origin=128

function waistband({along},side,bent){
  // Irregularly spaced pairs emerge below the elastic and relax in the
  // first few centimetres. The back stretches smooth when seated.
  for(let i=0;i<18;i++){
    const x=7+i*14+.9*Math.sin(5*i+side),v=i*43.72+side
    const end=-20+26*Math.cos(v),shear=13*Math.sin(v*1.3)
    const depth=(3.1+1.22*Math.cos(v*1.6))*(bent?1-.78*s(x,87,212):1)
    along(depth,4.15,[[x,-101],[x+.5,-88,1,.69],[x+shear*.43,-72,.73],[x+shear,end]],i%3===0?-1:1)
  }
  along(3.5,5.1,[[14,-99],[21,-61],[30,-28,.6],[41,21]])
  along(3.8,5.7,[[93,-99],[87,-69],[75,-28,.62],[71,-4]],1)
  along(2.3,4.3,[[85,-103],[77,-78],[70,-58,.53],[56,-22]])
}

function openHip({across,along},side){
  const j=side*6
  // Tension at the fork runs high on the side seam. Alternate shorter
  // gathers have a common origin but fan out towards that pull.
  along(5.9,5.1,[[117,-91],[90,-39,.86],[53,7+j],[10,67,.29],[-25,115]])
  across(5.42,6.2,[[-34,94],[11,37+j,.16],[50,14-j,.85],[81,9],[108,2,.76],[138,-14]])
  across(3.9,6.4,[[12,68],[36,43,.31],[70,36+j*.54],[93,31,.85],[122,29]])
  across(3.5,6.9,[[20,114],[47,82-j,.51],[98,48-j,.69],[136,45]],1)
  across(3.8,6.1,[[-89,169],[-55,122,.41],[-16,89],[0,85,.52],[26,68]],1)
  across(2.8,4.9,[[-64,160],[-23,113],[5,97,.62],[26,76]])
  along(3.3,5.8,[[19,-18],[16,26,.21],[-16,88],[-44,127,.32],[-47,209]],1)
  // A broad, shallow bias in the satin follows the length of the thigh.
  along(2.3,9.8,[[4,-64],[15,-34,.65],[48,40,.34],[66,82,.61],[94,210]])
  along(2.1,12,[[120,5],[92,106,.32],[76,201,.76],[76,308]])
  along(1.8,12,[[-43,77],[4,135,.47],[29,194,.8],[50,309]],1)
  along(2.7,6.3,[[134,-21],[111,19],[108,60,.53],[95,128]])
  across(3.1,9.7,[[34,159],[80,94,.47],[125,61+j],[158,38+j,.55],[192,45]])
  along(2.1,11,[[104,57],[102,139],[70,199,.49],[63,268]],1)
  // The seat is smooth where it spans the glutes.
  across(5.8,7.6,[[145,-2],[176,36+j,.56],[212,55],[249,80-j,.68],[287,130,.78],[323,141]])
  across(4.2,5.6,[[190,49],[215,74-j,.66],[254,111+j,.94],[292,126]])
  across(2.6,11,[[201,101],[218,117,.32],[253,145,.91],[293,196-j]])
  along(3.3,10.4,[[151,26],[179,153,.66],[216,235,.74],[277,399]],1)
  along(1.9,7.6,[[186,88],[212,155,.51],[220,197],[246,261]])
  along(3.9,6.4,[[276,48],[272,87,.61],[303,151],[329,189,.5],[338,214]])
}

// With the foot pointed on a straight leg the stirrup draws the satin
// tight. Long diagonal pulls start at the waistband and side of the hip.
function extendedHip({across,along},side){
  const j=5*side
  along(4.7,5.1,[[116,-96],[89,-70,.54],[54,-15-j],[24,48,.78],[-9,104,.61],[-35,143]])
  along(3.8,6.3,[[71,-96],[51,-63,.91],[32,-23+j,.69],[20,21],[14,99]])
  along(3.7,9.7,[[92,-71],[67,-4,.63],[55,46],[62,114,.47],[87,178]],1)
  along(3.6,6.6,[[35,-94],[32,-52,.7],[24,2,.48],[10,68]])
  across(4.3,8.6,[[-23,131],[-14,99,.54],[13,58],[36,41,.76],[82,29]],1)
  across(3.4,7.4,[[-30,145],[-12,107,.38],[21,61+j],[67,64,.42],[92,88]])
  across(2.4,9.1,[[4,52],[41,26-j,.68],[68,14],[125,5]])
  along(2.8,9.9,[[154,-81],[145,-21,.74],[131,54],[127,155,.58],[88,255]])
  along(2.6,9.8,[[127,74],[109,116,.72],[98,186,.83],[38,305]])
  along(2.2,14,[[-16,96],[38,151,.49],[63,222],[84,280]])
  along(2.6,10.6,[[230,-41],[203,33,.81],[188,99],[171,213]])
  across(4.3,10.4,[[141,5],[196,47-j,.63],[231,76,.99],[260,103,.7],[303,171]])
  across(3.4,7.6,[[184,61],[225,91-j,.71],[259,127],[294,152]])
  along(3.2,8,[[177,77],[209,185,.61],[261,242,.52],[290,324]],1)
  along(3.2,7.8,[[303,81],[280,111,.6],[289,157],[320,212]])
}

// On the way into a tuck the thigh bends before the calf closes on
// it. Slanted folds span the gap. A tight tuck compresses those same
// areas into shorter pinches above the cuff and beside the knee.
function halfHip({across,along},side){
  const j=side*4
  // The waist and the thigh touch in a deep hinge. Route the pinched
  // ends separately on the waist and leg sides of this contact.
  across(5.5,4.2,[[74,-99],[127,-82],[158,-59+j,.78],[192,-37]])
  across(4.9,4.9,[[89,-99],[133,-63,.86],[142,-25],[167,20]])
  across(5.3,4.6,[[95,-75],[126,-21,.85],[145,23],[194,43]])
  across(3.8,5.2,[[63,117],[95,80,.87],[119,48],[144,45,.71],[174,75]])
  across(5.7,5.5,[[32,107],[70,97,.68],[98,93],[123,112+j,.85],[155,154],[176,200]])
  along(4.5,8.3,[[42,97],[82,127,.72],[99,158],[108,194+j,.89],[117,273],[127,361]])
  along(4.2,7.6,[[143,66],[138,126,.56],[126,235],[121,307,.64],[80,390]])
  along(6.3,8.6,[[177,72],[173,120,.38],[152,190+j,.8],[135,256],[119,331,.8],[101,405]],1)
  along(5.3,7.3,[[201,105],[183,167+j,.76],[157,269],[132,326,.82],[113,344,.61],[89,401]])
  along(3.4,6.9,[[231,123],[185,223,.71],[160,273],[146,358]])
  across(4.3,7.6,[[-97,210],[-69,189,.71],[-23,111],[13,86,.63],[71,63]])
}

function closedHip({across,along},side){
  // A fan of short pinches radiates from the side of the elastic. The
  // innermost lines end at the fold and reappear on the front panel.
  const j=side*3
  across(3.4,4.1,[[120,-99],[148,-87,.8],[166,-75,.96],[186,-72,.59],[203,-67]])
  across(3.9,4.4,[[115,-97],[130,-85,.84],[147,-70],[155,-62,.78],[169,-35]])
  across(4.7,3.8,[[107,-102],[121,-82,.88],[130,-66],[141,-48+j,.84],[157,-11]])
  across(5.4,3.7,[[97,-98],[114,-76,.69],[127,-55],[141,-25,.83],[162,7]])
  across(3.8,5.2,[[151,-101],[180,-77,.81],[202,-64],[228,-51]])
  across(4.7,3.6,[[72,91],[95,69,.91],[113,39],[135,10,.76],[159,10]])
  across(6.2,4.4,[[73,96],[96,82,.91],[116,67],[132,57],[147,51,.79],[170,35]])
  across(5.1,4.2,[[64,101],[95,93,.89],[121,82-j],[142,73],[163,72,.63],[189,59]])
  across(4.8,4.3,[[69,106],[100,102,.82],[128,99+j],[145,96,.77],[175,91]])
  across(3.4,5.7,[[64,109],[105,117,.63],[137,119],[157,129,.37],[186,154]])
  across(3.2,7.4,[[38,136],[67,142+j,.31],[108,148],[128,149,.73],[152,176]])
  along(4.7,6.2,[[159,122],[141,169,.74],[121,218],[93,310]])
  along(4.1,8.2,[[190,124],[161,184,.7],[134,245],[118,317]])
  across(4.6,7.1,[[-93,227],[-65,156,.32],[-26,98],[2,82,.97],[50,76]])
}

function openKnee({across,along},side){
  const j=side*7
  // The kneecap pushes the fabric outward, pulling a long soft roll
  // across the knee. Several short folds die into the outside seam.
  across(3.1,7.9,[[16,412],[45,389+j,.55],[83,348-j],[143,326]])
  across(3.7,8.6,[[-53,449],[-21,414-j,.8],[8,411+j,.74],[39,413+j,.81],[65,432,.38],[94,469]])
  across(5.3,7.2,[[-70,517],[-35,460-j*.6,.7],[2,437+j*.36],[33,455+j,.85],[76,510]])
  across(5.3,6.2,[[44,461],[68,428+j],[100,419,.80],[129,410-j,.66],[163,375]])
  across(3.4,6.8,[[65,430],[92,392,.63],[122,380,.58],[154,363-j,.38],[175,335]])
  across(2.6,5.8,[[80,477],[117,438+j,.73],[147,429],[186,409]])
  along(2.4,9.1,[[96,230],[113,305,.25],[85,382,.71],[57,414,.4],[44,495]])
  across(3.4,6.2,[[-113,389],[-78,410+j,.47],[-43,398],[9,400]],1)
  across(3.9,5.8,[[-127,412],[-107,417-j,.82],[-70,439,.95],[-28,427.5,.51],[2,418]])
  across(3.3,6,[[-142,425],[-101,446,.57],[-65,464-j],[1,511,.33],[32,556]],1)
  // The back panel draws inwards and down from one side of the knee.
  across(3.7,9.3,[[129,287],[182,341-j,.57],[229,368+j],[275,414,.54],[328,417]])
  across(6.1,6.9,[[144,333],[202,384-j,.74],[235,406],[276,424,.98],[303,427,.83],[335,412]])
  across(4.7,6,[[195,388],[228,418,.67],[254,437],[309,454]])
  across(3.1,8.4,[[149,400],[190,416+j,.91],[217,436,.94],[266,470]])
  along(2.7,5.6,[[290,315],[291,356,.36],[286,394,.85],[307,441,.46],[310,458]],1)
  along(2.6,10.3,[[187,389],[208,459],[238,525,.53],[248,660]])
}

function extendedKnee({across,along},side){
  const j=side*6
  along(2.3,10.2,[[81,178],[60,274,.42],[49,308],[52,397]])
  across(2.8,8.8,[[32,414],[66,397-j,.74],[89,378],[125,346,.59],[151,318]])
  across(2.7,6.2,[[-66,480],[-23,438,.43],[7,421+j,.71],[38,433],[61,461,.57],[73,512]])
  across(2.4,7.6,[[49,466],[85,436-j,.74],[128,389,.94],[178,378]])
  across(2.2,7.2,[[-150,415],[-117,433,.76],[-74,440+j],[-18,425,.55],[5,409]])
  along(2.8,7,[[74,392],[75,461,.62],[54,507],[25,633]],1)
  across(3.9,7.8,[[141,338],[193,395+j,.87],[239,423,.94],[289,440],[340,408]])
  across(3.1,6.4,[[163,381],[204,410-j,.83],[246,441],[305,461]])
  along(2.8,10.1,[[158,378],[192,449,.79],[222,517],[248,624]])
}
function halfKnee({across,along},side){
  const j=side*3
  along(4.9,8.4,[[174,147],[176,233,.66],[161,278],[148,320,.91],[122,366],[82,397]])
  along(5.2,7.3,[[215,209],[194,271,.78],[172,303],[141,342],[105,379,.65],[57,398]])
  along(5.5,6.7,[[218,259],[194,329,.76],[144,375],[102,408,.65],[76,438]])
  across(5.3,5.8,[[11,447],[42,425,.57],[83,401+j],[130,377,.95],[176,360]])
  across(5.9,6.3,[[33,456],[72,438,.67],[109,420],[150,413-j,.71],[201,376]])
  across(5.6,6.1,[[41,483],[84,474-j],[116,468,.78],[160,451,.65],[235,433]])
  across(4.5,6.8,[[70,517],[112,501],[175,493,.71],[218,467],[251,459]])
  across(4.2,6.7,[[120,383],[175,403,.87],[233,417],[293,427],[342,401]])
  across(3.7,7.3,[[127,489],[183,482,.73],[231,472],[296,459],[339,463]])
  across(3.4,6.3,[[-155,441],[-91,414,.85],[-45,381],[-17,359]])
  across(4.7,7.2,[[-151,454],[-93,469],[-58,494,.67],[-4,513]])
  // A small set of lengthwise rolls crosses the exposed shin.
  along(5.1,8.2,[[70,482],[97,532,.81],[119,570],[132,633,.91],[142,725],[198,823]])
  along(5.2,7.9,[[26,507],[71,547,.56],[95,613],[99,696],[121,813]],1)
  along(3.8,6.5,[[6,651],[46,698,.81],[71,742],[105,802]])
}

function closedKnee({across,along},side){
  // Concentrate the strongest folds behind the outside of the kneecap.
  // Their very narrow ends separate as they run back up the thigh.
  const j=side*3.1
  across(5.8,4.8,[[53,238],[81,301+j,.35],[97,353-j],[107,396,.96],[116,422,.68],[122,435]])
  across(5.1,4.75,[[42,297],[65,338+j,.44],[87,371],[98,405,.88],[107,421],[122,439]])
  across(4.9,4.3,[[27,316],[53,365,.26],[72,388+j],[89,422,.94],[113,443]])
  across(2.8,3.9,[[56,366],[57,398,.56],[74,419+j],[103,451]])
  across(3.7,6.1,[[46,557],[60,528-j,.44],[83,497,.97],[103,470-j,.85],[126,455]])
  across(3.2,5.3,[[69,567],[85,532,.71],[101,494-j],[122,466,.64],[143,463]])
  across(3.1,4.3,[[86,594],[106,534,.83],[128,505+j],[151,483]])
  across(4.7,6.5,[[113,369],[161,392],[210,408,.81],[278,432,.77],[351,409]])
  across(4.3,6.7,[[106,492],[163,475,.89],[225,459],[274,467],[340,457]])
  across(3.2,4.6,[[-130,413],[-82,403],[-63,391,.69],[-41,368]])
  across(3.2,5,[[-140,456],[-93,480,.67],[-74,507],[-17,538]])
  along(3.4,5.2,[[167,418],[146,439],[175,478]],1)
}

function stretchedShin({across,along},side){
  const j=side*5
  along(2.9,10.5,[[-48,500],[-57,602,.66],[-43,643],[-6,742,.83],[31,774]])
  along(3.8,6.4,[[112,548],[84,642,.69],[68,697],[55,736,.62],[47,788]],1)
  along(2.9,9.2,[[145,544],[153,609,.53],[160,711],[210,755]])
  along(2.9,7.3,[[293,489],[279,637,.72],[256,696],[219,770]])
  across(3.4,7.9,[[-123,623],[-71,701,.71],[-27,736],[36,776],[93,814]],1)
  across(4.7,6.5,[[-121,693],[-61,742,.52],[-12,778+j],[49,786,.71],[83,762]])
  across(4.3,5.7,[[27,774],[67,765,.78],[94,739+j],[129,713,.48],[169,717]])
  across(3.3,6.9,[[54,790],[111,749,.81],[156,747],[192,760,.62],[225,804]])
  across(3.7,7.8,[[-137,733],[-72,778,.55],[-21,793-j],[29,808,.84],[92,812]])
  across(4.2,5.7,[[6,822],[44,805,.69],[119,788-j],[162,774,.74],[233,764]])
  across(4.8,5.8,[[129,801],[207,776,.78],[246,778],[284,770,.77],[364,687]])
  across(4.4,6.2,[[95,819],[160,800,.64],[232,799],[277,796],[359,762-j]])
  across(3.6,4.3,[[-109,788],[-51,811,.83],[4,821],[69,818,.72],[117,807]])
}

function shin({across,along},side,bent){
  const j=side*7
  const ease=bent?.14:1
  // The shin stays under tension. Leave long shallow traces of that pull
  // in the cloth, then progressively bunch the free length near the cuff.
  along(ease*4.3,8.3,[[-42,505],[-22,611,.78],[-5,675+j],[33,751,.71],[53,789]],1)
  along(ease*2.9,7.5,[[32,524],[28,640,.36],[46,689-j],[77,751,.59],[96,802]])
  if(bent){
    along(4.3,6.1,[[83,631],[58,679,.78],[68,743],[104,797]],1)
    along(3.1,4.7,[[-66,634],[-32,736,.91],[-23,786],[8,821]],1)
    across(3.2,7.8,[[-142,742],[-51,765,.49],[13,783-j],[54,776,.6],[142,674]])
    across(3.7,5.9,[[-126,772],[-49,796+j,.67],[16,805,.94],[91,803-j],[158,789]])
    across(3.8,5.7,[[84,828],[108,796],[166,779],[243,816],[312,789]])
    across(3.8,6.4,[[165,765],[226,775,.71],[280,770],[308,716,.85],[340,597]])
    along(4.1,6.7,[[119,551],[126,639,.51],[124,724],[144,792]])
    across(4.8,6.4,[[69,788],[103,765,.84],[151,719],[183,666,.43],[217,639]])
    return
  }
  across(5.8*ease,9.7,[[-134,620],[-93,663,.76],[-40,688-j],[12,723+j,.96],[38,725]])
  across(4.9,7.4,[[-147,681],[-91,707-j,.46],[-43,735],[-6,743+j,.71],[24,779]])
  across(4.2,8.9,[[7,799],[28,750-j,.64],[48,721+j],[89,652-j,.5],[154,607]])
  across(3.8,6.8,[[21,783],[42,748,.48],[61,734+j],[103,731,.41],[138,738]])
  across(3.7,5.2,[[45,762],[83,740],[111,711-j,.55],[133,675]])
  across(ease*3.2,8.9,[[115,600],[153,668+j,.42],[205,682],[249,736-j,.61],[263,764]])
  along(3.3,8.1,[[153,538],[139,662,.52],[156,715+j],[200,764,.48],[221,824]])
  along(3.2,6.7,[[98,631],[94,693,.32],[68,762],[67,797,.34],[78,823]],1)
  along(2.3,10.7,[[252,435],[283,552,.22],[288,688,.72],[271,753]])
  along(2.7,8.9,[[308,524],[288,648-j,.9],[279,716,.71],[252,807]])
  // Short, offset rolled ridges immediately above the hem.
  across(4.5,5.2,[[-110,735],[-80,765-j],[-24,772+j],[15,778,.54],[61,815]])
  across(5.4,5.6,[[-56,822],[0,786-j,.98],[42,781,.82],[72,786,.71],[127,766+j,.76],[180,728]])
  across(4.3,4.2,[[-92,771],[-59,790,.48],[-18,809-j],[41,813,.66],[103,806]])
  across(5.4,5.1,[[23,812],[57,810-j,.73],[106,799],[147,781],[200,802,.52],[217,829]])
  across(3.9,3.7,[[-64,827],[-6,822,.73],[42,825,.95],[75,817]])
  across(3.7,4.8,[[161,742],[183,754,.78],[222,777],[268,780-j,.99],[339,712-j]])
  across(5.2,5.1,[[124,836],[175,810-j,.62],[218,803,.73],[244,808,.97],[286,791-j],[361,782]])
  across(4.5,4.8,[[153,827],[210,825-j],[270,814],[320,813,.73],[367,786]])
}

// The hands load opposite sides of the lower leg. In pike the pull starts
// under the calf. In tuck it starts across the front of the shin. Bake
// the broad folds at mesh resolution. Both the hand fit and the actual
// trouser vertices use these same displacements, in metres.
const start=384,step=2,rows=226,columns=72
function handPull(side,round){
  const {field,across,along}=reliefField(width,512,-start)
  const j=side*3
  if(round){
    // Folded leg. The thumb lands ahead of the other four fingers.
    along(3.4,9,[[67,465],[99,505,.68],[92,540+j],[67,569,.76],[40,588]])
    along(3.7,10,[[153,480],[135,538,.54],[104,573],[68,608,.69],[32,623]],1)
    along(3.2,8,[[141,545],[111,607,.86],[91,646],[56,708],[45,744]])
    along(4.8,10,[[93,631],[79,665+j],[75,708,.78],[102,761],[125,790]],1)
    along(3.7,9,[[19,634],[35,680,.69],[52,715],[57,800]])
    across(3.1,7,[[-98,607],[-55,631,.81],[-24,634+j],[4,644],[56,656]])
  }else{
    // Straight leg. Long bias pulls spread toward the knee and ankle.
    along(5.7,11,[[162,405],[127,503,.8],[90,573],[51,651+j,.77],[15,749]])
    along(4.7,9,[[196,411],[164,479,.58],[128,541+j],[92,600,.83],[63,641]],1)
    along(4.3,8,[[127,457],[100,484,.76],[76,518],[41,555-j,.8],[7,626]])
    along(4.9,9,[[190,520],[166,587],[150,633+j,.92],[119,694,.55],[108,740]],1)
    along(4.8,9,[[173,592],[132,672,.76],[91,739],[48,770,.71],[25,790]])
    along(3.6,7,[[183,593],[168,632,.63],[179,683],[204,712,.75],[226,765]])
    along(4.4,8,[[215,619],[192,656,.73],[174,689],[141,760]],1)
    along(3.6,8,[[264,645],[252,709,.91],[230,762+j],[212,808]])
  }
  const result=new Float32Array(rows*columns)
  for(let i=0;i<rows;i++){
    const d=start+i*step
    const gain=s(d,412,491)*(1-s(d,760,822))
    if(!gain)continue
    for(let k=0;k<columns;k++){
      const u=Math.round(k*width/columns)
      const at=width*(d-start)+u
      const fold=.58*field[at]+.21*(field[at-width*2]+field[at+width*2])
      const center=round?24:211
      const distance=Math.min(Math.abs(u-center),width-Math.abs(u-center))
      const print=round?2.65*Math.exp(-((distance/75)**2+((d-623)/56)**2)):
        3.35*Math.exp(-((distance/70)**2+((d-662)/53)**2))
      result[i*columns+k]=gain*clamp(.88*fold-print,-4.4,3.5)/1000
    }
  }
  return result
}

function grip(side,result){
  return (turn,depth)=>{
    const y=(depth*1000-start)/step
    if(y<0||y>=rows-1)return 0
    const x=((turn*side%1+1)%1)*columns
    const i=Math.floor(y)*columns+Math.round(x)%columns
    return lerp(result[i],result[i+columns],y%1)
  }
}

// A single RGBA texture on each side carries four displacements, each
// spanning ±8 mm. Use one pair of coordinates for the open and extended
// cuts, and a second for the partially and fully compressed ones.
export function sewPanel(side){
  const data=new Uint8Array(width*height*4).fill(128)
  const cuts=[
    [openHip,openKnee,shin],
    [extendedHip,extendedKnee,stretchedShin],
    [halfHip,halfKnee,stretchedShin],
    [closedHip,closedKnee,shin]
  ]
  // Reuse one 2 MiB field for all four cuts on this side.
  const panel=reliefField(width,height,origin)
  const edge=Float64Array.from({length:width},(_,col)=>s(Math.min(col,256-col),0,10))
  for(const [channel,[hip,knee,leg]] of cuts.entries()){
    if(channel)panel.field.fill(0)
    waistband(panel,side,channel>=2)
    hip(panel,side)
    knee(panel,side)
    leg(panel,side,channel===3)
    for(let row=0;row<height;row++){
      const d=row-origin,w=s(d,-98,-89)*(1-s(d,822,838))
      if(!w)continue
      const gain=channel===0?.93+.04*s(d,490,690):channel===1?.56+.28*s(d,540,710):channel===2?.84:1
      // Fade folds into the join above the fork to keep the seam smooth.
      const seam=s(d,16,135)
      for(let col=0;col<width;col++){
        const i=row*width+col,h=panel.field[i]
        if(!h)continue
        const span=Math.max(seam,edge[col])
        data[4*i+channel]=128+Math.round(clamp(h*gain*16*w*span,-127,127))
      }
    }
  }
  return {data,pike:handPull(side,false),tuck:handPull(side,true)}
}

function pattern(side,panel){
  const map=new DataTexture(panel.data,width,height)
  map.wrapS=RepeatWrapping
  map.generateMipmaps=true
  map.minFilter=LinearMipmapLinearFilter
  map.magFilter=LinearFilter
  map.anisotropy=4
  map.needsUpdate=true
  return {map,...sampling(side,panel)}
}

export function sampling(side,{data,pike,tuck}){
  // Filter across the sampling footprint of the 72 longitudinal panels.
  // The shader restores the finer troughs between these vertices.
  function sample(x,y,channel){
    const col=Math.floor(x),row=Math.floor(y)
    const i=(row*width+(col&(width-1)))*4+channel
    const j=(row*width+((col+1)&(width-1)))*4+channel
    const a=lerp(data[i],data[j],x-col),b=lerp(data[i+width*4],data[j+width*4],x-col)
    return lerp(a,b,y-row)-128
  }
  function offset(turn,depth,channel){
    if(depth<-.098||depth>.84)return 0
    const x=turn*side*width,y=origin+1000*depth
    const at=(a,b)=>sample(x+a,y+b,channel)
    return (.38*at(0,0)+.18*(at(-3,0)+at(3,0))+.13*(at(0,-2)+at(0,2)))/16000
  }
  return {offset,pikePull:grip(side,pike),tuckPull:grip(side,tuck)}
}

const panels=new Map()
export function cutPattern(side,prepared){
  if(!panels.has(side))panels.set(side,pattern(side,prepared??sewPanel(side)))
  return panels.get(side)
}
