import ExpoModulesCore
import MetalKit
import JavaScriptCore

@_silgen_name("arenaStep")
private func stepBed(_ data: UnsafeMutableRawPointer,_ count: Int32)

@_silgen_name("arenaSupport")
private func support(_ p:UnsafeMutableRawPointer,_ n:Int32)
@_silgen_name("arenaSkin")
private func skin(_ p:UnsafeMutableRawPointer,_ n:Int32)
@_silgen_name("arenaNormals")
private func normals(_ p:UnsafeMutableRawPointer,_ n:UnsafeMutableRawPointer,_ indices:UnsafeMutableRawPointer,_ count:Int32,_ size:Int32)

private let shader = """
#include <metal_stdlib>
using namespace metal;
struct Out { float4 p [[position]]; float3 n; float3 rgb; float2 uv; float3 local; };
vertex Out project(uint i [[vertex_id]],uint j [[instance_id]],
 device const packed_float3* xyz [[buffer(0)]],device const packed_float3* normals [[buffer(1)]],
 device const packed_float3* colors [[buffer(2)]],device const float2* uvs [[buffer(3)]],
 device const float4x4* instances [[buffer(4)]],constant float4x4& model [[buffer(5)]],
 constant float4x4& vp [[buffer(6)]]){
 float4x4 m=model*instances[j];
 float4 p=vp*m*float4(float3(xyz[i]),1);
 p.z=(p.w+p.z)*.5;
 return {p,normalize((m*float4(float3(normals[i]),0)).xyz),colors[i],uvs[i],xyz[i]};
}
fragment float4 shade(Out in [[stage_in]],texture2d<float> tex [[texture(0)]],constant int& mode [[buffer(0)]]){
 constexpr sampler s(address::repeat,filter::linear,mip_filter::linear);
 float3 c=in.rgb*tex.sample(s,in.uv*(mode==2?float2(52,26):float2(1))).rgb;
 if(mode==2){
    float2 a=abs(in.local.xz), d=a-float2(1.49,.741);
    float e=min(abs(max(d.x,d.y))-.014,max(min(a.x,a.y)-.016,max(a.x,a.y)-.142));
    float w=max(.0005f,.6f*fwidth(e));
    c=mix(float3(.024,.05,.17),mix(c,float3(.92,.89,.85),.48),smoothstep(-w,w,e));
 }
 if(mode!=1){
   float3 n=normalize(in.n);
   float k=max(0.f,dot(n,normalize(float3(3.5,8,2.4))));
   float r=max(0.f,dot(n,normalize(float3(-3,4,-3))));
   c*=float3(.67,.61,.56)+.08*n.y+float3(.52,.49,.45)*k+.28*r;
 }
 return float4(c,1);
}
"""

