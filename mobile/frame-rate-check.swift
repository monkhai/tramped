import Foundation

@main struct FrameRateCheck {
    static func main() throws {
        for maximum in [60,120] {
            for thermal in [ProcessInfo.ThermalState.nominal,.fair,.serious,.critical] {
                for saving in [false,true] {
                    let rate=GameFrameRate(maximum:maximum,lowPower:saving,thermal:thermal)
                    let limited=maximum==60 || saving || thermal == .serious || thermal == .critical
                    precondition(rate.rawValue == (limited ? 60:120))
                    let period=1000/Double(rate.rawValue)
                    precondition(period < rate.lateInterval && rate.lateInterval < 2*period)
                }
            }
        }
        let key="CADisableMinimumFrameDurationOnPhone"
        for path in ["release/Info.plist","dmt/Info.plist"] {
            let data=try Data(contentsOf:URL(fileURLWithPath:path))
            let info=try PropertyListSerialization.propertyList(from:data,format:nil) as? [String:Any]
            precondition(info?[key] as? Bool == true)
        }
        let data=try Data(contentsOf:URL(fileURLWithPath:"app.json"))
        let app=try JSONSerialization.jsonObject(with:data) as? NSDictionary
        precondition(app?.value(forKeyPath:"expo.ios.infoPlist."+key) as? Bool == true)
        print("60 and 120 Hz, Low Power Mode, thermal limits, late frames and iPhone opt-in passed")
    }
}
