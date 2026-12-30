// Run both sides of the Metal bridge with the same clock, core solver and
// controls. This tests the shipped asset file as well as the native kernels.
#import <Foundation/Foundation.h>
#import <JavaScriptCore/JavaScriptCore.h>
#include <CommonCrypto/CommonDigest.h>
#include <algorithm>
#include <array>
#include <cmath>
#include <cstring>
#include <vector>
#include <zlib.h>

#include "../engine/tramped.h"
extern "C" int arenaCastNormals(uint8_t*,size_t,size_t);
extern "C" int arenaDecode(uint8_t*,size_t,const uint8_t*,size_t);

extern "C" double arenaFit(double*,int);

static void require(bool ok,const char* message){
  if(!ok){fprintf(stderr,"%s\n",message);exit(1);}
}
static void* bytes(JSValue* v,size_t& n){
  auto ctx=v.context.JSGlobalContextRef;
  auto obj=JSValueToObject(ctx,v.JSValueRef,nullptr);
  require(obj!=nullptr,"Missing typed array");
  n=JSObjectGetTypedArrayByteLength(ctx,obj,nullptr);
  auto offset=JSObjectGetTypedArrayByteOffset(ctx,obj,nullptr);
  auto p=JSObjectGetTypedArrayBytesPtr(ctx,obj,nullptr);
  require(p!=nullptr&&n>0,"Invalid buffer");
  return (uint8_t*)p+offset;
}
static int seatSamples=0,normalCalls=0;
static JSContext* context(NSString* source,NSData* data,NSString* athlete=@"male",NSString* arena=@"gym",NSString* kit=@"gym"){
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
  vm[@"arenaFit"]=^double(JSValue* v){
    size_t n;auto d=(double*)bytes(v,n);
    if(n>=16&&d[0]==4&&d[1]>48)++seatSamples;
    return arenaFit(d,int(n/8));
  };
  vm[@"arenaCastNormals"]=^BOOL(JSValue* v,size_t vertices){
    size_t n;auto p=bytes(v,n);
    ++normalCalls;
    return arenaCastNormals((uint8_t*)p,n,vertices);
  };
  vm[@"arenaMesh"]=call(arenaMesh);
  vm[@"arenaRead"]=^BOOL(double offset,JSValue* v){
    size_t n;auto p=bytes(v,n);
    if(offset<0||offset+n>data.length)return NO;
    memcpy(p,(const char*)data.bytes+size_t(offset),n);
    return YES;
  };
  vm[@"arenaInflate"]=^BOOL(size_t offset,size_t length,JSValue* v){
    size_t n;auto p=(Bytef*)bytes(v,n);
    if(offset>data.length||length>data.length-offset)return NO;
    return arenaDecode(p,n,(const Bytef*)data.bytes+offset,length);
  };
  [vm evaluateScript:@"globalThis.console={warn(){},log(){},error(){}};"
                     "globalThis.performance={now:()=>Date.now()};"
                     "globalThis.inspectCast=center=>globalThis.center=center;"];
  vm[@"athlete"]=athlete;
  vm[@"initialArena"]=arena;
  vm[@"initialLeotard"]=kit;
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
static std::array<double,5> tick(JSContext* ctx,double t,int* keys,int count,double zoom=1.2,
                                 double aspect=1170./1860.){
  size_t n;
  auto input=(double*)bytes(ctx[@"inputs"],n);
  input[0]=count;
  for(int i=0;i<count;i++){input[2*i+1]=keys[i];input[2*i+2]=t;}
  auto hud=[ctx[@"tick"] callWithArguments:@[@(t),@(aspect),@(zoom)]];
  std::array<double,5> result;
  auto ptr=bytes(hud,n);
  require(n==sizeof(result),"HUD size changed");
  memcpy(result.data(),ptr,n);
  return result;
}
// Reproject the same torso through both orientations on jump seven.
// Keep the last world and screen samples separate for each orientation.
static void checkCamera(JSContext* ctx){
  struct View {double aspect,world=0,screen=0;int up=0,down=0;};
  View views[]={{1170./1860.},{2.16}};
  for(int i=2740;i<=3130;i+=10)for(auto& view:views)@autoreleasepool{
    tick(ctx,i*5./.732026+.0001,nullptr,0,1,view.aspect);
    size_t n;
    auto center=ctx[@"center"];
    double x=[center[@"x"] toDouble],y=[center[@"y"] toDouble],z=[center[@"z"] toDouble];
    auto m=(float*)bytes(ctx[@"viewProjection"],n);
    require(n==16*sizeof(float),"Missing camera transform");
    double screen=(m[1]*x+m[5]*y+m[9]*z+m[13])/(m[3]*x+m[7]*y+m[11]*z+m[15]);
    require(std::abs(screen)<1,"Lost the gymnast during a straight jump");
    // The web tripod tilts about a fixed eye. Check the projection
    // analytically in flight, including the small reversal at the apex.
    const double radius=11.65,eye=2.30;
    const double lens=2*radius/std::max(5.40,6.72/view.aspect);
    require(std::abs(std::hypot(m[1],m[5],m[9])-lens)<1.e-5,"Side lens changed");
    if(y>=2){
      const double start=.29+.5/.974,end=2.25,u=(y-start)/(end-start);
      double focus=.87+.974*(y>=end?y-(start+end)/2:(end-start)*u*u*u*(1-.5*u));
      double expected=lens*(y-focus)*radius/(radius*radius+(focus-eye)*(y-eye));
      require(std::abs(screen-expected)*550/2<.01,"Side camera diverged from the web track");
    }
    if(i>2740){
      if(std::abs(y-view.world)>.001){
        if(view.world<2||y<2)require((screen-view.screen)*(y-view.world)>0,"Metal camera overtook the torso");
        if(y>view.world)view.up++;else view.down++;
      }
    }
    view.world=y;view.screen=screen;
  }
  for(const auto& view:views)require(view.up>=18&&view.down>=18,"Missing part of the jump");
  printf("Metal side camera followed the torso in both orientations through jump 7\n");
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
  checkCamera(ctx);
}
// After a seat drop the next landing is feet first. Sample either side
// of the exact tick where the controller confirms this change of support.
static void checkSeatReturn(JSContext* ctx,int release,JSContext* ref=nil){
  const double step=5./.732026;
  const int initialSamples=seatSamples;
  tick(ctx,0,nullptr,0);
  if(ref)tick(ref,0,nullptr,0);
  auto items=ctx[@"drawList"];
  JSValue *torso=nil,*bed=nil,*model=nil;
  for(int i=0;i<[items[@"length"] toInt32];++i){
    const int mode=[items[i][@"mode"] toInt32];
    if(mode==3)torso=items[i][@"world"];
    if(mode==2&&ref){bed=items[i];model=ref[@"drawList"][i];}
  }
  require(torso!=nil&&(!ref||(bed&&model)),"Missing Metal torso or bed");
  double previous=0;
  auto advance=[&](double t,int key){
    if(ref)tick(ref,t,&key,key?1:0);
    return tick(ctx,t,&key,key?1:0);
  };
  auto draw=[&](double at,int key=0){
    const double t=at*step+.0001;
    while(t-previous>600)advance(previous+=600,0);
    auto hud=advance(t,key);
    if(ref){
      require(difference(bed[@"pos"],model[@"pos"])<1.e-6,"Seated contact changed the cloth");
      require(difference(bed[@"norm"],model[@"norm"])<1.e-5,"Seated contact changed the normals");
    }
    require(!hud[4],"Missed the seat drop");
    previous=t;
    size_t n;
    return double(((float*)bytes(torso,n))[13]);
  };
  draw(965,4);       // Hold pike during the third jump.
  draw(release,-4);
  if(release<1312){
    // These two early releases produce feet and seat respectively. Both
    // exercise the short, independent prediction inside JavaScriptCore.
    double last=draw(release),peak=0;
    for(int k=1;k<=60;k++){
      const double y=draw(release+.5*k);
      require(std::isfinite(y),"Invalid opening pike transform");
      peak=std::max(peak,std::abs(y-last));
      last=y;
    }
    require(peak<.075,"Metal jumped during a late pike opening");
    printf("Metal pike release at %d, largest 2.5 ms torso step %.5f m\n",release,peak);
    return;
  }
  for(int i=1313;i<1343;i+=2)draw(i);
  const double seated=draw(1343);
  for(int i=1344;i<=1378;i+=2)draw(i);
  require(seatSamples>initialSamples,"Seat test did not reach the batched contact fit");
  double last=draw(1697.999),peak=0;
  require(seated<0&&last>.65,"Expected a seat drop followed by a standing return");
  for(int k=0;k<=10;k++){
    const double y=draw(1698+.1*k);
    require(std::isfinite(y),"Invalid seat recovery transform");
    peak=std::max(peak,std::abs(y-last));
    last=y;
  }
  printf("Metal seat return, largest 0.5 ms torso step %.5f m\n",peak);
  require(peak<.015,"Metal briefly displayed a seated pose on the next feet landing");
}
static void checkRooms(JSContext* ctx,NSArray<NSString*>* rooms){
  auto select=ctx[@"selectArena"];
  const auto initial=tick(ctx,0,nullptr,0);
  const int gymCount=[ctx[@"roomCount"] toInt32];
  auto original=ctx[@"drawList"][gymCount];
  __block int awards=0;
  ctx[@"arenaEarn"]=^(NSString* id){
    require([id isEqualToString:@"pamplona-2025"],"Badge awarded for wrong arena");
    awards++;
  };
  require(rooms.count==21,"Missing packed arenas");
  for(NSString* id in rooms)@autoreleasepool{
    if([id isEqualToString:@"gym"])continue;
    require([[select callWithArguments:@[id]] toBool],"Could not switch arena");
    require(tick(ctx,0,nullptr,0)==initial,"Switching arena changed the simulation");
    const int count=[ctx[@"roomCount"] toInt32];
    auto objects=ctx[@"drawList"];
    require(count>0&&[objects[count] isEqualToObject:original],"Apparatus was rebuilt");
    bool textured=false;
    for(int i=0;i<count;i++){
      auto item=objects[i];
      if([item[@"mode"] toInt32]!=9)continue;
      auto image=item[@"image"];
      require([image[0] toInt32]>0&&[image[1] toInt32]>4,"Missing competition artwork");
      textured=true;
    }
    require(textured,"Wrong room after switch");
  }
  require([[select callWithArguments:@[@"gym"]] toBool],"Could not return to training");
  require([ctx[@"roomCount"] toInt32]==gymCount&&[ctx[@"drawList"][gymCount] isEqualToObject:original],"Gym did not restore");
  [select callWithArguments:@[@"pamplona-2025"]];
  for(int t=20;t<=4000;t+=20)tick(ctx,t,nullptr,0);
  require(awards==0,"Auto-bounce earned a badge");
  int shape=4;
  tick(ctx,4020,&shape,1);
  for(int t=4040;t<=8000&&!awards;t+=20)tick(ctx,t,nullptr,0);
  require(awards==1,"Player-directed bounce did not earn a badge");
  printf("All %lu Metal venues switched without rebuilding the apparatus; badge requires player input\n",(unsigned long)rooms.count);
}

static void checkMotion(JSContext* ref,JSContext* fast){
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
    // Verify the full light and shutter packet before changing the lens.
    require(difference(ref[@"metalLight"],fast[@"metalLight"])<1.e-5,"Camera exposure or contact shadow changed");
    // A phone can redraw between simulation steps. A cached pose must
    // still accept a camera change and keep the input clock intact.
    if(frame%24==0){
      require(tick(fast,t,keys,0)==b,"Repeat draw advanced motion");
      require(tick(fast,t,keys,0,1.8)==b,"Zoom advanced motion");
      require(difference(ref[@"viewProjection"],fast[@"viewProjection"])>.01,"Zoom was ignored on a repeated step");
      // Match the reference's eye history as well. Changing lenses clears
      // travel, even if the camera immediately returns to its first zoom.
      require(tick(ref,t,keys,0,1.8)==a,"Reference zoom advanced motion");
      require(difference(ref[@"metalLight"],fast[@"metalLight"])<1.e-5,"Zoom exposure changed");
      require(tick(ref,t,keys,0)==a,"Reference zoom reset advanced motion");
      require(tick(fast,t,keys,0)==b,"Zoom reset advanced motion");
      require(difference(ref[@"viewProjection"],fast[@"viewProjection"])<1.e-5,"Zoom failed to restore framing");
    }
    missed=b[4]>0;
    twist=std::max(twist,std::abs(b[3]));flip=std::max(flip,std::abs(b[2]));
    if(frame%6&&frame!=1)continue;
    checks++;
    auto x=ref[@"drawList"],y=fast[@"drawList"];
    require([x[@"length"] toInt32]==12&&[y[@"length"] toInt32]==12,"Draw list changed");
    require(difference(ref[@"viewProjection"],fast[@"viewProjection"])<1.e-5,"Projection changed");
    require(difference(ref[@"metalLight"],fast[@"metalLight"])<1.e-5,"Light rig changed");
    for(int i=0;i<12;i++){
      auto left=x[i],right=y[i];
      require([left[@"mode"] toInt32]==[right[@"mode"] toInt32],"Material order changed");
      if(!frame){
        // Frozen material attributes are compared with the original JS
        // inspection pose in check.mjs and verified after decode below.
        for(NSString* stream in @[@"rgb",@"index",@"texture",@"param",@"uv",@"extra",@"sculpt",@"roots"]){
          require([left[stream] isUndefined]==[right[stream] isUndefined],"Missing material attribute");
          if([left[stream] isUndefined])continue;
          size_t a,b;
          auto p=bytes(left[stream],a);
          NSData* copy=[NSData dataWithBytes:p length:a];
          auto q=bytes(right[stream],b);
          require(a==b&&!memcmp(copy.bytes,q,b),"Material, UV cut or topology changed");
        }
        require([left[@"norm"] isUndefined]==[right[@"norm"] isUndefined],"Missing normals");
      }
      require(difference(left[@"world"],right[@"world"],16)<1.e-5,"Mesh placement changed");
      require(difference(left[@"instances"],right[@"instances"])<1.e-6,"Spring placement changed");
      if(!frame||[left[@"dynamic"] toBool]){
        largest=std::max(largest,difference(left[@"pos"],right[@"pos"]));
        require(largest<1.e-5,"Mesh shape changed");
        if(![left[@"norm"] isUndefined])
          require(difference(left[@"norm"],right[@"norm"])<1.e-5,"Surface normals changed");
      }
    }
  }
  require(twist>.5&&flip>.5,"Replay did not exercise twists and flips");
  printf("%d poses matched across 342 ticks. Maximum vertex error %.8g m\n",checks,largest);
}
static void checkAthletes(JSContext* ctx){
  [ctx[@"selectArena"] callWithArguments:@[@"pamplona-2025"]];
  for(int t=0;t<2000;t+=20)tick(ctx,t,nullptr,0);
  int pause=9;
  const auto state=tick(ctx,2000,&pause,1);
  auto room=ctx[@"drawList"][0],select=ctx[@"selectAthlete"];
  require(![[select callWithArguments:@[@"unknown"]] toBool],"Accepted unknown gymnast");
  for(NSString* id in @[@"female",@"male"]){
    require([[select callWithArguments:@[id]] toBool],"Could not switch gymnast");
    require(![[select callWithArguments:@[id]] toBool],"Reloaded equipped gymnast");
    require(tick(ctx,2000,nullptr,0)==state,"Switching gymnast changed the paused run");
    require([ctx[@"drawList"][0] isEqualToObject:room],"Switching gymnast replaced the venue");
    const bool female=[id isEqualToString:@"female"];
    require([ctx[@"metalLight"][31] toBool]==female,"Wrong competition kit");
    const int count=[ctx[@"roomCount"] toInt32];
    auto body=ctx[@"drawList"][count+6];
    require([body[@"mode"] toInt32]==3&&[body[@"name"] isEqualToObject:[id stringByAppendingString:@" · fitted athlete"]],"Wrong gymnast mesh");
  }
  printf("Gymnast swaps preserve the paused run and competition venue\n");
}