// Copy JavaScriptCore typed arrays before making another VM call.
private func bytes(_ v: JSValue, _ f: (UnsafeMutableRawPointer,Int)->Void) {
    let ctx=v.context.jsGlobalContextRef
    let obj=JSValueToObject(ctx,v.jsValueRef,nil)
    let count=JSObjectGetTypedArrayByteLength(ctx,obj,nil)
    if count>0, let p=JSObjectGetTypedArrayBytesPtr(ctx,obj,nil){f(p,count)}
}
private final class Mesh {
    let item:JSValue
    let dynamic:Bool
    var streams=[JSValue]()
    var buffers=[MTLBuffer]()
    var texture:MTLTexture!
    var mode:Int32
    let count:Int
    let instances:Int
    init(_ o:JSValue,_ device:MTLDevice,_ blit:MTLBlitCommandEncoder) {
        item=o
        dynamic=o.forProperty("dynamic").toBool()
        mode=o.forProperty("mode").toInt32()
        count=Int(o.forProperty("index").forProperty("length").toInt32())
        instances=Int(o.forProperty("instances").forProperty("length").toInt32())/16
        for k in ["pos","norm","rgb","uv","instances","world","index"] {
            streams.append(o.forProperty(k))
            bytes(o.forProperty(k)){p,n in self.buffers.append(device.makeBuffer(bytes:p,length:n,options:.storageModeShared)!)}
        }
        let w=Int(o.forProperty("width").toInt32()), h=Int(o.forProperty("height").toInt32())
        let desc=MTLTextureDescriptor.texture2DDescriptor(pixelFormat:.rgba8Unorm_srgb,width:w,height:h,mipmapped:w>1)
        desc.storageMode = .shared
        texture=device.makeTexture(descriptor:desc)
        bytes(o.forProperty("texture")){p,n in
            if n>=w*h*4 {self.texture.replace(region:MTLRegionMake2D(0,0,w,h),mipmapLevel:0,withBytes:p,bytesPerRow:w*4)}
        }
        if w>1 {blit.generateMipmaps(for:texture)}
    }
    func update(_ k:String,_ index:Int){
        bytes(streams[index]){p,n in memcpy(self.buffers[index].contents(),p,min(n,self.buffers[index].length))}
    }
    func draw(_ encoder:MTLRenderCommandEncoder){
        if dynamic{
            update("pos",0)
            normals(buffers[0].contents(),buffers[1].contents(),buffers[6].contents(),Int32(buffers[0].length/12),Int32(count))
        }
        if instances>1 {update("instances",4)}
        update("world",5)
        for i in 0...5 {encoder.setVertexBuffer(buffers[i],offset:0,index:i)}
        encoder.setFragmentTexture(texture,index:0)
        encoder.setFragmentBytes(&mode,length:4,index:0)
        encoder.drawIndexedPrimitives(type:.triangle,indexCount:count,indexType:.uint32,indexBuffer:buffers[6],indexBufferOffset:0,instanceCount:instances)
    }
}

// One writer (touches), one reader (game thread). Messages are signed button
// indices and timestamps, copied directly into preallocated JS memory.
private final class Inputs {
    private let lock=NSLock()
    private var buffer=[Double](repeating:0,count:257)
    private var count=0
    func put(_ code:Int,_ time:Double){
        lock.lock()
        if count==128 { count=2;buffer[1]=9;buffer[2]=time;buffer[3]=10;buffer[4]=time }
        buffer[count*2+1]=Double(code)
        buffer[count*2+2]=time
        count+=1
        lock.unlock()
    }
    func drain(_ dest:JSValue){
        bytes(dest){ p,n in
            guard n==257*8 else{return}
            lock.lock()
            buffer[0]=Double(count)
            buffer.withUnsafeBytes{ raw in _=memcpy(p,raw.baseAddress!,8*(1+count*2)) }
            count=0
            lock.unlock()
        }
    }
}

private struct Reading {
    var charge=0.0, missed=false
}
private let navy=UIColor(red:0.07,green:0.14,blue:0.23,alpha:0.95)
private let orange=UIColor(red:1,green:0.61,blue:0.24,alpha:1)
private let names=["ArrowLeft","ArrowRight","ArrowUp","KeyD","KeyS","KeyF"]
private func label(_ parent:UIView,_ frame:CGRect,_ text:String,_ size:CGFloat)->UILabel{
    let l=UILabel(frame:frame)
    l.text=text
    l.textColor = .white
    l.textAlignment = .center
    l.font = .monospacedDigitSystemFont(ofSize:size,weight:.bold)
    parent.addSubview(l)
    return l
}
private let muted=UIColor(red:0.66,green:0.74,blue:0.83,alpha:1)
private let panel=UIColor(red:0.047,green:0.079,blue:0.128,alpha:1)

