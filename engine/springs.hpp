#pragma once
// Shared Float64 packet layout in bed.js. Keep the athlete at 827 even on
// the shorter Double Mini sheet, so both devices can use the same ABI.
extern "C" void arenaStep(double* d,int size){
 if(size<840 || !(d[0]>0 && d[0]<=.1) || !(d[1]>=0 && d[1]<400) || size<840+int(d[1])*11)return;
 if(!(d[25]==40 || d[25]==60))return;
 const int nodes=int(d[25]);
 const double h=d[0],scale=d[26];
 Body b[61]={}; Joint joints[60];Hit hits[60]={},pads[4]={};
 int nj=0,nh=0,np=0;
 Body& a=b[nodes];
 for(int i=0;i<=nodes;i++){
   auto& n=b[i];auto p=d+(i==nodes?827:47+i*13);
   n.p=load(p);n.v=load(p+3);n.w=load(p+6);n.q={p[9],load(p+10)};
   n.player=i==nodes;n.locked=d[2];n.mass=n.player?70:d[4];n.I=load(d+(n.player?8:5));
 }
 for(int i=0;i<int(d[1]);i++){
   auto s=d+840+11*i;
   if(!(s[0]>=0 && s[0]<nodes && s[1]>=-1 && s[1]<nodes))return;
   auto& l=b[int(s[0])];auto& r=b[int(max(0.,s[1]))];bool pair=s[1]>=0;
   V u=load(s+2),v=load(s+5),p=l.p+l.q.rot(u),q=pair?r.p+r.q.rot(v):v;
   V dir=q-p;double length=dir.len();if(!length)continue;
   dir=dir/V{length,length,length};
   double x=dir.dot(q)-dir.dot(p)-s[8],speed=dir.dot(pair?r.at(v):V{})-dir.dot(l.at(u));
   double k=s[9],c=s[10],force=scale*((k*x+c*speed+k*h*speed)/(1+c*h+k*h*h));
   if(x>=0)l.force(dir*(force/l.mass),p);
   if(pair)r.force(dir*(-force/r.mass),q);
 }
 const V center=a.p+a.q.rot({d[14],d[15],0}),rad=load(d+11),half=load(d+16);
 const V inv={1/(rad.x*rad.x),1/(rad.y*rad.y),1/(rad.z*rad.z)};
 const double reach=max(rad.x,max(rad.y,rad.z))+.45;
 for(int i=0;i<=nodes;i++){
   auto& n=b[i];
   n.f.y+=-9.8*n.mass;
   if(d[27]&&!n.player&&n.p.y<.52){double e=.52-n.p.y;n.f.y+=48000*e*e;}
   n.v=n.v+n.f*(h/n.mass);n.w=n.w+n.inertia(n.t)*h;
 }
 // sin(t) >= t - t³/6 for 0 <= t <= 0.5, so sin²(t) > .91 t²
 // for positive limits in this range. Only reject well inside the cone.
 const double limit=d[19],inside=limit>=0&&limit<=.5?.91*limit*limit:0.;
 for(int i=0;i<nodes;i++){
   auto& n=b[i];V up=n.q.rot({0,1,0}),axis=up.cross({0,1,0});
   if(axis.x*axis.x+axis.z*axis.z>=inside){
     double s=axis.len(),theta=asin(min(1.,s));
     if(theta>limit && s>1e-9){
       axis=axis*(1/s);V second=axis.cross({0,-1,0});double len=second.len();
       auto& j=joints[nj++];
       j.b=&n;j.target=(theta-limit)/h;
       j.axis[0]=axis;j.axis[1]=second/V{len,len,len};
       // Orientation and inertia stay fixed through all twelve iterations.
       for(int k=0;k<2;k++)j.denominator[k]=j.axis[k].dot(n.inertia(j.axis[k]));
     }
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
 // Double Mini's four leading patches can strike a fixed pad, even when
 // no athlete contact is active. Apply these rows after the player and
 // before the tilt joints. A hit at the node centre exerts no torque.
 if(nodes==40){
   for(int i=0;i<nodes;i+=10){
     auto& n=b[i];
     const double pen=d[28]-n.p.y;
     if(pen<=-d[29])continue;
     auto& hit=pads[np++];hit.b=&n;
     hit.target=max(n.v.y<-.5?-d[21]*n.v.y:0.,max(0.,pen)*d[22]/h);
     for(double& k:hit.k)k=1/n.mass;
   }
 }
 auto correction=[](Hit& hit,int k,double speed){
   double old=hit.lambda[k],delta=((k?0:hit.target)-speed)/hit.k[k],lim=.01*hit.lambda[0];
   hit.lambda[k]=k?min(lim,max(-lim,old+delta)):max(0.,old+delta);
   return hit.lambda[k]-old;
 };
 for(int it=0;it<12;it++){
   for(int i=0;i<nh;i++){
     auto& hit=hits[i];auto& n=*hit.b;
     for(int k=0;k<3;k++){
       V axis=axes[k];double speed=axis.dot(a.at(hit.ra)-n.at(hit.rb));
       double delta=correction(hit,k,speed);
       if(delta){a.impulse(hit.ra,axis*delta);n.impulse(hit.rb,axis*(-delta));}
     }
   }
   for(int i=0;i<np;i++){
     auto& hit=pads[i];auto& n=*hit.b;
     for(int k=0;k<3;k++){
       V axis=axes[k];double delta=correction(hit,k,axis.dot(n.v));
       if(delta)n.v=n.v+n.linear(axis*delta);
     }
   }
   for(int i=0;i<nj;i++){
     auto& j=joints[i];auto& n=*j.b;
     for(int k=0;k<2;k++){
       V ax=j.axis[k];double dw=(k?0:j.target)-ax.dot(n.w);
       n.w=n.w+n.inertia(ax*(dw/j.denominator[k]));
     }
   }
 }
 d[23]=nh;d[24]=0;
 for(int i=0;i<nh;i++)d[24]+=hits[i].lambda[0];
 for(int i=0;i<=nodes;i++){
   auto& n=b[i];auto p=d+(i==nodes?827:47+i*13);
   n.v=n.v*(1-(n.player?.0001:.1)*h);n.w=n.w*(1-(n.player?0:.9)*h);
   store(p,n.p+n.v*h);store(p+3,n.v);store(p+6,n.w);
   Q q=n.q.advance(n.w,h*.5);p[9]=rounded(q.s);store(p+10,q.v);
 }
}
