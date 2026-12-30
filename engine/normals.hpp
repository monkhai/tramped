#pragma once

// Immutable index buffers let us recognize the artist's topology once. A
// positive descriptor stores a grid's full row pairs, stride and winding.
// A subdivided quad has eight triangles sharing a center. Other meshes
// (and arbitrary tails after a grid) keep the general indexed traversal.
constexpr int quadFans=-1;

template<class Index>
static int normalLayout(const Index* ix,int count,int indices){
  if(count<1||indices<6)return 0;
  if(ix[0]==0){
    const bool reverse=ix[1]!=1;
    const int stride=reverse?ix[1]:ix[2];
    if(stride>=2&&stride<512&&stride*2<=count){
      const int length=6*(stride-1);
      const int limit=int(min(min(indices/length,count/stride-1),65535));
      int layout=0;
      for(int r=0;r<limit;r++){
        const Index* q=ix+r*length;
        for(int j=0;j<stride-1;j++,q+=6){
          const unsigned a=r*stride+j,b=a+1,c=a+stride;
          if(q[0]!=a||q[1]!=(reverse?c:b)||q[2]!=(reverse?b:c)||q[3]!=b||
             q[4]!=(reverse?c:c+1)||q[5]!=(reverse?c+1:c))return layout;
        }
        layout=((r+1)<<10)|(stride<<1)|int(reverse);
      }
      if(layout)return layout;
    }
  }
  if(indices%24)return 0;
  for(int i=0;i<indices;i+=24){
    const Index* q=ix+i;
    const unsigned center=q[2];
    if(center>=unsigned(count))return 0;
    unsigned previous=q[19];
    for(int j=0;j<24;j+=6){
      const unsigned a=q[j],b=q[j+1];
      if(a>=unsigned(count)||b>=unsigned(count)||center==a||center==b||a==b||
         q[j+2]!=center||q[j+3]!=a||q[j+4]!=center||q[j+5]!=previous)return 0;
      previous=b;
    }
  }
  return quadFans;
}

extern "C" int arenaNormalLayout(const void* ix,int count,int indices,int indexBytes){
  if(indexBytes==2)return normalLayout(static_cast<const unsigned short*>(ix),count,indices);
  return normalLayout(static_cast<const unsigned*>(ix),count,indices);
}

using F=ArenaPoint;
// Three.js forms cross products in double, rounding on every addition
// to the Float32 buffer. The original Metal path works in float throughout
// and takes its two edges from a different corner. Preserve both orders.
#ifdef __wasm__
using Point=V;
inline Point face(Point a,Point b,Point c){return (c-b).cross(a-b);}
#else
using Point=F;
inline Point face(Point a,Point b,Point c){
  const F u{b.x-a.x,b.y-a.y,b.z-a.z},v{c.x-a.x,c.y-a.y,c.z-a.z};
  return {u.y*v.z-u.z*v.y,u.z*v.x-u.x*v.z,u.x*v.y-u.y*v.x};
}
#endif
inline Point point(F a){return {a.x,a.y,a.z};}
inline F addFace(F v,Point f){return {float(v.x+f.x),float(v.y+f.y),float(v.z+f.z)};}

template<bool reverse>
static void gridNormals(const F* p,F* n,int stride,int rows){
  for(int r=0;r<rows;r++){
    Point a=point(p[0]),c=point(p[stride]);
    F u=n[0],v{};
    // Carry two corners into the next cell. Write each completed sum
    // once and initialize the next row in place.
    for(int j=1;j<stride;j++){
      const Point b=point(p[j]),d=point(p[stride+j]);
      const Point l=reverse?face(a,c,b):face(a,b,c);
      const Point h=reverse?face(b,c,d):face(b,d,c);
      n[j-1]=addFace(u,l);
      n[stride+j-1]=addFace(addFace(v,l),h);
      u=addFace(addFace(n[j],l),h);
      v=addFace({},h);
      a=b;c=d;
    }
    n[stride-1]=u;n[2*stride-1]=v;
    p+=stride;n+=stride;
  }
}

template<class Index>
static void fanNormals(const F* p,F* n,const Index* ix,int indices){
  for(int i=0;i<indices;i+=24){
    const Index* q=ix+i;
    const int c=q[2];
    const Point center=point(p[c]);
    F sum=n[c];
    Point last=point(p[q[19]]);
    for(int j=0;j<24;j+=6){
      const int a=q[j],b=q[j+1],d=q[j+5];
      const Point x=point(p[a]),y=point(p[b]);
      const Point l=face(x,y,center),h=face(x,center,last);
      n[a]=addFace(addFace(n[a],l),h);
      n[b]=addFace(n[b],l);
      sum=addFace(addFace(sum,l),h);
      n[d]=addFace(n[d],h);
      last=y;
    }
    n[c]=sum;
  }
}

template<class Index>
static void vertexNormals(const F* p,F* n,const Index* ix,int count,int indices,int layout){
  const int rows=layout>>10,stride=(layout>>1)&511;
  if(rows>0&&stride>1&&rows<count/stride&&rows<=indices/(6*(stride-1))){
    for(int i=0;i<stride;i++)n[i]={};
    for(int i=(rows+1)*stride;i<count;i++)n[i]={};
    if(layout&1)gridNormals<true>(p,n,stride,rows);
    else gridNormals<false>(p,n,stride,rows);
    const int done=rows*6*(stride-1);
    ix+=done;
    indices-=done;
  }else{
    for(int i=0;i<count;i++)n[i]={};
    if(layout==quadFans&&indices%24==0){
      fanNormals(p,n,ix,indices);
      indices=0;
    }
  }
  for(int i=0;i+2<indices;i+=3){
    const unsigned a=ix[i],b=ix[i+1],c=ix[i+2];
    if(a>=unsigned(count)||b>=unsigned(count)||c>=unsigned(count))return;
    const Point t=face(point(p[a]),point(p[b]),point(p[c]));
    n[a]=addFace(n[a],t);n[b]=addFace(n[b],t);n[c]=addFace(n[c],t);
  }
  for(int i=0;i<count;i++){
    auto& f=n[i];
#ifdef __wasm__
    const V v=point(f);
    const double length=sqrt(v.dot(v)),s=length?1/length:1;
    f.x*=s;f.y*=s;f.z*=s;
#else
    float l=sqrtf(f.x*f.x+f.y*f.y+f.z*f.z);
    if(l>0){f.x/=l;f.y/=l;f.z/=l;}
#endif
  }
}

extern "C" void arenaBoundNormals(const F* p,F* n,const void* ix,int count,int indices,int indexBytes,int layout){
  if(indexBytes==2)vertexNormals(p,n,static_cast<const unsigned short*>(ix),count,indices,layout);
  else vertexNormals(p,n,static_cast<const unsigned*>(ix),count,indices,layout);
}

extern "C" void arenaNormals(const F* p,F* n,const void* ix,int count,int indices,int indexBytes){
  arenaBoundNormals(p,n,ix,count,indices,indexBytes,0);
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
