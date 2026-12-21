// Fixed storage implementation of the existing 60-node progressive bed.
// Input and output share one Float64Array. No heap allocation in the step.
#pragma clang fp contract(off)
#include <cmath>
#include <algorithm>
using std::min; using std::max;
namespace {
struct V {
 double x,y,z;
 V operator+(V b)const{return {x+b.x,y+b.y,z+b.z};}
 V operator-(V b)const{return {x-b.x,y-b.y,z-b.z};}
 V operator*(double b)const{return {x*b,y*b,z*b};}
 V operator/(V b)const{return {x/b.x,y/b.y,z/b.z};}
 double dot(V b)const{return x*b.x+y*b.y+z*b.z;}
 V cross(V b)const{return {y*b.z-z*b.y,z*b.x-x*b.z,x*b.y-y*b.x};}
 double len()const{return sqrt(dot(*this));}
};
struct Q {
 double s; V v;
 V rot(V a)const{V t=v.cross(a)*2;return a+t*s+v.cross(t);}
 Q inv()const{return {s,v*(-1)};}
 Q advance(V w,double dt)const{
   V a=v;
   Q q={s+dt*(-w.dot(a)), {a.x+dt*(w.x*s+w.y*a.z-w.z*a.y),
      a.y+dt*(-w.x*a.z+w.y*s+w.z*a.x),a.z+dt*(w.x*a.y-w.y*a.x+w.z*s)}};
   double l=sqrt(q.s*q.s+q.v.dot(q.v));
   return {q.s/l,q.v/V{l,l,l}};
 }
};
V load(const double *x){return {x[0],x[1],x[2]};}
double rounded(double x){ double a=x*1e7,k=floor(a);return (k+(a-k>=.5))/1e7;}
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
extern "C" void arenaStep(double* d,int size){
 if(size<840 || !(d[0]>0 && d[0]<=.1) || !(d[1]>=0 && d[1]<400) || size<840+int(d[1])*11)return;
 const double h=d[0];
 Body b[61]={}; Joint joints[60];Hit hits[60]={};
 int nj=0,nh=0;
 Body& a=b[60];
 for(int i=0;i<61;i++){
   auto& n=b[i];auto p=d+47+i*13;
   n.p=load(p);n.v=load(p+3);n.w=load(p+6);n.q={p[9],load(p+10)};
   n.player=i==60;n.locked=d[2];n.mass=n.player?70:d[4];n.I=load(d+(n.player?8:5));
 }
 for(int i=0;i<int(d[1]);i++){
   auto s=d+840+11*i;
   if(!(s[0]>=0 && s[0]<60 && s[1]>=-1 && s[1]<60))return;
   auto& l=b[int(s[0])];auto& r=b[int(max(0.,s[1]))];bool pair=s[1]>=0;
   V u=load(s+2),v=load(s+5),p=l.p+l.q.rot(u),q=pair?r.p+r.q.rot(v):v;
   V dir=q-p;double length=dir.len();if(!length)continue;
   dir=dir/V{length,length,length};
   double x=dir.dot(q)-dir.dot(p)-s[8],speed=dir.dot(pair?r.at(v):V{})-dir.dot(l.at(u));
   double k=s[9],c=s[10],force=(k*x+c*speed+k*h*speed)/(1+c*h+k*h*h);
   if(x>=0)l.force(dir*(force/l.mass),p);
   if(pair)r.force(dir*(-force/r.mass),q);
 }
 const V center=a.p+a.q.rot({d[14],d[15],0}),rad=load(d+11),half=load(d+16);
 const V inv={1/(rad.x*rad.x),1/(rad.y*rad.y),1/(rad.z*rad.z)};
 const double reach=max({rad.x,rad.y,rad.z})+.45;
 for(auto& n:b){
   n.f.y+=-9.8*n.mass;
   if(!n.player&&n.p.y<.52){double e=.52-n.p.y;n.f.y+=48000*e*e;}
   n.v=n.v+n.f*(h/n.mass);n.w=n.w+n.inertia(n.t)*h;
 }
 for(int i=0;i<60;i++){
   auto& n=b[i];V up=n.q.rot({0,1,0}),axis=up.cross({0,1,0});
   double s=axis.len(),theta=asin(min(1.,s));
   if(theta>d[19] && s>1e-9){
     axis=axis*(1/s);V second=axis.cross({0,-1,0});double len=second.len();
     joints[nj++]={&n,{axis,second/V{len,len,len}},(theta-d[19])/h};
   }
   if(d[3]||fabs(n.p.x-center.x)>reach||fabs(n.p.y-center.y)>reach||fabs(n.p.z)>reach)continue;
   V u=a.q.inv().rot(up),ru={rad.x*u.x,rad.y*u.y,rad.z*u.z};
   double l=ru.len();
   V foot=center+a.q.rot({-rad.x*ru.x/l,-rad.y*ru.y/l,-rad.z*ru.z/l});
   V rel=n.q.inv().rot(foot-n.p);
   V top=n.p+n.q.rot({min(half.x,max(-half.x,rel.x)),half.y,min(half.z,max(-half.z,rel.z))});
   V o=a.q.inv().rot(top-center);
   double A=quad(u,u,inv),B=2*quad(o,u,inv),C=quad(o,o,inv)-1,det=B*B-4*A*C;
   if(det<0)continue;
   double t=(-B-sqrt(det))/(2*A);if(t>d[20])continue;
   V point=top+up*t;
   auto& hit=hits[nh++];hit.b=&n;hit.ra=point-a.p;hit.rb=point-n.p;
   double speed=(a.at(hit.ra)-n.at(hit.rb)).y;
   hit.target=max(speed<-.5?-d[21]*speed:0.,max(0.,-t)*d[22]/h);
   for(int k=0;k<3;k++)hit.k[k]=a.response(hit.ra,axes[k])+n.response(hit.rb,axes[k]);
 }
 for(int it=0;it<12;it++){
   for(int i=0;i<nh;i++){
     auto& hit=hits[i];auto& n=*hit.b;
     for(int k=0;k<3;k++){
       V axis=axes[k];double speed=axis.dot(a.at(hit.ra)-n.at(hit.rb));
       double old=hit.lambda[k],delta=((k?0:hit.target)-speed)/hit.k[k],lim=.01*hit.lambda[0];
       hit.lambda[k]=k?min(lim,max(-lim,old+delta)):max(0.,old+delta);
       delta=hit.lambda[k]-old;
       if(delta){a.impulse(hit.ra,axis*delta);n.impulse(hit.rb,axis*(-delta));}
     }
   }
   for(int i=0;i<nj;i++){
     auto& j=joints[i];auto& n=*j.b;
     for(int k=0;k<2;k++){
       V ax=j.axis[k];double dw=(k?0:j.target)-ax.dot(n.w);
       n.w=n.w+n.inertia(ax*(dw/ax.dot(n.inertia(ax))));
     }
   }
 }
 d[23]=nh;d[24]=0;
 for(int i=0;i<nh;i++)d[24]+=hits[i].lambda[0];
 for(int i=0;i<61;i++){
   auto& n=b[i];auto p=d+47+i*13;
   n.v=n.v*(1-(n.player?.0001:.1)*h);n.w=n.w*(1-(n.player?0:.9)*h);
   store(p,n.p+n.v*h);store(p+3,n.v);store(p+6,n.w);
   Q q=n.q.advance(n.w,h*.5);p[9]=rounded(q.s);store(p+10,q.v);
 }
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
struct F{float x,y,z;};
template<class Index>
static void vertexNormals(const F* p,F* n,const Index* ix,int count,int indices){
 for(int i=0;i<count;i++)n[i]={};
 for(int i=0;i+2<indices;i+=3){
   unsigned a=ix[i],b=ix[i+1],c=ix[i+2];
   if(a>=unsigned(count)||b>=unsigned(count)||c>=unsigned(count))return;
   F u{p[b].x-p[a].x,p[b].y-p[a].y,p[b].z-p[a].z};
   F v{p[c].x-p[a].x,p[c].y-p[a].y,p[c].z-p[a].z};
   F t{u.y*v.z-u.z*v.y,u.z*v.x-u.x*v.z,u.x*v.y-u.y*v.x};
   for(int j=0;j<3;j++){auto& f=n[ix[i+j]];f.x+=t.x;f.y+=t.y;f.z+=t.z;}
 }
 for(int i=0;i<count;i++){
   auto& f=n[i];float l=sqrtf(f.x*f.x+f.y*f.y+f.z*f.z);
   if(l>0){f.x/=l;f.y/=l;f.z/=l;}
 }
}
extern "C" void arenaNormals(const F* p,F* n,const void* ix,int count,int indices,int indexBytes){
 if(indexBytes==2)vertexNormals(p,n,static_cast<const unsigned short*>(ix),count,indices);
 else vertexNormals(p,n,static_cast<const unsigned*>(ix),count,indices);
}
extern "C" void arenaSupport(double* d,int size){
 if(size<34||(size-34)%6)return;
 int count=(size-34)/2;
 double low=1e30,x=0,w=0;
 for(int pass=0;pass<2;pass++)for(int side=0;side<2;side++){
   auto m=d+16*side;
   for(auto p=d+34+side*count;p<d+34+(side+1)*count;p+=3){
     double y=m[1]*p[0]+m[5]*p[1]+m[9]*p[2]+m[13];
     if(pass==0){low=min(low,y);continue;}
     double gap=y-low;if(gap>=.002)continue;
     double f=1-gap/.002;f*=f;
     x+=f*(m[0]*p[0]+m[4]*p[1]+m[8]*p[2]+m[12]);w+=f;
   }
 }
 d[32]=low;d[33]=x/w;
}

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

#include "Visuals.hpp"
