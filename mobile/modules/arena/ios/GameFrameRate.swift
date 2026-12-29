import Foundation

enum GameFrameRate:Int {
    case standard=60, high=120

    init(maximum:Int,lowPower:Bool,thermal:ProcessInfo.ThermalState){
        let cool=thermal == .nominal || thermal == .fair
        self=maximum>=120 && !lowPower && cool ? .high:.standard
    }

    // Halfway between a single refresh and a missed refresh, in milliseconds.
    var lateInterval:Double {1500/Double(rawValue)}
}
