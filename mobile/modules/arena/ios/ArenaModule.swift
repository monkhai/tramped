#if canImport(ExpoModulesCore)
import ExpoModulesCore
#endif
import UIKit
import MetalKit
import simd
import JavaScriptCore
import SwiftUI

@_silgen_name("arenaStep")
private func stepBed(_ data: UnsafeMutableRawPointer,_ count: Int32)

@_silgen_name("arenaSupport")
private func support(_ p:UnsafeMutableRawPointer,_ n:Int32)
@_silgen_name("arenaMass")
private func massProperties(_ p:UnsafeMutableRawPointer,_ n:Int32)
@_silgen_name("arenaSkin")
private func skin(_ p:UnsafeMutableRawPointer,_ n:Int32)
@_silgen_name("arenaNormalLayout")
private func normalLayout(_ indices:UnsafeRawPointer,_ count:Int32,_ size:Int32,_ indexBytes:Int32)->Int32
@_silgen_name("arenaBoundNormals")
private func normals(_ p:UnsafeMutableRawPointer,_ n:UnsafeMutableRawPointer,_ indices:UnsafeMutableRawPointer,_ count:Int32,_ size:Int32,_ indexBytes:Int32,_ layout:Int32)

@_silgen_name("arenaMesh")
private func renderMesh(_ p:UnsafeMutableRawPointer,_ n:Int32)
@_silgen_name("arenaSmooth")
private func smoothShoulders(_ p:UnsafeMutableRawPointer,_ n:Int32)
@_silgen_name("arenaDecode")
private func decodeStream(_ p:UnsafeMutableRawPointer,_ n:Int,_ source:UnsafeRawPointer,_ length:Int)->Int32

// Decode the selected gymnast in parallel with JSCore initialization.
// Immutable attributes are already in their final shared Metal allocation.
// Pose packets are copied into their contiguous work area and then released.
// No JavaScriptCore values escape the simulation queue.
private final class PreparedStream: NSObject {
    private let done = DispatchGroup()
    private var buffer: MTLBuffer?
    private let offset: Int, length: Int, size: Int

    private init?(_ row: [Int], fileSize: Int, budget: Int) {
        guard row.count == 3, row[0] >= 32, row[0] < fileSize,
              row[1] > 0, row[1] <= fileSize-row[0],
              row[2] > 0, row[2] <= budget else { return nil }
        offset = row[0]
        length = row[1]
        size = row[2]
        super.init()
        done.enter()
    }

    private func decode(_ gpu: MTLDevice, _ data: Data) {
        defer { done.leave() }
        guard let target = gpu.makeBuffer(length:size, options:.storageModeShared) else { return }
        let ok = data.withUnsafeBytes { src in
            decodeStream(target.contents(), size, src.baseAddress!.advanced(by:offset), length)
        }
        if ok == 1 { buffer = target }
    }

    func matches(_ packed: Int, _ count: Int) -> Bool {
        length == packed && size == count
    }

    func take() -> MTLBuffer? {
        done.wait()
        defer { buffer = nil }
        return buffer
    }

    static func start(_ gpu: MTLDevice, _ game: GameArchive, _ athlete: Gymnast) -> [Int:PreparedStream] {
        guard let rows = game.index.warm?[athlete.rawValue] else { return [:] }
        let data = game.bytes
        var budget = 20 * 1024 * 1024
        var result = [Int:PreparedStream]()
        var streams = [PreparedStream]()
        for row in rows {
            guard let offset = row.first, result[offset] == nil,
                  let stream = PreparedStream(row, fileSize:data.count, budget:budget) else { continue }
            budget -= stream.size
            result[offset] = stream
            streams.append(stream)
        }
        // Give each queue a mix of large and small streams. The room,
        // textures and material compiler already have their own jobs.
        let tasks = streams.sorted { $0.length > $1.length }
        let workers = min(2, tasks.count)
        for i in 0..<workers {
            DispatchQueue.global(qos:.userInitiated).async {
                for j in stride(from:i, to:tasks.count, by:workers) { tasks[j].decode(gpu,data) }
            }
        }
        return result
    }
}

// Room images are never sampled on the CPU. Start them as soon as the scene
// requests a surface, and wait only when encoding its first mipmap. The job
// owns the file mapping and returns an opaque handle to JavaScriptCore. No
// JSValue or context is accessed on the decoding queue.
private final class RoomTexture: NSObject {
    private let complete=DispatchGroup()
    private var texture:MTLTexture?
    init?(_ device:MTLDevice,_ data:Data,_ offset:Int,_ length:Int,_ width:Int,_ height:Int){
        guard offset>=0,offset<=data.count,length>0,length<=data.count-offset,
              (1...4096).contains(width),(1...4096).contains(height) else{return nil}
        super.init()
        DispatchQueue.global(qos:.userInitiated).async(group:complete){ [self] in
            let count=width*height*4
            let pixels=UnsafeMutableRawPointer.allocate(byteCount:count,alignment:64)
            defer { pixels.deallocate() }
            guard data.withUnsafeBytes({ raw in
                decodeStream(pixels,count,raw.baseAddress!.advanced(by:offset),length)
            })==1 else{return}
            let desc=MTLTextureDescriptor.texture2DDescriptor(pixelFormat:.rgba8Unorm_srgb,
                width:width,height:height,mipmapped:true)
            desc.storageMode = .shared
            texture=device.makeTexture(descriptor:desc)
            texture?.replace(region:MTLRegionMake2D(0,0,width,height),mipmapLevel:0,
                             withBytes:pixels,bytesPerRow:width*4)
        }
    }
    func get() throws -> MTLTexture {
        complete.wait()
        guard let texture else{throw CocoaError(.fileReadCorruptFile)}
        return texture
    }
}

