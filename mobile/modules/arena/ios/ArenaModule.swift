#if canImport(ExpoModulesCore)
import ExpoModulesCore
#endif
import UIKit
import MetalKit
import simd
import JavaScriptCore
import SwiftUI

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
        // The Metal sensor resolves 4x HDR and converts to display sRGB.
        screen.colorPixelFormat = .bgra8Unorm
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
        let initialLeotard=selectedLeotard
        generation+=1
        let current=generation
        worker.async { [weak self,engine] in
            let benchmark=engine.verify && ProcessInfo.processInfo.arguments.contains("--bench-render")
            engine.load(game,athlete:athlete,arena:initial?.id)
            if benchmark {
                engine.selectLeotard(initialLeotard)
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
        if pendingGame==nil {worker.async { [engine] in engine.selectLeotard(choice) }}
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
