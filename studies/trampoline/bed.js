import * as T from 'three'
import {bindBed} from '../../engine/surface.js'

const {clamp,smoothstep}=T.MathUtils

// A periodic tile of four actual over/under crossings in each direction.
// Mips filter the openings as well as the yarn, keeping the mesh stable
// when viewed from a shallow angle or from across the gym.
function webbing(){
  const size=256
  const cloth=new Uint8Array(size*size*4)
  const relief=new Uint8Array(size*size*4)
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const k=4*(i+j*size)
    const x=(i+.5)*4/size,z=(j+.5)*4/size
    const u=Math.abs(x-Math.round(x)),v=Math.abs(z-Math.round(z))
    const horizontal=(Math.round(x)+Math.round(z))%2===0
    const over=horizontal?v:u,under=horizontal?u:v
    const on=over<.10,cross=on?over:under
    const coverage=1-smoothstep(Math.min(u,v),.086,.114)
    const fiber=Math.cos(2*Math.PI*cross*42)
    const grain=Math.sin(2*Math.PI*(x*19+z*25))
    const valley=smoothstep(under,.07,.30)
    const indent=(1-smoothstep(over,.09,.16))*(on?0:1)
    const roll=smoothstep(cross,.055,.10)
    const h=(on?.81-.33*valley:.34+.10*smoothstep(over,.26,.5))-.19*roll+.032*fiber
    const tone=clamp(.99-(on?.055*valley:.175*indent+.012)-.084*roll+.028*fiber+.014*grain,0,1)
    cloth[k]=255*tone;cloth[k+1]=252*tone;cloth[k+2]=249*tone;cloth[k+3]=255*coverage
    relief[k]=relief[k+1]=relief[k+2]=clamp(255*h,0,255);relief[k+3]=255
  }
  function tile(data){
    const map=new T.DataTexture(data,size,size)
    map.wrapS=map.wrapT=T.RepeatWrapping
    // Four 4 mm bands per tile, at approximately 20 mm centres.
    map.repeat.set(53.25,26.625)
    map.generateMipmaps=true
    map.minFilter=T.LinearMipmapLinearFilter
    map.magFilter=T.LinearFilter
    map.anisotropy=4
    map.needsUpdate=true
    return map
  }
  const map=tile(cloth)
  map.colorSpace=T.SRGBColorSpace
  return {map,bumpMap:tile(relief)}
}

function createFabric(){
  const m=new T.MeshStandardMaterial({
    ...webbing(),bumpScale:.0011,roughness:.90,transparent:true,
    side:T.DoubleSide,forceSinglePass:true
  })
  m.name='White nylon webbing · woven landing bed'
  m.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 bedRest;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','bedRest = position.xz;\n#include <begin_vertex>')
    shader.fragmentShader='varying vec2 bedRest;\n'+shader.fragmentShader
      .replace('#include <map_fragment>',`
        #include <map_fragment>
        vec2 local=abs(bedRest);
        // Include line widths in the 2.15 × 1.08 m rectangle, the
        // 1.08 m centre square and the 70 cm cross. The outer lines
        // continue to all four edges of the jumping bed.
        vec2 delta=local-vec2(1.065,.53);
        float outer=min(abs(delta.x),abs(delta.y))-.010;
        float centerSquare=max(abs(local.x-.529)-.011,delta.y);
        float plus=max(min(local.x,local.y)-.012,max(local.x,local.y)-.350);
        float edge=min(outer,min(centerSquare,plus));
        float feather=max(.0005,.56*fwidth(edge));
        float ink=1.-smoothstep(-feather,feather,edge);
        float margin=min(2.13-local.x,1.065-local.y);
        float selvage=1.-smoothstep(.027,.029,margin);
        float hem=exp(-pow(abs(margin-.018)*560.,2.));
        float warp=cos(970.*(local.x+local.y));
        vec3 raw=mix(diffuseColor.rgb,vec3(.025,.105,.35)*(.99+.021*warp-.15*hem),selvage);
        diffuseColor.rgb=raw*mix(vec3(1.),vec3(.58,.065,.047),ink);
        // Occlusion under the doubled hems and the ends of the springs.
        float eyelet=cos((delta.x>delta.y?bedRest.y:bedRest.x)*59.);
        float tapeEnd=exp(-max(0.,margin)*52.)*pow(.5-.5*eyelet,3.);
        diffuseColor.rgb*=.63+.37*smoothstep(0.,.12,margin)-.18*tapeEnd;
        diffuseColor.rgb*=vec3(1.06,1.085,1.11);
        // Reinforced red tapes remain legible when the weave is subpixel.
        float paint=ink*mix(.24,.81,1.-smoothstep(.0,.008,min(plus,centerSquare)));
        diffuseColor.a=mix(diffuseColor.a,1.,max(selvage,paint));
      `)
  }
  m.customProgramCacheKey=()=> 'tramped-landing-webbing'
  return m
}