// Copy JavaScriptCore typed arrays before making another VM call.
private func bytes(_ v: JSValue, _ f: (UnsafeMutableRawPointer,Int)->Void) {
    let ctx=v.context.jsGlobalContextRef
    let obj=JSValueToObject(ctx,v.jsValueRef,nil)
    let count=JSObjectGetTypedArrayByteLength(ctx,obj,nil)
    // A bind packet can be a view partway through a shared pose buffer.
    let offset=JSObjectGetTypedArrayByteOffset(ctx,obj,nil)
    if count>0,let p=JSObjectGetTypedArrayBytesPtr(ctx,obj,nil){f(p.advanced(by:offset),count)}
}
// A page can still be referenced by any outstanding submission. Use
// the same capacity for the resource rings and the command queue fence.
private let frameDepth=3
private let allMaterials=0x3ff
private final class Mesh {
    let dynamic:Bool
    private var streams=[JSValue?]()
    var buffers=[MTLBuffer]()
    var texture:MTLTexture!
    let mode:Int32
    private var boundsCenter=SIMD4<Float>(repeating:0)
    private var boundsExtent=SIMD4<Float>(repeating:0)
    private(set) var clipped=false
    private var indexed=true
    private var indexType:MTLIndexType = .uint32
    private var layout:Int32=0
    // Immutable geometry is shared. Reuse a dynamic page only after all the
    // commands which could read it have retired from the three-frame queue.
    private var pages=[[MTLBuffer]]()
    private var page=0
    var revision:Float = -1
    let count:Int
    let instances:Int
    init(_ o:JSValue,_ device:MTLDevice,_ blit:MTLBlitCommandEncoder) throws {
        dynamic=o.forProperty("dynamic").toBool()
        mode=o.forProperty("mode").toInt32()
        count=Int(o.forProperty("index").forProperty("length").toInt32())
        instances=Int(o.forProperty("instances").forProperty("length").toInt32())/16
        // Match hasNormal and hasUV in athlete.metal. The pipeline removes
        // these reads entirely, so reuse a valid binding for unused slots.
        let hasNormal = mode == 0 || (2...6).contains(mode)
        let hasUV = mode == 1 || mode == 2 || (4...7).contains(mode) || mode == 9
        let prepared = o.hasProperty("prepared") ? o.forProperty("prepared") : nil
        for k in ["pos","norm","rgb","uv","instances","world","index","extra"] {
            if (k=="norm" && !hasNormal) || (k=="uv" && !hasUV) {
                streams.append(nil)
                buffers.append(buffers[0])
                o.setValue(NSNull(),forProperty:k)
                continue
            }
            if k=="norm" && dynamic {
                // The first upload computes normals from the actual pose.
                streams.append(nil)
                buffers.append(device.makeBuffer(length:buffers[0].length,options:.storageModeShared)!)
                continue
            }
            if let prepared, prepared.hasProperty(k) {
                guard let job = prepared.forProperty(k).toObject() as? PreparedStream,
                      let buffer = job.take() else { throw CocoaError(.fileReadCorruptFile) }
                streams.append(nil)
                buffers.append(buffer)
                continue
            }
            let value=o.forProperty(k)!
            let active=k=="world" || (k=="pos" && dynamic) || (k=="uv" && mode==4) || (k=="instances" && instances>1)
            streams.append(active ? value:nil)
            bytes(value){p,n in
                if k=="index" {
                    if dynamic {layout=normalLayout(p,Int32(buffers[0].length/12),Int32(count),4)}
                    let input=UnsafeBufferPointer(start:p.assumingMemoryBound(to:UInt32.self),count:n/4)
                    // The large room batch is already in triangle order.
                    if !dynamic && input.count==buffers[0].length/12 && input.indices.allSatisfy({ input[$0]==UInt32($0) }) {
                        indexed=false
                        buffers.append(buffers[0])
                        return
                    }
                    if buffers[0].length/12<=65536 && input.allSatisfy({$0<=UInt16.max}) {
                        indexType = .uint16
                        let compact=device.makeBuffer(length:n/2,options:.storageModeShared)!
                        let dest=compact.contents().assumingMemoryBound(to:UInt16.self)
                        for i in input.indices {dest[i]=UInt16(input[i])}
                        buffers.append(compact)
                        return
                    }
                }
                buffers.append(device.makeBuffer(bytes:p,length:n,options:.storageModeShared)!)
            }
            // Release CPU copies of immutable scene attributes after upload.
            if !active {o.setValue(NSNull(),forProperty:k)}
        }
        if prepared != nil { o.deleteProperty("prepared") }
        // Fixed frames and pads use world bounds. Keep one local box for
        // the wound wire so each moving spring can use its own transform.
        if (mode==0 || mode==5) && !dynamic {
            let model=instances>1 ? matrix_identity_float4x4 : buffers[5].contents().load(as:simd_float4x4.self)
            let p=buffers[0].contents().assumingMemoryBound(to:Float.self)
            var low=SIMD4<Float>(repeating:.infinity),high = -low
            for i in stride(from:0,to:buffers[0].length/4,by:3) {
                let v=model*SIMD4<Float>(p[i],p[i+1],p[i+2],1)
                low=simd_min(low,v)
                high=simd_max(high,v)
            }
            boundsCenter=(low+high)*0.5
            boundsExtent=(high-low)*0.5
        }
        if dynamic || instances>1 {
            pages.append(buffers)
            for _ in 1..<frameDepth {
                var next=buffers
                for i in 0...4 where (dynamic && (i==0 || i==1 || (i==3 && mode==4))) || (i==4 && instances>1) {
                    next[i]=device.makeBuffer(length:buffers[i].length,options:.storageModeShared)!
                }
                pages.append(next)
            }
        }
        if o.hasProperty("upload") {
            guard let job=o.forProperty("upload").toObject() as? RoomTexture else{throw CocoaError(.fileReadCorruptFile)}
            texture=try job.get()
            o.setValue(NSNull(),forProperty:"upload")
            blit.generateMipmaps(for:texture)
            return
        }
        let w=Int(o.forProperty("width").toInt32()), h=Int(o.forProperty("height").toInt32())
        let desc=MTLTextureDescriptor.texture2DDescriptor(pixelFormat:mode==6 ? .rgba8Unorm : .rgba8Unorm_srgb,width:w,height:h,mipmapped:w>1)
        desc.storageMode = .shared
        texture=device.makeTexture(descriptor:desc)
        bytes(o.forProperty("texture")){p,n in
            if n>=w*h*4 {self.texture.replace(region:MTLRegionMake2D(0,0,w,h),mipmapLevel:0,withBytes:p,bytesPerRow:w*4)}
        }
        o.setValue(NSNull(),forProperty:"texture")
        if w>1 {blit.generateMipmaps(for:texture)}
    }
    // Bottom clipping plane, clip.y + clip.w, with a rounding margin.
    // Test live vertices and instances before copying or rebuilding normals.
    private func belowScreen(_ bottom:SIMD4<Float>)->Bool{
        if mode==2, let positions=streams[0] {
            let plane=buffers[5].contents().load(as:simd_float4x4.self).transpose * bottom
            var outside=false
            bytes(positions){p,n in
                let v=p.assumingMemoryBound(to:Float.self)
                for i in stride(from:0,to:n/4,by:3) {
                    if simd_dot(plane,SIMD4(v[i],v[i+1],v[i+2],1)) >= -0.001 {return}
                }
                outside=true
            }
            return outside
        }
        guard boundsCenter.w != 0 else{return false}
        func below(_ plane:SIMD4<Float>)->Bool{
            simd_dot(plane,boundsCenter)+simd_dot(simd_abs(plane),boundsExtent) < -0.001
        }
        guard instances>1,let transforms=streams[4] else{return below(bottom)}
        let plane=buffers[5].contents().load(as:simd_float4x4.self).transpose * bottom
        var outside=false
        bytes(transforms){p,n in
            for offset in stride(from:0,to:n,by:64) {
                let instance=p.loadUnaligned(fromByteOffset:offset,as:simd_float4x4.self)
                if !below(instance.transpose * plane){return}
            }
            outside=true
        }
        return outside
    }
    private func update(_ index:Int){
        guard let stream=streams[index] else{return}
        bytes(stream){p,n in memcpy(self.buffers[index].contents(),p,min(n,self.buffers[index].length))}
    }
    func upload(_ bottom:SIMD4<Float>)->Bool {
        // The room and frame have fixed transforms. All nine athlete parts
        // move, including the rigid parts which need no fresh vertex data.
        if dynamic || mode==6 {update(5)}
        clipped=belowScreen(bottom)
        // Leave the old revision untouched. The first visible frame must
        // upload every change made while this mesh was offscreen.
        if clipped {return false}
        let version=buffers[5].contents().assumingMemoryBound(to:Float.self)[16]
        guard (dynamic && version != revision) || instances>1 else{return false}
        page=(page+1)%pages.count
        buffers=pages[page]
        if instances>1 {update(4)}
        guard dynamic else{return false}
        revision=version
        update(0)
        if mode == 4 {update(3)}
        return true
    }
    // Called only after every JSCore stream has been copied on its owning
    // thread. Each job accesses independent Metal buffers with no JS calls.
    func updateNormals(){
        normals(buffers[0].contents(),buffers[1].contents(),buffers[6].contents(),
                Int32(buffers[0].length/12),Int32(count),indexType == .uint16 ? 2:4,layout)
    }
    func draw(_ encoder:MTLRenderCommandEncoder, leotard:MTLTexture? = nil){
        encoder.setVertexBuffer(buffers[7],offset:0,index:7)
        for i in 0...4 {encoder.setVertexBuffer(buffers[i],offset:0,index:i)}
        // Copy the transform into the command so the next tick can edit it.
        encoder.setVertexBytes(buffers[5].contents(),length:64,index:5)
        let suit = mode == 3 || mode == 4
        encoder.setFragmentTexture(suit ? (leotard ?? texture) : texture,index:0)
        if indexed {
            encoder.drawIndexedPrimitives(type:.triangle,indexCount:count,indexType:indexType,indexBuffer:buffers[6],indexBufferOffset:0,instanceCount:instances)
        }else{
            encoder.drawPrimitives(type:.triangle,vertexStart:0,vertexCount:count,instanceCount:instances)
        }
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
    var charge=0.0, missed=false, resting=false
}
private let navy=UIColor(red:0.07,green:0.14,blue:0.23,alpha:0.95)
private let orange=UIColor(red:1,green:0.61,blue:0.24,alpha:1)
private let titles=["Left","Right","½ Twist","Pike","Tuck","Straight"]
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
        title.text=titles[index]
        addSubview(title)
        let cfg=UIImage.SymbolConfiguration(pointSize:20,weight:.semibold)
        icon.image=index>=3 ? poseSymbol(index):
            UIImage(systemName:["arrow.counterclockwise","arrow.clockwise","arrow.triangle.2.circlepath"][index],withConfiguration:cfg)
        icon.contentMode = .scaleAspectFit
        icon.tintColor = .white
        addSubview(icon)
    }
    required init?(coder:NSCoder){fatalError()}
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

// The preview pack enables the same readout in both the standalone and Expo
// apps. Only submitted frames count. Never run a display link for the panel.
private final class FrameReadout: UIView {
    private var start=0.0,last=0.0,frames=0,samples=0,cpu=0.0,gpu=0.0
    private var values=[UILabel]()

