#pragma once
// Two transforms, two results, coordinate count per foot, a dirty flag,
// then two XYZ clouds and a local bounding box per block. Live profiles
// also store a parent box per 16 blocks and the previous low point of
// each foot. Continue accepting the original one-level packet for C callers.
extern "C" void arenaSupport(double* d,int size){
 constexpr int group=16;
 if(size<36||!(d[34]>=3&&d[34]<=(size-36)/2))return;
 const int count=int(d[34]),remaining=size-36-2*count;
 const bool legacy=remaining==12*((count+95)/96);
 const int stride=(legacy?32:16)*3;
 const int blocks=(count+stride-1)/stride,groups=(blocks+group-1)/group;
 if(count%3||(!legacy&&remaining!=12*(blocks+groups)+2))return;
 auto boxes=d+36+2*count,parents=boxes+12*blocks;
 double first[2]={};
 auto last=legacy?first:parents+12*groups;
 if(d[35]){
   for(int side=0;side<2;side++){
     const auto points=d+36+side*count;
     last[side]=0;
     for(int i=0;i<blocks;i++){
       const double* p=points+stride*i;
       const int end=stride*(i+1)<count?stride*(i+1):count;
       auto b=boxes+6*(side*blocks+i);
       for(int j=0;j<3;j++)b[j]=b[j+3]=p[j];
       for(p+=3;p<points+end;p+=3)for(int j=0;j<3;j++){
         b[j]=min(b[j],p[j]);
         b[j+3]=max(b[j+3],p[j]);
       }
       if(legacy)continue;
       auto parent=parents+6*(side*groups+i/group);
       for(int j=0;j<3;j++){
         parent[j]=i%group?min(parent[j],b[j]):b[j];
         parent[j+3]=i%group?max(parent[j+3],b[j+3]):b[j+3];
       }
     }
   }
   d[35]=0;
 }

 // The previous winner, transformed again, is an upper bound on today's
 // minimum even during a fast flip or a change of supporting foot.
 double low=1e30,x=0,w=0;
 for(int side=0;side<2;side++){
   const auto m=d+16*side,points=d+36+side*count;
   if(!(last[side]>=0&&last[side]<=count-3))return;
   const auto p=points+int(last[side]);
   low=min(low,m[1]*p[0]+m[5]*p[1]+m[9]*p[2]+m[13]);
 }
 if(low==0)low=1e30; // Retain the first zero's sign in vertex order.
 for(int pass=0;pass<2;pass++)for(int side=0;side<2;side++){
   const auto m=d+16*side,points=d+36+side*count;
   const int u=m[1]<0?3:0,v=m[5]<0?4:1,z=m[9]<0?5:2;
   auto outside=[&](const double* b){
     // Evaluate the lowest corner in vertex order, including at 2 mm.
     const double bottom=m[1]*b[u]+m[5]*b[v]+m[9]*b[z]+m[13];
     return pass?bottom-low>=.002:bottom>low;
   };
   for(int g=0;g<groups;g++){
     if(!legacy&&outside(parents+6*(side*groups+g)))continue;
     const int tail=(g+1)*group<blocks?(g+1)*group:blocks;
     for(int i=g*group;i<tail;i++){
       if(outside(boxes+6*(side*blocks+i)))continue;
       const int end=stride*(i+1)<count?stride*(i+1):count;
       for(auto p=points+stride*i;p<points+end;p+=3){
         const double y=m[1]*p[0]+m[5]*p[1]+m[9]*p[2]+m[13];
         if(!pass){
           if(y<low){low=y;last[side]=p-points;}
           continue;
         }
         const double gap=y-low;if(gap>=.002)continue;
         double f=1-gap/.002;f*=f;
         x+=f*(m[0]*p[0]+m[4]*p[1]+m[8]*p[2]+m[12]);w+=f;
       }
     }
   }
 }
 d[32]=low;d[33]=x/w;
}
