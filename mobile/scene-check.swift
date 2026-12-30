// Runs the production Metal pipelines and JavaScriptCore on macOS without
// substituting a second renderer. Pass a directory to keep reference frames.
import Foundation
import MetalKit
import ImageIO
import JavaScriptCore
import UniformTypeIdentifiers

@main
struct SceneCheck {
    static func capture(_ surface:MTLTexture,_ name:String) throws {
        guard CommandLine.arguments.count>1,!CommandLine.arguments[1].hasPrefix("--") else{return}
        let path=URL(fileURLWithPath:CommandLine.arguments[1]).appendingPathComponent(name+".png")
        let w=surface.width,h=surface.height
        let info=CGBitmapInfo.byteOrder32Little.rawValue|CGImageAlphaInfo.premultipliedFirst.rawValue
        let context=CGContext(data:nil,width:w,height:h,bitsPerComponent:8,bytesPerRow:w*4,
                              space:CGColorSpace(name:CGColorSpace.sRGB)!,bitmapInfo:info)!
        surface.getBytes(context.data!,bytesPerRow:w*4,from:MTLRegionMake2D(0,0,w,h),mipmapLevel:0)
        let image=context.makeImage()!
        let output=CGImageDestinationCreateWithURL(path as CFURL,UTType.png.identifier as CFString,1,nil)!
        CGImageDestinationAddImage(output,image,nil)
        precondition(CGImageDestinationFinalize(output))
    }

    // Read the final color attachment after the camera pass. Sample the
    // whole frame so a successful encoder with a blank output also fails.
    static func sample(_ surface:MTLTexture)->[UInt32] {
        let w=surface.width,h=surface.height
        var pixels=[UInt32](repeating:0,count:w*h)
        pixels.withUnsafeMutableBytes {
            surface.getBytes($0.baseAddress!,bytesPerRow:w*4,from:MTLRegionMake2D(0,0,w,h),mipmapLevel:0)
        }
        var values=[UInt32]()
        for y in stride(from:8,to:h,by:16) {
            for x in stride(from:8,to:w,by:16) {values.append(pixels[y*w+x] & 0xffffff)}
        }
        precondition(Set(values).count>100,"Expected a detailed game image")
        return values
    }

    // Evaluate the shipped Metal deformation on the same buffers bound for
    // drawing. Compare to web/cast/palette.js, including the corrective rows.
    static let probe="""
    kernel void readCast(uint i [[thread_position_in_grid]],
        const device packed_float3 *pos [[buffer(0)]],
        const device packed_float3 *norm [[buffer(1)]],
        const device ushort4 *weights [[buffer(2)]],
        device float4 *out [[buffer(3)]],
        const device Binding *binding [[buffer(7)]],
        const device short4 *samples [[buffer(8)]],
        constant Frame &frame [[buffer(9)]]){
        float3 p=pos[i],n=norm[i];
        deform(p,n,binding[i],float4(weights[i])/65535.,samples,frame);
        out[i]=float4(p,length(n));
    }
    """
    static func compare(_ engine:Simulation,_ state:MTLComputePipelineState) throws {
        let cmd=engine.queue.makeCommandBuffer()!
        let encoder=cmd.makeComputeCommandEncoder()!
        encoder.setComputePipelineState(state)
        let count=engine.inspect(encoder)
        let out=engine.gpu.makeBuffer(length:count*16,options:.storageModeShared)!
        encoder.setBuffer(out,offset:0,index:3)
        encoder.dispatchThreads(MTLSize(width:count,height:1,depth:1),
                                threadsPerThreadgroup:MTLSize(width:state.threadExecutionWidth,height:1,depth:1))
        encoder.endEncoding()
        cmd.commit()
        let result=engine.context.evaluateScript("""
        (()=>{
          const g=subject.geometry,p=subject.position.clone(),cast=subject.userData.cast
          const n=g.attributes.position.count
          const xyz=new Float32Array(3*n)
          for(let i=0;i<n;i++)cast.point(g,i,p).toArray(xyz,3*i)
          return xyz
        })()
        """)!
        cmd.waitUntilCompleted()
        if let error=cmd.error {throw error}
        let actual=out.contents().assumingMemoryBound(to:SIMD4<Float>.self)
        let ctx=engine.context.jsGlobalContextRef!
        let object=JSValueToObject(ctx,result.jsValueRef,nil)!
        precondition(JSObjectGetTypedArrayByteLength(ctx,object,nil)==12*count)
        let expected=JSObjectGetTypedArrayBytesPtr(ctx,object,nil)!.assumingMemoryBound(to:Float.self)
        var peak:Float=0
        withExtendedLifetime(result){
            for i in 0..<count {
                let q=actual[i]
                let p=SIMD3<Float>(expected[3*i],expected[3*i+1],expected[3*i+2])
                let error=simd_distance(p,SIMD3<Float>(q.x,q.y,q.z))
                precondition(abs(q.w-1)<0.0001 && error.isFinite,"Non-unit normal or invalid position")
                peak=max(peak,error)
            }
        }
        print("Web vs Metal",count,"vertices, max error",peak,"m")
        precondition(peak<0.00001)
    }