// A saved garment must be fitted exactly once. Compare the native bind
// and every subsequent wardrobe normal with Three, down to the last bit.
static void checkWardrobe(NSString* reference,NSString* source,NSData* data,NSArray* catalog){
  uint32_t bad[21]={};
  bad[20]=3;
  require(!arenaCastNormals((uint8_t*)bad,sizeof bad,3),"Accepted an invalid body index");
  require(!arenaCastNormals((uint8_t*)bad,sizeof bad-1,3),"Accepted a partial triangle");
  require(!arenaCastNormals((uint8_t*)bad,sizeof bad,SIZE_MAX),"Accepted an invalid vertex count");
  const int start=normalCalls;
  auto ref=context(reference,data,@"female");
  auto fast=context(source,data,@"female",@"gym",@"sofia-2022");
  require(normalCalls==start+2,"Expected a bind and a single saved outfit fitting");
  auto compare=[](JSValue* a,JSValue* b){
    for(NSString* key in @[@"pos",@"norm",@"uv"]){
      size_t n,m;
      auto ptr=bytes(a[key],n);
      NSData* copy=[NSData dataWithBytes:ptr length:n];
      auto values=bytes(b[key],m);
      require(n==m&&!memcmp(copy.bytes,values,m),"Native garment differs from the web fit");
    }
  };
  auto bind=[ref[@"selectLeotard"] callWithArguments:@[@"sofia-2022"]];
  tick(fast,0,nullptr,0);
  compare(bind,fast[@"drawList"][[fast[@"roomCount"] toInt32]+6]);
  for(NSDictionary* venue in catalog)@autoreleasepool{
    NSArray *kit=@[venue[@"id"]];
    compare([ref[@"selectLeotard"] callWithArguments:kit],[fast[@"selectLeotard"] callWithArguments:kit]);
  }
  printf("Saved outfit and %lu wardrobe fits match Three byte for byte\n",(unsigned long)catalog.count);
}

