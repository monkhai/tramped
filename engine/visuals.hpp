#pragma once
// Render meshes only. All packet storage (including the smoothing planes)
// belongs to the game worker and is reused across poses.
#ifdef __APPLE__
#include <dispatch/dispatch.h>
#endif
namespace display {
inline double smooth(double x,double a,double b){
  const double t=clamp((x-a)/(b-a),0.,1.);
  return t*t*(3.-2.*t);
}
inline double mix(double a,double b,double t){return (1.-t)*a+t*b;}
inline double tangent(double a,double b){return a*b>0?2*a*b/(a+b):0;}
inline double cubic(double a,double b,double c,double d,double t){
  const double s=c-b;
  return b+t*t*(3-2*t)*s+t*(1-t)*((1-t)*tangent(b-a,s)-t*tangent(s,d-c));
}
// Padded 10 x 6 spring field. The game still performs its own contact queries.
inline double surface(const double* grid,double x,double z){
#ifdef __wasm__
  // Preserve the two additions in the browser's grid coordinates.
  double u=clamp(x,-2.13,2.13)*10/4.2+4.5+2,v=clamp(z,-1.065,1.065)*6/2+2.5+2;
#else
  double u=clamp(x,-2.13,2.13)*10/4.2+6.5,v=clamp(z,-1.065,1.065)*6/2+4.5;
#endif
  int i=int(u),j=int(v);
  auto row=[&](int y){
    auto p=grid+i+14*y;
    return cubic(p[-1],p[0],p[1],p[2],u-i);
  };
  return cubic(row(j-1),row(j),row(j+1),row(j+2),v-j);
}
// The miss animation presses the bed at a single contact point. Copy
// the profile from the display mesh, using its original double grid
// locations before conversion to float. Normals are generated on upload.
inline double span(double x,double hit,double half,double* slope=nullptr){
  const double reach=half+(x<hit?hit:-hit);
  const double u=(x-hit)/reach;
  if(slope)*slope=2*u/reach;
  return u*u;
}
inline double fallHeight(const double* d,double u,double v){
  return d[2]==0?0:-(d[2]*(1-.89*u)*(1-.80*v)/(.92+sqrt(u+v+.0064)));
}
void fallBed(double* d,int size){
  if(size<144||!(d[7]>=1&&d[7]<=512&&d[8]>=1&&d[8]<=512))return;
  const int nx=int(d[7]),nz=int(d[8]);
  const int n=(nx+1)*(nz+1);
  if(n!=d[1]||3*n>(size-144)*2)return;
  auto p=reinterpret_cast<float*>(d+144);
  // WebGL uses the analytic normal at each vertex. Metal already computes
  // its own normals on upload and uses the shorter, positions-only buffer.
  auto normal=size-144>=3*n?p+3*n:nullptr;
  double xs[513],slopes[513];
  for(int i=0;i<=nx;i++)xs[i]=span(d[5]*(2.*i/nx-1),d[3],d[5],slopes+i);
  for(int j=0,k=0;j<=nz;j++){
    double slope;
    const double z=span(d[6]*(2.*j/nz-1),d[4],d[6],&slope);
    for(int i=0;i<=nx;i++,k++){
      if(!normal){p[k*3+1]=float(fallHeight(d,xs[i],z));continue;}
      const double r=sqrt(xs[i]+z+.0064),den=.92+r,depth=d[2];
      const double a=1-.89*xs[i],b=1-.80*z,value=depth*a*b/den;
      const double dx=(-.89*depth*b-value/(2*r))*slopes[i]/den;
      const double dz=(-.80*depth*a-value/(2*r))*slope/den;
      const double inv=1/sqrt(1+dx*dx+dz*dz);
      p[k*3+1]=depth?-value:0;
      normal[k*3]=depth?dx*inv:0;
      normal[k*3+1]=inv;
      normal[k*3+2]=depth?dz*inv:0;
    }
  }
}
// The 120 springs use the same height function as the bed.
// Their fixed anchors are supplied by the original model at load time.
void springs(double* d,int size){
  if(size<144||!(d[1]>=1&&d[1]<=(size-144)/12))return;
  const int n=int(d[1]);
  auto out=reinterpret_cast<float*>(d+144+4*n);
  for(int i=0;i<n;i++){
    const auto p=d+144+4*i;
    const double x=p[0],z=p[1];
    const double y=d[142]?fallHeight(d,span(x,d[3],d[5]),span(z,d[4],d[6])):surface(d+2,x,z);
    const double dx=p[2]-x,dy=-.024-y,dz=p[3]-z;
    const double inv=1./sqrt(dz*dz+dx*dx);
#ifdef __wasm__
    // Keep signed zero at the flat rest pose, just as Matrix4.makeBasis
    // does after the two Three.js cross products.
    const double lx=(dy*0-dz)*inv,ly=(dz*0-dx*0)*inv,lz=(dx-dy*0)*inv;
    const double vx=ly*dz-lz*dy,vy=lz*dx-lx*dz,vz=lx*dy-ly*dx;
#else
    const double lx=-dz*inv,ly=0,lz=dx*inv;
    const double vx=-lz*dy,vy=lz*dx-lx*dz,vz=lx*dy;
#endif
    const double k=1./sqrt(vx*vx+vy*vy+vz*vz);
    float* m=out+16*i;
    m[0]=dx*5;m[1]=dy*5;m[2]=dz*5;m[3]=0;
    m[4]=vx*k;m[5]=vy*k;m[6]=vz*k;m[7]=0;
    m[8]=lx;m[9]=ly;m[10]=lz;m[11]=0;
    m[12]=x;m[13]=y;m[14]=z;m[15]=1;
  }
}
void bed(double* d,int size){
  if(size<144||!(d[1]>=1&&d[1]<=(size-144)*2/3))return;
  const int n=int(d[1]);
  auto p=reinterpret_cast<float*>(d+144);
  for(int i=0;i<3*n;i+=3)p[i+1]=float(surface(d+2,p[i],p[i+2]));
  if(size-144<3*n||!(d[142]>=1&&d[142]<=512&&d[143]>=1&&d[143]<=512))return;
  const int nx=int(d[142]),nz=int(d[143]),row=nx+1;
  if(n!=row*(nz+1))return;
  auto normal=p+3*n;
  for(int j=0,k=0;j<=nz;j++)for(int i=0;i<=nx;i++,k++){
    const int l=i?k-1:k,r=i<nx?k+1:k,a=j?k-row:k,b=j<nz?k+row:k;
    const double dx=(double(p[3*r+1])-p[3*l+1])*nx/(4.26*(r-l));
    const double dz=(double(p[3*b+1])-p[3*a+1])*nz*row/(2.13*(b-a));
    const double f=1/sqrt(1+dx*dx+dz*dz);
    normal[3*k]=-dx*f;normal[3*k+1]=f;normal[3*k+2]=-dz*f;
  }
}
inline Q zxy(const double* r,double w){
  const double x=r[0]*w*.5,y=r[1]*w*.5,z=r[2]*w*.5;
  const double cx=cos(x),cy=cos(y),cz=cos(z),sx=sin(x),sy=sin(y),sz=sin(z);
  return {cx*cy*cz-sx*sy*sz,{sx*cy*cz-cx*sy*sz,cx*sy*cz+sx*cy*sz,cx*cy*sz+sx*sy*cz}};
}
inline Q multiply(Q a,Q b){return {a.s*b.s-a.v.dot(b.v),a.v*b.s+b.v*a.s+a.v.cross(b.v)};}
inline void weights(double* out,double point,double closed,double tight){
  out[0]=(1-point)*(1-closed);out[1]=point*(1-closed);
  out[2]=closed*(1-tight);out[3]=closed*tight;
}
void hinge(float* p,float* scratch,int start,int end,int step,double amount,int passes){
  if(!amount)return;
  for(int k=0;k<passes;k++){
    for(int j=start;j<end;j++)scratch[j]=float(p[j]+amount*(double(p[j-step])+p[j+step]-2.*p[j]));
    __builtin_memcpy(p+start,scratch+start,(end-start)*sizeof(float));
  }
}
// The MPFB hip vertices store bind XYZ, femur influence, opposite-side
// share, flexion relief and U. Rotate around each socket before blending
// the common seam. Match Three's quaternion evaluation in the web rig.
inline V hipPoint(const double* v,double offset,Q bone,double flex){
  const double w=v[3],s=1+(bone.s-1)*w;
  const V r=bone.v*w;
  const double inv=1/sqrt(r.dot(r)+s*s);
  const V q=r*inv,a{v[0]-v[5]*flex,v[1],v[2]-offset},t=q.cross(a)*2;
  const V b=a+t*(s*inv);
  return {b.x+q.y*t.z-q.z*t.y,b.y+q.z*t.x-q.x*t.z,b.z+q.x*t.y-q.y*t.x+offset};
}
void leg(double* d,int size){
  if(size<32||!(d[1]>0&&d[1]<=100000&&d[2]>=2&&d[2]<=2000&&d[3]>=2&&d[3]<=512))return;
  const int n=int(d[1]),rows=int(d[2]),stride=int(d[3]);
  const int grid=rows*stride,extra=n-grid;
  if(extra<0||d[23]!=extra)return;
  const int inputs=32+8*rows+2*stride+12*grid+7*extra;
  if(size<inputs+4*n)return;
  for(int j=extra?7:5;j<=8;j++)if(!(d[j]>=1&&d[j]<rows))return;
  if(d[6]<d[5]||d[8]<d[7])return;
  const double sign=d[4],a=d[13],b=-d[16],ankle=-d[17];
  const double hip=smooth(a,.12,1.78),knee=smooth(b,.18,2.38);
  const double point=smooth(ankle,.18,1.12),tight=smooth(b,2.13,2.61);
  const double tuck=smooth(d[18],.90,1),pike=smooth(d[19],.965,1);
  double hipMix[4],kneeMix[4];
  weights(hipMix,point,smooth(a,.12,1.32),smooth(a,1.36,1.78));
  weights(kneeMix,point,smooth(b,.18,1.55),smooth(b,1.60,2.59));
  const auto rings=d+32,circle=rings+8*rows,fixed=circle+2*stride,rise=fixed+11*grid;
  auto p=reinterpret_cast<float*>(d+inputs),uv=p+3*n,scratch=uv+2*n;
  // The web material carries its fold shading in a dynamic color channel.
  // Metal evaluates it in its own shader and needs no extra storage.
  const bool colors=d[22]&&size>=inputs+7*n;
  auto base=colors?p+8*n:nullptr;
  const Q joints[2]={zxy(d+11,1),zxy(d+14,1)};
  const double creases[2]={1-smooth(fabs(joints[0].s),.935,.995),1-smooth(fabs(joints[1].s),.935,.995)};
  for(int r=0;r<rows;r++){
    const auto row=rings+8*r;
    const double t=row[0],fan=row[1],lateral=row[2],inside=row[6];
    V center{0,-t,lateral};
    Q q{1,{}};
    double spread=0;
    for(int h=1;h>=0;--h){
      const double pivot=h?.445:0,crease=creases[h];
      const double relaxed=smooth(t,pivot-.071,pivot+.071);
      const double w=mix(relaxed,row[3+h],crease);
      if(fan>=0&&t==pivot)spread=crease;
      if(!w)continue;
      const auto rot=d+11+3*h;
      const auto relative=w==1?joints[h]:zxy(rot,w);
      const double follow=mix(relaxed,t>pivot?1.:0.,crease);
      if(follow){
        const V origin{0,-pivot,d[9+h]};
        const auto actual=follow==1?joints[h]:follow==w?relative:zxy(rot,follow);
        center=actual.rot(center-origin)+origin;
      }
      q=multiply(relative,q);
    }
    const auto ex=q.rot({1,0,0}),ey=q.rot({0,1,0}),ez=q.rot({0,0,1});
    if(fan>=0)center=center+ey*(-(fan-.5)*(.00004+.00496*spread));
    double w[4];
    for(int j=0;j<4;j++)w[j]=hipMix[j]+(kneeMix[j]-hipMix[j])*row[5];
    for(int j=0;j<stride;j++){
      const int i=r*stride+j;
      const auto v=fixed+11*i;
      const double depth=v[7]*w[0]+v[8]*w[1]+v[9]*w[2]+v[10]*w[3]-v[4]*tight+v[5]*tuck+v[6]*pike;
      if(colors){
        const double tone=1+min(0.,depth)*18+max(0.,depth)*9;
        for(int k=0;k<3;k++)base[3*n+3*i+k]=base[3*i+k]*tone;
      }
      const double z=sign*(v[1]+depth*circle[2*j+1]);
      const double soft=!inside||z>.021?z:.0006+.0033*log1p(exp((z-.0006)/.0033));
      const double x=float(v[0]+depth*circle[2*j]),side=float(sign*mix(z,soft,inside))-lateral;
      const V vtx=center+ex*x+ey*rise[i]+ez*side;
      p[i*3]=vtx.x;p[i*3+1]=vtx.y;p[i*3+2]=vtx.z;
      uv[2*i]=float(j)/float(stride-1);
      uv[2*i+1]=t+v[2]*hip+v[3]*knee;
    }
  }
  const int step=3*stride;
  if(extra){
    const Q other=zxy(d+24,1);
    const double flex=smooth(joints[0].v.z,.1,.77),farFlex=smooth(other.v.z,.1,.77);
    auto v=rise+grid;
    for(int i=grid;i<n;i++,v+=7){
      V pt=hipPoint(v,d[9],joints[0],flex);
      if(v[4])pt=pt*(1-v[4])+hipPoint(v,-d[9],other,farFlex)*v[4];
      p[3*i]=pt.x;p[3*i+1]=pt.y;p[3*i+2]=pt.z;
      uv[2*i]=v[6];uv[2*i+1]=-v[1];
    }
    if(colors)__builtin_memcpy(base+3*n+3*grid,base+3*grid,3*extra*sizeof(float));
  }else hinge(p,scratch,int(d[5])*step,int(d[6])*step,step,.315*hip,14);
  hinge(p,scratch,int(d[7])*step,int(d[8])*step,step,.30*knee,18);
  if(d[20]>.84){
    const double angle=-d[21]*pi/180,x=sin(angle),y=cos(angle),press=smooth(d[20],.84,1);
    for(int i=0;i<n*3;i+=3){
      const double height=x*p[i]+y*p[i+1];
      if(height>-.077)continue;
      const double delta=press*.004*log1p(exp((-.110-height)/.004));
      p[i]+=delta*x;p[i+1]+=delta*y;
    }
  }
}
void foot(double* d,int size){
  if(size<8||!(d[1]>0&&d[1]<=(size-8)/10))return;
  const int n=int(d[1]);
  auto flat=d+8,extended=flat+3*n,rise=extended+3*n,squeeze=rise+n;
  auto p=reinterpret_cast<float*>(squeeze+n);
  const double k=d[2],close=d[3],c=cos(73*pi/180)*close,s=sin(73*pi/180)*close;
  for(int i=0;i<n*3;i++)p[i]=flat[i]+(extended[i]-flat[i])*k;
  if(close)for(int i=0;i<n;i++){
    p[3*i]-=c*rise[i];p[3*i+1]-=s*rise[i];p[3*i+2]+=close*squeeze[i];
  }
}

// Secondary motion uses the same order of operations as the full rig.
// The static part contains sparse rows of vertex influences, baked in model
// space. Only articulation, the 11 bone matrices and the output planes change.
struct Cursor {
  const double *at,*end;
  int limit;
  bool good=true;
  int next(){
    if(at>=end||!(*at>=0&&*at<=limit/3)){good=false;return 0;}
    return int(*at++);
  }
  bool skip(int width){
    const int count=next();
    if(!good||count>(end-at)/width)return false;
    at+=count*width;
    return true;
  }
  const double* take(int width){
    if(!good||width>end-at||!(*at>=0&&*at<=limit-3)){good=false;return nullptr;}
    auto row=at;at+=width;return row;
  }
};
inline void offset(float* v,const double* m,double x,double z){
  for(int j=0;j<3;j++)v[j]+=x*m[j]+z*m[j+8];
}
bool relax(Cursor& data,float* p,float* scratch,bool raised,double amount,int passes,
           const double* d){
  const int count=data.next(),w=raised?5:3;
  if(!count)return data.good;
  const double* start=data.at;
  // Check the immutable adjacency once. Both planes start with the
  // untouched border. Swap planes instead of scattering a copy after
  // every pass, preserving the order of all neighbor sums.
  for(int row=0;row<count;row++){
    const auto v=data.take(w);
    if(!v||!(v[w-1]>=1&&v[w-1]<=data.end-data.at))return false;
    const int n=int(v[w-1]);
    if(amount)for(int j=0;j<n;j++)if(!(data.at[j]>=0&&data.at[j]<=data.limit-3))return false;
    data.at+=n;
  }
  if(!amount)return true;
  const size_t bytes=sizeof(float)*data.limit;
  __builtin_memcpy(scratch,p,bytes);
  auto src=p,dst=scratch;
  for(int pass=0;pass<passes;pass++){
    auto v=start;
    for(int row=0;row<count;row++){
      const int i=int(v[0]),n=int(v[w-1]);
      const double a=amount*v[1],gain=a/n;
      double x=0,y=0,z=0;
      v+=w;
      for(int j=0;j<n;j++){
        const int k=int(*v++);
        x+=src[k];y+=src[k+1];z+=src[k+2];
      }
      dst[i]=src[i]*(1-a)+gain*x;
      dst[i+1]=src[i+1]*(1-a)+gain*y;
      dst[i+2]=src[i+2]*(1-a)+gain*z;
    }
    auto previous=src;src=dst;dst=previous;
  }
  if(src!=p)__builtin_memcpy(p,src,bytes);
  if(!raised)return true;
  auto v=start;
  for(int row=0;row<count;row++){
    const double side=v[2],cap=v[3];
    if(side&&cap){
      const auto m=d+(side>0?68:132);
      auto pt=p+int(v[0]);
      const double x=pt[0]-m[12],y=pt[1]-m[13],z=pt[2]-m[14];
      const double along=-x*m[4]-y*m[5]-z*m[6],lateral=x*m[8]+y*m[9]+z*m[10];
      const double falloff=d[3]*cap*smooth(along,-.10,.02);
      offset(pt,m,.030*falloff*(1-smooth(along,.06,.25)),
              (lateral+.049*side)*.16*falloff*(1-smooth(along,.035,.24)));
    }
    v+=w+int(v[w-1]);
  }
  return true;
}
void torso(double* d,int size){
  if(size<256||!(d[1]>0&&d[1]<100000&&d[2]>=256&&d[2]<=size))return;
  const int n=int(d[1]),base=int(d[2]);
  if(size-base<3*n+140)return;
  auto p=reinterpret_cast<float*>(d+base),scratch=p+3*n;
  const double lift=d[3],angle=d[4],hold=d[5],grab=d[6],cradle=d[7],reach=d[8],sit=d[9];
  const double arc=d[10]*4*(1-grab);
  const double flex[2]={smooth(d[13],.22,1.91),smooth(d[15],.22,1.91)};
  Cursor data{d+256,d+base,3*n};
  const bool plant=d[0]==5;
  if(plant){
    if(!(d[17]>=256&&d[17]<base))return;
    data.at=d+int(d[17]);
  }else{
    const double amount=.85*(.4*smooth(angle,65*pi/180,75*pi/180)+.6*lift);
    if(!relax(data,p,scratch,true,amount,lift>0?22:1,d))return;
    for(int pass=0;pass<2;pass++){
      if(pass ? !grab : !(flex[0]||flex[1])){
        if(!data.skip(4))return;
        continue;
      }
      for(int i=data.next();i>0;--i){
        auto v=data.take(4);
        if(!v||!(v[1]==0||v[1]==1))return;
        int side=int(v[1]);double w=pass?grab:flex[side];
        if(w)offset(p+int(v[0]),d+68+64*side+pass*16,w*v[2],w*v[3]);
      }
    }
    const double guard=max(grab,cradle),flexed=max(grab,max(cradle*.58,hold));
    for(int k=0;k<2;k++){
      auto shoulder=d+68+64*k,elbow=shoulder+16;
      const double f=smooth(d[13+2*k],.12,1.95),close=1-smooth(fabs(d[14+2*k]),.015,.117);
      for(int i=data.next();i>0;--i){
        auto v=data.take(13);if(!v)return;
        const double gain=(1.-v[1]*guard)*(1-(.71+.14*v[1])*reach);
        const double depth=gain*(v[2]+v[3]*flexed+v[4]*(v[5]*(1-f)+v[6]*f));
        const double x=v[7]*depth,z=v[8]*depth+gain*(v[9]*(1-.64*f)+v[10]*(close*(1-f)-.28));
        const double y=v[11]*f*gain,A=v[12],B=1-A;
        auto pt=p+int(v[0]);
        for(int j=0;j<3;j++)pt[j]+=A*(x*shoulder[j]+y*shoulder[4+j]+z*shoulder[8+j])+B*(x*elbow[j]+z*elbow[8+j]);
      }
    }
    const double stretch=smooth(d[11],12,70)*(1-smooth(d[12],2,71));
    const double release=(1-.81*stretch)*(1-.51*reach-.46*hold);
    for(int i=data.next();i>0;--i){
      auto v=data.take(5);
      if(!v||!(v[1]>=0&&v[1]<=2))return;
      const double w=release*(1+guard*(.32-1.21*v[4]));
      offset(p+int(v[0]),d+20+16*int(v[1]),w*v[2],w*v[3]);
    }
    if(!relax(data,p,scratch,false,1,5,d))return;
    if(reach){
      const auto chest=d+52;
      for(int i=data.next();i>0;--i){
        auto v=data.take(3);if(!v)return;
        offset(p+int(v[0]),chest,reach*v[1],reach*v[2]);
      }
      for(int i=data.next();i>0;--i){
        auto v=data.take(4);if(!v||!(v[1]==0||v[1]==1))return;
        auto pt=p+int(v[0]);
        const auto elbow=d+84+64*int(v[1]);
        const double lateral=(pt[0]-elbow[12])*chest[8]+(pt[1]-elbow[13])*chest[9]+(pt[2]-elbow[14])*chest[10];
        offset(pt,chest,0,(v[2]-v[3]*lateral)*reach);
      }
    }else if(!data.skip(3)||!data.skip(4))return;
    d[17]=data.at-d;
    if(!(hold||grab||cradle||reach||sit))return;
  }
  for(int side=0;side<2;side++){
    const auto m=d+100+64*side,k=m+16;
    for(int i=data.next();i>0;--i){
      auto v=data.take(17);if(!v)return;
      auto pt=p+int(v[0]);
      if(plant){
        const auto matrix=d+196;
        const double x=pt[0],y=pt[1],z=pt[2];
        auto coord=[&](int j){return matrix[j]*x+matrix[j+4]*y+matrix[j+8]*z+matrix[j+12];};
        const double dy=(surface(d+base+3*n,coord(0),coord(2))+.001+v[14]-coord(1))*d[18]*v[15];
        for(int j=0;j<3;j++)pt[j]+=matrix[1+4*j]*dy;
        continue;
      }
      if(reach)offset(pt,m,0,v[4]*reach);
      if(grab){
        const double bow=arc*v[5],w=grab*v[6],f=v[8]+.042*bow;
        for(int j=0;j<2;j++)pt[j]=mix(pt[j],k[12+j]-k[4+j]*v[7]+k[j]*f,w);
        pt[2]=mix(pt[2],v[9]+v[10]*.019*bow,w);
      }
      if(cradle)for(int j=0;j<3;j++)pt[j]+=v[6]*cradle*(m[j]*v[11]+m[4+j]*v[12]+m[8+j]*v[13]);
      if(sit>.75)pt[1]=mix(pt[1],-.109+v[14],smooth(sit,.75,1)*v[15]);
      if(hold)for(int j=0;j<3;j++)pt[j]=mix(pt[j],m[12+j]+m[j]*v[1]+m[4+j]*v[2]+m[8+j]*v[3],hold*v[16]);
    }
  }
}
// Quaternion sign agreement depends only on the joint pair in the
// current pose. Compute it once and write the skinned points directly
// into the torso's working set, before any garment offsets are applied.
static bool fitSkin(const double* d,int size,int n,float* out){
  bool reverse[11][11];
  for(int a=0;a<11;a++)for(int b=0;b<11;b++){
    const auto u=d+a*8,v=d+b*8;
    reverse[a][b]=u[0]*v[0]+u[1]*v[1]+u[2]*v[2]+u[3]*v[3]<0;
  }
  const auto end=d+size;
  auto p=d+96;
  for(int i=0;i<n;i++){
    if(end-p<8||!(p[5]>=1&&p[5]<=7))return false;
    const int count=int(p[5]);
    if(end-p<6+2*count||!(p[6]>=0&&p[6]<=10))return false;
    const int first=int(p[6]);
    const bool raised=d[88]>0&&p[4]!=0;
    double blend[8];
    const double* t=d+8*first;
    if(count!=1||p[7]!=1||raised){
      for(double& k:blend)k=0.;
      for(int j=0;j<count;j++){
        if(!(p[6+2*j]>=0&&p[6+2*j]<=10))return false;
        const int bone=int(p[6+2*j]);
#ifdef __wasm__
        // The web rig tracks the elbow against the arm, with a continuous
        // shoulder sign while the arm passes through the overhead pose.
        const bool shoulder=raised&&p[4]==bone+1;
        const int ref=raised?(p[4]==bone?bone-1:3):first;
#else
        const bool shoulder=raised&&p[4]==bone;
        const int ref=raised?3:first;
#endif
        const double w=(!shoulder&&reverse[ref][bone])?-p[7+2*j]:p[7+2*j];
        for(int k=0;k<8;k++)blend[k]+=d[8*bone+k]*w;
      }
      t=blend;
    }
    double x=p[0],y=p[1],z=p[2],grip=p[3]*d[z>0?89:90];
    y+=grip*max(0.,-p[1]-.108)*.46;
    z-=(z>0?1:-1)*grip*max(0.,-p[1]-.088)*.48;
    const V v{t[0],t[1],t[2]},e=load(t+4),pt{x,y,z},r=v.cross(pt)+e;
    const V result=pt+(r*t[3]+v.cross(r)-v*t[7])*(2/(v.dot(v)+t[3]*t[3]));
    out[3*i]=result.x;out[3*i+1]=result.y;out[3*i+2]=result.z;
    p+=6+2*count;
  }
  return p==end;
}
extern "C" void arenaTorso(const double* skin,int ns,double* body,int nb){
  if(ns<96||nb<256||!(skin[91]>0&&skin[91]<100000&&body[1]==skin[91]))return;
  const int n=int(skin[91]);
  if(!(body[2]>=256&&body[2]<=nb-3*n))return;
  auto points=reinterpret_cast<float*>(body+int(body[2]));
  if(!fitSkin(skin,ns,n,points))return;
  torso(body,nb);
}
// Independent writes to two legs and one upper body. Finish every task
// synchronously before returning the borrowed typed-array storage to JSCore.
static void part(void* context,size_t index){
  auto d=static_cast<double*>(context);
  const int mask=int(d[1]);
  if(!(mask&(1<<index)))return;
  const int start=int(d[2+index]),end=int(d[3+index]);
  if(index<2){leg(d+start,end-start);return;}
  arenaTorso(d+start,end-start,d+end,int(d[6])-end);
}
static void pose(double* d,int size){
  if(size<8||!(d[1]>=1&&d[1]<=8)||d[2]!=8||d[6]!=size)return;
  for(int i=2;i<6;i++)if(!(d[i]<d[i+1]&&d[i+1]<=size))return;
  const int mask=int(d[1]);
  if(mask==8){torso(d+int(d[5]),size-int(d[5]));return;}
#ifdef __APPLE__
  if((mask&(mask-1))!=0){
    dispatch_apply_f(3,dispatch_get_global_queue(QOS_CLASS_USER_INTERACTIVE,0),d,part);
    return;
  }
#endif
  for(int i=0;i<3;i++)part(d,i);
}
} // namespace display

extern "C" void arenaMesh(double* data,int count){
  if(count<2)return;
  if(data[0]==8)display::fallBed(data,count);
  if(data[0]==7)display::springs(data,count);
  if(data[0]==6)display::pose(data,count);
  if(data[0]==1)display::bed(data,count);
  if(data[0]==2)display::leg(data,count);
  if(data[0]==3)display::foot(data,count);
  if(data[0]==4||data[0]==5)display::torso(data,count);
}