// Measure the squared distance to the contact relative to each of the
// four edges. The profile meets tangentially at contact, with no crease
// where the two half-spans of an off-centre landing have different lengths.
function span(x,hit,half,values,i){
  const reach=half+(x<hit?hit:-hit)
  const u=(x-hit)/reach
  if(values){
    values[i]=u*u
    values[i+1]=2*u/reach
  }
  return u*u
}

// Unit-depth displacement shared by the collision solver and the mesh.
export function bedProfile(x,z,hitX,hitZ,hx,hz){
  const u=span(clamp(x,-hx,hx),hitX,hx),v=span(clamp(z,-hz,hz),hitZ,hz)
  return (1-.89*u)*(1-.80*v)/(.92+Math.sqrt(u+v+.0064))
}

// Interpolate the measured nodes without creating peaks or troughs between
// them. A local extremum has a horizontal tangent. Elsewhere, take the
// harmonic mean of the two neighbouring slopes (monotone cubic Hermite).
const tangent=(a,b)=>a*b>0?2*a*b/(a+b):0
function cubic(a,b,c,d,t){
  const s=c-b
  return b+t*t*(3-2*t)*s+t*(1-t)*((1-t)*tangent(b-a,s)-t*tangent(s,d-c))
}

function alongRow(data,k,u){
  return cubic(data[k-1],data[k],data[k+1],data[k+2],u)
}

// Local gym cell centres occupy a 4.2 × 2 m grid. The virtual rows and
// columns at rest height extend the fabric toward the fixed spring rails.
function sampleSurface(grid,x,z){
  const {columns,rows,data,stride}=grid
  const u=x*columns/4.2+(columns-1)*.5+2,v=z*rows/2+(rows-1)*.5+2
  const i=Math.floor(u),j=Math.floor(v),k=i+j*stride,f=u-i
  return cubic(alongRow(data,k-stride,f),alongRow(data,k,f),
    alongRow(data,k+stride,f),alongRow(data,k+2*stride,f),v-j)
}

export function createBed(dimensions){
  return bindBedMesh(dimensions,(width,height,nx,nz)=>{
    const geometry=new T.PlaneGeometry(width,height,nx,nz).rotateX(-Math.PI/2)
    return new T.Mesh(geometry,createFabric())
  })
}

