// One translation unit for iOS and the three offline browser games.
// Contact impulses are order-dependent. Keep separate multiply and add.
#ifdef __clang__
#pragma clang fp contract(off)
#endif
#include "tramped.h"
#include "math.hpp"
namespace {
struct V {
 double x,y,z;
 V operator+(V b)const{return {x+b.x,y+b.y,z+b.z};}
 V operator-(V b)const{return {x-b.x,y-b.y,z-b.z};}
 V operator*(double b)const{return {x*b,y*b,z*b};}
 V operator/(V b)const{return {x/b.x,y/b.y,z/b.z};}
 double dot(V b)const{return x*b.x+y*b.y+z*b.z;}
 V cross(V b)const{return {y*b.z-z*b.y,z*b.x-x*b.z,x*b.y-y*b.x};}
 double len()const{
#ifdef __wasm__
   return norm3(x,y,z);
#else
   return sqrt(dot(*this));
#endif
 }
};
struct Q {
 double s; V v;
 V rot(V a)const{V t=v.cross(a)*2;return a+t*s+v.cross(t);}
 Q inv()const{return {s,v*(-1)};}
 Q advance(V w,double dt)const{
   V a=v;
#ifdef __wasm__
   // Preserve the zero scalar in [0, wx, wy, wz] * q. The sign of
   // zero is observable after rounding a turn in the browser.
   Q q={s+dt*(0.*s-w.x*a.x-w.y*a.y-w.z*a.z),
      {a.x+dt*(0.*a.x+w.x*s+w.y*a.z-w.z*a.y),
       a.y+dt*(0.*a.y-w.x*a.z+w.y*s+w.z*a.x),
       a.z+dt*(0.*a.z+w.x*a.y-w.y*a.x+w.z*s)}};
   double l=norm4(q.s,q.v.x,q.v.y,q.v.z);
#else
   Q q={s+dt*(-w.dot(a)), {a.x+dt*(w.x*s+w.y*a.z-w.z*a.y),
      a.y+dt*(-w.x*a.z+w.y*s+w.z*a.x),a.z+dt*(w.x*a.y-w.y*a.x+w.z*s)}};
   double l=sqrt(q.s*q.s+q.v.dot(q.v));
#endif
   return {q.s/l,q.v/V{l,l,l}};
 }
};
V load(const double *x){return {x[0],x[1],x[2]};}
double rounded(double x){
 const double a=x*1e7,k=floor(a);
#ifdef __wasm__
 // Math.round keeps the sign for small negative inputs, including -0.
 if(a>=-.5&&a<=0)return __builtin_copysign(0.,a);
#endif
 return (k+(a-k>=.5))/1e7;
}
void store(double* x,V a){x[0]=rounded(a.x);x[1]=rounded(a.y);x[2]=rounded(a.z);}
struct Body {
 V p,v,w,I,f,t; Q q;
 double mass;
 bool player,locked;
 V inertia(V x)const{return q.rot(q.inv().rot(x)/I);}
 V at(V r)const{return v+w.cross(r);}
 void force(V a,V point){f=f+a;t=t+(point-p).cross(a);}
 V angular(V r,V j)const{
   V dw=inertia(r.cross(j));
   return player?V{0,0,locked?0:dw.z}:dw;
 }
 V linear(V j)const{V dv=j*(1/mass);if(player)dv.z=0;return dv;}
 double response(V r,V n)const{return n.dot(linear(n)+angular(r,n).cross(r));}
 void impulse(V r,V j){v=v+linear(j);w=w+angular(r,j);}
};
struct Joint{Body *b; V axis[2]; double target;};
struct Hit{Body *b;V ra,rb;double target,k[3],lambda[3];};
constexpr V axes[]={{0,1,0},{0,0,-1},{-1,0,0}};
double quad(V a,V b,V r){return a.x*b.x*r.x+a.y*b.y*r.y+a.z*b.z*r.z;}
}
#include "springs.hpp"

// The root and segment endpoints are in world metres. Compute around the
// hips first so changing the camera or the lane origin cannot add inertia.
// A segment is a tapered cylinder projected onto the plane of the flip.
extern "C" void arenaMass(double* d,int size){
 if(size<16||(size-7)%9)return;
 double cx=0,cy=0,cz=0,moment=0;
 for(int i=7;i<size;i+=9){
   const double mass=d[i],f=d[i+1],radius=d[i+2];
   const double *a=d+i+3,*b=a+3;
   const double dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2];
   const double x=a[0]-d[0]+f*dx,y=a[1]-d[1]+f*dy;
   cx+=mass*x;cy+=mass*y;cz+=mass*(a[2]-d[2]+f*dz);
   const double xy=dx*dx+dy*dy;
   const double axial=xy*(1./12-(f-.5)*(f-.5));
   const double cross=radius*radius/4*(1+dz*dz/(xy+dz*dz));
   moment+=mass*(x*x+y*y+axial+cross);
 }
 d[3]=cx+d[0];d[4]=cy+d[1];d[5]=cz+d[2];
 d[6]=moment-cx*cx-cy*cy;
}