private func poseSymbol(_ key:Int)->UIImage {
    let format=UIGraphicsImageRendererFormat()
    return UIGraphicsImageRenderer(size:CGSize(width:28,height:28),format:format).image{ctx in
        let g=ctx.cgContext
        g.setStrokeColor(UIColor.white.cgColor)
        g.setFillColor(UIColor.white.cgColor)
        g.setLineCap(.round); g.setLineJoin(.round); g.setLineWidth(2.3)
        func head(_ x:CGFloat,_ y:CGFloat){g.fillEllipse(in:CGRect(x:x-2.7,y:y-2.7,width:5.4,height:5.4))}
        func line(_ points:[CGPoint]){
            g.beginPath();g.addLines(between:points);g.strokePath()
        }
        switch key {
        case 3:
            head(17,6)
            line([CGPoint(x:13,y:9),CGPoint(x:5,y:20),CGPoint(x:23,y:20),CGPoint(x:26,y:19)])
            line([CGPoint(x:13,y:10),CGPoint(x:21,y:17)])
        case 4:
            head(15,5)
            g.move(to:CGPoint(x:11,y:9))
            g.addQuadCurve(to:CGPoint(x:9,y:22),control:CGPoint(x:2,y:17))
            g.addLine(to:CGPoint(x:19,y:12));g.addLine(to:CGPoint(x:19,y:22))
            g.addLine(to:CGPoint(x:23,y:24));g.strokePath()
            line([CGPoint(x:11,y:9),CGPoint(x:14,y:12),CGPoint(x:21,y:15)])
        default:
            head(14,4)
            line([CGPoint(x:14,y:9),CGPoint(x:14,y:25)])
            line([CGPoint(x:10,y:17),CGPoint(x:10,y:9),CGPoint(x:18,y:9),CGPoint(x:18,y:17)])
        }
    }.withRenderingMode(.alwaysTemplate)
}

private final class Pad:UIView {
    private let title=UILabel()
    private let icon=UIImageView()
    private let key:Int
    private let idle=UIColor(red:0.122,green:0.18,blue:0.258,alpha:0.98)
    private let rim=UIColor.white.withAlphaComponent(0.14).cgColor
    private var lit=false
    init(_ index:Int){
        key=index
        super.init(frame:.zero)
        isUserInteractionEnabled=false
        layer.cornerCurve = .continuous
        layer.cornerRadius=15
        layer.borderWidth=0.8
        layer.borderColor=rim
        backgroundColor=idle
        title.textAlignment = .center
        title.textColor = .white
        title.font = .systemFont(ofSize:index==2 || index==5 ? 16:14,weight:.semibold)
        title.adjustsFontSizeToFitWidth=true
        title.minimumScaleFactor=0.7
        addSubview(title)
        let cfg=UIImage.SymbolConfiguration(pointSize:20,weight:.semibold)
        icon.image=index>=3 ? poseSymbol(index):
            UIImage(systemName:["arrow.counterclockwise","arrow.clockwise","arrow.triangle.2.circlepath"][index],withConfiguration:cfg)
        icon.contentMode = .scaleAspectFit
        icon.tintColor = .white
        addSubview(icon)
    }
    required init?(coder:NSCoder){fatalError()}
    func configure(_ text:String){
        title.text=text
        setNeedsLayout()
    }
    func press(_ down:Bool){
        guard lit != down else{return}
        lit=down
        backgroundColor=down ? orange:idle
        title.textColor=down ? panel:.white
        icon.tintColor=title.textColor
        layer.borderColor=down ? orange.cgColor:rim
    }
    override func layoutSubviews(){
        super.layoutSubviews()
        let w=bounds.width,h=bounds.height
        if key==2 || key==5 {
            let tw=min(w-40,ceil(title.intrinsicContentSize.width)+2)
            icon.frame=CGRect(x:(w-tw-32)/2,y:h/2-12,width:24,height:24)
            title.frame=CGRect(x:(w-tw-32)/2+32,y:0,width:tw,height:h)
        }else{
            let size=min(h-24,key<2 ? 21:26)
            icon.frame=CGRect(x:(w-size)/2,y:(h-20-size)/2,width:size,height:size)
            title.frame=CGRect(x:2,y:(h+size-19)/2,width:w-4,height:19)
        }
    }
}