    init(){
        super.init(frame:CGRect(x:0,y:0,width:102,height:72))
        isUserInteractionEnabled=false
        accessibilityElementsHidden=true
        backgroundColor=navy
        layer.cornerRadius=12
        layer.borderColor=UIColor.white.withAlphaComponent(0.2).cgColor
        layer.borderWidth=0.75
        for (i,title) in ["FPS","CPU","GPU"].enumerated(){
            let y=CGFloat(8+i*19)
            let key=label(self,CGRect(x:10,y:y,width:28,height:19),title,10)
            key.textAlignment = .left
            key.textColor=muted
            let value=label(self,CGRect(x:38,y:y,width:54,height:19),"",i==0 ? 16:12)
            value.textAlignment = .right
            value.adjustsFontSizeToFitWidth=true
            if i==0 {value.textColor=UIColor(red:0.51,green:0.95,blue:0.83,alpha:1)}
            values.append(value)
        }
        idle()
    }
    required init?(coder:NSCoder){fatalError("Use init()")}
    func idle(){
        start=0
        values[0].text="0"
        values[1].text="—"
        values[2].text="—"
    }
    func record(_ time:Double,_ work:Double,_ graphics:Double){
        defer {last=time}
        if start==0 || time-last>750 {
            start=time;frames=0;samples=0;cpu=0;gpu=0
            return
        }
        frames+=1
        cpu+=work
        if graphics>0 {gpu+=graphics;samples+=1}
        let elapsed=time-start
        guard elapsed>=500 else{return}
        let count=Double(frames)
        func ms(_ value:Double)->String {value<0.1 ? "<0.1 ms":String(format:"%.1f ms",value)}
        values[0].text=String(Int((count*1000/elapsed).rounded()))
        values[1].text=ms(cpu/count)
        values[2].text=samples>0 ? ms(gpu/Double(samples)):"—"
        start=time;frames=0;samples=0;cpu=0;gpu=0
    }
}

// Detailed logging is enabled only when launched with --verify-game.
// GPU time is the retired command buffer’s latency. Queued commands
// can overlap, so measure throughput from elapsed wall time separately.
private struct Measurement {
    var rate:GameFrameRate = .standard
    var last=0.0,start=0.0,steps=0,late=0
    var cpu=0.0,wait=0.0,encode=0.0,gpu=0.0,peak=0.0
    var gaps=[Double](repeating:0,count:120)
    mutating func add(_ t:Double,_ js:Double,_ blocked:Double,_ encoding:Double,_ graphics:Double){
        if start==0 {start=t;last=t;return}
        let dt=t-last
        last=t
        gaps[steps]=dt
        steps+=1
        if dt>rate.lateInterval {late+=1}
        cpu+=js;wait+=blocked;encode+=encoding;gpu+=graphics
        peak=max(peak,js+blocked+encoding)
        if steps==gaps.count {
            let n=Double(steps)
            gaps.sort()
            print(String(format:"Perf %.2f fps | p95 %.2f ms | long %d/120 | tick %.2f wait %.2f encode %.2f GPU %.2f peakCPU %.2f",
                         n*1000/(t-start),gaps[113],late,cpu/n,wait/n,encode/n,gpu/n,peak))
            fflush(stdout)
            steps=0;late=0;start=t;cpu=0;wait=0;encode=0;gpu=0;peak=0
        }
    }
}

