import Foundation
import MetalKit
import JavaScriptCore
import simd
import ImageIO

@_silgen_name("arenaStep")
private func stepBed(_ data: UnsafeMutableRawPointer,_ count: Int32)

@_silgen_name("arenaSupport")
private func support(_ p:UnsafeMutableRawPointer,_ n:Int32)
@_silgen_name("arenaMass")
private func massProperties(_ p:UnsafeMutableRawPointer,_ n:Int32)
@_silgen_name("arenaFit")
private func fitBed(_ p:UnsafeMutableRawPointer,_ n:Int32)->Double
@_silgen_name("arenaMesh")
private func renderMesh(_ p:UnsafeMutableRawPointer,_ n:Int32)
@_silgen_name("arenaCastNormals")
private func castNormals(_ p:UnsafeMutableRawPointer,_ size:Int,_ vertices:Int)->Int32
@_silgen_name("arenaDecode")
private func decodeStream(_ p:UnsafeMutableRawPointer,_ n:Int,_ source:UnsafeRawPointer,_ length:Int)->Int32

// Decode the selected gymnast in parallel with JSCore initialization.
// Each stream is consumed once as its typed array is constructed.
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

// Decode each distinct image once on the way into a venue. ImageIO handles
// WebP on both iOS and macOS. Keep material data linear and use straight
// alpha for the crystal mask, even when Core Graphics premultiplies colors.
private final class Texture: NSObject {
    private let complete=DispatchGroup()
    private var result:Result<MTLTexture,Error>!
    typealias Patch=(image:Data,x:Int,y:Int)
    init(_ device:MTLDevice,_ data:Data,color:Bool=false,patch:Patch?=nil){
        super.init()
        DispatchQueue.global(qos:.userInitiated).async(group:complete){ [self] in
            result=Result {try Self.decode(device,data,color,patch)}
        }
    }

    private static func decode(_ gpu:MTLDevice,_ data:Data,_ color:Bool,_ patch:Patch?) throws -> MTLTexture {
        guard let source=CGImageSourceCreateWithData(data as CFData,nil),
              let image=CGImageSourceCreateImageAtIndex(source,0,nil),
              (1...8192).contains(image.width),(1...8192).contains(image.height)
        else {throw CocoaError(.fileReadCorruptFile)}
        let w=image.width,h=image.height
        let alpha=CGImageAlphaInfo.premultipliedLast.rawValue
        guard let context=CGContext(data:nil,width:w,height:h,bitsPerComponent:8,bytesPerRow:4*w,
                  space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:alpha|CGBitmapInfo.byteOrder32Big.rawValue),
              let pixels=context.data?.assumingMemoryBound(to:UInt8.self)
        else {throw CocoaError(.fileReadTooLarge)}
        context.draw(image,in:CGRect(x:0,y:0,width:w,height:h))
        if let patch {
            guard let src=CGImageSourceCreateWithData(patch.image as CFData,nil),
                  let tile=CGImageSourceCreateImageAtIndex(src,0,nil),
                  patch.x>=0,patch.y>=0,patch.x<=w-tile.width,patch.y<=h-tile.height
            else {throw CocoaError(.fileReadCorruptFile)}
            // Canvas coordinates start at the top left, Core Graphics at the bottom left.
            context.setBlendMode(.copy)
            context.draw(tile,in:CGRect(x:patch.x,y:h-patch.y-tile.height,width:tile.width,height:tile.height))
        }
        if image.alphaInfo != .none && image.alphaInfo != .noneSkipLast && image.alphaInfo != .noneSkipFirst {
            for i in stride(from:0,to:4*w*h,by:4){
                let a=Int(pixels[i+3])
                if a==0 || a==255 {continue}
                for j in i..<(i+3) {pixels[j]=UInt8(clamping:(255*Int(pixels[j])+a/2)/a)}
            }
        }
        let desc=MTLTextureDescriptor.texture2DDescriptor(pixelFormat:color ? .rgba8Unorm_srgb:.rgba8Unorm,
                    width:w,height:h,mipmapped:true)
        desc.storageMode = .shared
        guard let texture=gpu.makeTexture(descriptor:desc),let queue=gpu.makeCommandQueue(),
              let cmd=queue.makeCommandBuffer(),let blit=cmd.makeBlitCommandEncoder()
        else {throw CocoaError(.fileReadTooLarge)}
        withExtendedLifetime(context){
            texture.replace(region:MTLRegionMake2D(0,0,w,h),mipmapLevel:0,withBytes:pixels,bytesPerRow:4*w)
        }
        blit.generateMipmaps(for:texture)
        blit.endEncoding()
        cmd.commit()
        cmd.waitUntilCompleted()
        if let failure=cmd.error {throw failure}
        return texture
    }
    func get() throws -> MTLTexture {
        complete.wait()
        return try result.get()
    }
}