    static func main() throws {
        guard let gpu=MTLCreateSystemDefaultDevice() else {throw CocoaError(.featureUnsupported)}
        let game=try GameArchive(json:String(contentsOfFile:"game.generated.json",encoding:.utf8),
                                 bytes:Data(contentsOf:URL(fileURLWithPath:"game.generated.bin"),options:.mappedIfSafe))
        let library=try gpu.makeLibrary(source:String(decoding:game.index.shader,as:UTF8.self)+"\n"+probe,options:nil)
        let state=try gpu.makeComputePipelineState(function:library.makeFunction(name:"readCast")!)
        let engine=Simulation(gpu)
        engine.prepareMaterials(game.index.shader)
        engine.load(game,athlete:.male,arena:"gym")
        func requireScene() {
            if !engine.error.isEmpty {print("Scene error",engine.error);fflush(stdout);exit(1)}
        }
        requireScene()
        let pass=engine.offscreenPass(width:860,height:1448,readable:true)
        let color=pass.colorAttachments[0].resolveTexture ?? pass.colorAttachments[0].texture!
        let catalog=Dictionary(uniqueKeysWithValues:game.index.catalog.map {($0.id,$0)})
        for i in 0...360 {
            try autoreleasepool {
                if i==40 {engine.selectArena("nanjing-2026");engine.selectAthlete(.female);engine.selectLeotard(catalog["sofia-2022"])}
                if i==180 {engine.selectLeotard(catalog["pamplona-2025"])}
                if i==220 {engine.selectArena("tokyo-2019");engine.selectAthlete(.male)}
                if i==330 {engine.selectLeotard(catalog["gym"]);engine.selectArena("gym")}
                requireScene()
                _=engine.frame(1000+Double(i)*1000/60,nil,pass,1.2)
                requireScene()
                guard let cmd=engine.previous else{throw CocoaError(.featureUnsupported)}
                if [0,38,43,90,121,170,187,215,225,275,309,360].contains(i){
                    cmd.waitUntilCompleted()
                    if let error=cmd.error {throw error}
                    try compare(engine,state)
                    try capture(color,"shot-\(i)")
                    print("Rendered",i,engine.stats[0],(cmd.gpuEndTime-cmd.gpuStartTime)*1000)
                }
            }
        }
        precondition(engine.frames==361)
        let settled=engine.stats
        let now=1000+Double(360)*1000/60
        var peak=0,prints=0
        for athlete in [Gymnast.male,.female] {
            engine.selectAthlete(athlete)
            var images=Set<[UInt32]>()
            for venue in game.index.catalog {
                try autoreleasepool {
                    engine.selectArena(venue.id)
                    engine.selectLeotard(venue)
                    _=engine.frame(now,nil,pass,1.2)
                    requireScene()
                    precondition(engine.stats==settled,"A wardrobe or room change affected the run")
                    engine.previous!.waitUntilCompleted()
                    if let error=engine.previous!.error {throw error}
                    precondition(images.insert(sample(color)).inserted,"Repeated image at "+venue.id)
                    peak=max(peak,gpu.currentAllocatedSize)
                    prints+=1
                }
            }
        }
        precondition(prints==42)
        let landscape=engine.offscreenPass(width:1448,height:860,readable:true)
        for target in [landscape,pass] {
            _=engine.frame(now,nil,target,1.2)
            requireScene()
            precondition(engine.stats==settled,"Rotation advanced the simulation")
            engine.previous!.waitUntilCompleted()
            if let error=engine.previous!.error {throw error}
            let surface=target.colorAttachments[0].texture!
            _=sample(surface)
            try capture(surface,"rotate-\(surface.width)")
        }
        print("Metal scene passed on",gpu.name,prints,"room and kit combinations, peak",peak/1048576,"MiB on Metal")
    }
}