// Simulator drawables have no presentation callbacks or timestamps.
// Only count frames actually presented on a physical screen.
#if !targetEnvironment(simulator)
private final class Presentations: @unchecked Sendable {
    private let rate:GameFrameRate
    init(_ rate:GameFrameRate){ self.rate=rate }
    private let lock=NSLock()
    private var previous=0.0,first=0.0,frames=0,late=0,drops=0,maximum=0.0
    func record(_ drawable: MTLDrawable){
        lock.lock()
        defer {lock.unlock()}
        let t=drawable.presentedTime
        if t==0 {drops+=1;return}
        if previous==0 {first=t;previous=t;return}
        let delta=(t-previous)*1000
        if delta>rate.lateInterval {late+=1}
        maximum=max(maximum,delta)
        previous=t
        frames+=1
        if frames==300{
            print(String(format:"Screen %.2f fps | late %d/300 | dropped %d | max gap %.2f ms",
                         Double(frames)/(t-first),late,drops,maximum))
            fflush(stdout)
            first=t;frames=0;late=0;drops=0;maximum=0
        }
    }
}
#endif
private final class Simulation {
    var rankedFrame: ((String,Int) -> Void)?
    func ranked(_ active:Bool) {
        inputs.drain(events)
        context.objectForKeyedSubscript("rankedRun")?.call(withArguments:[active,CACurrentMediaTime()*1000])
    }
    #if !targetEnvironment(simulator)
    private var presentations=Presentations(.standard)
    #endif
    private var measurement=Measurement()
    func resetTiming(_ rate:GameFrameRate){
        measurement=Measurement(rate:rate)
        #if !targetEnvironment(simulator)
        // In-flight drawables keep their old handler and its original target.
        presentations=Presentations(rate)
        #endif
    }
    let inputs=Inputs()
    var events:JSValue!
    var tick:JSValue!
    var vp:JSValue!
    var light:JSValue!
    private var costs:JSValue?
    var fabric:MTLTexture!
    var fiber:MTLTexture!
    private var artMaps=[Data]()
    private var leotard:MTLTexture?
    let gpu:MTLDevice
    let queue:MTLCommandQueue
    private var pipelines=[MTLRenderPipelineState]()
    let depth:MTLDepthStencilState
    var context:JSContext!
    var meshes=[Mesh]()
    private var roomMeshes=[Mesh]()
    private var refreshRoom=false
    private var padTint=SIMD4<Float>.zero
    private var dirty=[Mesh]()
    var previous:MTLCommandBuffer?
    private var slots=[MTLCommandBuffer?](repeating:nil,count:frameDepth)
    // This is the command the next frame will retire before reusing its buffers.
    var retiring:MTLCommandBuffer? {slots[frames%slots.count]}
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
    // Compile while the poster is visible. A quick tap on Play can load
    // the scene and textures concurrently. Only the compiler queue touches
    // this cache, and a changed shader on Fast Refresh gets a fresh library.
    private let compiler=DispatchQueue(label:"Tramped.materials",qos:.userInitiated)
    private var compiled:(source:Data,states:[MTLRenderPipelineState])?
    func prepareMaterials(_ source:Data){
        compiler.async { [self] in _=try? materials(source) }
    }
    private func materials(_ source:Data) throws -> [MTLRenderPipelineState] {
        if let compiled,compiled.source==source {return compiled.states}
        guard let shader=String(data:source,encoding:.utf8) else{throw CocoaError(.fileReadCorruptFile)}
        let lib=try gpu.makeLibrary(source:shader,options:nil)
        let spec=MTLRenderPipelineDescriptor()
        spec.colorAttachments[0].pixelFormat = .bgra8Unorm_srgb
        // Opaque geometry can use tile-based hidden surface removal.
        // Only the open weave needs alpha blending.
        spec.depthAttachmentPixelFormat = .depth32Float
        spec.colorAttachments[0].sourceRGBBlendFactor = .sourceAlpha
        spec.colorAttachments[0].destinationRGBBlendFactor = .oneMinusSourceAlpha
        var materials=[MTLRenderPipelineState]()
        let values=MTLFunctionConstantValues()
        for mode in 0..<10 {
            var id=Int32(mode)
            values.setConstantValue(&id,type:.int,index:0)
            spec.vertexFunction=try lib.makeFunction(name:"project",constantValues:values)
            spec.fragmentFunction=try lib.makeFunction(name:"shade",constantValues:values)
            spec.colorAttachments[0].isBlendingEnabled=(mode==2)
            materials.append(try gpu.makeRenderPipelineState(descriptor:spec))
        }
        compiled=(source,materials)
        return materials
    }
    // Decoding independent art can overlap the simulation's JSCore setup.
    // Only start on Play, and only for the selected uniform and gymnast.
    private final class Texture {
        private let complete=DispatchGroup()
        private var result:Result<MTLTexture,Error>!
        init(_ gpu:MTLDevice,_ data:Data){
            complete.enter()
            MTKTextureLoader(device:gpu).newTexture(data:data,options:[
                .SRGB:false,.generateMipmaps:true,.origin:MTKTextureLoader.Origin.topLeft
            ]) { [self] texture,error in
                if let texture { result = .success(texture) }
                else { result = .failure(error ?? CocoaError(.fileReadCorruptFile)) }
                complete.leave()
            }
        }
        func get() throws -> MTLTexture {
            complete.wait()
            return try result.get()
        }
    }
    func load(_ game:GameArchive,athlete:Gymnast,arena:String?,allowProfile:Bool=true){
        let begin=CACurrentMediaTime()
        previous?.waitUntilCompleted()
        previous=nil
        var prepared = PreparedStream.start(gpu,game,athlete)
        defer { prepared.removeAll() }
        artMaps=game.index.maps
        let weave=Texture(gpu,artMaps[0]),detail=Texture(gpu,artMaps[athlete == .female ? 2:1])
        slots=[MTLCommandBuffer?](repeating:nil,count:frameDepth)
        context=JSContext()
        leotard=nil
        refreshRoom=false
        padTint = .zero
        roomMeshes.removeAll()
        frames=0
        lastHUD=0
        if verify {resetTiming(measurement.rate)}
        error=""
        meshes.removeAll()
        dirty.removeAll(keepingCapacity:true)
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
        let mass: @convention(block) (JSValue) -> Void = { v in bytes(v){ p,n in massProperties(p,Int32(n/8)) } }
        context.setObject(mass,forKeyedSubscript:"arenaMass" as NSString)
        let soften: @convention(block) (JSValue) -> Void = { v in bytes(v){ p,n in smoothShoulders(p,Int32(n/4)) } }
        context.setObject(soften,forKeyedSubscript:"arenaSmooth" as NSString)
        let data=game.bytes
        let source:String
        do {source=try game.program()}catch{self.error="Game code: "+error.localizedDescription;return}
        let read: @convention(block) (Int,JSValue) -> Bool = { offset,v in
            var copied=false
            bytes(v){ p,n in
                guard offset>=0,offset<=data.count,n<=data.count-offset else{return}
                data.withUnsafeBytes { raw in _=memcpy(p,raw.baseAddress!.advanced(by:offset),n) }
                copied=true
            }
            return copied
        }
        let inflateStream: @convention(block) (Int,Int,JSValue) -> Bool = { offset,length,value in
            guard offset>=0,offset<=data.count,length>0,length<=data.count-offset else{return false}
            var valid=false
            bytes(value){ dest,n in
                if let job = prepared.removeValue(forKey:offset), job.matches(length,n),
                   let buffer = job.take() {
                    memcpy(dest,buffer.contents(),n)
                    valid = true
                    return
                }
                valid=data.withUnsafeBytes { raw in
                    decodeStream(dest,n,raw.baseAddress!.advanced(by:offset),length)==1
                }
            }
            return valid
        }
        context.setObject(inflateStream,forKeyedSubscript:"arenaInflate" as NSString)
        let attribute: @convention(block) (Int,Int,Int) -> AnyObject? = { offset,length,n in
            guard let stream = prepared[offset], stream.matches(length,n) else { return nil }
            return prepared.removeValue(forKey:offset)
        }
        context.setObject(attribute,forKeyedSubscript:"arenaAttribute" as NSString)
        let texture: @convention(block) (Int,Int,Int,Int) -> AnyObject? = { [gpu] offset,length,w,h in
            RoomTexture(gpu,data,offset,length,w,h)
        }
        context.setObject(texture,forKeyedSubscript:"arenaTexture" as NSString)
        let earn: @convention(block) (String) -> Void = { id in
            let key=NativeArena.badgeKey(id)
            guard UserDefaults.standard.string(forKey:key) != "1" else{return}
            UserDefaults.standard.set("1",forKey:key)
        }
        context.setObject(earn,forKeyedSubscript:"arenaEarn" as NSString)
        let edge: @convention(block) (String,Int) -> Void = { [weak self] frame,count in
            self?.rankedFrame?(frame,count)
        }
        context.setObject(edge,forKeyedSubscript:"arenaRanked" as NSString)
        let mesh: @convention(block) (JSValue) -> Void = { v in bytes(v){ p,n in renderMesh(p,Int32(n/8)) } }
        context.setObject(read,forKeyedSubscript:"arenaRead" as NSString)
        context.setObject(mesh,forKeyedSubscript:"arenaMesh" as NSString)
        if verify && allowProfile && (ProcessInfo.processInfo.arguments.contains("--profile-motion") || ProcessInfo.processInfo.arguments.contains("--bench-render")){
            context.evaluateScript("globalThis.profileMotion=true")
            print("Running shape and twist test");fflush(stdout)
        }
        let trace=verify && ProcessInfo.processInfo.arguments.contains("--trace-frames")
        if trace {context.evaluateScript("globalThis.traceCosts=true")}
        context.setObject(athlete.rawValue,forKeyedSubscript:"athlete" as NSString)
        if let arena {context.setObject(arena,forKeyedSubscript:"initialArena" as NSString)}
        context.evaluateScript(source)
        costs=trace ? context.objectForKeyedSubscript("frameCosts"):nil
        if !error.isEmpty{return}
        if verify {print("Scene ms",Int((CACurrentMediaTime()-begin)*1000));fflush(stdout)}
        events=context.objectForKeyedSubscript("inputs")
        tick=context.objectForKeyedSubscript("tick")
        vp=context.objectForKeyedSubscript("viewProjection")
        light=context.objectForKeyedSubscript("metalLight")
        let revision=context.objectForKeyedSubscript("artRevision")?.toString() ?? "missing"
        guard !light.isUndefined, !tick.isUndefined else {error="Missing Metal scene";return}
        do {
            fabric=try weave.get()
            fiber=try detail.get()
            if verify {
                print("Graphics",revision,"fabric",fabric.width,fabric.height,"fiber",fiber.width,fiber.height)
                print("Metal atlas bytes",fabric.allocatedSize+fiber.allocatedSize,"formats",fabric.pixelFormat.rawValue,fiber.pixelFormat.rawValue)
                fflush(stdout)
            }
            pipelines=try compiler.sync {try self.materials(game.index.shader)}
            if verify {print("Scene and Metal ready ms",Int((CACurrentMediaTime()-begin)*1000));fflush(stdout)}
        }catch{self.error=error.localizedDescription}
    }
    func selectAthlete(_ choice:Gymnast){
        guard error.isEmpty,context.objectForKeyedSubscript("selectAthlete")?.call(withArguments:[choice.rawValue])?.toBool()==true else{return}
        do {fiber=try Texture(gpu,artMaps[choice == .female ? 2:1]).get()}catch{self.error=error.localizedDescription}
        meshes.removeAll()
    }
    // The torso normally uses a white texel. Replace just that binding, on
    // the game queue, without reloading the athlete, arena or simulation.
    func selectLeotard(_ data:Data?){
        guard let data else{leotard=nil;return}
        guard let image=UIImage(data:data)?.cgImage else{error="Invalid leotard artwork";return}
        do {
            leotard=try MTKTextureLoader(device:gpu).newTexture(cgImage:image,options:[
                .SRGB:true,.generateMipmaps:true,.origin:MTKTextureLoader.Origin.topLeft
            ])
        }catch{self.error=error.localizedDescription}
    }
    func selectArena(_ id:String){
        guard error.isEmpty,let changed=context.objectForKeyedSubscript("selectArena")?.call(withArguments:[id])?.toBool(),
              changed || roomMeshes.isEmpty else{return}
        bytes(context.objectForKeyedSubscript("arenaPad")){ p,n in
            if n==16 {padTint=p.loadUnaligned(as:SIMD4<Float>.self)}
        }
        refreshRoom=true
    }
    // Pass --verify-game --bench-render to measure rendering without a display
    // link. The integrated run uses the exact game tick and the normal renderer.
    // The GPU-only run repeats a submitted pose, with no CPU writes in flight.
    private var bench = false
    private var tickTotal=0.0,encodeTotal=0.0,syncTotal=0.0
    private func render(_ cmd:MTLCommandBuffer,_ pass:MTLRenderPassDescriptor,
                        _ mask:Int = allMaterials,_ update:Bool = true){
        var projection=matrix_identity_float4x4
        bytes(vp){p,_ in projection=p.loadUnaligned(as:simd_float4x4.self)}
        if update {
            let rows=projection.transpose
            let bottom=rows.columns.1+rows.columns.3
            dirty.removeAll(keepingCapacity:true)
            for mesh in meshes where mesh.upload(bottom) {dirty.append(mesh)}
            if dirty.count>1 {
                DispatchQueue.concurrentPerform(iterations:dirty.count){i in self.dirty[i].updateNormals()}
            }else{dirty.first?.updateNormals()}
        }
        let encoder=cmd.makeRenderCommandEncoder(descriptor:pass)!
        encoder.setDepthStencilState(depth)
        encoder.setVertexBytes(&projection,length:64,index:6)
        bytes(light){p,n in
            encoder.setVertexBytes(p,length:n,index:9)
            encoder.setFragmentBytes(p,length:n,index:1)
        }
        encoder.setFragmentTexture(fiber,index:2)
        encoder.setFragmentBytes(&padTint,length:16,index:2)
        encoder.setFragmentTexture(fabric,index:1)

        encoder.setFrontFacing(.counterClockwise)
        encoder.setCullMode(.back)
        var material:Int32 = -1
        for list in [roomMeshes,meshes] {
            for m in list where m.mode != 2 && mask & (1 << m.mode) != 0 {
                if m.clipped {continue}
                if material != m.mode {
                    material=m.mode
                    encoder.setRenderPipelineState(pipelines[Int(material)])
                }
                m.draw(encoder,leotard:leotard)
            }
        }
        if mask & 4 != 0 {
            encoder.setCullMode(.none)
            encoder.setRenderPipelineState(pipelines[2])
            for m in meshes where m.mode == 2 && !m.clipped {m.draw(encoder)}
        }
        encoder.endEncoding()
    }
    func runBenchmark(){
        guard verify,error.isEmpty,ProcessInfo.processInfo.arguments.contains("--bench-render") else{return}
        bench=true
        defer {bench=false}
        // Full native game area on iPhone 12 Pro. Preserve sRGB, depth, bed
        // blending, every mesh, and the final color store on each iteration.
        let width=1170,height=1860
        func target(_ format:MTLPixelFormat,_ storage:MTLStorageMode)->MTLTexture{
            let d=MTLTextureDescriptor.texture2DDescriptor(pixelFormat:format,width:width,height:height,mipmapped:false)
            d.usage = .renderTarget;d.storageMode=storage
            return gpu.makeTexture(descriptor:d)!
        }
        let pass=MTLRenderPassDescriptor()
        pass.colorAttachments[0].texture=target(.bgra8Unorm_srgb,.private)
        pass.colorAttachments[0].loadAction = .clear
        pass.colorAttachments[0].clearColor=MTLClearColorMake(0.83,0.77,0.69,1)
        pass.colorAttachments[0].storeAction = .store
        pass.depthAttachment.texture=target(.depth32Float,.memoryless)
        pass.depthAttachment.loadAction = .clear
        pass.depthAttachment.clearDepth=1
        pass.depthAttachment.storeAction = .dontCare
        let options=ProcessInfo.processInfo.arguments
        let hz=options.contains("--bench-60") ? 60.0 : options.contains("--bench-120") ? 120.0 : 240.0
        let rounds=options.contains("--bench-long") ? (hz==60 ? 10:20):4
        print("Bench start",gpu.name,width,height,"zoom 1.2","replay Hz",Int(hz),"thermal",ProcessInfo.processInfo.thermalState.rawValue)
        fflush(stdout)
        var sample=0,peakTurn=0.0,peakFlip=0.0,sum=0.0
        func advance(){
            autoreleasepool{
                let _=frame(10000+Double(sample)*1000/hz,nil,pass,1.2)
                peakTurn=max(peakTurn,abs(stats[3]));peakFlip=max(peakFlip,abs(stats[2]))
                sum+=stats[0]+2*stats[2]+3*stats[3]
                sample+=1
            }
        }
        for _ in 0..<360 {advance()}
        if !error.isEmpty {print("Bench error",error);fflush(stdout);return}
        previous?.waitUntilCompleted()
        for round in 1...rounds{
            var times=[Double]()
            times.reserveCapacity(480)
            tickTotal=0;encodeTotal=0;syncTotal=0
            let t0=CACurrentMediaTime()
            for _ in 0..<480 {
                let last=slots[frames%slots.count]
                advance()
                if let c=last {times.append(1000*(c.gpuEndTime-c.gpuStartTime))}
            }
            previous?.waitUntilCompleted()
            let elapsed=CACurrentMediaTime()-t0
            if !error.isEmpty || previous?.status == .error || times.count != 480 {
                print("Bench error",error,previous?.error?.localizedDescription ?? "","samples",times.count);fflush(stdout);return
            }
            times.sort()
            print(String(format:"Bench live %d fps %.2f GPU %.3f p95 %.3f tick %.3f encode %.3f sync %.3f flip %.2f twist %.2f checksum %.6f thermal %d",
                         round,480/elapsed,times.reduce(0,+)/480,times[455],tickTotal/0.480,encodeTotal/0.480,syncTotal/0.480,
                         peakFlip,peakTurn,sum,ProcessInfo.processInfo.thermalState.rawValue))
            fflush(stdout)
        }
        // Isolate geometry groups without changing the measured live path.
        func submit(_ mask:Int)->MTLCommandBuffer{
            let cmd=queue.makeCommandBuffer()!
            render(cmd,pass,mask,false)
            cmd.commit()
            return cmd
        }
        func measure(_ tag:String,_ mask:Int,_ count:Int){
            var slots=[MTLCommandBuffer]()
            for _ in 0..<4 {slots.append(submit(mask))}
            slots.last?.waitUntilCompleted()
            let t=CACurrentMediaTime()
            for i in 0..<count{
                autoreleasepool{
                    slots[i%4].waitUntilCompleted()
                    slots[i%4]=submit(mask)
                }
            }
            slots[(count-1)%4].waitUntilCompleted()
            let ms=(CACurrentMediaTime()-t)*1000/Double(count)
            if let failed=slots.first(where:{$0.status == .error}){print("GPU group error",failed.error?.localizedDescription ?? "")}
            print("GPU group",tag,String(format:"%.3f ms  %.1f fps",ms,1000/ms))
            fflush(stdout)
        }
        measure("full",allMaterials,144)
        if ProcessInfo.processInfo.arguments.contains("--bench-groups"){
            for (name,mask) in [("clear",0),("walls",2),("floor",128),("seats",256),
                                ("steel",1),("pads",32),("bed",4),("trunk",8),("legs",16),("headSocks",64),
                                ("athlete",88),("room",386),("trampoline",37)]{
                measure(name,mask,48)
            }
            measure("full-end",allMaterials,96)
        }
        print("Bench complete",sample,"frames");fflush(stdout)
    }
    func frame(_ time:Double,_ surface:CAMetalDrawable?,_ pass:MTLRenderPassDescriptor,_ magnification:Double)->Reading? {
        if !error.isEmpty {return nil}
        guard let ctx=context,!pipelines.isEmpty,let cmd=queue.makeCommandBuffer(),let target=pass.colorAttachments[0].texture else{return nil}
        let aspect=Double(target.width)/Double(target.height)
        let start=verify ? CACurrentMediaTime():0
        inputs.drain(events)
        let info=tick.call(withArguments:[time,aspect,magnification])
        if !error.isEmpty {return nil}
        let measured=verify ? CACurrentMediaTime():0
        let installingScene=meshes.isEmpty || refreshRoom
        if installingScene {
            let objects=ctx.objectForKeyedSubscript("drawList")!
            let roomCount=Int(ctx.objectForKeyedSubscript("roomCount").toInt32())
            let blit=cmd.makeBlitCommandEncoder()!
            // A gymnast swap keeps the current room. Its immutable CPU
            // buffers were released after the original Metal upload.
            do {
                if roomMeshes.isEmpty || refreshRoom {
                    roomMeshes=try (0..<roomCount).map {try Mesh(objects.atIndex($0),gpu,blit)}
                }
                if meshes.isEmpty {
                    for i in roomCount..<Int(objects.forProperty("length").toInt32()) {
                        meshes.append(try Mesh(objects.atIndex(i),gpu,blit))
                    }
                }
            } catch {
                blit.endEncoding()
                self.error="Mesh upload: "+error.localizedDescription
                return nil
            }
            blit.endEncoding()
            refreshRoom=false
        }
        let slot=frames%slots.count
        let retired=slots[slot]
        if let retired=retired,retired.status != .completed {retired.waitUntilCompleted()}
        let began=verify ? CACurrentMediaTime():0
        render(cmd,pass)
        if bench {
            tickTotal+=measured-start
            encodeTotal+=CACurrentMediaTime()-began
            syncTotal+=began-measured
        }
        if let info=info {
            bytes(info){p,n in if n==40 {self.stats.withUnsafeMutableBytes{ dest in dest.copyMemory(from:UnsafeRawBufferPointer(start:p,count:n)) }}}
        }
        if verify && !bench {
            if let costs=costs,frames>2 {
                let end=CACurrentMediaTime()
                if end-start>0.010 {
                    bytes(costs){p,n in
                        guard n==56 else{return}
                        let v=p.assumingMemoryBound(to:Double.self)
                        print(String(format:"Slow %d cpu %.2f inputs %.0f motion %.0f mesh %.0f encode %.2f phase %.0f fall %.3f age %.3f",
                            frames,(end-start)*1000,v[1]-v[0],v[2]-v[1],v[3]-v[2],(end-began)*1000,v[4],v[5],v[6]))
                    }
                }
            }
            let gpuTime=(retired?.gpuEndTime ?? 0)-(retired?.gpuStartTime ?? 0)
            measurement.add(time,(measured-start)*1000,(began-measured)*1000,(CACurrentMediaTime()-began)*1000,gpuTime*1000)
        }
        frames += 1
        if verify && !bench && frames==5 {
            print("Metal view",target.width,target.height,"athlete vertices",meshes.filter{(3...6).contains($0.mode) && $0.mode != 5}.reduce(0){$0+$1.buffers[0].length/12})
        }
        if verify && !bench && (frames==1 || frames==5 || frames%120==0) {
            let message="Metal frame \(frames) at \(time), \(roomMeshes.count+meshes.count) draws, \(stats)"
            cmd.addCompletedHandler { buffer in
                print(message, buffer.error?.localizedDescription ?? "OK")
                fflush(stdout)
            }
        }
        if let surface=surface {
            #if !targetEnvironment(simulator)
            if verify {surface.addPresentedHandler(presentations.record)}
            #endif
            cmd.present(surface)
        }
        cmd.commit()
        slots[slot]=cmd
        previous=cmd
        // Keep the poster in place until Metal has finished the first frame.
        if installingScene,surface != nil {cmd.waitUntilCompleted()}
        guard time-lastHUD>32 else{return nil}
        lastHUD=time
        return Reading(charge:stats[1],missed:stats[4]>0,resting:stats[4]>1)
    }
}