private func probeAtlas(_ device:MTLDevice,_ bytes:Data) throws -> MTLTexture {
    let d=MTLTextureDescriptor.texture2DDescriptor(pixelFormat:.rgba16Float,width:198,height:284,mipmapped:false)
    d.storageMode = .shared
    guard let atlas=device.makeTexture(descriptor:d),bytes.count==d.width*d.height*8 else {throw CocoaError(.fileReadCorruptFile)}
    bytes.withUnsafeBytes {p in
        atlas.replace(region:MTLRegionMake2D(0,0,d.width,d.height),mipmapLevel:0,withBytes:p.baseAddress!,bytesPerRow:d.width*8)
    }
    return atlas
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
private let materialCount=12
private let allMaterials=(1<<materialCount)-1
private let blended:Set<Int>=[2,4,8,11]

// The view-projection changes continuously. A static mesh's local bounds
// are transformed once and tested against the homogeneous clip planes.
private struct Bounds {
    let center,extent:SIMD4<Float>
    init(_ positions:MTLBuffer,_ transform:simd_float4x4){
        let p=positions.contents().assumingMemoryBound(to:Float.self)
        var lo=SIMD3<Float>(repeating:.infinity),hi = -lo
        for i in stride(from:0,to:positions.length/4,by:3){
            let v=SIMD3<Float>(p[i],p[i+1],p[i+2])
            lo=simd_min(lo,v);hi=simd_max(hi,v)
        }
        center=transform*SIMD4<Float>((lo+hi)*0.5,1)
        let r=(hi-lo)*0.5
        extent=simd_abs(transform.columns.0)*r.x+simd_abs(transform.columns.1)*r.y+simd_abs(transform.columns.2)*r.z
    }
    func intersects(_ vp:simd_float4x4)->Bool {
        let r=vp.transpose.columns
        func outside(_ normal:SIMD4<Float>)->Bool {
            simd_dot(normal,center) + simd_dot(simd_abs(normal),extent) < 0
        }
        return !(outside(r.3+r.1) || outside(r.3-r.1) || outside(r.3+r.0) || outside(r.3-r.0)
                || outside(r.3+r.2) || outside(r.3-r.2))
    }
}

private final class Mesh {
    let vertices,mode,instances,count:Int
    let transparent,double:Bool
    let texture,second:MTLTexture?
    private let indexType:MTLIndexType
    private let bounds:Bounds?
    private(set) var buffers:[MTLBuffer]
    private let world:JSValue?
    private var model:simd_float4x4
    private let attributes:[(slot:Int,source:JSValue,pages:[MTLBuffer])]
    private var versions=[Float](repeating:-1,count:frameDepth)

    private static func buffer(_ object:JSValue,_ key:String,_ gpu:MTLDevice,_ size:Int?=nil) throws -> MTLBuffer {
        guard let v=object.forProperty(key),v.isObject else{throw CocoaError(.fileReadCorruptFile)}
        var result:MTLBuffer?
        bytes(v){p,n in
            if size==nil || n==size {result=gpu.makeBuffer(bytes:p,length:n,options:.storageModeShared)}
        }
        guard let result else{throw CocoaError(.fileReadCorruptFile)}
        return result
    }

    private static func map(_ object:JSValue,_ key:String,_ gpu:MTLDevice,_ blit:MTLBlitCommandEncoder) throws -> MTLTexture? {
        guard let v=object.forProperty(key),v.isObject else{return nil}
        let w=Int(object.forProperty(key=="roots" ? "rootWidth":"width").toInt32())
        let h=Int(object.forProperty(key=="roots" ? "rootHeight":"height").toInt32())
        guard (1...4096).contains(w),(1...4096).contains(h) else{throw CocoaError(.fileReadCorruptFile)}
        var out:MTLTexture?
        bytes(v){p,n in
            let channels=n/(w*h)
            guard w*h*channels==n,[1,2,4].contains(channels) else{return}
            let format:MTLPixelFormat=channels==1 ? .r8Unorm : channels==2 ? .rg8Unorm : .rgba8Unorm
            let desc=MTLTextureDescriptor.texture2DDescriptor(pixelFormat:format,width:w,height:h,mipmapped:true)
            desc.storageMode = .shared
            guard let map=gpu.makeTexture(descriptor:desc) else{return}
            map.replace(region:MTLRegionMake2D(0,0,w,h),mipmapLevel:0,withBytes:p,bytesPerRow:w*channels)
            blit.generateMipmaps(for:map)
            out=map
        }
        guard let out else{throw CocoaError(.fileReadCorruptFile)}
        object.setValue(NSNull(),forProperty:key)
        return out
    }

    init(_ obj:JSValue,_ gpu:MTLDevice,_ blit:MTLBlitCommandEncoder) throws {
        let kind=Int(obj.forProperty("mode").toInt32())
        guard (0..<materialCount).contains(kind) else{throw CocoaError(.fileReadCorruptFile)}
        mode=kind
        transparent=blended.contains(kind)
        double=obj.forProperty("double").toBool()
        if let job=obj.forProperty("upload")?.toObject() as? Texture {
            texture=try job.get()
            obj.setValue(NSNull(),forProperty:"upload")
        }else{
            guard obj.forProperty("image")?.isObject != true else{throw CocoaError(.fileReadCorruptFile)}
            texture=try Self.map(obj,"texture",gpu,blit)
        }
        second=try Self.map(obj,"roots",gpu,blit)
        let positions=try Self.buffer(obj,"pos",gpu)
        guard positions.length%12==0 else{throw CocoaError(.fileReadCorruptFile)}
        let n=positions.length/12
        vertices=n
        let pose=try Self.buffer(obj,"world",gpu,68)
        let transform=pose.contents().load(as:simd_float4x4.self)
        model=transform
        let mats=try Self.buffer(obj,"instances",gpu)
        guard mats.length%64==0 else{throw CocoaError(.fileReadCorruptFile)}
        instances=mats.length/64
        let plate=try Self.buffer(obj,"param",gpu,32)
        let uv=plate.contents().assumingMemoryBound(to:Float.self)[7]>0
        var b=[MTLBuffer](repeating:positions,count:10)
        if ![1,7,8,9].contains(kind) {b[1]=try Self.buffer(obj,"norm",gpu,12*n)}
        b[2]=try Self.buffer(obj,"rgb",gpu,(kind==3 ? 8:16)*n)
        if uv {b[3]=try Self.buffer(obj,"uv",gpu,(kind==3 ? 16:8)*n)}
        b[4]=mats
        let index=try Self.buffer(obj,"index",gpu)
        guard index.length%12==0 else{throw CocoaError(.fileReadCorruptFile)}
        count=index.length/4
        let words=UnsafeBufferPointer(start:index.contents().assumingMemoryBound(to:UInt32.self),count:count)
        guard let largest=words.max(),largest<n else{throw CocoaError(.fileReadCorruptFile)}
        if largest<=UInt16.max,let compact=gpu.makeBuffer(length:count*2,options:.storageModeShared){
            let p=compact.contents().assumingMemoryBound(to:UInt16.self)
            for i in words.indices {p[i]=UInt16(words[i])}
            b[6]=compact;indexType = .uint16
        }else{b[6]=index;indexType = .uint32}
        if [0,3,4,5,6,10].contains(kind) || (kind==9 && plate.contents().assumingMemoryBound(to:Float.self)[6]>0) {b[7]=try Self.buffer(obj,"extra",gpu,(kind==3 ? 20:32)*n)}
        if kind==3 {b[8]=try Self.buffer(obj,"sculpt",gpu)}
        b[9]=plate
        let moving=obj.forProperty("moving").toBool()
        let dynamic=obj.forProperty("dynamic").toBool()
        world=[2,3,4,6].contains(kind) ? obj.forProperty("world") : nil
        bounds=world==nil && instances==1 ? Bounds(positions,transform*mats.contents().load(as:simd_float4x4.self)) : nil
        // The retiring command buffer fences precisely the page reused
        // this frame, even if the bed has slept through several frames.
        let live=dynamic ? [0,1] : moving ? [4] : []
        let keys=["pos","norm","rgb","uv","instances","world","index","extra","sculpt","param"]
        attributes=try live.map {slot in
            var pages=[b[slot]]
            for _ in 1..<frameDepth {
                guard let page=gpu.makeBuffer(length:b[slot].length,options:.storageModeShared)
                else {throw CocoaError(.fileReadTooLarge)}
                pages.append(page)
            }
            return (slot,obj.forProperty(keys[slot])!,pages)
        }
        buffers=b
        for (i,key) in keys.enumerated() where !live.contains(i) && i != 5 {
            obj.setValue(NSNull(),forProperty:key)
        }
    }

    func refit(_ shape:JSValue,_ device:MTLDevice) throws {
        for (slot,key) in [(0,"pos"),(1,"norm"),(3,"uv")] {
            buffers[slot]=try Self.buffer(shape,key,device,buffers[slot].length)
        }
    }
    func update(_ slot:Int){
        var version:Float = -1
        if let world {
            bytes(world){p,n in
                if n==68 {
                    model=p.loadUnaligned(as:simd_float4x4.self)
                    version=p.loadUnaligned(fromByteOffset:64,as:Float.self)
                }
            }
        }
        if attributes.isEmpty || (version>=0 && versions[slot]==version){return}
        versions[slot]=version
        for (key,source,pages) in attributes {
            let dest=pages[slot]
            bytes(source){p,n in if n==dest.length {_=memcpy(dest.contents(),p,n)}}
            buffers[key]=dest
        }
    }
    func visible(_ projection:simd_float4x4)->Bool {bounds?.intersects(projection) ?? true}

    func draw(_ encoder:MTLRenderCommandEncoder,_ kit:MTLTexture){
        encoder.setCullMode(double ? .none:.back)
        for i in [0,1,2,3,4,7,8] {encoder.setVertexBuffer(buffers[i],offset:0,index:i)}
        encoder.setVertexBytes(&model,length:64,index:5)
        encoder.setVertexBytes(buffers[9].contents(),length:32,index:10)
        encoder.setFragmentBytes(buffers[9].contents(),length:32,index:3)
        encoder.setFragmentTexture(mode==3 ? kit : (texture ?? kit),index:0)
        encoder.setFragmentTexture(second ?? kit,index:6)
        encoder.drawIndexedPrimitives(type:.triangle,indexCount:count,indexType:indexType,indexBuffer:buffers[6],
                                      indexBufferOffset:0,instanceCount:instances)
    }
}

// One writer (touches), one reader (game thread). Messages are signed button
// indices and timestamps, copied directly into preallocated JS memory.
final class Inputs {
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

struct Reading {
    var charge=0.0, missed=false, resting=false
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
// Only the resolved half-float image leaves tile memory on iPhone. One
// command queue renders and reads it in order, even with frames in flight.
private struct Sensor {
    let resolved:MTLTexture
    let pass=MTLRenderPassDescriptor()
    init?(_ gpu:MTLDevice,_ target:MTLTexture,_ samples:Int) {
        func image(_ format:MTLPixelFormat,resolve:Bool=false)->MTLTexture? {
            let d=MTLTextureDescriptor.texture2DDescriptor(pixelFormat:format,width:target.width,height:target.height,mipmapped:false)
            d.usage=resolve ? [.renderTarget,.shaderRead]:.renderTarget
            d.storageMode = .private
            if !resolve {
                #if os(iOS) && !targetEnvironment(simulator)
                d.storageMode = .memoryless
                #endif
                if samples>1 {d.textureType = .type2DMultisample;d.sampleCount=samples}
            }
            return gpu.makeTexture(descriptor:d)
        }
        guard let surface=image(.rgba16Float,resolve:true),let depth=image(.depth32Float) else{return nil}
        resolved=surface
        let color=pass.colorAttachments[0]!
        color.loadAction = .clear
        color.clearColor=MTLClearColorMake(0.83,0.77,0.69,1)
        if samples>1 {
            guard let multisample=image(.rgba16Float) else{return nil}
            color.texture=multisample
            color.resolveTexture=surface
            color.storeAction = .multisampleResolve
        } else {
            color.texture=surface
            color.storeAction = .store
        }
        pass.depthAttachment.texture=depth
        pass.depthAttachment.loadAction = .clear
        pass.depthAttachment.clearDepth=1
        pass.depthAttachment.storeAction = .dontCare
    }
}

final class Simulation {
    private var sensor:Sensor?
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
    let samples:Int
    let queue:MTLCommandQueue
    private struct Pipelines {
        let surfaces:[MTLRenderPipelineState]
        let femaleBody:MTLRenderPipelineState
        let camera:MTLRenderPipelineState

        func surface(_ mode:Int,for athlete:Gymnast)->MTLRenderPipelineState {
            mode==3 && athlete == .female ? femaleBody:surfaces[mode]
        }
    }
    private var pipelines:Pipelines?
    let depth:MTLDepthStencilState
    var context:JSContext!
    private var meshes=[Mesh]()
    private var roomMeshes=[Mesh]()
    private var refreshRoom=false
    private var padTint=SIMD4<Float>.zero
    private var leg:MTLTexture!
    private var lighting:MTLTexture!
    private var gymnast:Gymnast = .male
    private var outfit:NativeArena!
    private let transparentDepth:MTLDepthStencilState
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
        samples=device.supportsTextureSampleCount(4) ? 4:1
        queue=device.makeCommandQueue()!
        let z=MTLDepthStencilDescriptor()
        z.depthCompareFunction = .lessEqual
        z.isDepthWriteEnabled=true
        depth=device.makeDepthStencilState(descriptor:z)!
        z.isDepthWriteEnabled=false
        transparentDepth=device.makeDepthStencilState(descriptor:z)!
    }
    // Compile while the poster is visible. A quick tap on Play can load
    // the scene and textures concurrently. Only the compiler queue touches
    // this cache, and a changed shader on Fast Refresh gets a fresh library.
    private let compiler=DispatchQueue(label:"Tramped.materials",qos:.userInitiated)
    private var compiled:(source:Data,states:Pipelines)?
    func prepareMaterials(_ source:Data){
        compiler.async { [self] in _=try? materials(source) }
    }
    private func materials(_ source:Data) throws -> Pipelines {
        if let compiled,compiled.source==source {return compiled.states}
        guard let shader=String(data:source,encoding:.utf8) else{throw CocoaError(.fileReadCorruptFile)}
        let lib=try gpu.makeLibrary(source:shader,options:nil)
        let spec=MTLRenderPipelineDescriptor()
        spec.colorAttachments[0].pixelFormat = .rgba16Float
        spec.rasterSampleCount=samples
        // Opaque geometry can use tile-based hidden surface removal.
        // Blend the woven beds, fringe and floor contact after opaque surfaces.
        spec.depthAttachmentPixelFormat = .depth32Float
        spec.colorAttachments[0].sourceRGBBlendFactor = .sourceAlpha
        spec.colorAttachments[0].destinationRGBBlendFactor = .oneMinusSourceAlpha
        let values=MTLFunctionConstantValues()
        spec.colorAttachments[0].sourceAlphaBlendFactor = .one
        spec.colorAttachments[0].destinationAlphaBlendFactor = .oneMinusSourceAlpha
        // Specialize the cloth shader once per body. Its two fabric models
        // need different maps and pattern calculations on every covered pixel.
        func surface(_ mode:Int,female:Bool=false) throws -> MTLRenderPipelineState {
            var id=Int32(mode)
            values.setConstantValue(&id,type:.int,index:0)
            spec.vertexFunction=try lib.makeFunction(name:"project",constantValues:values)
            var fitted=female
            values.setConstantValue(&fitted,type:.bool,index:1)
            spec.fragmentFunction=try lib.makeFunction(name:"shade",constantValues:values)
            spec.colorAttachments[0].isBlendingEnabled=blended.contains(mode)
            // Wisps soften the cast mask, while nylon and floor decals
            // blend into the room without labelling themselves as limbs.
            spec.colorAttachments[0].sourceAlphaBlendFactor = mode==4 ? .zero:.one
            return try gpu.makeRenderPipelineState(descriptor:spec)
        }
        let photo=MTLRenderPipelineDescriptor()
        photo.vertexFunction=lib.makeFunction(name:"throughLens")
        photo.fragmentFunction=lib.makeFunction(name:"photograph")
        photo.colorAttachments[0].pixelFormat = .bgra8Unorm
        let surfaces=try (0..<materialCount).map {try surface($0)}
        let femaleBody=try surface(3,female:true)
        let materials=try Pipelines(surfaces:surfaces,femaleBody:femaleBody,camera:gpu.makeRenderPipelineState(descriptor:photo))
        compiled=(source,materials)
        return materials
    }
    func load(_ game:GameArchive,athlete:Gymnast,arena:String?,kit:NativeArena?=nil,allowProfile:Bool=true){
        let begin=CACurrentMediaTime()
        previous?.waitUntilCompleted()
        previous=nil
        var prepared = PreparedStream.start(gpu,game,athlete)
        defer { prepared.removeAll() }
        gymnast=athlete
        outfit=kit ?? game.index.catalog[0]
        artMaps=game.index.maps
        let knees=Texture(gpu,artMaps[3])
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
        context.exceptionHandler={ [weak self] _, ex in self?.error=ex?.toString() ?? "Game error" }
        context.evaluateScript("globalThis.console={warn(){},log(){},error(){}};globalThis.performance={now:()=>Date.now()};")
        let solve: @convention(block) (JSValue) -> Void = { v in
            bytes(v){ p,n in stepBed(p,Int32(n/8)) }
        }
        context.setObject(solve,forKeyedSubscript:"arenaStep" as NSString)
        let feet: @convention(block) (JSValue) -> Void = { v in bytes(v){ p,n in support(p,Int32(n/8)) } }
        context.setObject(feet,forKeyedSubscript:"arenaSupport" as NSString)
        let mass: @convention(block) (JSValue) -> Void = { v in bytes(v){ p,n in massProperties(p,Int32(n/8)) } }
        context.setObject(mass,forKeyedSubscript:"arenaMass" as NSString)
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
        let texture: @convention(block) (Int,Int,[Int]) -> AnyObject? = { [gpu] offset,length,tile in
            guard offset>=32,offset<=data.count,length>0,length<=data.count-offset else{return nil}
            var patch:Texture.Patch?
            if !tile.isEmpty {
                guard tile.count==4,tile[0]>=32,tile[0]<=data.count,tile[1]>0,tile[1]<=data.count-tile[0] else{return nil}
                patch=(data[tile[0]..<(tile[0]+tile[1])],tile[2],tile[3])
            }
            return Texture(gpu,data[offset..<(offset+length)],color:true,patch:patch)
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
        let normals: @convention(block) (JSValue,Int) -> Bool = { stream,vertices in
            var ok=false
            bytes(stream){p,n in ok=castNormals(p,n,vertices)==1}
            return ok
        }
        context.setObject(normals,forKeyedSubscript:"arenaCastNormals" as NSString)
        let fit: @convention(block) (JSValue) -> Double = { v in
            var result=Double.nan
            bytes(v){p,n in result=fitBed(p,Int32(n/8))}
            return result
        }
        context.setObject(fit,forKeyedSubscript:"arenaFit" as NSString)
        context.setObject(mesh,forKeyedSubscript:"arenaMesh" as NSString)
        if verify && allowProfile && (ProcessInfo.processInfo.arguments.contains("--profile-motion") || ProcessInfo.processInfo.arguments.contains("--bench-render")){
            context.evaluateScript("globalThis.profileMotion=true")
            print("Running shape and twist test");fflush(stdout)
        }
        let trace=verify && ProcessInfo.processInfo.arguments.contains("--trace-frames")
        if trace {context.evaluateScript("globalThis.traceCosts=true")}
        context.setObject(athlete.rawValue,forKeyedSubscript:"athlete" as NSString)
        context.setObject(outfit.id,forKeyedSubscript:"initialLeotard" as NSString)
        if let arena {context.setObject(arena,forKeyedSubscript:"initialArena" as NSString)}
        #if SCENE_CHECK
        context.evaluateScript("globalThis.inspectCast=(_,surface)=>globalThis.subject=surface")
        #endif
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
            leg=try knees.get()
            lighting=try probeAtlas(gpu,game.index.lighting)
            try bindPrint()
            selectArena(arena ?? "gym")
            if verify {
                print("Graphics",revision,"fabric",fabric.width,fabric.height,"fiber",fiber.width,fiber.height)
                print("Metal atlas bytes",fabric.allocatedSize+fiber.allocatedSize,"formats",fabric.pixelFormat.rawValue,fiber.pixelFormat.rawValue)
                fflush(stdout)
            }
            pipelines=try compiler.sync {try self.materials(game.index.shader)}
            if verify {print("Scene and Metal ready ms",Int((CACurrentMediaTime()-begin)*1000));fflush(stdout)}
        }catch{self.error=error.localizedDescription}
    }
    #if SCENE_CHECK
    // Read the actual draw buffers, including any active neckline refit.
    func inspect(_ encoder:MTLComputeCommandEncoder)->Int {
        let body=meshes.first {$0.mode==3}!
        for slot in [0,1,2,7,8] {encoder.setBuffer(body.buffers[slot],offset:0,index:slot)}
        bytes(light){p,n in encoder.setBytes(p,length:n,index:9)}
        return body.vertices
    }
    #endif

    func selectAthlete(_ choice:Gymnast){
        guard error.isEmpty,context.objectForKeyedSubscript("selectAthlete")?.call(withArguments:[choice.rawValue])?.toBool()==true else{return}
        meshes.removeAll()
        gymnast=choice
        do {
            fiber=try Texture(gpu,artMaps[choice == .female ? 2:1]).get()
            try bindPrint()
        }catch{self.error=error.localizedDescription}
    }

    private func bindPrint() throws {
        let file=gymnast == .female ? outfit.femaleFabric : outfit.fabric
        leotard=try file.map { try Texture(gpu,$0,color:true).get() }
    }

    // A new women's cut changes the geometry at the neck as well as the
    // texture. Refit only the affected buffers and preserve the active run.
    func selectLeotard(_ choice:NativeArena?){
        guard error.isEmpty,let choice,choice.id != outfit.id else{return}
        outfit=choice
        let shape=context.objectForKeyedSubscript("selectLeotard")?.call(withArguments:[choice.id])
        do {
            if gymnast == .female,let body=meshes.first(where:{$0.mode==3}) {
                guard let shape,shape.isObject else {throw CocoaError(.fileReadCorruptFile)}
                try body.refit(shape,gpu)
            }
            try bindPrint()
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
        guard let pipelines else {error="Missing Metal materials";return}
        var projection=matrix_identity_float4x4
        bytes(vp){p,_ in projection=p.loadUnaligned(as:simd_float4x4.self)}
        if update {
            let slot=frames%slots.count
            for mesh in meshes {mesh.update(slot)}
        }
        let target=pass.colorAttachments[0].texture!
        if sensor?.resolved.width != target.width || sensor?.resolved.height != target.height {
            sensor=Sensor(gpu,target,samples)
        }
        guard let sensor else {error="Could not allocate the camera surface";return}
        let encoder=cmd.makeRenderCommandEncoder(descriptor:sensor.pass)!
        encoder.setDepthStencilState(depth)
        encoder.setVertexBytes(&projection,length:64,index:6)
        // Frame has 52 float4s followed by 48 dual quaternions.
        let frameBytes=(208+48*8)*4
        bytes(light){p,n in
            precondition(n==frameBytes+124*4)
            encoder.setVertexBytes(p,length:frameBytes,index:9)
            encoder.setFragmentBytes(p,length:frameBytes,index:1)
        }
        encoder.setFragmentTexture(fiber,index:2)
        encoder.setFragmentBytes(&padTint,length:16,index:2)
        encoder.setFragmentTexture(fabric,index:1)

        encoder.setFragmentTexture(leg,index:3)
        encoder.setFragmentTexture(lighting,index:4)
        encoder.setFragmentTexture(roomMeshes.first?.texture,index:5)
        encoder.setFrontFacing(.counterClockwise)
        var material = -1
        func draw(_ m:Mesh) {
            guard mask & (1 << m.mode) != 0,m.visible(projection) else{return}
            if material != m.mode {
                material=m.mode
                encoder.setRenderPipelineState(pipelines.surface(material,for:gymnast))
            }
            m.draw(encoder,leotard ?? fabric)
        }
        for m in meshes where !m.transparent {draw(m)}
        for m in roomMeshes where !m.transparent {draw(m)}
        encoder.setDepthStencilState(transparentDepth)
        for m in roomMeshes where m.transparent {draw(m)}
        for m in meshes where m.transparent {draw(m)}
        encoder.endEncoding()
        pass.colorAttachments[0].loadAction = .dontCare
        let camera=cmd.makeRenderCommandEncoder(descriptor:pass)!
        camera.setRenderPipelineState(pipelines.camera)
        camera.setFragmentTexture(sensor.resolved,index:0)
        bytes(light){p,n in
            let exposure=p.advanced(by:frameBytes)
            camera.setVertexBytes(exposure,length:124*4,index:0)
            camera.setFragmentBytes(exposure,length:124*4,index:0)
        }
        camera.drawPrimitives(type:.triangle,vertexStart:0,vertexCount:3)
        camera.endEncoding()
    }
    // The benchmark and the device pass through the same lens pipeline.
    func offscreenPass(width:Int,height:Int,readable:Bool=false)->MTLRenderPassDescriptor {
        let d=MTLTextureDescriptor.texture2DDescriptor(pixelFormat:.bgra8Unorm,width:width,height:height,mipmapped:false)
        d.usage = .renderTarget
        d.storageMode=readable ? .shared:.private
        let pass=MTLRenderPassDescriptor()
        pass.colorAttachments[0].texture=gpu.makeTexture(descriptor:d)!
        pass.colorAttachments[0].storeAction = .store
        return pass
    }
    func runBenchmark(){
        guard verify,error.isEmpty,ProcessInfo.processInfo.arguments.contains("--bench-render") else{return}
        bench=true
        defer {bench=false}
        // Full native game area on iPhone 12 Pro. Preserve sRGB, depth, bed
        // blending, every mesh, and the final color store on each iteration.
        let width=1170,height=1860
        let pass=offscreenPass(width:width,height:height)
        let options=ProcessInfo.processInfo.arguments
        let hz=options.contains("--bench-60") ? 60.0 : options.contains("--bench-120") ? 120.0 : 240.0
        let rounds=options.contains("--bench-long") ? (hz==60 ? 10:20):4
        print("Bench start",gpu.name,width,height,"samples",samples,"zoom 1.2","replay Hz",Int(hz),"thermal",ProcessInfo.processInfo.thermalState.rawValue)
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
            for (name,mask) in [("clear",0),("walls",2),("floor",128),("seats",512),
                                ("steel",1),("pads",32),("bed",4),("cast",8),("hair",80),("decks",1024),
                                ("athlete",88),("room",3970),("trampoline",293)]{
                measure(name,mask,48)
            }
            measure("full-end",allMaterials,96)
        }
        print("Bench complete",sample,"frames");fflush(stdout)
    }
    func frame(_ time:Double,_ surface:CAMetalDrawable?,_ pass:MTLRenderPassDescriptor,_ magnification:Double)->Reading? {
        if !error.isEmpty {return nil}
        guard let ctx=context,pipelines != nil,let cmd=queue.makeCommandBuffer(),let target=pass.colorAttachments[0].texture else{return nil}
        let aspect=Double(target.width)/Double(target.height)
        let start=verify ? CACurrentMediaTime():0
        inputs.drain(events)
        let info=tick.call(withArguments:[time,aspect,magnification,target.height])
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
            print("Metal view",target.width,target.height,"samples",samples,"athlete vertices",meshes.filter{(3...6).contains($0.mode) && $0.mode != 5}.reduce(0){$0+$1.vertices})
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