// Mesh data passed by reference. Only transforms change between frames.
extern "C" void arenaSkin(double *d,int size){
 if(size<96)return;
 int n=int(d[91]);if(n<0||n>(size-96)/24)return;
 auto out=size-96-24*n>=2*n?reinterpret_cast<float*>(d+96+24*n):nullptr;
 for(int i=0;i<n;i++){
   auto p=d+96+i*24;
   double t[8]={};
   bool raised=d[88]>0&&p[4]!=0;
   for(int j=0;j<7;j++){
     int bone=int(p[5+j*2]);double w=p[6+j*2];if(!w)break;
     int ref=raised?(bone==int(p[4])?bone-1:3):int(p[5]);
     if(bone<0||bone>10||ref<0||ref>10)return;
     auto a=d+8*ref,b=d+8*bone;
     if(!(raised&&bone==int(p[4])) && a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3]<0)w=-w;
     for(int k=0;k<8;k++)t[k]+=b[k]*w;
   }
   double x=p[0],y=p[1],z=p[2],grip=p[3]*d[z>0?89:90];
   y+=grip*max(0.,-p[1]-.108)*.46;
   z-=(z>0?1:-1)*grip*max(0.,-p[1]-.088)*.48;
   V v{t[0],t[1],t[2]},e=load(t+4),pt{x,y,z},r=v.cross(pt)+e;
   V result=pt+(r*t[3]+v.cross(r)-v*t[7])*(2/(v.dot(v)+t[3]*t[3]));
   if(out){out[3*i]=result.x;out[3*i+1]=result.y;out[3*i+2]=result.z;}
   else {p[20]=result.x;p[21]=result.y;p[22]=result.z;}
 }
}
using F=ArenaPoint;
// Metal's original normal pass uses floats throughout. Three.js accumulates
// into floats after computing each cross product at JS number precision.
template<class Index>
static void vertexNormals(const F* p,F* n,const Index* ix,int count,int indices){
 for(int i=0;i<count;i++)n[i]={};
 for(int i=0;i+2<indices;i+=3){
   unsigned a=ix[i],b=ix[i+1],c=ix[i+2];
   if(a>=unsigned(count)||b>=unsigned(count)||c>=unsigned(count))return;
#ifdef __wasm__
   const V u{double(p[c].x)-p[b].x,double(p[c].y)-p[b].y,double(p[c].z)-p[b].z};
   const V v{double(p[a].x)-p[b].x,double(p[a].y)-p[b].y,double(p[a].z)-p[b].z};
   const V t=u.cross(v);
#else
   const F u{p[b].x-p[a].x,p[b].y-p[a].y,p[b].z-p[a].z};
   const F v{p[c].x-p[a].x,p[c].y-p[a].y,p[c].z-p[a].z};
   const F t{u.y*v.z-u.z*v.y,u.z*v.x-u.x*v.z,u.x*v.y-u.y*v.x};
#endif
   for(int j=0;j<3;j++){auto& f=n[ix[i+j]];f.x+=t.x;f.y+=t.y;f.z+=t.z;}
 }
 for(int i=0;i<count;i++){
   auto& f=n[i];
#ifdef __wasm__
   const V v{f.x,f.y,f.z};
   const double length=sqrt(v.dot(v)),s=length?1/length:1;
   f.x*=s;f.y*=s;f.z*=s;
#else
   float l=sqrtf(f.x*f.x+f.y*f.y+f.z*f.z);
   if(l>0){f.x/=l;f.y/=l;f.z/=l;}
#endif
 }
}
extern "C" void arenaNormals(const F* p,F* n,const void* ix,int count,int indices,int indexBytes){
 if(indexBytes==2)vertexNormals(p,n,static_cast<const unsigned short*>(ix),count,indices);
 else vertexNormals(p,n,static_cast<const unsigned*>(ix),count,indices);
}
extern "C" void arenaBounds(const F* p,int count,double* out){
 if(count<1)return;
 V lo{p[0].x,p[0].y,p[0].z},hi=lo;
 for(int i=1;i<count;i++){
   const auto v=p[i];
   lo={min(lo.x,v.x),min(lo.y,v.y),min(lo.z,v.z)};
   hi={max(hi.x,v.x),max(hi.y,v.y),max(hi.z,v.z)};
 }
 const auto c=(lo+hi)*.5;
 double r2=0;
 for(int i=0;i<count;i++){
   const V d{c.x-p[i].x,c.y-p[i].y,c.z-p[i].z};
   r2=max(r2,d.dot(d));
 }
 out[0]=c.x;out[1]=c.y;out[2]=c.z;out[3]=sqrt(r2);
}
#include "support.hpp"

// Apply the same 22 Jacobi steps as shoulderSurface on the full mesh.
// Reuse the two planes in the caller's packed buffer on every pose change.
extern "C" void arenaSmooth(float* data,int size){
 if(size<4)return;
 const int n=int(data[0]), rows=int(data[1]);
 if(n<3||n>(size-4)/2||rows<=0||rows>n/3)return;
 const float amount=data[2];
 auto p=data+4,next=p+n,topology=next+n,end=data+size;
 // Validate the compact rows once before following the offsets.
 auto row=topology;
 for(int i=0;i<rows;i++){
   if(end-row<3)return;
   const int index=int(row[0]),count=int(row[2]);
   row+=3;
   if(index<0||index>n-3||count<=0||count>end-row)return;
   for(int j=0;j<count;j++)if(row[j]<0||row[j]>n-3)return;
   row+=count;
 }
 for(int it=0;it<22;it++){
   row=topology;
   for(int i=0;i<rows;i++){
     const int index=int(row[0]), count=int(row[2]);
     const float a=amount*row[1];
     row+=3;
     double x=0,y=0,z=0;
     for(int j=0;j<count;j++){
       auto v=p+int(*row++);
       x+=v[0];y+=v[1];z+=v[2];
     }
     next[index]=p[index]+a*(x/count-p[index]);
     next[index+1]=p[index+1]+a*(y/count-p[index+1]);
     next[index+2]=p[index+2]+a*(z/count-p[index+2]);
   }
   row=topology;
   for(int i=0;i<rows;i++){
     const int index=int(row[0]);
     p[index]=next[index];p[index+1]=next[index+1];p[index+2]=next[index+2];
     row+=3+int(row[2]);
   }
 }
}

#include "visuals.hpp"