private final class Meter:UIView {
    private var tracks=[UIView](),fills=[UIView](),ends=[UILabel]()
    private var power:UILabel!
    private let percentages=(0...100).map{"\($0)%"}
    private var last=0
    init(){
        super.init(frame:.zero)
        isUserInteractionEnabled=false
        layer.cornerRadius=11
        power=label(self,.zero,"0%",13)
        for name in ["L","R"]{
            let end=label(self,.zero,name,12)
            ends.append(end)
            let track=UIView(),fill=UIView()
            track.backgroundColor=UIColor.white.withAlphaComponent(0.18)
            track.layer.cornerRadius=3
            track.clipsToBounds=true
            fill.backgroundColor=orange
            addSubview(track);track.addSubview(fill)
            tracks.append(track);fills.append(fill)
        }
    }
    required init?(coder:NSCoder){fatalError()}
    override func layoutSubviews(){
        super.layoutSubviews()
        let w=bounds.width,mid=bounds.midY
        backgroundColor=w<260 ? navy:.clear
        power.frame=CGRect(x:w/2-25,y:mid-10,width:50,height:20)
        for i in 0...1 {
            ends[i].frame=CGRect(x:i==0 ? 4:w-20,y:mid-10,width:16,height:20)
            tracks[i].frame=CGRect(x:i==0 ? 23:w/2+24,y:mid-3,width:max(0,w/2-47),height:6)
        }
        gauge(last)
    }
    private func gauge(_ c:Int){
        power.text=percentages[abs(c)]
        power.textColor=c==0 ? muted:orange
        for i in 0...1 {
            let side=i==0 ? c : -c
            let w=tracks[i].bounds.width
            let length=w*CGFloat(max(0,side))/100
            fills[i].frame=CGRect(x:i==0 ? w-length:0,y:0,width:length,height:6)
            ends[i].textColor=side>0 ? orange:muted
        }
    }
    func show(_ r:Reading){
        guard r.charge.isFinite else{return}
        let c=Int(min(100,max(-100,(r.charge*100).rounded())))
        if c != last {gauge(c);last=c}
    }
}
private final class Simulation {
    let inputs=Inputs()
    var events:JSValue!
    var tick:JSValue!
    var vp:JSValue!
    let gpu:MTLDevice
    let queue:MTLCommandQueue
    var pipeline:MTLRenderPipelineState!
    let depth:MTLDepthStencilState
    var context:JSContext!
    var meshes=[Mesh]()
    var previous:MTLCommandBuffer?
    var error=""
    var stats=[Double](repeating:0,count:5)
    var lastHUD=0.0
    var frames=0
    let verify=ProcessInfo.processInfo.arguments.contains("--verify-game")
    init(_ device:MTLDevice) {
        gpu=device
        queue=device.makeCommandQueue()!
        let z=MTLDepthStencilDescriptor()
        z.depthCompareFunction = .lessEqual
        z.isDepthWriteEnabled=true
        depth=device.makeDepthStencilState(descriptor:z)!
    }
    func load(_ source:String){
        context=JSContext()
        error=""
        meshes.removeAll()
        context.exceptionHandler={ [weak self] _, ex in self?.error=ex?.toString() ?? "Game error" }
        context.evaluateScript("globalThis.console={warn(){},log(){},error(){}};globalThis.performance={now:()=>Date.now()};")
        let solve: @convention(block) (JSValue) -> Void = { v in
            bytes(v){ p,n in stepBed(p,Int32(n/8)) }
        }
        context.setObject(solve,forKeyedSubscript:"arenaStep" as NSString)
        let deform: @convention(block) (JSValue) -> Void = { v in bytes(v){ p,n in skin(p,Int32(n/8)) } }
        let feet: @convention(block) (JSValue) -> Void = { v in bytes(v){ p,n in support(p,Int32(n/8)) } }
        context.setObject(deform,forKeyedSubscript:"arenaSkin" as NSString)
        context.setObject(feet,forKeyedSubscript:"arenaSupport" as NSString)
        context.evaluateScript(source)
        events=context.objectForKeyedSubscript("inputs")
        tick=context.objectForKeyedSubscript("tick")
        vp=context.objectForKeyedSubscript("viewProjection")
        do {
            let lib=try gpu.makeLibrary(source:shader,options:nil)
            let spec=MTLRenderPipelineDescriptor()
            spec.vertexFunction=lib.makeFunction(name:"project")
            spec.fragmentFunction=lib.makeFunction(name:"shade")
            spec.colorAttachments[0].pixelFormat = .bgra8Unorm_srgb
            spec.depthAttachmentPixelFormat = .depth32Float
            pipeline=try gpu.makeRenderPipelineState(descriptor:spec)
        }catch{self.error=error.localizedDescription}
    }
    func frame(_ time:Double,_ surface:CAMetalDrawable,_ pass:MTLRenderPassDescriptor,_ magnification:Double)->Reading? {
        if !error.isEmpty {return nil}
        guard let ctx=context, let pipeline=pipeline, let cmd=queue.makeCommandBuffer() else{return nil}
        let aspect=Double(surface.texture.width)/Double(surface.texture.height)
        inputs.drain(events)
        let info=tick.call(withArguments:[time,aspect,magnification])
        if !error.isEmpty {return nil}
        if meshes.isEmpty {
            let objects=ctx.objectForKeyedSubscript("drawList")!
            let blit=cmd.makeBlitCommandEncoder()!
            for i in 0..<Int(objects.forProperty("length").toInt32()) {
                meshes.append(Mesh(objects.atIndex(i),gpu,blit))
            }
            blit.endEncoding()
        }
        previous?.waitUntilCompleted()
        let encoder=cmd.makeRenderCommandEncoder(descriptor:pass)!
        encoder.setRenderPipelineState(pipeline)
        encoder.setDepthStencilState(depth)
        bytes(vp) {p,n in encoder.setVertexBytes(p,length:n,index:6)}
        for m in meshes {m.draw(encoder)}
        encoder.endEncoding()
        if let info=info {
            bytes(info){p,n in if n==40 {self.stats.withUnsafeMutableBytes{ dest in dest.copyMemory(from:UnsafeRawBufferPointer(start:p,count:n)) }}}
        }
        frames += 1
        if verify && frames==5 {print("Metal view",surface.texture.width,surface.texture.height)}
        if verify && (frames==1 || frames==5 || frames%60==0) {
            let message="Metal frame \(frames) at \(time), \(meshes.count) draws, \(stats)"
            cmd.addCompletedHandler { buffer in
                print(message, buffer.error?.localizedDescription ?? "OK")
                fflush(stdout)
            }
        }
        cmd.present(surface)
        cmd.commit()
        previous=cmd
        guard time-lastHUD>32 else{return nil}
        lastHUD=time
        return Reading(charge:stats[1],missed:stats[4]>0)
    }
}

