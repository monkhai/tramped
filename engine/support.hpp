#pragma once
// Two ankle transforms, two results, coordinate count per foot, dirty
// flag, two XYZ clouds, then a local bounding box per 32 vertices. A
// stride can change the ankle matrices every tick without changing the
// clouds. Refit only when the actual sock geometry has been modified.
extern "C" void arenaSupport(double* d,int size){
 constexpr int stride=32*3;
 if(size<36||!(d[34]>=3&&d[34]<=(size-36)/2))return;
 const int count=int(d[34]),blocks=(count+stride-1)/stride;
 if(count%3||size-36-2*count!=12*blocks)return;
 auto boxes=d+36+2*count;
 if(d[35]){
   for(int side=0;side<2;side++){
     const auto points=d+36+side*count;
     for(int i=0;i<blocks;i++){
       const double* p=points+stride*i;
       const int end=stride*(i+1)<count?stride*(i+1):count;
       auto b=boxes+6*(side*blocks+i);
       for(int j=0;j<3;j++)b[j]=b[j+3]=p[j];
       for(p+=3;p<points+end;p+=3)for(int j=0;j<3;j++){
         b[j]=min(b[j],p[j]);
         b[j+3]=max(b[j+3],p[j]);
       }
     }
   }
   d[35]=0;
 }
 double low=1e30,x=0,w=0;
 for(int pass=0;pass<2;pass++)for(int side=0;side<2;side++){
   const auto m=d+16*side,points=d+36+side*count;
   const int u=m[1]<0?3:0,v=m[5]<0?4:1,z=m[9]<0?5:2;
   for(int i=0;i<blocks;i++){
     // The lowest corner is a conservative bound. Evaluate in exactly
     // the same order as the individual vertices, including at 2 mm.
     const auto b=boxes+6*(side*blocks+i);
     const double bottom=m[1]*b[u]+m[5]*b[v]+m[9]*b[z]+m[13];
     if(pass?bottom-low>=.002:bottom>low)continue;
     const int end=stride*(i+1)<count?stride*(i+1):count;
     for(auto p=points+stride*i;p<points+end;p+=3){
       const double y=m[1]*p[0]+m[5]*p[1]+m[9]*p[2]+m[13];
       if(pass==0){low=min(low,y);continue;}
       const double gap=y-low;if(gap>=.002)continue;
       double f=1-gap/.002;f*=f;
       x+=f*(m[0]*p[0]+m[4]*p[1]+m[8]*p[2]+m[12]);w+=f;
     }
   }
 }
 d[32]=low;d[33]=x/w;
}
