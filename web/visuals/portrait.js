import {BufferAttribute,BufferGeometry,MathUtils,SRGBColorSpace} from 'three'

const {smoothstep,lerp}=MathUtils

// Interpolate the 96-sample rings of the lighting study. The head is
// longer front to back than across. Sample both sides of the wrap so
// the scalp can't collapse onto the nearest column beneath the hair.
function studyPoint(p,x,y,z){
  const column=(96+96*Math.atan2(z*1.32,x-.015)/(2*Math.PI))%96
  const j=Math.floor(column),u=column-j
  let lo=0,hi=p.count/96-1
  while(hi-lo>1){
    const mid=(hi+lo)>>1
    if(p.getY(mid*96+j)<y)lo=mid
    else hi=mid
  }
  const a=lo*96+j,b=lo*96+(j+1)%96
  const v=MathUtils.clamp((y-p.getY(a))/(p.getY(a+96)-p.getY(a)),0,1)
  return (source,k)=>{
    const read=i=>source.getComponent(i,k)
    return lerp(lerp(read(a),read(b),u),lerp(read(a+96),read(b+96),u),v)
  }
}

// Both eyes and the shell share the same 3D registration. Vertical
// control points are the pupils, the base of the nose and the mouth.
function imageY(h,female){
  const eye=female?.376:.367,nose=female?.62:.594,lip=female?.773:.76
  if(h>8.16)return eye-(h-8.16)*.60
  if(h>7.69)return lerp(eye,nose,(8.16-h)/.47)
  if(h>7.45)return lerp(nose,lip,(7.69-h)/.24)
  return lip+(7.45-h)*.59
}

function anatomy(study,bytes,female){
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const count=data.getUint16(0,true)
  const g=new BufferGeometry()
  const p=study.attributes.position
  const position=new BufferAttribute(new Float32Array(count*3),3)
  const uv=new BufferAttribute(new Float32Array(count*2),2)
  const transfer=[]
  for(const name of ['color','shadeA','shadeB','shadeC']){
    const src=study.attributes[name]
    if(!src)continue
    const attr=new BufferAttribute(new src.array.constructor(count*src.itemSize),src.itemSize,src.normalized)
    g.setAttribute(name,attr)
    transfer.push([src,attr])
  }
  let offset=2
  for(let i=0;i<count;i++,offset+=6){
    // HM08 is in decimetres, facing +Z. The game faces +X.
    const side=data.getInt16(offset,true)*.0001
    const h=8+data.getInt16(offset+2,true)*.0001
    const depth=data.getInt16(offset+4,true)*.0001
    const collar=smoothstep(7.24-h,0,.46)*(1-smoothstep(depth,.74,1.2))
    const jaw=female?1-smoothstep(h,7.19,8.1):0
    const front=smoothstep(depth,.32,1.3)
    const x=((depth-.445)*.094*(1-.37*collar)+.004*collar+.015*front)*(female?.971-.044*jaw:1)
    const y=(h-6.48)*.094-.01*collar+.004*jaw*front
    const z=-side*.103*(1-.38*collar)*(female?.952-.092*jaw:1)
    const sample=studyPoint(p,x,y,z)
    // Meet the existing fitted hair and taper the open collar inside
    // the animated neck. Retain the original helix and earlobe.
    const scalp=Math.max(smoothstep(h,8.36,8.88),1-smoothstep(depth,-.08,.42))
    const fit=scalp*(1-smoothstep(Math.abs(side),.68,.78))*smoothstep(h,6.89,7.55)
    const nape=(1-smoothstep(y,.015,.096))*(1-smoothstep(x,.026,.072))
    position.setXYZ(i,lerp(x,sample(p,0),fit)*(1-.24*nape),y,
      lerp(z,sample(p,2),fit)*(1-.23*nape))
    uv.setXY(i,.502+side*(female?.589:.624),imageY(h,female))
    for(const [src,attr] of transfer){
      for(let k=0;k<src.itemSize;k++)attr.setComponent(i,k,sample(src,k))
    }
  }
  const indices=new Uint16Array((data.byteLength-offset)/8*6)
  for(let i=0;offset<data.byteLength;i+=6,offset+=8){
    const a=data.getUint16(offset,true),b=data.getUint16(offset+2,true)
    const c=data.getUint16(offset+4,true),d=data.getUint16(offset+6,true)
    indices.set([a,b,c,a,c,d],i)
  }
  g.setIndex(new BufferAttribute(indices,1))
  g.setAttribute('position',position)
  g.setAttribute('uv',uv)
  g.computeVertexNormals()
  g.computeBoundingSphere()
  return g
}

