// Run both sides of the Metal bridge with the same clock, core solver and
// controls. This tests the shipped asset file as well as the native kernels.
#import <Foundation/Foundation.h>
#import <JavaScriptCore/JavaScriptCore.h>
#include <algorithm>
#include <array>
#include <cmath>
#include <vector>

#include "../engine/tramped.h"

static void require(bool ok,const char* message){
  if(!ok){fprintf(stderr,"%s\n",message);exit(1);}
}
static void* bytes(JSValue* v,size_t& n){
  auto ctx=v.context.JSGlobalContextRef;
  auto obj=JSValueToObject(ctx,v.JSValueRef,nullptr);
  require(obj!=nullptr,"Missing typed array");
  n=JSObjectGetTypedArrayByteLength(ctx,obj,nullptr);
  auto p=JSObjectGetTypedArrayBytesPtr(ctx,obj,nullptr);
  require(p!=nullptr&&n>0,"Invalid buffer");
  return p;
}
static JSContext* context(NSString* source,NSData* data){
  auto vm=[JSContext new];
  vm.exceptionHandler=^(JSContext*,JSValue* ex){
    fprintf(stderr,"%s %s\n",ex.toString.UTF8String,[ex[@"stack"] toString].UTF8String);
    exit(1);
  };
  auto call=[](auto fn){return ^(JSValue* v){
    size_t n;auto d=(double*)bytes(v,n);fn(d,int(n/8));
  };};
  vm[@"arenaStep"]=call(arenaStep);
  vm[@"arenaSupport"]=call(arenaSupport);
  vm[@"arenaMass"]=call(arenaMass);
  vm[@"arenaSkin"]=call(arenaSkin);
  vm[@"arenaSmooth"]=^(JSValue* v){size_t n;auto d=(float*)bytes(v,n);arenaSmooth(d,int(n/4));};
  vm[@"arenaMesh"]=call(arenaMesh);
  vm[@"arenaRead"]=^BOOL(double offset,JSValue* v){
    size_t n;auto p=bytes(v,n);
    if(offset<0||offset+n>data.length)return NO;
    memcpy(p,(const char*)data.bytes+size_t(offset),n);
    return YES;
  };
  [vm evaluateScript:@"globalThis.console={warn(){},log(){},error(){}};"
                     "globalThis.performance={now:()=>Date.now()};"
                     "globalThis.arenaBake={legs:[],feet:[],hinges:[]};"];
  [vm evaluateScript:source];
  require(![vm[@"tick"] isUndefined],"Game failed to initialise");
  return vm;
}
static double difference(JSValue* a,JSValue* b,int limit=-1){
  static std::vector<float> copy;
  size_t n,m;
  auto first=(float*)bytes(a,n);
  copy.assign(first,first+n/4);
  auto second=(float*)bytes(b,m);
  require(n==m,"Buffer size changed");
  double peak=0;
  for(int i=0;i<(limit<0?int(n/4):limit);++i){
    double delta=std::abs(double(copy[i])-second[i]);
    require(std::isfinite(delta),"Non-finite vertex or camera");
    peak=std::max(peak,delta);
  }
  return peak;
}
static std::array<double,5> tick(JSContext* ctx,double t,int* keys,int count,double zoom=1.2){
  size_t n;
  auto input=(double*)bytes(ctx[@"inputs"],n);
  input[0]=count;
  for(int i=0;i<count;i++){input[2*i+1]=keys[i];input[2*i+2]=t;}
  auto hud=[ctx[@"tick"] callWithArguments:@[@(t),@(1170./1860.),@(zoom)]];
  std::array<double,5> result;
  auto ptr=bytes(hud,n);
  require(n==sizeof(result),"HUD size changed");
  memcpy(result.data(),ptr,n);
  return result;
}
// Read the actual buffers submitted to Metal. The raw HUD and the rigid
// body's motion can agree even when a single cloth node kicks the mesh.
static void checkLanding(JSContext* ctx){
  const double step=5./.732026;
  tick(ctx,0,nullptr,0);
  auto items=ctx[@"drawList"];
  JSValue *bed=nil,*torso=nil;
  for(int i=0;i<[items[@"length"] toInt32];++i){
    JSValue *mesh=items[i];
    int mode=[mesh[@"mode"] toInt32];
    if(mode==2)bed=mesh[@"pos"];
    if(mode==3)torso=mesh[@"world"];
  }
  require(bed&&torso,"Missing woven bed or athlete in Metal draw list");
  for(int n=90;n<2690;n+=90)tick(ctx,n*step,nullptr,0);
  double lastY=0,lastBody=0,deepest=0,maxBed=0,maxTorso=0,halfStep=0;
  for(int i=0;i<=44;++i)@autoreleasepool{
    // Reproduce the sixth landing, including two draws per physics step.
    const double t=(2690+.5*i)*step+.0001;
    tick(ctx,t,nullptr,0);
    size_t n;
    const float* vertices=(float*)bytes(bed,n);
    require(n==129*65*3*sizeof(float),"Unexpected bed tessellation");
    double y=vertices[3*(32*129+64)+1];
    double body=((float*)bytes(torso,n))[13];
    require(std::isfinite(y)&&std::isfinite(body),"Non-finite Metal placement");
    deepest=std::min(deepest,y);
    if(i){
      maxBed=std::max(maxBed,std::abs(y-lastY));
      maxTorso=std::max(maxTorso,std::abs(body-lastBody));
    }
    if(i==21)halfStep=y-lastY;
    lastY=y;lastBody=body;
  }
  printf("Metal landing, lowest %.4f m, largest half-step %.4f m bed, %.4f m torso, midpoint travel %.5f m\n",
         deepest,maxBed,maxTorso,halfStep);
  require(deepest<-.85,"Replay missed the deep landing");
  require(maxBed<.035&&maxTorso<.035,"Discontinuous bed or athlete on the sixth landing");
  require(halfStep>.001,"Metal reused stale geometry between solver ticks");
}
int main(){@autoreleasepool{
  auto file=[](NSString* path){
    NSString* s=[NSString stringWithContentsOfFile:path encoding:NSUTF8StringEncoding error:nil];
    require(s!=nil,"Run node pack.mjs before the renderer test");
    return s;
  };
  auto js=[file(@"game.generated.js") substringFromIndex:15];
  NSString* release=[NSJSONSerialization JSONObjectWithData:[js dataUsingEncoding:NSUTF8StringEncoding]
                                    options:NSJSONReadingFragmentsAllowed error:nil];
  auto data=[NSData dataWithContentsOfFile:@"game.generated.bin" options:NSDataReadingMappedIfSafe error:nil];
  auto ref=context(file(@".expo/reference.js"),data),fast=context(release,data);
  bool missed=false;int held=0,checks=0,fallFrames=0;
  double largest=0,twist=0,flip=0;
  for(int frame=0;frame<342;frame++)@autoreleasepool{
    int keys[8],count=0;
    if(missed){
      // Let the impact deform the bed and springs before restarting.
      if(++fallFrames>=7){keys[count++]=8;held=0;fallFrames=0;}
    }
    else if(frame>=120){
      int cycle=frame-120,pose=(cycle/18)%3+4;
      if(held!=pose){if(held)keys[count++]=-held;keys[count++]=pose;held=pose;}
      if(cycle%78==0)keys[count++]=1;
      if(cycle%78==24)keys[count++]=-1;
      if(cycle%41==3)keys[count++]=3;
      if(cycle%41==12)keys[count++]=-3;
    }
    double t=frame*1000./60.;
    auto a=tick(ref,t,keys,count);
    auto b=tick(fast,t,keys,count);
    require(a==b,"Rendering changed simulated motion");
    // A phone can redraw between simulation steps. A cached pose must
    // still accept a camera change and keep the input clock intact.
    if(frame%24==0){
      require(tick(fast,t,keys,0)==b,"Repeat draw advanced motion");
      require(tick(fast,t,keys,0,1.8)==b,"Zoom advanced motion");
      require(difference(ref[@"viewProjection"],fast[@"viewProjection"])>.01,"Zoom was ignored on a repeated step");
      require(tick(fast,t,keys,0)==b,"Zoom reset advanced motion");
      require(difference(ref[@"viewProjection"],fast[@"viewProjection"])<1.e-5,"Zoom failed to restore framing");
    }
    missed=b[4]>0;
    twist=std::max(twist,std::abs(b[3]));flip=std::max(flip,std::abs(b[2]));
    if(frame%6&&frame!=1)continue;
    checks++;
    auto x=ref[@"drawList"],y=fast[@"drawList"];
    require([x[@"length"] toInt32]==22&&[y[@"length"] toInt32]==22,"Draw list changed");
    require(difference(ref[@"viewProjection"],fast[@"viewProjection"])<1.e-5,"Projection changed");
    require(difference(ref[@"metalLight"],fast[@"metalLight"])<1.e-5,"Light rig changed");
    for(int i=0;i<22;i++){
      auto left=x[i],right=y[i];
      require([left[@"mode"] toInt32]==[right[@"mode"] toInt32],"Material order changed");
      require(difference(left[@"world"],right[@"world"],16)<1.e-5,"Mesh placement changed");
      require(difference(left[@"instances"],right[@"instances"])<1.e-6,"Spring placement changed");
      if(!frame||[left[@"dynamic"] toBool]){
        largest=std::max(largest,difference(left[@"pos"],right[@"pos"]));
        require(largest<1.e-5,"Mesh shape changed");
        require(difference(left[@"uv"],right[@"uv"])<1.e-6,"Cloth coordinates changed");
      }
    }
  }
  require(twist>.5&&flip>.5,"Replay did not exercise twists and flips");
  printf("%d poses matched across 342 ticks. Maximum vertex error %.8g m\n",checks,largest);
  checkLanding(context(release,data));
  return 0;
}}
