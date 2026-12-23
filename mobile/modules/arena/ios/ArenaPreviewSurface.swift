import SwiftUI

enum ArenaPreviewSport: String {
    case trampoline
    case doubleMini = "dmt"
}

// The square cutout covers 3.6 m of the same camera as the 7.2 m
// landscape or 12 m portrait room. Match UIImageView's aspect-fill crop.
// A single small cutout stays put while the rooms scroll underneath.
struct PreviewAthlete: View {
    let leotard: NativeArena
    let athlete: Gymnast
    let sport: ArenaPreviewSport
    let wide: Bool

    var body: some View {
        GeometryReader { geometry in
            let size = geometry.size
            let height = max(size.height, size.width * (wide ? 0.5 : 1792.0 / 828.0))
            let side = height * (wide ? 0.5 : 0.3)
            let layer = athlete == .female ? "female" : "athlete"
            if let image = TrampedArtwork.image("\(leotard.id)-\(sport.rawValue)-\(layer)", type: "webp") {
                Image(uiImage: image).resizable()
                    .frame(width: side, height: side)
                    .position(x: size.width / 2, y: size.height / 2)
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

// Keep only the equipped picture between visits. While browsing, also
// prepare the adjacent venues and the other apparatus at the current venue.
@MainActor
final class ArenaPreviewImages {
    private var images: [String: UIImage] = [:]
    private var wanted = Set<String>()
    var didPrepare: (() -> Void)?
    private let queue = DispatchQueue(label: "tramped.arena-previews", qos: .userInitiated)

    private static func name(_ arena: NativeArena, _ sport: ArenaPreviewSport, wide: Bool) -> String {
        "\(arena.id)-\(sport.rawValue)-\(wide ? "landscape" : "portrait")"
    }

    func image(_ arena: NativeArena, sport: ArenaPreviewSport, wide: Bool, required: Bool) -> UIImage? {
        let key = Self.name(arena, sport, wide: wide)
        return images[key] ?? (required ? TrampedArtwork.image(key, type: "webp") : nil)
    }

    func prepare(_ arenas: [NativeArena], index: Int, wide: Bool, sport: ArenaPreviewSport?) {
        var names = [Self.name(arenas[index], .trampoline, wide: wide)]
        if let sport {
            names.append(Self.name(arenas[index], .doubleMini, wide: wide))
            for step in [-1, 1] {
                let neighbor = arenas[(index + step + arenas.count) % arenas.count]
                names.append(Self.name(neighbor, sport, wide: wide))
            }
        }
        let next = Set(names)
        guard wanted != next else { return }
        let added = names.filter { !wanted.contains($0) }
        let retired = wanted.subtracting(next).compactMap { images.removeValue(forKey: $0) }
        wanted = next
        queue.async { [weak self] in
            // Release retired pixel buffers off the main thread after the page swap.
            defer { withExtendedLifetime(retired) {} }
            for key in added {
                guard let source = TrampedArtwork.image(key, type: "webp") else { continue }
                let prepared = source.preparingForDisplay() ?? source
                DispatchQueue.main.async { [weak self] in
                    guard let self, self.wanted.contains(key) else { return }
                    self.images[key] = prepared
                    self.didPrepare?()
                }
            }
        }
    }
}

struct ArenaPreviewSurface: UIViewRepresentable {
    let arenas: [NativeArena]
    let images: ArenaPreviewImages
    let sport: ArenaPreviewSport
    @Binding var index: Int

    func makeUIView(context: Context) -> ArenaPager {
        ArenaPager(arenas: arenas, images: images, index: index, sport: sport) { index = $0 }
    }

    func updateUIView(_ view: ArenaPager, context: Context) {
        view.select(index: index, sport: sport)
    }
}

final class ArenaPager: UIScrollView, UIScrollViewDelegate {
    private let arenas: [NativeArena]
    private let images: ArenaPreviewImages
    private let selected: (Int) -> Void
    private var index: Int
    private var sport: ArenaPreviewSport
    private var pageSize = CGSize.zero
    private let pictures = (0..<3).map { _ in UIImageView() }

    init(arenas: [NativeArena], images: ArenaPreviewImages, index: Int,
         sport: ArenaPreviewSport, selected: @escaping (Int) -> Void) {
        self.arenas = arenas
        self.images = images
        self.index = index
        self.sport = sport
        self.selected = selected
        super.init(frame: .zero)
        contentInsetAdjustmentBehavior = .never
        showsHorizontalScrollIndicator = false
        scrollsToTop = false
        isPagingEnabled = true
        isScrollEnabled = arenas.count > 1
        bounces = false
        for image in pictures {
            let page = UIView()
            page.clipsToBounds = true
            image.contentMode = .scaleAspectFill
            page.addSubview(image)
            addSubview(page)
        }
        images.didPrepare = { [weak self] in self?.fillMissingPictures() }
        delegate = self
    }

    required init?(coder: NSCoder) { fatalError("Use init(arenas:images:index:sport:selected:)") }

    func select(index: Int, sport: ArenaPreviewSport) {
        guard self.index != index || self.sport != sport else { return }
        self.index = index
        self.sport = sport
        displayPages()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard bounds.size != pageSize, bounds.width > 0, bounds.height > 0 else { return }
        pageSize = bounds.size
        contentSize = CGSize(width: pageSize.width * 3, height: pageSize.height)
        for (slot, image) in pictures.enumerated() {
            let page = CGRect(origin: .zero, size: pageSize)
            image.superview?.frame = page.offsetBy(dx: CGFloat(slot) * pageSize.width, dy: 0)
            image.frame = page
        }
        displayPages()
    }

    private func displayPages() {
        guard pageSize.width > 0 else { return }
        images.prepare(arenas, index: index, wide: pageSize.width > pageSize.height, sport: sport)
        fillMissingPictures(replace: true)
        contentOffset = CGPoint(x: pageSize.width, y: 0)
        alignPictures()
    }

    private func fillMissingPictures(replace: Bool = false, required: Bool = false) {
        guard pageSize.width > 0 else { return }
        let wide = pageSize.width > pageSize.height
        for (slot, image) in pictures.enumerated() where replace || image.image == nil {
            let arena = arenas[(index + slot - 1 + arenas.count) % arenas.count]
            image.image = images.image(arena, sport: sport, wide: wide, required: slot == 1 || required)
        }
    }

    func scrollViewWillBeginDragging(_ scrollView: UIScrollView) {
        // An immediate second flick can get ahead of the background decoder.
        fillMissingPictures(required: true)
    }

    // Slide the clip edges with the scroll view while the athlete and
    // apparatus stay locked to the viewport. No image work during a drag.
    private func alignPictures() {
        for (slot, image) in pictures.enumerated() {
            image.frame.origin.x = contentOffset.x - CGFloat(slot) * pageSize.width
        }
    }

    func scrollViewDidScroll(_ scrollView: UIScrollView) { alignPictures() }

    func scrollViewDidEndDecelerating(_ scrollView: UIScrollView) { settle() }

    func scrollViewDidEndDragging(_ scrollView: UIScrollView, willDecelerate decelerate: Bool) {
        if !decelerate { settle() }
    }

    private func settle() {
        guard pageSize.width > 0 else { return }
        let step = Int((contentOffset.x / pageSize.width).rounded()) - 1
        guard step != 0 else { return }
        select(index: (index + step + arenas.count) % arenas.count, sport: sport)
        selected(index)
    }
}