export function fitPortrait(rig,texture,shape){
  const {neck}=rig.joints
  const mesh=neck.getObjectByName('Featureless study head')
  const {material}=mesh
  mesh.geometry=anatomy(mesh.geometry,shape,rig.female)
  for(const child of neck.children)if(child.name==='Ear')child.visible=false
  if(!rig.female){
    const curls=neck.getObjectByName('Curls')
    const hair=curls.material
    // Shorten the locks behind the ears and break up smooth clumps
    // around the temples. These are static offsets in head coordinates.
    const {position,normal,uv}=curls.geometry.attributes
    for(let i=0;i<position.count;i++){
      const t=uv.getY(i),a=2*Math.PI*uv.getX(i)
      const short=1-smoothstep(position.getY(i),.17,.25)
      const x=position.getX(i),y=position.getY(i),z=position.getZ(i)
      const wave=.0011*Math.sin(5*a+7*t)+.0006*Math.sin(9*a-4*t)
      const trim=wave*Math.sin(Math.PI*t)
      position.setXYZ(i,x-.069*short*(x-.015)+trim*normal.getX(i),
        y-.027*short*(y-.16)+trim*normal.getY(i),z*(1-.078*short)+trim*normal.getZ(i))
    }
    hair.bumpScale=.000105
    hair.roughness=.70
    hair.userData.portrait=texture
  }
  texture.colorSpace=SRGBColorSpace
  texture.flipY=false
  texture.anisotropy=4
  material.map=texture
  const compile=material.onBeforeCompile,key=material.customProgramCacheKey()
  // The front-only plate and the two-view atlas compile different UVs.
  // A renderer may see both athletes during the same session.
  material.customProgramCacheKey=()=>key+(rig.female?'-portrait-front':'-portrait-atlas')
  material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer)
    // Normalize each plate to its cheek midtone in linear light. Transfer
    // pigment while the rig supplies the pose-dependent lighting.
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      vec3 pigment=texture2D(map,${rig.female?'vMapUv':'(vec2(210.,192.)+vMapUv*512.)/vec2(1774.,887.)'}).rgb;
      vec3 midtone=${rig.female?'vec3(.60,.31,.18)':'vec3(.72,.34,.158)'};
      float frontal=smoothstep(.044,.081,headLocal.x);
      float mask=frontal*(1.-smoothstep(.046,.064,abs(headLocal.z)))
        *smoothstep(.052,.071,headLocal.y)*(1.-smoothstep(.19,.215,headLocal.y));
      ${rig.female?'':`
        // Pick up the short beard at the angle of the jaw. Stop before
        // reaching the ear, lips and iris on the lateral projection.
        vec2 lateral=vec2(1248.+headLocal.x*2930.,883.-headLocal.y*3130.);
        vec3 profile=texture2D(map,lateral/vec2(1774.,887.)).rgb;
        float jaw=smoothstep(.027,.061,headLocal.x)*(1.-smoothstep(.085,.109,headLocal.x))*
          smoothstep(.056,.080,headLocal.y)*(1.-smoothstep(.115,.139,headLocal.y))*
          smoothstep(.025,.048,abs(headLocal.z));
        pigment=mix(pigment,profile,jaw);
        mask=max(mask,jaw);
        // Arch the hairline around the ear and feather the short hairs
        // below the curls onto the side of the forehead.
        vec2 templeUV=(vec2(948.,662.)+headLocal.xy*vec2(2300.,-2280.))/vec2(1344.,672.);
        vec3 temple=texture2D(map,templeUV).rgb;
        float line=.162-.033*smoothstep(.009,.043,headLocal.x)
          -.057*(1.-smoothstep(-.041,-.012,headLocal.x));
        float crop=smoothstep(-.076,-.041,headLocal.x)*(1.-smoothstep(.065,.088,headLocal.x))
          *smoothstep(line-.003,line+.022,headLocal.y)*(1.-smoothstep(.202,.22,headLocal.y))
          *smoothstep(.044,.062,abs(headLocal.z));
        pigment=mix(pigment,temple,crop);
        mask=max(mask,crop);
      `}
      diffuseColor.rgb*=mix(vec3(1.),min(pigment/midtone,vec3(2.4)),mask);
    `)
  }
}
