import Foundation
import zlib
#if canImport(UIKit)
import UIKit
#endif

enum Gymnast: String, CaseIterable {
    case male, female

    static let key = "tramped.athlete.v1"
    static var current: Self {
        Self(rawValue: UserDefaults.standard.string(forKey: key) ?? "") ?? .male
    }
}

final class NativeArena: Decodable, Identifiable {
    let id: String
    let city: String
    let year: Int?
    let venue: String
    let series: String?
    let winner: String?
    let team: String?
    let swatch: Data
    let femaleSwatch: Data
    let fabric: Data?
    let femaleFabric: Data
    let winnerFemale: String?
    let teamFemale: String?

    func winner(for athlete: Gymnast) -> String? {
        athlete == .female ? winnerFemale : winner
    }
    func team(for athlete: Gymnast) -> String? {
        athlete == .female ? teamFemale : team
    }

    private let art: Data?

    var leotardName: String { winner == nil ? "Tramped" : title }

    var title: String {
        year.map { "\(city) \($0)" } ?? city
    }

    #if canImport(UIKit)
    private(set) lazy var badge: UIImage? = {
        art.flatMap { UIImage(data: $0) }
    }()

    // Keep small strip icons. Only the selected design needs a full image.
    private static func thumbnail(_ data: Data) -> UIImage? {
        guard let image = UIImage(data: data) else { return nil }
        return image.preparingThumbnail(of: CGSize(width: 144, height: 180)) ?? image
    }
    private lazy var original = Self.thumbnail(swatch)
    private lazy var fitted = Self.thumbnail(femaleSwatch)

    func garment(_ athlete: Gymnast, fullSize: Bool) -> UIImage? {
        let female = athlete == .female
        if fullSize { return UIImage(data: female ? femaleSwatch : swatch) }
        return female ? fitted : original
    }

    #endif

    static let leotardKey = "tramped.leotard.v1"
    static let selectionKey = "tramped.arena.v1"

    static func badgeKey(_ id: String) -> String {
        "tramped.badges.v1." + id
    }

    var earned: Bool {
        UserDefaults.standard.string(forKey: Self.badgeKey(id)) == "1"
    }
}

// The Metro asset holds the game program, geometry and original image bytes.
// The small JSON index uses [offset, byte count] wherever the model expects
// Data. Slices keep the file mapping alive without loading the entire atlas.
struct GameArchive {
    struct Index: Decodable {
        let signature: String
        let maps: [Data]
        let lighting: Data
        let shader: Data
        let notices: String
        let catalog: [NativeArena]
        let source: Data
        let sourceBytes: Int
        let warm: [String:[[Int]]]?
        let previewStats: Bool?
    }

    let bytes: Data
    let index: Index

    init(_ game: [String: String]) throws {
        #if canImport(ExpoModulesCore)
        guard let json = game["index"] else { throw CocoaError(.fileReadCorruptFile) }
        #if DEBUG
        guard let uri = game["asset"], let url = URL(string: uri) else { throw CocoaError(.fileNoSuchFile) }
        #else
        // Resolve inside the signed bundle, avoiding /var and /private/var aliases.
        let url = Bundle.main.bundleURL.appendingPathComponent("assets/game.generated.bin")
        #endif
        #else
        guard let manifest = Bundle.main.url(forResource: "game.generated", withExtension: "json"),
              let url = Bundle.main.url(forResource: "game.generated", withExtension: "bin")
        else { throw CocoaError(.fileNoSuchFile) }
        let json = try String(contentsOf: manifest, encoding: .utf8)
        #endif
        try self.init(json: json, bytes: Data(contentsOf: url, options: .mappedIfSafe))
    }

    init(json: String, bytes: Data) throws {
        let decoder = JSONDecoder()
        decoder.dataDecodingStrategy = .custom { decoder in
            let range = try [Int](from: decoder)
            guard range.count == 2, range[0] >= 32, range[0] <= bytes.count,
                  range[1] > 0, range[1] <= bytes.count - range[0] else {
                throw CocoaError(.fileReadCorruptFile)
            }
            return bytes[range[0]..<(range[0] + range[1])]
        }
        let index = try decoder.decode(Index.self, from: Data(json.utf8))
        guard bytes.prefix(32).elementsEqual(index.signature.utf8), index.maps.count == 4,
              index.lighting.count == 198*284*8, index.catalog.first?.id == "gym",
              !index.catalog.isEmpty, (1...16_777_216).contains(index.sourceBytes) else {
            throw CocoaError(.fileReadCorruptFile)
        }
        self.index = index
        self.bytes = bytes
    }

    func program() throws -> String {
        var buffer = Data(count: index.sourceBytes)
        var count = uLongf(index.sourceBytes)
        let status = buffer.withUnsafeMutableBytes { destination in
            index.source.withUnsafeBytes { source in
                uncompress(destination.bindMemory(to: Bytef.self).baseAddress!, &count,
                           source.bindMemory(to: Bytef.self).baseAddress!, uLong(source.count))
            }
        }
        guard status == Z_OK, count == index.sourceBytes, let js = String(data: buffer, encoding: .utf8)
        else { throw CocoaError(.fileReadCorruptFile) }
        return js
    }
}
