#pragma once
// Render meshes only. All packet storage (including the smoothing planes)
// belongs to the game worker and is reused across poses.
#ifdef __APPLE__
#include <dispatch/dispatch.h>
#endif
#ifndef __wasm__
#include <cstring>
#endif
namespace display {
inline void copyFloats(float* dst,const float* src,size_t count){
#ifdef __wasm__
  __builtin_memcpy(dst,src,count*sizeof(float));
#else
  std::memcpy(dst,src,count*sizeof(float));
#endif
}
// Evaluate the same triangle split as WebGL. Use the best vertex
// from the previous sample to seed the search, then visit every block
// that can still improve it. The feet can rotate and change shape.
static void soleSheet(double* d,int size){
  if(size<44||!(d[3]>=1&&d[3]<=2048&&d[4]>=1&&d[4]<=2048&&d[7]>=1&&d[7]<=100000)||
     !(d[8]==1||d[8]==3))return;
  const int nx=int(d[3]),nz=int(d[4]),n=int(d[7]),stride=int(d[8]),row=nx+1;
  constexpr int step=32;
  const int blocks=(n+step-1)/step;
  const int base=44+3*n+(row*(nz+1)*stride+1)/2;
  if(size!=base+12*(blocks+1))return;
  const double x=d[1],dx=d[5],dz=d[6];
  double lift=d[2];
  const auto vertices=reinterpret_cast<const float*>(d+44);
  const auto bed=vertices+6*n+stride/2;
  // Keep every lookup in a real cell, including at the last grid point.
  // Never convert an invalid coordinate to an integer in native code.
  auto cell=[](double t,int count){
    return !(t>0)?0:t<count?int(t):count-1;
  };

  for(int foot=0;foot<2;foot++){
    const double* m=d+12+16*foot;
    const auto points=vertices+3*foot*n;
    const auto boxes=d+base+6*foot*(blocks+1),all=boxes+6*blocks;
    if(d[9]==3||d[9]==1+foot){
      for(int i=0;i<blocks;i++){
        auto b=boxes+6*i;
        const auto p=points+3*step*i;
        const int end=3*((i+1)*step<n?step:n-i*step);
        for(int j=0;j<3;j++)b[j]=b[j+3]=p[j];
        for(int j=3;j<end;j+=3)for(int c=0;c<3;c++){
          b[c]=min(b[c],p[j+c]);
          b[c+3]=max(b[c+3],p[j+c]);
        }
        for(int c=0;c<3;c++){
          all[c]=i?min(all[c],b[c]):b[c];
          all[c+3]=i?max(all[c+3],b[c+3]):b[c+3];
        }
      }
    }
    auto col=[&](double a,double b,double c){
      return clamp((x+m[0]*a+m[4]*b+m[8]*c+m[12])*dx+nx*.5,0.,double(nx));
    };
    auto line=[&](double a,double b,double c){
      return clamp((m[2]*a+m[6]*b+m[10]*c+m[14])*dz+nz*.5,0.,double(nz));
    };
    auto test=[&](int k){
      const auto p=points+3*k;
      const double a=p[0],b=p[1],c=p[2];
      const double y=m[1]*a+m[5]*b+m[9]*c+m[13];
      const double u=col(a,b,c),v=line(a,b,c);
      const int i=cell(u,nx),j=cell(v,nz);
      const auto q=bed+(j*row+i)*stride;
      const double tl=q[0],tr=q[stride],bl=q[row*stride],br=q[(row+1)*stride];
      const double s=u-i,t=v-j;
      const double h=s+t<=1?tl+(tr-tl)*s+(bl-tl)*t:br+(bl-br)*(1-s)+(tr-br)*(1-t);
      const double support=h-y;
      if(support>lift||(support==0&&lift==0&&!__builtin_signbit(support))){lift=support;d[10+foot]=k;}
    };
    const double last=d[10+foot];
    test(last>=0&&last<n?int(last):0);
    // Transform the extrema in the very same arithmetic order as a
    // vertex. The projected rectangle encloses every reachable cell.
    const int xa=m[0]<0?3:0,xb=m[4]<0?4:1,xc=m[8]<0?5:2;
    const int za=m[2]<0?3:0,zb=m[6]<0?4:1,zc=m[10]<0?5:2;
    const int ya=m[1]<0?3:0,yb=m[5]<0?4:1,yc=m[9]<0?5:2;
    auto heightBound=[&](const double* box){
      const int left=cell(col(box[xa],box[xb],box[xc]),nx);
      const int right=cell(col(box[3-xa],box[5-xb],box[7-xc]),nx);
      const int top=cell(line(box[za],box[zb],box[zc]),nz);
      const int bottom=cell(line(box[3-za],box[5-zb],box[7-zc]),nz);
      double high=bed[(top*row+left)*stride],low=high;
      for(int j=top;j<=bottom+1;j++){
        for(int i=left;i<=right+1;i++){
          const double h=bed[(j*row+i)*stride];
          high=max(high,h);
          low=min(low,h);
        }
      }
      // Each triangle is a convex combination. Keep a margin many ulps
      // wider than rounding in the two interpolations and subtraction.
      return high+(1+fabs(low)+fabs(high))*1e-13;
    };
    const double ceiling=heightBound(all);
    for(int i=0;i<blocks;i++){
      const auto b=boxes+6*i;
      const double y=m[1]*b[ya]+m[5]*b[yb]+m[9]*b[yc]+m[13];
      if(ceiling-y<lift||heightBound(b)-y<lift)continue;
      const int stop=(i+1)*step<n?(i+1)*step:n;
      for(int k=i*step;k<stop;k++)test(k);
    }
  }
  d[2]=lift;
}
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
inline double column(double x){
#ifdef __wasm__
  // Preserve the two additions in the browser's grid coordinates.
  return clamp(x,-2.13,2.13)*10/4.2+4.5+2;
#else
  return clamp(x,-2.13,2.13)*10/4.2+6.5;
#endif
}
inline double line(double z){
#ifdef __wasm__
  return clamp(z,-1.065,1.065)*6/2+2.5+2;
#else
  return clamp(z,-1.065,1.065)*6/2+4.5;
#endif
}
inline double surface(const double* grid,double x,double z){
  const double u=column(x),v=line(z);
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
// Every column of the render grid samples the same ten horizontal curves.
// Reuse those samples and the vertical tangents across all Z positions.
// The intermediate values stay double until the final vertex write.
static void gridHeights(const double* field,float* p,int width,int height){
  struct Sample {int y;double t,slope,weight;};
  Sample rows[513];
  for(int k=0;k<height;k++){
    const double v=line(p[3*width*k+2]),t=v-int(v);
    rows[k]={int(v),t,t*t*(3-2*t),t*(1-t)};
  }
  for(int x=0;x<width;x++){
    const double u=column(p[3*x]);
    double z[10],m[10];
    const double* a=field+int(u);
    for(int j=0;j<10;j++){
      const auto h=a+14*j;
      z[j]=cubic(h[-1],h[0],h[1],h[2],u-int(u));
    }
    for(int j=1;j<=8;j++)m[j]=tangent(z[j]-z[j-1],z[j+1]-z[j]);
    for(int k=0;k<height;k++){
      const auto r=rows[k];
      const int j=r.y;
      p[3*(k*width+x)+1]=z[j]+r.slope*(z[j+1]-z[j])+r.weight*((1-r.t)*m[j]-r.t*m[j+1]);
    }
  }
}
void bed(double* d,int size){
  if(size<144||!(d[1]>=1&&d[1]<=(size-144)*2/3))return;
  const int n=int(d[1]);
  auto p=reinterpret_cast<float*>(d+144);
  if(!(d[142]>=1&&d[142]<=512&&d[143]>=1&&d[143]<=512)||
      n!=(int(d[142])+1)*(int(d[143])+1)){
    for(int i=0;i<3*n;i+=3)p[i+1]=float(surface(d+2,p[i],p[i+2]));
    return;
  }
  const int nx=int(d[142]),nz=int(d[143]),row=nx+1;
  gridHeights(d+2,p,row,nz+1);
  if(size-144<3*n)return;
  auto normal=p+3*n;
  for(int j=0,k=0;j<=nz;j++)for(int i=0;i<=nx;i++,k++){
    const int l=i?k-1:k,r=i<nx?k+1:k,a=j?k-row:k,b=j<nz?k+row:k;
    const double dx=(double(p[3*r+1])-p[3*l+1])*nx/(4.26*(r-l));
    const double dz=(double(p[3*b+1])-p[3*a+1])*nz*row/(2.13*(b-a));
    const double f=1/sqrt(1+dx*dx+dz*dz);
    normal[3*k]=-dx*f;normal[3*k+1]=f;normal[3*k+2]=-dz*f;
  }
}
// The optional WebGL tail is the actual one-channel attribute consumed by
// both the colour and depth passes. Track the two dynamic bounds here too.
static void bedStream(double* d,int size){
  if(size<145||!(d[1]>=1&&d[1]<=(size-145)*2/7))return;
  const int n=int(d[1]);
  const auto points=reinterpret_cast<float*>(d+144);
  auto out=points+6*n;
  float low=points[1],high=low;
  for(int i=0;i<n;i++){
    const float y=points[3*i+1];
    out[i]=y;
    if(y<low)low=y;
    if(y>high)high=y;
  }
  out[n]=low;out[n+1]=high;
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
// Each column depends only on adjacent rings in that column. Carry the
// previous two inputs and leave both boundary rings pinned. No second
// copy of the entire leg is needed between passes.
void hinge(float* p,int start,int end,int step,double amount,int passes){
  if(!amount||start==end)return;
  for(int i=0;i<step;i++)for(int k=0;k<passes;k++){
    double a=p[start-step+i],b=p[start+i];
    for(int j=start+i;j<end;j+=step){
      const double c=p[j+step];
      p[j]=b+amount*(a+c-2.*b);
      a=b;b=c;
    }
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
  if(size<48||!(d[1]>0&&d[1]<=100000&&d[2]>=2&&d[2]<=2000&&d[3]>=2&&d[3]<=512))return;
  const int n=int(d[1]),rows=int(d[2]),stride=int(d[3]);
  const int grid=rows*stride,extra=n-grid;
  if(extra<0||d[23]!=extra||(d[27]!=7&&d[27]!=11))return;
  const int slots=(grid+1)/2,columns=int(d[27]),pitch=slots*2;
  const int inputs=48+8*rows+2*stride+columns*slots+grid+7*extra;
  const bool colors=d[22]!=0;
  if(size<inputs+((colors?11:5)*n+1)/2+grid)return;
  for(int j=extra?7:5;j<=8;j++)if(!(d[j]>=1&&d[j]<rows))return;
  if(d[6]<d[5]||d[8]<d[7])return;
  const double sign=d[4],a=d[13],b=-d[16],ankle=-d[17];
  const double hip=smooth(a,.12,1.78),knee=smooth(b,.18,2.38);
  const double point=smooth(ankle,.18,1.12),tight=smooth(b,2.13,2.61);
  const double tuck=smooth(d[18],.90,1),pike=smooth(d[19],.965,1);
  double hipMix[4],kneeMix[4];
  weights(hipMix,point,smooth(a,.12,1.32),smooth(a,1.36,1.78));
  weights(kneeMix,point,smooth(b,.18,1.55),smooth(b,1.60,2.59));
  const auto rings=d+48,circle=rings+8*rows,rise=circle+2*stride+columns*slots;
  const auto fixed=reinterpret_cast<const float*>(circle+2*stride);
  auto p=reinterpret_cast<float*>(d+inputs),uv=p+3*n;
  // The web material carries its fold shading in a dynamic color channel.
  // Metal evaluates it in its own shader and needs no extra storage.
  auto base=colors?p+5*n:nullptr;
  auto profile=p+(colors?11:5)*n;
  const bool drape=columns==11;
  // Rotation often changes without changing the cut. Keep the rounded
  // cross sections in local coordinates, before rotation and smoothing.
  // The hip/knee texture offsets have separate, narrower dependencies.
  const double controls[]={tight,tuck,pike,hipMix[0],hipMix[1],hipMix[2],hipMix[3],
    kneeMix[0],kneeMix[1],kneeMix[2],kneeMix[3]};
  bool reshape=!d[28];
  for(int i=0;i<(drape?11:3);i++){
    if(controls[i]!=d[29+i])reshape=true;
    d[29+i]=controls[i];
  }
  const bool remap=!d[28]||hip!=d[40]||knee!=d[41];
  if(!d[28]){
    for(int i=0;i<grid;i++)uv[2*i]=float(i%stride)/float(stride-1);
    if(colors&&extra)copyFloats(base+3*n+3*grid,base+3*grid,3*extra);
  }
  d[28]=1;d[40]=hip;d[41]=knee;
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
    const int start=r*stride;
    if(reshape){
      double w[4];
      for(int j=0;j<4;j++)w[j]=hipMix[j]+(kneeMix[j]-hipMix[j])*row[5];
      for(int j=0;j<stride;j++){
        const int i=start+j;
        const auto v=fixed+i;
        const double loft=drape?v[7*pitch]*w[0]+v[8*pitch]*w[1]+v[9*pitch]*w[2]+v[10*pitch]*w[3]:0.;
        const double depth=loft-v[4*pitch]*tight+v[5*pitch]*tuck+v[6*pitch]*pike;
        if(colors){
          const double tone=1+min(0.,depth)*18+max(0.,depth)*9;
          for(int k=0;k<3;k++)base[3*n+3*i+k]=base[3*i+k]*tone;
        }
        const double z=sign*(v[pitch]+depth*circle[2*j+1]);
        const double soft=!inside||z>.021?z:.0006+.0033*log1p(exp((z-.0006)/.0033));
        profile[2*i]=v[0]+depth*circle[2*j];
        profile[2*i+1]=sign*mix(z,soft,inside);
      }
    }
    if(remap)for(int i=start;i<start+stride;i++){
      uv[2*i+1]=t+fixed[i+2*pitch]*hip+fixed[i+3*pitch]*knee;
    }
    for(int i=start;i<start+stride;i++){
      const double x=profile[2*i],side=profile[2*i+1]-lateral;
      const V vtx=center+ex*x+ey*rise[i]+ez*side;
      p[i*3]=vtx.x;p[i*3+1]=vtx.y;p[i*3+2]=vtx.z;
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
  }else hinge(p,int(d[5])*step,int(d[6])*step,step,.315*hip,14);
  hinge(p,int(d[7])*step,int(d[8])*step,step,.30*knee,18);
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
  int limit,slots;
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
// See smoothing() in packets.js. Each row starts with the number of
// neighbors, followed by their local indices. Passes read the previous
// XYZ values and round each new point to Float32, just like the web rig.
bool relax(Cursor& data,float* p,double* scratch,bool raised,double amount,int passes,
           const double* d){
  const int count=data.next(),total=data.next();
  const int fields=count*(raised?3:1);
  if(!data.good||total<count||6*total>data.slots||data.end-data.at<fields+total)return false;
  const auto weights=data.at,detail=weights+count,ids=weights+fields,neighbors=ids+total;
  data.at=neighbors;
  for(int row=0;row<count;row++){
    const int n=data.next();
    if(!n||data.end-data.at<n)return false;
    for(int j=0;j<n;j++)if(!(data.at[j]>=0&&data.at[j]<total))return false;
    data.at+=n;
  }
  if(!count||!amount)return true;

  auto src=scratch,dst=src+3*total;
  for(int i=0;i<total;i++){
    if(!(ids[i]>=0&&ids[i]<data.limit/3))return false;
    const int k=3*int(ids[i]);
    for(int c=0;c<3;c++){
      src[3*i+c]=p[k+c];
      if(i>=count)dst[3*i+c]=p[k+c];
    }
  }
  for(int pass=0;pass<passes;pass++){
    auto edge=neighbors;
    for(int i=0;i<count;i++){
      const int n=int(*edge++);
      const double a=amount*weights[i],gain=a/n;
      double x=0,y=0,z=0;
      for(int j=0;j<n;j++){
        const auto pt=src+3*int(*edge++);
        x+=pt[0];y+=pt[1];z+=pt[2];
      }
      dst[3*i]=float(src[3*i]*(1-a)+gain*x);
      dst[3*i+1]=float(src[3*i+1]*(1-a)+gain*y);
      dst[3*i+2]=float(src[3*i+2]*(1-a)+gain*z);
    }
    auto previous=src;src=dst;dst=previous;
  }
  for(int i=0;i<count;i++){
    const int k=3*int(ids[i]);
    for(int c=0;c<3;c++)p[k+c]=src[3*i+c];
  }
  if(!raised)return true;
  for(int row=0;row<count;row++){
    const double side=detail[2*row],cap=detail[2*row+1];
    if(side&&cap){
      const auto m=d+(side>0?68:132);
      auto pt=p+3*int(ids[row]);
      const double x=pt[0]-m[12],y=pt[1]-m[13],z=pt[2]-m[14];
      const double along=-x*m[4]-y*m[5]-z*m[6],lateral=x*m[8]+y*m[9]+z*m[10];
      const double falloff=d[3]*cap*smooth(along,-.10,.02);
      offset(pt,m,.030*falloff*(1-smooth(along,.06,.25)),
              (lateral+.049*side)*.16*falloff*(1-smooth(along,.035,.24)));
    }
  }
  return true;
}
void torso(double* d,int size){
  if(size<256||!(d[1]>0&&d[1]<100000&&d[2]>=256&&d[2]<=size))return;
  const int n=int(d[1]),base=int(d[2]);
  const int output=(3*n+1)/2;
  if(size-base<output+140)return;
  auto p=reinterpret_cast<float*>(d+base);
  auto scratch=d+base+output;
  const double lift=d[3],angle=d[4],hold=d[5],grab=d[6],cradle=d[7],reach=d[8],sit=d[9];
  const double arc=d[10]*4*(1-grab);
  const double flex[2]={smooth(d[13],.22,1.91),smooth(d[15],.22,1.91)};
  Cursor data{d+256,d+base,3*n,size-base-output};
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
        const double dy=(surface(d+size-140,coord(0),coord(2))+.001+v[14]-coord(1))*d[18]*v[15];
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
// Reuse the joint lookup and orientation of each ordered influence set
// across all of its vertices. Keep accumulation in the authored order.
inline double scaleFor(const double* q){
  return 2/(q[0]*q[0]+q[1]*q[1]+q[2]*q[2]+q[3]*q[3]);
}
template<bool rigid>
static bool skinGroup(const double* d,int n,float* out,const float* p,int rows,
                      const double* weights,const double** joints,const bool* flip,int count,bool fingers){
  const double scale=rigid?scaleFor(joints[0]):0.;
  for(int i=0;i<rows;i++,p+=4){
    if(!(p[3]>=0&&p[3]<n))return false;
    const int index=int(p[3]);
    double x=p[0],y=p[1],z=p[2];
    if(fingers){
      const double grip=*weights++*d[z>0?89:90];
      y+=grip*max(0.,-p[1]-.108)*.46;
      z-=(z>0?1:-1)*grip*max(0.,-p[1]-.088)*.48;
    }
    const double* t=joints[0];
    double blend[8];
    if(!rigid){
      for(double& k:blend)k=0.;
      for(int j=0;j<count;j++){
        const double w=flip[j]?-weights[j]:weights[j];
        for(int k=0;k<8;k++)blend[k]+=joints[j][k]*w;
      }
      weights+=count;
      t=blend;
    }
    const V v{t[0],t[1],t[2]},e=load(t+4),pt{x,y,z},r=v.cross(pt)+e;
    const V result=pt+(r*t[3]+v.cross(r)-v*t[7])*(rigid?scale:scaleFor(t));
    out[3*index]=result.x;out[3*index+1]=result.y;out[3*index+2]=result.z;
  }
  return true;
}

static bool fitSkin(const double* d,int size,int n,float* out){
  const auto end=d+size;
  auto p=d+96;
  int remaining=n;
  if(!(d[92]>=1&&d[92]<=n))return false;
  for(int group=0;group<int(d[92]);group++){
    if(end-p<5||!(p[0]>=1&&p[0]<=remaining)||!(p[1]>=1&&p[1]<=7))return false;
    const int rows=int(p[0]),count=int(p[1]);
    const double anchor=p[2];
    const bool rigid=p[3]!=0,fingers=p[4]!=0,raised=d[88]>0&&anchor!=0;
    p+=5;
    const int span=rows*(2+int(fingers)+(rigid?0:count));
    if(end-p<count+span||(rigid&&count!=1))return false;
    const double* joints[7];
    bool flip[7];
    for(int j=0;j<count;j++){
      if(!(p[j]>=0&&p[j]<=10))return false;
      const int bone=int(p[j]);
#ifdef __wasm__
      // The web rig follows the continuous sign of the upper arm and
      // compares the elbow against that arm through overhead poses.
      const bool shoulder=raised&&anchor==bone+1;
      const int ref=raised?(anchor==bone?bone-1:3):int(p[0]);
#else
      const bool shoulder=raised&&anchor==bone;
      const int ref=raised?3:int(p[0]);
#endif
      const auto u=d+ref*8,v=d+bone*8;
      joints[j]=v;
      flip[j]=!shoulder&&u[0]*v[0]+u[1]*v[1]+u[2]*v[2]+u[3]*v[3]<0;
    }
    p+=count;
    const auto points=reinterpret_cast<const float*>(p);
    const auto weights=p+2*rows;
    if(rigid){
      if(!skinGroup<true>(d,n,out,points,rows,weights,joints,flip,count,fingers))return false;
    }else if(!skinGroup<false>(d,n,out,points,rows,weights,joints,flip,count,fingers))return false;
    p+=span;
    remaining-=rows;
  }
  return p==end&&!remaining;
}
extern "C" void arenaTorso(const double* skin,int ns,double* body,int nb){
  if(ns<96||nb<256||!(skin[91]>0&&skin[91]<100000&&body[1]==skin[91]))return;
  const int n=int(skin[91]);
  if(!(body[2]>=256&&body[2]<=nb-(3*n+1)/2-140))return;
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
  if(data[0]==9)display::soleSheet(data,count);
  if(data[0]==8){display::fallBed(data,count);display::bedStream(data,count);}
  if(data[0]==7)display::springs(data,count);
  if(data[0]==6)display::pose(data,count);
  if(data[0]==1){display::bed(data,count);display::bedStream(data,count);}
  if(data[0]==2)display::leg(data,count);
  if(data[0]==3)display::foot(data,count);
  if(data[0]==4||data[0]==5)display::torso(data,count);
}