public class ArenaModule: Module {
    public func definition() -> ModuleDefinition {
        Name("Arena")
        View(ArenaView.self){
            Events("onStatus")
            Prop("source"){ (view:ArenaView, source:String) in view.load(source) }
            Prop("titles"){ (view:ArenaView, titles:[String:String]) in view.titles=titles }
            Prop("zones"){ (view:ArenaView, rects:[String:[Double]]) in view.zones=rects }
        }
    }
}

final class ArenaView: ExpoView, MTKViewDelegate {
    private let onStatus=EventDispatcher()
    private let screen:MTKView
    private let engine:Simulation
    private let worker=DispatchQueue(label:"tramped.game",qos:.userInteractive)
    private var busy=false
    private var started=false
    private var fingers=[UITouch?](repeating:nil,count:10)
    private var buttons=[Int](repeating:-1,count:10)
    private var rects=[CGRect](repeating:.zero,count:6)
    private var caps=[Pad]()
    private let meter=Meter()
    private let restart=UIButton(type:.system)
    private let zoomPanel=UIView()
    private let zoomButton=UIButton(type:.system)
    private let zoomSlider=UISlider()
    private let zoomKey="camera.magnification"
    private var expanded=false
    private func setupZoom(){
        zoomPanel.backgroundColor=navy
        zoomPanel.layer.cornerRadius=22
        zoomSlider.minimumValue=1
        zoomSlider.maximumValue=2
        zoomSlider.minimumTrackTintColor=orange
        zoomSlider.maximumTrackTintColor=muted.withAlphaComponent(0.5)
        zoomSlider.accessibilityLabel="Camera zoom"
        let saved=UserDefaults.standard.float(forKey:zoomKey)
        zoomSlider.value=saved>=1 ? saved:1.2
        zoomSlider.addTarget(self,action:#selector(changeZoom),for:.valueChanged)
        zoomSlider.addTarget(self,action:#selector(saveZoom),for:[.touchUpInside,.touchUpOutside,.touchCancel])
        zoomSlider.isHidden=true
        zoomButton.setImage(UIImage(systemName:"magnifyingglass"),for:.normal)
        zoomButton.tintColor = .white
        zoomButton.titleLabel?.font = .monospacedDigitSystemFont(ofSize:14,weight:.semibold)
        zoomButton.addTarget(self,action:#selector(toggleZoom),for:.touchUpInside)
        changeZoom()
        zoomPanel.addSubview(zoomSlider)
        zoomPanel.addSubview(zoomButton)
        addSubview(zoomPanel)
    }
    @objc private func toggleZoom(){
        expanded.toggle()
        zoomSlider.isHidden = !expanded
        setNeedsLayout()
    }
    @objc private func changeZoom(){
        let value=String(format:"%.2f×",zoomSlider.value)
        zoomButton.setTitle(" "+value,for:.normal)
        zoomButton.accessibilityLabel="Camera zoom, "+value
        zoomSlider.accessibilityValue=value
        if !zoomSlider.isTracking {saveZoom()}
    }
    @objc private func saveZoom(){
        UserDefaults.standard.set(zoomSlider.value,forKey:zoomKey)
    }
    override func safeAreaInsetsDidChange(){
        super.safeAreaInsetsDidChange()
        setNeedsLayout()
    }
    private var missed=false
    private let impact=UIImpactFeedbackGenerator(style:.medium)
    private var ready=false
    var zones=[String:[Double]](){ didSet{arrange()} }
    var titles=[String:String](){ didSet{arrange()} }
    func arrange(){
        guard caps.count==6 else{return}
        for i in 0..<6 {
            let key=names[i]
            guard let r=zones[key],r.count==4 else{continue}
            rects[i]=CGRect(x:r[0],y:r[1],width:r[2],height:r[3])
            caps[i].frame=rects[i].insetBy(dx:4,dy:4)
            caps[i].configure(titles[key] ?? "")
        }
        setNeedsLayout()
    }
    required init(appContext:AppContext? = nil) {
        let gpu=MTLCreateSystemDefaultDevice()!
        screen=MTKView(frame:.zero,device:gpu)
        engine=Simulation(gpu)
        super.init(appContext:appContext)
        isMultipleTouchEnabled=true
        screen.isUserInteractionEnabled=false
        screen.colorPixelFormat = .bgra8Unorm_srgb
        screen.depthStencilPixelFormat = .depth32Float
        screen.clearColor=MTLClearColorMake(0.83,0.77,0.69,1)
        screen.preferredFramesPerSecond=60
        screen.delegate=self
        addSubview(screen)
        addSubview(meter)
        setupZoom()
        var style=UIButton.Configuration.filled()
        style.baseBackgroundColor=orange
        style.baseForegroundColor=panel
        style.image=UIImage(systemName:"arrow.clockwise",withConfiguration:UIImage.SymbolConfiguration(pointSize:20,weight:.bold))
        style.imagePadding=10
        style.attributedTitle=AttributedString("Restart",attributes:AttributeContainer([.font:UIFont.systemFont(ofSize:21,weight:.bold)]))
        style.cornerStyle = .fixed
        style.background.cornerRadius=18
        restart.configuration=style
        restart.isHidden=true
        restart.addTarget(self,action:#selector(restartRun),for:.touchUpInside)
        addSubview(restart)
        for i in 0..<6 {
            let cap=Pad(i)
            addSubview(cap)
            caps.append(cap)
        }
        impact.prepare()
        NotificationCenter.default.addObserver(self,selector:#selector(pauseGame),name:UIApplication.willResignActiveNotification,object:nil)
        NotificationCenter.default.addObserver(self,selector:#selector(resumeGame),name:UIApplication.didBecomeActiveNotification,object:nil)
    }
    override func layoutSubviews(){
        super.layoutSubviews()
        let portrait=bounds.height>bounds.width
        let width=expanded ? min(300,max(96,bounds.width-32)):96
        zoomPanel.frame=CGRect(x:bounds.width-safeAreaInsets.right-width-16,y:max(14,safeAreaInsets.top+8),width:width,height:44)
        zoomButton.frame=CGRect(x:width-96,y:0,width:96,height:44)
        zoomSlider.frame=CGRect(x:16,y:0,width:max(0,width-114),height:44)
        let row=min(70,(bounds.height*0.09).rounded())
        let panelTop=bounds.height-42-2*row-42
        backgroundColor=portrait ? panel:.clear
        screen.frame=portrait ? CGRect(x:0,y:0,width:bounds.width,height:max(1,panelTop)):bounds
        meter.frame=portrait ? CGRect(x:12,y:panelTop,width:max(1,bounds.width-24),height:42):
            CGRect(x:bounds.midX-112,y:bounds.height*0.89-36,width:224,height:36)
        restart.frame=portrait ? CGRect(x:16,y:panelTop+row-18,width:max(1,bounds.width-32),height:78):
            CGRect(x:bounds.midX-142,y:bounds.height-105,width:284,height:64)
        let size=CGSize(width:max(1,screen.bounds.width*2),height:max(1,screen.bounds.height*2))
        if screen.drawableSize != size {screen.drawableSize=size}
    }
    func load(_ source:String){
        worker.async { [engine] in engine.load(source) }
        started=true
    }
    @objc private func restartRun(){
        guard missed,restart.isEnabled else{return}
        restart.isEnabled=false
        impact.impactOccurred()
        engine.inputs.put(8,CACurrentMediaTime()*1000)
    }
    private func setMissed(_ value:Bool){
        guard missed != value else{return}
        missed=value
        clearTouches()
        for cap in caps {cap.isHidden=value}
        meter.isHidden=value
        zoomPanel.isHidden=value
        restart.isEnabled=value
        restart.isHidden = !value
    }
    private func clearTouches(){
        for i in 0..<10 {fingers[i]=nil;buttons[i] = -1}
        for cap in caps {cap.press(false)}
    }
    @objc private func pauseGame(){
        screen.isPaused=true
        clearTouches()
        engine.inputs.put(9,0)
    }
    @objc private func resumeGame(){
        engine.inputs.put(10,0)
        screen.isPaused=false
    }
    func mtkView(_ view:MTKView,drawableSizeWillChange size:CGSize){}
    func draw(in view:MTKView){
        guard started,!busy,window != nil,let pass=view.currentRenderPassDescriptor,let drawable=view.currentDrawable else{return}
        busy=true
        let time=CACurrentMediaTime()*1000
        let magnification=Double(zoomSlider.value)
        worker.async { [weak self, engine] in
            let hud=engine.frame(time,drawable,pass,magnification)
            DispatchQueue.main.async {
                self?.busy=false
                guard let self=self else{return}
                if !engine.error.isEmpty {
                    self.started=false
                    self.onStatus(["error":engine.error])
                    print(engine.error);fflush(stdout)
                } else if let hud=hud {
                    self.meter.show(hud)
                    self.setMissed(hud.missed)
                    if !self.ready {self.ready=true;self.onStatus(["ready":true])}
                }
            }
        }
    }
    private func update(_ touch:UITouch,end:Bool=false){
        guard ready,!missed else{return}
        let slot=fingers.firstIndex(where:{$0===touch}) ?? fingers.firstIndex(where:{$0==nil})
        guard let slot=slot else{return}
        let old=buttons[slot]
        if old<0 && touch.phase != .began{return}
        let p=touch.location(in:self)
        var next = -1
        if !end {
            for i in 0..<6 where rects[i].contains(p){next=i;break}
            // A few points of overlap keep a resting thumb from chattering across a seam.
            if old>=0 && rects[old].insetBy(dx:-4,dy:-4).contains(p){return}
            if next<0 || (old>=0 && (next/3 != old/3)){return}
        }
        if old==next{return}
        let t=touch.timestamp*1000
        fingers[slot]=end ? nil:touch
        buttons[slot] = -1
        if old>=0 && !buttons.contains(old){
            caps[old].press(false)
            if old<6 {engine.inputs.put(-old-1,t)}
        }
        if next>=0 {
            if !buttons.contains(next){
                caps[next].press(true)
                engine.inputs.put(next+1,t)
                impact.impactOccurred()
                impact.prepare()
            }
            buttons[slot]=next
        }
    }
    override func touchesBegan(_ touches:Set<UITouch>,with event:UIEvent?){for t in touches {update(t)}}
    override func touchesMoved(_ touches:Set<UITouch>,with event:UIEvent?){for t in touches {update(t)}}
    override func touchesEnded(_ touches:Set<UITouch>,with event:UIEvent?){for t in touches {update(t,end:true)}}
    override func touchesCancelled(_ touches:Set<UITouch>,with event:UIEvent?){touchesEnded(touches,with:event)}
}
