import * as T from 'three'
import headData from './assets/head.obj'
import eyesData from './assets/eyes.obj'
import portrait from './assets/face-card.png'
import {addHair} from './hair.js'

// Mesh and landmarks are in the native, Y-up HM08 space (decimetres).
// The projections are attached to the mesh, independent of the view direction.
function anatomy(source){
  const vertices=[], triangles=[]
  for(const line of source.split('\n')){
    if(line.startsWith('v '))vertices.push(line.trim().split(/\s+/).slice(1).map(Number))
    if(line.startsWith('f ')){
      const index=line.trim().split(/\s+/).slice(1).map(p=>parseInt(p,10)-1)
      for(let i=2;i<index.length;i++)triangles.push(index[0],index[i-1],index[i])
    }
  }
  const xyz=[], bind=[], uv=[]
  for(const [x,y,z] of vertices) {
    const lower=T.MathUtils.smoothstep(7.24-y,0,.46)*(1-T.MathUtils.smoothstep(z,.74,1.20))
    const front=T.MathUtils.smoothstep(z,.68,1.44)
    const line=7.55+.96*front+.17*Math.sin(3*x)**2
    const hair=T.MathUtils.smoothstep(y,line,line+.37)
    const extra=1+hair*.083
    xyz.push(((z-.445)*(1-.37*lower)+lower*.045)*.094*extra,(y-6.48)*.094+hair*.011-.010*lower,-x*.103*extra*(1-.38*lower))
    bind.push(x,y,z)
    uv.push(0,0)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  g.setAttribute('landmark',new T.Float32BufferAttribute(bind,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setIndex(triangles)
  g.computeVertexNormals()
  return g
}

function portraitMaterial(texture){
  const mat=new T.MeshStandardMaterial({map:texture,roughness:.69})
  mat.onBeforeCompile=shader=>{
    shader.vertexShader='attribute vec3 landmark; varying vec3 bind;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nbind = landmark;')
    shader.fragmentShader='varying vec3 bind;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
      float x=bind.x, y=bind.y, z=bind.z;
      float fy = y<7.45 ? 578.+(7.45-y)*332. :
                 y<7.77 ? 578.-(y-7.45)*291. :
                 y<8.16 ? 485.-(y-7.77)*268. :
                  380.-(y-8.16)*309.;
      float px = 467.+x*327.;
      float sx = 1287.+(z-.46)*303.;
      float sy = mix(466.-(y-7.96)*301.,fy,smoothstep(.54,1.1,z));
      vec3 frontal=texture2D(map,vec2(px,887.-fy)/vec2(1774.,887.)).rgb;
      vec3 lateral=texture2D(map,vec2(sx,887.-sy)/vec2(1774.,887.)).rgb;
      float weight=smoothstep(.83,1.30,z);
      float forehead=smoothstep(8.30,8.62,y);
      weight=mix(weight,smoothstep(.96,1.29,z),forehead);
      vec3 pigment=mix(lateral,frontal,weight);
      // Hair at the nape and crown uses curl detail on the back of the skull.
      float back=1.-smoothstep(-.09,.25,z);
      float crown=smoothstep(8.94,9.22,y);
      vec3 curls=texture2D(map,vec2(1250.+x*205.,705.-(y-8.38)*120.)/vec2(1774.,887.)).rgb;
      float rear=back*smoothstep(7.36,7.58,y);
      pigment=mix(pigment,curls,max(crown,rear));
      float neckBlend=smoothstep(7.09,7.43,y)+smoothstep(.8,1.18,z);
      pigment=mix(vec3(.65,.284,.132),pigment,clamp(neckBlend,0.,1.));
      diffuseColor.rgb *= pigment * vec3(1.11,1.075,1.05);
    `)
  }
  return mat
}

export function attachFace(neck,redraw){
  const texture=new T.TextureLoader().load(portrait,()=>redraw())
  texture.colorSpace=T.SRGBColorSpace
  texture.anisotropy=4
  const mat=portraitMaterial(texture)
  for(const data of [headData,eyesData]){
    const mesh=new T.Mesh(anatomy(data),mat)
    if(data===headData)addHair(neck,mesh.geometry)
    mesh.castShadow=true
    mesh.receiveShadow=true
    neck.add(mesh)
  }
}
