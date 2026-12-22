import * as T from 'three'

const tau=2*Math.PI
const half=.1425,radius=.34-half
const cornerX=2.26,cornerZ=1.185
const falloff=(x,r)=>Math.exp(-((x/r)**2))

// The vinyl is pebbled, with the finer grain running along its cut.
function vinyl(){
  const size=256,p=new Uint8Array(4*size*size)
  let seed=32951
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=4*(x+y*size)
    const line=Math.sin(tau*(7*x+41*y)/size)
    const dent=Math.sin(tau*(24*x-19*y)/size+line)
    const h=118+7*line+8*dent+85*(rand()-.5)
    p[i]=p[i+1]=p[i+2]=h;p[i+3]=255
  }
  const grain=new T.DataTexture(p,size,size)
  grain.wrapS=grain.wrapT=T.RepeatWrapping
  grain.repeat.set(3.4,4.6)
  grain.minFilter=T.LinearMipmapLinearFilter
  grain.magFilter=T.LinearFilter
  grain.generateMipmaps=true
  grain.needsUpdate=true
  const mat=new T.MeshStandardMaterial({color:0xbd221e,roughness:.45,bumpMap:grain,bumpScale:.00145})
  mat.name='Vermilion vinyl · twin needle seams'
  mat.customProgramCacheKey=()=> 'tramped-vinyl'
  mat.onBeforeCompile=shader=>{
    shader.vertexShader='attribute vec3 sew; varying vec3 casing; varying vec2 cutUV;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\ncasing=sew;cutUV=uv;')
    shader.fragmentShader=`
      varying vec3 casing;
      varying vec2 cutUV;
      float stroke(float p,float w){
        float a=max(.00004,.55*fwidth(p));
        float r=max(w,a);
        return w/r*(1.-smoothstep(r-a,r+a,abs(p)));
      }
      float dash(float d){
        float pixels=fwidth(d);
        return mix(.65,smoothstep(-.77,-.13,sin(720.*d)),1.-smoothstep(.0024,.006,pixels));
      }
    `+shader.fragmentShader
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        float d=casing.x;
        float lip=.1225-abs(casing.y);
        float upper=smoothstep(.038,.06,casing.z);
        float groove=stroke(d,.0035)+.65*stroke(d-.008,.001);
        float piping=stroke(lip,.0016)*upper;
        float thread=stroke(d-.0125,.00085)*dash(cutUV.y)+stroke(lip-.0045,.00074)*dash(cutUV.x)*upper;
        thread+=stroke(d-.0195,.00063)*dash(cutUV.y);
        float wear=fract(52.982*fract(dot(floor(cutUV*863.),vec2(.06711,.005837))))-.5;
        float creasePhase=61.*cutUV.x+1.8*sin(21.*cutUV.y)+.6*cos(47.*cutUV.x);
        float wrinkles=(.51*sin(creasePhase)+.28*sin(1.87*creasePhase)+.21*cos(3.15*creasePhase));
        float fabricDust=sin(cutUV.x*39.+1.4*sin(51.*cutUV.y))*.021
                         +sin(cutUV.x*20.+cutUV.y*19.)*.017
                         +wear*.174*(1.-smoothstep(.001,.006,length(fwidth(cutUV))))
                         +wrinkles*(.054+.111*exp(-14.*d));
        float pull=exp(-max(0.,lip)*42.)*upper;
        float stretch=sin(123.*cutUV.x+sin(25.*cutUV.y)+.63*sin(86.*cutUV.x));
        float cushion=1.-.24*(1.-smoothstep(-.028,.054,casing.z));
        cushion+=pull*(.089*stretch-.054)+.028*sin(cutUV.x*12.+.07*sin(cutUV.y*52.));
        diffuseColor.rgb*=cushion;
        float emboss=.21*stroke(d-.006,.0026)+.19*stroke(lip+.0026,.0016)*upper;
        diffuseColor.rgb*=1.-.64*groove-.37*piping+emboss+fabricDust;
        vec3 yarn=diffuse.r>diffuse.b?vec3(.82,.38,.29):vec3(.29,.43,.82);
        diffuseColor.rgb=mix(diffuseColor.rgb,yarn,min(1.,thread)*.84);
      `)
      .replace('#include <opaque_fragment>',`
        float grazing=1.-saturate(dot(normal,normalize(vViewPosition)));
        float polish=stroke(abs(casing.y)-.133,.0025)*smoothstep(.044,.066,casing.z);
        vec3 reflected=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
        float windowGlint=exp(-pow(abs(reflected.y-.58)*5.8,2.));
        float roll=exp(-pow(abs(casing.y-.104)*43.,2.))*smoothstep(.048,.061,casing.z);
        float pane=.53+.47*cos(13.*cutUV.x+.35*sin(56.*cutUV.y));
        vec3 glint=vec3(.134,.041,.032)*grazing*grazing+polish*vec3(.177,.086,.052)
          +vec3(.044,.019,.015)*windowGlint+vec3(.135,.073,.061)*roll*pane;
        outgoingLight+=diffuse.r>diffuse.b?glint:glint.bgr;
        #include <opaque_fragment>
      `)
  }
  return mat
}

// Sweep a soft rectangular section around individual straight panels
// and the curved, diagonally joined pieces at all four corners.
export function createPads(){
  const xyz=[],uv=[],sew=[],faces=[]
  const profile=[]
  const rounding=.016
  const heights=.052
  for(let j=0;j<4;j++){
    const u=(j===0||j===3?1:-1)*(half-rounding)
    const v=(j<2?1:-1)*(heights-rounding)
    for(let k=0;k<=5;k++){
      const a=(j+k/5)*tau/4
      profile.push([u+rounding*Math.cos(a),v+rounding*Math.sin(a)])
    }
    const d=j%2?4:20
    for(let k=1;k<d;k++){
      if(j===0||j===2)profile.push([u*(1-2*k/d),Math.sign(v)*heights])
      else profile.push([Math.sign(u)*half,v*(1-2*k/d)])
    }
  }
  let phase=0
  function panel(length,frame){
    const n=profile.length,steps=Math.ceil(length/.046)
    const ramp=[.0007,.0018,.003,.0048,.006,.008,.012,.016,.026]
    const mid=Array.from({length:steps-1},(_,i)=>(i+1)*length/steps).filter(d=>d>.027&&d<length-.027)
    const along=[...ramp,...mid,...ramp.map(d=>length-d).reverse()]
    const at=xyz.length/3
    for(const [i,t] of along.entries()){
      const [x,z,nx,nz]=frame(t)
      const dist=Math.min(t,length-t)
      let around=0
      for(let j=0;j<=n;j++){
        const [u,v]=profile[j%n]
        if(j){
          const [a,b]=profile[j-1]
          around+=Math.hypot(u-a,v-b)
        }
        const top=T.MathUtils.smoothstep(v,.033,.052)
        const wrinkled=(Math.sin(u*204+phase+.23*Math.sin(t*55))+.53*Math.sin(u*391+phase*7+t*27))
        const crease=.0031*falloff(dist,.0031)-.00087*falloff(dist-.005,.003)
        const gather=.00104*wrinkled*falloff(dist,.047)+
          .00053*Math.sin(78*t+9*u+phase)*falloff(Math.abs(u)-.092,.06)
        const width=u*(1-(crease+.0013*falloff(v,.029)+.0005)/half)
        const crown=.0023*(1-(u/half)**2)
        const high=.012+v+(crown+gather-.0005*(1+Math.sin(t*37+u*4)))*top-Math.sign(v)*crease
        // The fixed pad top limits the height of the gathered fabric.
        const y=high>.065?.067-.00037*Math.log1p(Math.exp((.067-high)/.00037)):high
        xyz.push(x+nx*width,y,z+nz*width)
        uv.push(phase+t,around)
        sew.push(dist,u,y)
        if(i>0&&j<n){
          const b=at+i*(n+1)+j,a=b-n-1
          faces.push(a,b,a+1,a+1,b,b+1)
        }
      }
    }
    // Close both panel ends, including the internal sides of each welt.
    for(const side of [0,1]){
      const row=at+side*(along.length-1)*(n+1)
      const [x,z]=frame(side?length-ramp[0]:ramp[0])
      const mid=xyz.length/3
      xyz.push(x,.012,z);uv.push(0,0);sew.push(0,0,0)
      for(let i=0;i<n;i++)faces.push(mid,row+i+side,row+i+1-side)
    }
    phase+=length+.212
  }
  for(const s of [-1,1]){
    for(const [a,b] of [[-cornerX,-1.4],[-1.4,1.4],[1.4,cornerX]])
      panel(b-a,t=>[s*(a+t),s*(cornerZ+radius),0,s])
    panel(2*cornerZ,t=>[s*(cornerX+radius),s*(cornerZ-t),s,0])
  }
  for(let i=0;i<8;i++){
    panel(tau*radius/8,t=>{
      const a=tau*i/8+t/radius
      const nx=Math.sin(a),nz=Math.cos(a)
      return [Math.sign(nx)*cornerX+nx*radius,Math.sign(nz)*cornerZ+nz*radius,nx,nz]
    })
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geo.setAttribute('sew',new T.Float32BufferAttribute(sew,3))
  geo.setIndex(faces)
  geo.computeVertexNormals()
  const pads=new T.Mesh(geo,vinyl())
  pads.name='16 upholstered rail pads'
  pads.receiveShadow=pads.castShadow=true
  return pads
}