export function bindBedMesh(dimensions,makeMesh){
  const hx=dimensions.bedLength/2,hz=dimensions.bedWidth/2
  const nx=128,nz=64
  const bed=makeMesh(2*hx,2*hz,nx,nz)
  const {geometry}=bed
  bed.name='Jumping bed'
  bed.castShadow=bed.receiveShadow=true
  const {position,normal}=geometry.attributes
  for(let i=0;i<position.count;i++){
    position.setY(i,0)
    normal.setXYZ(i,0,1,0)
  }
  position.setUsage(T.DynamicDrawUsage)
  normal.setUsage(T.DynamicDrawUsage)
  const xs=new Float64Array(2*(nx+1)),zs=new Float64Array(2*(nz+1))
  let depth=0,hitX=0,hitZ=0,grid=null
  function heightAt(x,z){
    if(grid)return sampleSurface(grid,clamp(x,-hx,hx),clamp(z,-hz,hz))
    if(!depth)return 0
    return -depth*bedProfile(x,z,hitX,hitZ,hx,hz)
  }
  const update=bindBed(heightAt,position,normal,hx,hz,nx,nz)
  function setSurface({columns,rows,heights}){
    if(columns!==10||rows!==6||heights.length!==columns*rows||!heights.every(Number.isFinite))
      throw new TypeError('Expected 10 × 6 finite spring heights in metres')
    let changed=!grid
    const stride=columns+4
    grid??={columns,rows,stride,data:new Float64Array((rows+4)*stride)}
    for(let j=0;j<rows;j++)for(let i=0;i<columns;i++){
      const k=i+2+(j+2)*stride,y=heights[i+j*columns]
      if(y!==grid.data[k])changed=true
      grid.data[k]=y
    }
    if(!changed)return false
    if(update){
      update(grid)
      geometry.boundingBox=geometry.boundingSphere=null
      return true
    }
    for(let k=0;k<position.count;k++)
      position.setY(k,heightAt(position.getX(k),position.getZ(k)))
    // Gradients on the fine render mesh include both halves of a ripple.
    const row=nx+1
    for(let j=0,k=0;j<=nz;j++)for(let i=0;i<=nx;i++,k++){
      const l=i?k-1:k,r=i<nx?k+1:k
      const a=j?k-row:k,b=j<nz?k+row:k
      const dx=(position.getY(r)-position.getY(l))*nx/(2*hx*(r-l))
      const dz=(position.getY(b)-position.getY(a))*nz*row/(2*hz*(b-a))
      const inv=1/Math.sqrt(1+dx*dx+dz*dz)
      normal.setXYZ(k,-dx*inv,inv,-dz*inv)
    }
    position.needsUpdate=normal.needsUpdate=true
    geometry.boundingBox=geometry.boundingSphere=null
    return true
  }
  function deform(d,x,z){
    if(![d,x,z].every(Number.isFinite))throw new TypeError('Expected finite distances in metres')
    d=clamp(d,-.25,dimensions.height-.045)
    x=d?clamp(x,-hx+.01,hx-.01):0
    z=d?clamp(z,-hz+.01,hz-.01):0
    if(!grid&&depth===d&&hitX===x&&hitZ===z)return false
    grid=null
    depth=d;hitX=x;hitZ=z
    if(update){
      update(null,d,x,z)
      geometry.boundingBox=geometry.boundingSphere=null
      return true
    }
    for(let i=0;i<=nx;i++)span(hx*(2*i/nx-1),hitX,hx,xs,2*i)
    for(let j=0;j<=nz;j++)span(hz*(2*j/nz-1),hitZ,hz,zs,2*j)
    let k=0
    for(let j=0;j<=2*nz;j+=2)for(let i=0;i<=2*nx;i+=2){
      // A radial falloff gives a soft contact patch. Carry a little
      // displacement to the tape ends to stretch the springs as well.
      const u=xs[i],v=zs[j],r=Math.sqrt(u+v+.0064),den=.92+r
      const a=1-.89*u,b=1-.80*v,value=d*a*b/den
      const dx=(-.89*d*b-value/(2*r))*xs[i+1]/den
      const dz=(-.80*d*a-value/(2*r))*zs[j+1]/den
      const inv=1/Math.sqrt(1+dx*dx+dz*dz)
      position.setY(k,d===0?0:-value)
      normal.setXYZ(k++,d?dx*inv:0,inv,d?dz*inv:0)
    }
    position.needsUpdate=normal.needsUpdate=true
    geometry.boundingBox=geometry.boundingSphere=null
    return true
  }
  return {bed,deform,setSurface,heightAt}
}
