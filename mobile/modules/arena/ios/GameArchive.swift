import Foundation
import zlib

// The Metro asset holds the game program, geometry and original image bytes.
// The small JSON index uses [offset, byte count] wherever the model expects
// Data. Slices keep the file mapping alive without loading the entire atlas.
struct GameArchive {
    struct Index: Decodable {
        let signature: String
        let maps: [Data]
        let shader: Data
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
        guard bytes.prefix(32).elementsEqual(index.signature.utf8), index.maps.count == 3,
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