#if canImport(ExpoModulesCore)
public class ArenaModule: Module {
    public func definition() -> ModuleDefinition {
        Name("Arena")
        View(ArenaHost.self){
            Events("onStatus")
            Prop("game"){ (view:ArenaHost, game:[String:String]) in view.arena.load(game) }
        }
    }
}

final class ArenaHost: ExpoView {
    private let onStatus=EventDispatcher()
    let arena=ArenaView(frame:.zero)
    required init(appContext:AppContext? = nil){
        super.init(appContext:appContext)
        arena.onStatus={ [weak self] event in self?.onStatus(event) }
        arena.autoresizingMask=[.flexibleWidth,.flexibleHeight]
        arena.frame=bounds
        addSubview(arena)
    }
}
#endif

final class ArenaView: UIView, MTKViewDelegate {
    var onStatus:([String:Any])->Void = {_ in}
    private let screen:MTKView
    private var frameRate:GameFrameRate = .standard
    private let engine:Simulation
    private let worker=DispatchQueue(label:"tramped.game",qos:.userInteractive)
    // At most one waiting frame. A tick that runs slightly long can finish
    // without discarding the next display link callback or losing an input.
    private var inFlight=0
    private var started=false
    private var fingers=[UITouch?](repeating:nil,count:10)
    private var buttons=[Int](repeating:-1,count:10)
    private var rects=[CGRect](repeating:.zero,count:6)
    private var caps=[Pad]()
    private let meter=Meter()
    private var readout:FrameReadout?
    private let restart=UIButton(type:.system)
    private let arenaButton=UIButton(type:.system)
    private let routineButton=UIButton(type:.system)
    private let routineMarks=UIStackView()
    private var countingRoutine=false
    private let ranking=NativeRanking()
    private var leaderboardEnabled=false
    private var leaderboardCheck:Task<Void,Never>?
    private var arenas=[NativeArena]()
    private var selectedArena:NativeArena?
    private var selectedLeotard:NativeArena?
    private var picker:UIViewController?
    private lazy var home=NativeHome(play:{[weak self] in self?.play()},
        openSettings:{[weak self] in self?.showArenaPicker(settings:true)},
        leaderboard:{[weak self] in
            guard let self,self.leaderboardEnabled else{return}
            self.ranking.showBoard()
        })
    private var showingHome=false
    private var pendingGame:GameArchive?
    private let previews=ArenaPreviewImages()
    private let homeButton=UIButton(type:.system)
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
        zoomButton.setTitle(compactZoom ? nil:" "+value,for:.normal)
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
    private var compactZoom:Bool { countingRoutine && !expanded && bounds.width<452 }
    // Hit zones and key caps use the same bounds as the Metal surface,
    // including the intermediate sizes delivered during rotation.
    private func arrangePads(row:CGFloat){
        let w=bounds.width,h=bounds.height
        guard w>38,h>42,caps.count==6 else{return}
        let portrait=h>w,unit=min(w/844,h/390)
        let column=portrait ? (w-38)/4 : 78*unit
        let height=portrait ? row : 64*unit
        let left:CGFloat=portrait ? 12 : 50*unit
        let right=w-left-2*column
        let bottom=portrait ? h-42-height : h-105*unit
        func zone(_ i:Int,_ x:CGFloat,_ y:CGFloat,_ span:CGFloat=1){
            rects[i]=CGRect(x:x,y:y,width:column*span,height:height)
            caps[i].frame=rects[i].insetBy(dx:4,dy:4)
        }
        zone(0,right,bottom)
        zone(1,right+column,bottom)
        zone(2,right,bottom-height,2)
        zone(3,left,bottom-height)
        zone(4,left+column,bottom-height)
        zone(5,left,bottom,2)
    }
    required init?(coder:NSCoder){fatalError("Use init(frame:)")}
    override init(frame:CGRect) {
        let gpu=MTLCreateSystemDefaultDevice()!
        screen=MTKView(frame:.zero,device:gpu)
        engine=Simulation(gpu)
        super.init(frame:frame)
        isMultipleTouchEnabled=true
        screen.isUserInteractionEnabled=false
        screen.colorPixelFormat = .bgra8Unorm_srgb
        screen.depthStencilPixelFormat = .depth32Float
        screen.clearColor=MTLClearColorMake(0.83,0.77,0.69,1)
        screen.delegate=self
        addSubview(screen)
        addSubview(meter)
        var arenaStyle=UIButton.Configuration.filled()
        arenaStyle.baseBackgroundColor=navy
        arenaStyle.baseForegroundColor = .white
        arenaStyle.cornerStyle = .capsule
        arenaStyle.image=UIImage(systemName:"sportscourt")
        arenaStyle.imagePadding=6
        arenaStyle.titleLineBreakMode = .byTruncatingTail
        arenaButton.configuration=arenaStyle
        arenaButton.accessibilityIdentifier="chooseArena"
        arenaButton.addTarget(self,action:#selector(showArenas),for:.touchUpInside)
        arenaButton.isHidden=true
        addSubview(arenaButton)
        setupRanking()
        setupZoom()
        var homeStyle=UIButton.Configuration.filled()
        homeStyle.baseBackgroundColor=navy
        homeStyle.baseForegroundColor = .white
        homeStyle.cornerStyle = .capsule
        homeStyle.image=UIImage(systemName:"chevron.left")
        homeButton.configuration=homeStyle
        homeButton.accessibilityLabel="Home"
        homeButton.addTarget(self,action:#selector(showHome),for:.touchUpInside)
        homeButton.isHidden=true
        addSubview(homeButton)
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
        NotificationCenter.default.addObserver(self,selector:#selector(didBecomeActive),name:UIApplication.didBecomeActiveNotification,object:nil)
        for name in [Notification.Name.NSProcessInfoPowerStateDidChange,ProcessInfo.thermalStateDidChangeNotification,UIScreen.modeDidChangeNotification] {
            NotificationCenter.default.addObserver(self,selector:#selector(refreshConditionsChanged),name:name,object:nil)
        }
    }
    override func didMoveToWindow(){
        super.didMoveToWindow()
        updateFrameRate()
    }
    @objc nonisolated private func refreshConditionsChanged(_ notification:Notification){
        DispatchQueue.main.async { [weak self] in self?.updateFrameRate() }
    }
    private func updateFrameRate(){
        let system=ProcessInfo.processInfo
        let rate=GameFrameRate(maximum:window?.windowScene?.screen.maximumFramesPerSecond ?? 60,
                               lowPower:system.isLowPowerModeEnabled,thermal:system.thermalState)
        guard rate != frameRate || screen.preferredFramesPerSecond != rate.rawValue else{return}
        frameRate=rate
        screen.preferredFramesPerSecond=rate.rawValue
        if engine.verify {
            print("Metal frame target",rate.rawValue)
            worker.async { [engine] in engine.resetTiming(rate) }
        }
    }
    override func layoutSubviews(){
        super.layoutSubviews()
        let portrait=bounds.height>bounds.width
        let usableWidth=bounds.width-safeAreaInsets.left-safeAreaInsets.right-32
        let headerTop=max(14,safeAreaInsets.top+8)
        let zoomWidth:CGFloat=compactZoom ? 44:96
        let width=expanded ? min(300,max(96,usableWidth-168)):zoomWidth
        homeButton.frame=CGRect(x:safeAreaInsets.left+16,y:headerTop,width:44,height:44)
        arenaButton.frame=CGRect(x:safeAreaInsets.left+68,y:headerTop,
                                 width:min(194,max(80,usableWidth-width-60)),height:44)
        home.frame=bounds
        zoomPanel.frame=CGRect(x:bounds.width-safeAreaInsets.right-width-16,y:max(14,safeAreaInsets.top+8),width:width,height:44)
        if compactZoom != (zoomButton.title(for:.normal)==nil) {
            zoomButton.setTitle(compactZoom ? nil:" "+String(format:"%.2f×",zoomSlider.value),for:.normal)
        }
        zoomButton.frame=CGRect(x:width-zoomWidth,y:0,width:zoomWidth,height:44)
        zoomSlider.frame=CGRect(x:16,y:0,width:max(0,width-114),height:44)
        if countingRoutine {
            // Keep the count on the screen axis even with asymmetric safe
            // areas. Move below the tools while the zoom slider is open.
            let w=min(208,bounds.width-136)
            let x=bounds.midX-w/2
            let fits=x>=homeButton.frame.maxX+8 && x+w<=zoomPanel.frame.minX-8
            routineButton.frame=CGRect(x:x,y:fits ? headerTop-3:headerTop+52,width:w,height:50)
            routineMarks.frame=CGRect(x:(w-138)/2,y:38,width:138,height:4)
        } else {
            routineButton.frame=CGRect(x:homeButton.frame.minX,y:headerTop+52,width:174,height:44)
        }
        readout?.frame.origin=CGPoint(x:homeButton.frame.minX,y:routineButton.frame.maxY+10)
        let row=min(70,(bounds.height*0.09).rounded())
        arrangePads(row:row)
        let panelTop=bounds.height-42-2*row-42
        backgroundColor=portrait ? panel:.clear
        screen.frame=portrait ? CGRect(x:0,y:0,width:bounds.width,height:max(1,panelTop)):bounds
        meter.frame=portrait ? CGRect(x:12,y:panelTop,width:max(1,bounds.width-24),height:42):
            CGRect(x:bounds.midX-112,y:bounds.height*0.89-36,width:224,height:36)
        restart.frame=portrait ? CGRect(x:16,y:panelTop+row-18,width:max(1,bounds.width-32),height:78):
            CGRect(x:bounds.midX-142,y:bounds.height-105,width:284,height:64)
        // Match the display up to a two-and-a-half megapixel render target.
        let area=max(1,screen.bounds.width*screen.bounds.height)
        let scale=min(traitCollection.displayScale,sqrt(2_500_000/area))
        let size=CGSize(width:max(1,(screen.bounds.width*scale).rounded()),height:max(1,(screen.bounds.height*scale).rounded()))
        if screen.drawableSize != size {screen.drawableSize=size}
    }
    private var generation=0
    func load(_ game:[String:String]){
        generation+=1
        let current=generation
        started=false
        worker.async { [weak self] in
            let result=Result {try GameArchive(game)}
            DispatchQueue.main.async {
                guard let self,self.generation==current else{return}
                switch result {
                case .success(let archive): self.showPoster(archive)
                case .failure(let error): self.onStatus(["error":"Gym data: "+error.localizedDescription])
                }
            }
        }
    }
    private func showPoster(_ game:GameArchive){
        pendingGame=game
        readout?.removeFromSuperview()
        readout=game.index.previewStats==true ? FrameReadout():nil
        if let readout {insertSubview(readout,aboveSubview:screen);setNeedsLayout()}
        engine.prepareMaterials(game.index.shader)
        arenaButton.isHidden=true
        arenas=game.index.catalog
        let savedID=UserDefaults.standard.string(forKey:NativeArena.selectionKey)
        let savedLeotard=UserDefaults.standard.string(forKey:NativeArena.leotardKey)
        selectedLeotard=arenas.first {$0.id==savedLeotard} ?? arenas.first
        updateArenaTitle(arenas.first {$0.id==savedID} ?? arenas.first)
        preparePreviews(browsing:false)
        home.frame=bounds
        addSubview(home)
        showHome()
        refreshLeaderboard()
    }
    @objc private func showHome(){
        ranking.openingGym=false
        showingHome=true
        home.isHidden=false
        for child in subviews where child !== home {child.accessibilityElementsHidden=true}
        pauseGame()
        onStatus(["home":true])
    }
    private func revealGame(){
        guard !showingHome else{return}
        home.isHidden=true
        for child in subviews where child !== home {child.accessibilityElementsHidden=child === readout}
        homeButton.isHidden=false
        guard ranking.openingGym,picker?.isBeingDismissed==false else{return}
        if !ranking.active {
            // Entering from Home needs a loaded engine before we can reset it.
            screen.isPaused=true
            ranking.start()
        } else {
            // Only the first frame of the new routine may uncover the court.
            picker?.dismiss(animated:true) { [weak self] in
                self?.picker=nil
                self?.accessibilityElementsHidden=false
                self?.ranking.openingGym=false
            }
        }
    }
    private func play(){
        guard showingHome,picker==nil || ranking.openingGym else{return}
        showingHome=false
        ready=false
        resumeGame()
        let athlete=home.athlete
        guard let game=pendingGame else{
            worker.async { [engine] in engine.selectAthlete(athlete) }
            return
        }
        pendingGame=nil
        started=false
        let initial=selectedArena
        let initialLeotard=selectedLeotard?.fabric
        generation+=1
        let current=generation
        worker.async { [weak self,engine] in
            let benchmark=engine.verify && ProcessInfo.processInfo.arguments.contains("--bench-render")
            engine.load(game,athlete:athlete,arena:benchmark ? nil : initial?.id)
            if benchmark {
                engine.runBenchmark()
                engine.load(game,athlete:athlete,arena:initial?.id,allowProfile:false)
            }
            if let id=initial?.id {engine.selectArena(id)}
            engine.selectLeotard(initialLeotard)
            DispatchQueue.main.async {
                guard let self=self,self.generation==current else{return}
                self.started=true
            }
        }
    }
    private func updateArenaTitle(_ arena:NativeArena?){
        selectedArena=arena
        guard let arena else{return}
        arenaButton.configuration?.title=arena.title
        arenaButton.accessibilityLabel="Choose arena, current arena "+arena.title
        updateBadge(earned:arena.earned)
    }
    private func updateBadge(earned:Bool){
        arenaButton.configuration?.image=earned
            ? UIImage(systemName:"star.circle.fill")?.withTintColor(.systemYellow,renderingMode:.alwaysOriginal)
            : UIImage(systemName:"sportscourt")
        arenaButton.accessibilityValue=earned ? "Badge earned":nil
    }
    private func preparePreviews(browsing:Bool){
        guard let index=arenas.firstIndex(where:{$0.id==selectedArena?.id}) else{return}
        previews.prepare(arenas,index:index,wide:bounds.width>bounds.height,sport:browsing ? .trampoline:nil)
    }
    private func setupRanking() {
        engine.rankedFrame = { [weak self] frame,count in
            DispatchQueue.main.async { self?.ranking.frame(frame,count:count) }
        }
        ranking.clock = { [weak self] active in
            guard let self else {return}
            self.clearTouches()
            // Drop any HUD callbacks queued before the reset. The serial
            // worker will reset the gymnast before drawing another frame.
            self.generation+=1
            self.worker.async { [engine=self.engine] in engine.ranked(active) }
            if active {
                self.ready=false
                self.screen.isPaused=false
            }
        }
        ranking.progress = { [weak self] text in self?.routineTitle(text) }
        ranking.present = { [weak self] in self?.showLeaderboard() }
        routineButton.addAction(UIAction { [weak self] _ in
            guard let self,self.leaderboardEnabled,self.ready,self.picker==nil,!self.showingHome,self.ranking.finish==nil else{return}
            if self.ranking.active {self.ranking.endRoutine()} else {self.showLeaderboard(start:true)}
        },for:.touchUpInside)
        routineMarks.isUserInteractionEnabled=false
        routineMarks.distribution = .fillEqually
        routineMarks.spacing=3
        for _ in 0..<10 {
            let mark=UIView()
            mark.layer.cornerRadius=2
            routineMarks.addArrangedSubview(mark)
        }
        routineButton.addSubview(routineMarks)
        routineTitle(nil)
        routineButton.isHidden=true
        addSubview(routineButton)
    }
    private func refreshLeaderboard() {
        leaderboardCheck?.cancel()
        leaderboardCheck=Task { [weak self,ranking] in
            let enabled=await ranking.leaderboardAvailable()
            guard let self,!Task.isCancelled,enabled != self.leaderboardEnabled else{return}
            self.leaderboardEnabled=enabled
            self.home.leaderboardEnabled=enabled
            self.routineButton.isHidden = !enabled
            if !enabled {
                self.ranking.cancel()
                self.ranking.openingGym=false
                if self.picker is UIHostingController<NativeLeaderboard> { self.closeLeaderboard() }
            }
        }
    }
    private func routineTitle(_ progress:NativeRanking.Progress?) {
        let text=progress?.label
        let locked=ranking.finish != nil
        if countingRoutine != (text != nil) {
            countingRoutine=text != nil
            arenaButton.isHidden=countingRoutine || arenas.isEmpty
            setNeedsLayout()
        }
        // Show a status in the same spot as End routine. UIKit dims the
        // title of a disabled button, which makes the count unreadable.
        if routineButton.isUserInteractionEnabled == locked {
            routineButton.isUserInteractionEnabled = !locked
            routineButton.accessibilityTraits = locked ? .staticText : .button
            if locked { clearTouches() }
            UIView.animate(withDuration:UIAccessibility.isReduceMotionEnabled ? 0:0.3,
                           delay:0,options:[.beginFromCurrentState]) {
                for cap in self.caps { cap.alpha=locked ? 0.32:1 }
                self.meter.alpha=locked ? 0.32:1
            }
        }
        var style=UIButton.Configuration.filled()
        style.baseBackgroundColor=text == nil ? orange:navy
        style.baseForegroundColor=text == nil ? panel:.white
        style.cornerStyle = .capsule
        switch ranking.finish {
        case .outBounce: style.image=UIImage(systemName:"checkmark.circle.fill")
        case .checking: style.image=UIImage(systemName:"hourglass")
        case nil: style.image=UIImage(systemName:text == nil ? "trophy.fill":"xmark.circle")
        }
        style.imagePadding=6
        routineMarks.isHidden=true
        if case let .count(kind,count) = progress {
            style.imagePlacement = .trailing
            style.contentInsets=NSDirectionalEdgeInsets(top:1,leading:8,bottom:10,trailing:8)
            var title=AttributedString(kind.uppercased()+"  ")
            title.font=UIFont.systemFont(ofSize:12,weight:.heavy)
            var number=AttributedString(String(count))
            number.font=UIFont.monospacedDigitSystemFont(ofSize:25,weight:.black)
            number.foregroundColor=orange
            var total=AttributedString("/10")
            total.font=UIFont.monospacedDigitSystemFont(ofSize:17,weight:.bold)
            style.attributedTitle=title+number+total
            routineMarks.isHidden=false
            for (index,mark) in routineMarks.arrangedSubviews.enumerated() {
                mark.backgroundColor=index<count ? orange:muted.withAlphaComponent(0.4)
            }
        } else {
            style.attributedTitle=AttributedString(text ?? ranking.startLabel,
                attributes:AttributeContainer([.font:UIFont.systemFont(ofSize:14,weight:.bold)]))
        }
        if locked { style.imageColorTransformer=UIConfigurationColorTransformer { _ in orange } }
        routineButton.configuration=style
        routineButton.accessibilityLabel=text == nil ? ranking.startLabel:(locked ? "Routine finished":"End routine")
        routineButton.accessibilityValue=text
        arenaButton.isEnabled=text == nil
    }
    private func showLeaderboard(start:Bool=false) {
        guard leaderboardEnabled,picker==nil else{return}
        var responder:UIResponder?=self
        while let current=responder,!(current is UIViewController){responder=current.next}
        guard let presenter=responder as? UIViewController,presenter.presentedViewController==nil else{return}
        pauseGame()
        ranking.openingGym=start
        let sheet=UIHostingController(rootView:NativeLeaderboard(ranking:ranking,
            close:{ [weak self] in self?.closeLeaderboard() },
            play:{ [weak self] in self?.beginRoutine() },
            home:{ [weak self] in self?.closeLeaderboard(home:true) }))
        // Keep Metal attached so it can draw its first frame beneath the board.
        sheet.modalPresentationStyle = .overFullScreen
        sheet.modalTransitionStyle = .crossDissolve
        sheet.overrideUserInterfaceStyle = .dark
        sheet.view.backgroundColor = .clear
        sheet.view.isOpaque = false
        // The underlying gym also has a Home button. Keep only the visible
        // overlay in the accessibility tree until dismissal finishes.
        accessibilityElementsHidden=true
        sheet.view.accessibilityViewIsModal=true
        picker=sheet
        // Fade the overlay independently of admission. The first playable
        // frame still controls dismissal, including on an immediate retry.
        let fade = start && !UIAccessibility.isReduceMotionEnabled
        if fade { sheet.view.alpha = 0 }
        presenter.present(sheet,animated:!start) { [weak self] in
            if fade { UIView.animate(withDuration:0.18) { sheet.view.alpha = 1 } }
            if start,self?.leaderboardEnabled==true { self?.ranking.start() }
        }
    }
    private func beginRoutine() {
        guard leaderboardEnabled,!ranking.openingGym else{return}
        ranking.openingGym=true
        if showingHome { play() } else { ranking.start() }
    }
    private func closeLeaderboard(home goHome:Bool=false) {
        guard let picker,!picker.isBeingDismissed else{return}
        if ranking.openingGym {
            screen.isPaused=true
            ranking.cancel()
        }
        if goHome || !home.isHidden { showHome() }
        picker.dismiss(animated:true) { [weak self] in
            guard let self else{return}
            self.picker=nil
            self.accessibilityElementsHidden=false
            self.ranking.openingGym=false
            self.ranking.dismissScore()
            self.routineTitle(nil)
            if !self.showingHome { self.resumeGame() }
        }
    }
    @objc private func showArenas(){showArenaPicker(settings:false)}
    private func showArenaPicker(settings:Bool){
        guard (settings ? showingHome : ready),picker==nil,let selectedArena,let selectedLeotard else{return}
        var responder:UIResponder?=self
        while let current=responder,!(current is UIViewController){responder=current.next}
        guard let presenter=responder as? UIViewController,presenter.presentedViewController==nil else{return}
        pauseGame()
        preparePreviews(browsing:true)
        let flow=UIHostingController(rootView:NativeArenaSettings(arenas:arenas,current:selectedArena,
            currentLeotard:selectedLeotard,fromSettings:settings,images:previews,
            choose:{[weak self] arena in self?.applyArena(arena)},
            equip:{[weak self] leotard in self?.applyLeotard(leotard)},
            close:{[weak self] in self?.closeArenas()}))
        picker=flow
        flow.overrideUserInterfaceStyle = .dark
        flow.modalPresentationStyle = .fullScreen
        presenter.present(flow,animated:true)
    }
    private func applyArena(_ choice:NativeArena){
        guard choice.id != selectedArena?.id else{return}
        UserDefaults.standard.set(choice.id,forKey:NativeArena.selectionKey)
        updateArenaTitle(choice)
        if pendingGame==nil {worker.async { [engine] in engine.selectArena(choice.id) }}
    }
    private func applyLeotard(_ choice:NativeArena){
        guard choice.id != selectedLeotard?.id else{return}
        selectedLeotard=choice
        UserDefaults.standard.set(choice.id,forKey:NativeArena.leotardKey)
        if pendingGame==nil {worker.async { [engine] in engine.selectLeotard(choice.fabric) }}
    }
    private func closeArenas(){
        home.athlete = .current
        picker?.dismiss(animated:true){ [weak self] in self?.arenasDidClose() }
    }
    private func arenasDidClose(){
        picker=nil
        preparePreviews(browsing:false)
        if UIApplication.shared.applicationState == .active {resumeGame()}
    }
    @objc private func restartRun(){
        guard missed,restart.isEnabled else{return}
        restart.isEnabled=false
        impact.impactOccurred()
        engine.inputs.put(8,CACurrentMediaTime()*1000)
        wakeRenderer()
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
        readout?.idle()
        if ranking.active {
            if ranking.openingGym { ranking.interruptStart() }
            else { ranking.cancel() }
        }
        screen.isPaused=true
        clearTouches()
        engine.inputs.put(9,0)
    }
    @objc private func didBecomeActive(){
        updateFrameRate()
        refreshLeaderboard()
        resumeGame()
    }
    private func resumeGame(){
        guard !showingHome,picker==nil || (ranking.openingGym && !ready && !ranking.active) else{return}
        engine.inputs.put(10,0)
        wakeRenderer()
    }
    private func wakeRenderer(){
        // A frame submitted before a restart, resize or scene change may
        // still be returning its resting HUD. Don't let it pause the new one.
        if started {generation+=1}
        if screen.isPaused && engine.verify {
            worker.async { [engine,frameRate] in engine.resetTiming(frameRate) }
        }
        screen.isPaused=false
    }
    func mtkView(_ view:MTKView,drawableSizeWillChange size:CGSize){
        if started, picker==nil, !showingHome, UIApplication.shared.applicationState == .active {wakeRenderer()}
    }
    func draw(in view:MTKView){
        guard started,inFlight<2,window != nil,let pass=view.currentRenderPassDescriptor,let drawable=view.currentDrawable else{return}
        inFlight+=1
        let current=generation
        let magnification=Double(zoomSlider.value)
        let measure=readout != nil
        worker.async { [weak self, engine] in
            let before=engine.frames
            let retired=measure ? engine.retiring:nil
            let time=CACurrentMediaTime()*1000
            let hud=engine.frame(time,drawable,pass,magnification)
            let submitted=measure && engine.frames != before
            let work=submitted ? CACurrentMediaTime()*1000-time:0
            let graphics:Double
            if submitted,let retired,retired.status == .completed,retired.gpuStartTime>0 {
                graphics=(retired.gpuEndTime-retired.gpuStartTime)*1000
            } else { graphics=0 }
            let error=engine.error
            DispatchQueue.main.async {
                guard let self=self else{return}
                self.inFlight-=1
                guard self.generation==current,self.started else{return}
                if submitted,!self.screen.isPaused {self.readout?.record(time,work,graphics)}
                if !error.isEmpty {
                    self.started=false
                    self.arenaButton.isHidden=true
                    if self.ranking.openingGym {
                        self.showHome()
                        self.closeLeaderboard()
                    }
                    self.onStatus(["error":error])
                    print(error);fflush(stdout)
                } else if let hud=hud {
                    self.meter.show(hud)
                    self.setMissed(hud.missed)
                    if hud.resting && !self.ranking.active {
                        self.screen.isPaused=true
                        self.readout?.idle()
                    }
                    self.arenaButton.isHidden=self.countingRoutine || self.arenas.isEmpty
                    if self.arenaButton.accessibilityValue==nil,self.selectedArena?.earned==true {
                        self.updateBadge(earned:true)
                    }
                    if !self.ready {
                        self.ready=true
                        self.revealGame()
                        self.onStatus(["ready":true])
                    }
                }
            }
        }
    }
    private func update(_ touch:UITouch,end:Bool=false){
        guard ready,!missed,ranking.finish==nil else{return}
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