// Check every stream, including the rooms and both fits, against a digest
// of the original bytes taken before any compression. No float tolerance.
static void checkStreams(NSDictionary* checks,NSData* data){
  require(checks.count>0,"Missing stream references");
  bool testedFlags=false;
  for(NSString* key in checks)@autoreleasepool{
    NSDictionary* record=checks[key];
    const int size=[record[@"bytes"] intValue];
    const size_t offset=key.integerValue,length=[record[@"length"] unsignedIntegerValue];
    require(size>0&&offset<=data.length&&(length?length:size)<=data.length-offset,"Invalid stream range");
    const Bytef* src=(const Bytef*)data.bytes+offset;
    std::vector<Bytef> out(size);
    if(length){
      require(!arenaDecode(out.data(),size,src,length/2),"Accepted truncated mesh or room");
      require(!arenaDecode(out.data(),size-1,src,length),"Accepted short mesh or room buffer");
      if(!testedFlags){
        std::vector<Bytef> bad(src,src+length);
        bad.push_back(0);
        require(!arenaDecode(out.data(),size,bad.data(),bad.size()),"Accepted trailing compressed data");
        for(auto flag:{33,128,255}){
          bad[0]=flag;
          require(!arenaDecode(out.data(),size,bad.data(),length),"Accepted an invalid stream layout");
        }
        testedFlags=true;
      }
      require(arenaDecode(out.data(),size,src,length),"Bad stream encoding");
      src=out.data();
    }
    unsigned char digest[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(src,size,digest);
    NSMutableString* actual=[NSMutableString string];
    for(auto byte:digest)[actual appendFormat:@"%02x",byte];
    require([actual isEqualToString:record[@"hash"]],"Decoded bytes differ from original");
  }
  printf("%lu unique Metal streams match their uncompressed inputs byte for byte\n",(unsigned long)checks.count);
}

int main(){@autoreleasepool{
  auto file=[](NSString* path){
    NSString* s=[NSString stringWithContentsOfFile:path encoding:NSUTF8StringEncoding error:nil];
    require(s!=nil,"Run node pack.mjs before the renderer test");
    return s;
  };
  auto json=file(@"game.generated.json");
  NSDictionary* index=[NSJSONSerialization JSONObjectWithData:[json dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil];
  auto data=[NSData dataWithContentsOfFile:@"game.generated.bin" options:NSDataReadingMappedIfSafe error:nil];
  const size_t start=[index[@"source"][0] unsignedIntegerValue],length=[index[@"source"][1] unsignedIntegerValue];
  uLongf size=[index[@"sourceBytes"] unsignedIntegerValue];
  NSMutableData* code=[NSMutableData dataWithLength:size];
  require(start<=data.length&&length==data.length-start&&size>0&&
          uncompress((Bytef*)code.mutableBytes,&size,(const Bytef*)data.bytes+start,length)==Z_OK&&size==code.length,
          "Invalid packed game source");
  NSString* release=[[NSString alloc] initWithData:code encoding:NSUTF8StringEncoding];
  NSDictionary* cache=[NSJSONSerialization JSONObjectWithData:[file(@".expo/cache.json") dataUsingEncoding:NSUTF8StringEncoding]
                                                       options:0 error:nil];
  checkStreams(cache[@"checks"],data);
  checkWardrobe(file(@".expo/reference.js"),release,data,index[@"catalog"]);
  @autoreleasepool {
    auto ctx=context(release,data,@"female",@"pamplona-2025");
    tick(ctx,0,nullptr,0);
    require([ctx[@"arenaPad"][3] toBool]&&[ctx[@"roomCount"] toInt32]>5,"Saved venue was lost at launch");
    require(![[ctx[@"selectArena"] callWithArguments:@[@"pamplona-2025"]] toBool],"Rebuilt the initial venue");
    require([[ctx[@"selectArena"] callWithArguments:@[@"gym"]] toBool],"Could not return to training");
    tick(ctx,0,nullptr,0);
    require([ctx[@"roomCount"] toInt32]==3,"Training gym did not load on demand");
  }
  for(NSString* id in @[@"male",@"female"])@autoreleasepool{
    printf("%s gymnast: ",id.UTF8String);
    checkMotion(context(file(@".expo/reference.js"),data,id),context(release,data,id));
  }
  checkAthletes(context(release,data));
  checkRooms(context(release,data),[cache[@"rooms"] allKeys]);
  checkLanding(context(release,data));
  for(NSString* id in @[@"male",@"female"])@autoreleasepool{
    checkSeatReturn(context(release,data,id),1312,context(file(@".expo/reference.js"),data,id));
  }
  for(int keyup:{1280,1295})@autoreleasepool{
    checkSeatReturn(context(release,data),keyup);
  }
  return 0;
}}
