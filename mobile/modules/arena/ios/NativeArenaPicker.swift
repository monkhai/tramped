import SwiftUI

struct NativeArena: Decodable, Identifiable {
    let id: String
    let city: String
    let year: Int?
    let venue: String
    let series: String?
    let art: String?

    var title: String {
        year.map { "\(city) \($0)" } ?? city
    }

    static let selectionKey = "tramped.arena.v1"

    static func badgeKey(_ id: String) -> String {
        "tramped.badges.v1." + id
    }

    var earned: Bool {
        UserDefaults.standard.string(forKey: Self.badgeKey(id)) == "1"
    }
}

final class ArenaPreviewImages: ObservableObject {
    enum Preview {
        case loading, ready(UIImage), unavailable
    }

    @Published private(set) var images: [String: Preview] = [:]
    private let render: (String, @escaping (UIImage?) -> Void) -> Void

    init(render: @escaping (String, @escaping (UIImage?) -> Void) -> Void) {
        self.render = render
    }

    func load(_ id: String) {
        guard images[id] == nil else { return }
        images[id] = .loading
        render(id) { [weak self] image in
            self?.images[id] = image.map(Preview.ready) ?? .unavailable
        }
    }
}

struct NativeArenaPicker: View {
    let arenas: [NativeArena]
    let current: String
    let settings: Bool
    @ObservedObject var previews: ArenaPreviewImages
    let choose: (NativeArena) -> Void
    let close: () -> Void
    private let badges: [String: UIImage]
    @State private var index: Int
    @State private var split = 0.5

    init(arenas: [NativeArena], current: String, settings: Bool, previews: ArenaPreviewImages,
         choose: @escaping (NativeArena) -> Void, close: @escaping () -> Void) {
        self.arenas = arenas
        self.current = current
        self.settings = settings
        self.previews = previews
        self.choose = choose
        self.close = close
        badges = Dictionary(uniqueKeysWithValues: arenas.compactMap { arena in
            guard let art = arena.art, let bytes = Data(base64Encoded: art),
                  let badge = UIImage(data: bytes) else { return nil }
            return (arena.id, badge)
        })
        let equipped = arenas.firstIndex { $0.id == current } ?? 0
        _index = State(initialValue: (equipped + 1) % arenas.count)
    }

    private let base = Color(red: 0.06, green: 0.12, blue: 0.21)
    private let gold = Color(red: 1, green: 0.72, blue: 0.29)
    private var candidate: NativeArena { arenas[index] }
    private var equipped: NativeArena { arenas.first { $0.id == current } ?? arenas[0] }
    private var championships: [NativeArena] { arenas.filter { $0.year != nil } }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    if settings {
                        Text("Competition arena")
                            .font(.title3.bold())
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    labels
                    comparison
                    arenaDetails
                    Text("Drag the divider to compare. Swipe the arena name to browse.")
                        .font(.footnote)
                        .multilineTextAlignment(.center)
                        .foregroundStyle(.secondary)
                    Text("Badges \(championships.filter(\.earned).count) / \(championships.count)")
                        .font(.footnote.monospacedDigit().weight(.semibold))
                        .foregroundStyle(gold)
                        .accessibilityHint("Use a shape or flip control before a bounce to earn a badge.")
                }
                .frame(maxWidth: 600)
                .padding(20)
                .frame(maxWidth: .infinity)
            }
            .background(base)
            .safeAreaInset(edge: .bottom) {
                Button { choose(candidate) } label: {
                    Text("Use \(candidate.title)")
                        .font(.headline)
                        .foregroundStyle(base)
                        .frame(maxWidth: 600, minHeight: 48)
                        .padding(.horizontal, 8)
                        .background(gold, in: RoundedRectangle(cornerRadius: 15))
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("useArena")
                .padding(.horizontal, 20)
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity)
                .background(base)
            }
            .navigationTitle(settings ? "Settings" : "Choose arena")
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(base, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", action: close) }
            }
        }
        .tint(.white)
        .preferredColorScheme(.dark)
        .onAppear { previews.load(equipped.id) }
        .task(id: candidate.id) { previews.load(candidate.id) }
    }

    private var labels: some View {
        HStack(alignment: .top) {
            Text(equipped.title).accessibilityLabel("Current arena, " + equipped.title)
            Spacer(minLength: 12)
            Text(candidate.title).accessibilityLabel("Preview arena, " + candidate.title)
        }
        .font(.caption.weight(.semibold))
        .foregroundStyle(.secondary)
    }

    private var comparison: some View {
        GeometryReader { geometry in
            let width = geometry.size.width
            let divider = width * split
            ZStack(alignment: .leading) {
                preview(equipped.id)
                preview(candidate.id)
                    .mask(alignment: .trailing) { Rectangle().frame(width: width - divider) }
                Rectangle()
                    .fill(.white)
                    .frame(width: 2)
                    .position(x: divider, y: geometry.size.height / 2)
                Image(systemName: "arrow.left.and.right")
                    .font(.system(size: 17, weight: .bold))
                    .foregroundStyle(base)
                    .frame(width: 40, height: 40)
                    .background(.white, in: Circle())
                    .shadow(color: .black.opacity(0.28), radius: 7, y: 2)
                    .position(x: min(max(divider, 20), width - 20), y: geometry.size.height / 2)
            }
            .clipShape(RoundedRectangle(cornerRadius: 16))
            .contentShape(Rectangle())
            .gesture(DragGesture(minimumDistance: 0).onChanged { value in
                split = min(max(value.location.x / max(width, 1), 0), 1)
            })
            .accessibilityElement(children: .ignore)
            .accessibilityIdentifier("arenaComparison")
            .accessibilityLabel("Compare \(equipped.title) and \(candidate.title)")
            .accessibilityValue(comparisonValue)
            .accessibilityAdjustableAction { direction in
                switch direction {
                case .increment: split = max(0, split - 0.1)
                case .decrement: split = min(1, split + 0.1)
                @unknown default: break
                }
            }
        }
        .aspectRatio(1.6, contentMode: .fit)
        .overlay {
            RoundedRectangle(cornerRadius: 16)
                .strokeBorder(.white.opacity(0.18))
                .allowsHitTesting(false)
        }
    }

    private var comparisonValue: String {
        switch (previews.images[equipped.id], previews.images[candidate.id]) {
        case (.ready, .ready): "\(Int((1 - split) * 100)) percent \(candidate.title)"
        case (.unavailable, _), (_, .unavailable): "Preview unavailable"
        default: "Loading previews"
        }
    }

    @ViewBuilder private func preview(_ id: String) -> some View {
        switch previews.images[id] {
        case .ready(let image):
            Image(uiImage: image)
                .resizable()
                .scaledToFill()
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .unavailable:
            Text("Preview unavailable")
                .font(.footnote)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(.white.opacity(0.08))
        case .loading, nil:
            ProgressView()
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(.white.opacity(0.08))
        }
    }

    private var arenaDetails: some View {
        HStack(spacing: 10) {
            arrow(-1, icon: "chevron.left", title: "Previous arena")
            VStack(spacing: 4) {
                if let series = candidate.series {
                    Text(series).font(.caption.weight(.semibold)).foregroundStyle(gold)
                }
                Text(candidate.title)
                    .font(.title2.bold())
                    .multilineTextAlignment(.center)
                Text(candidate.venue)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                if let badge = badges[candidate.id] {
                    HStack(spacing: 4) {
                        Image(uiImage: badge)
                            .resizable()
                            .scaledToFit()
                            .frame(width: 22, height: 22)
                            .saturation(candidate.earned ? 1 : 0)
                            .accessibilityHidden(true)
                        Text(candidate.earned ? "Badge earned" : "Badge available")
                            .font(.caption.weight(.semibold))
                    }
                    .foregroundStyle(candidate.earned ? gold : Color.secondary)
                }
            }
            .frame(maxWidth: .infinity, minHeight: 84)
            .contentShape(Rectangle())
            .gesture(DragGesture(minimumDistance: 25).onEnded { value in
                guard abs(value.translation.width) > abs(value.translation.height) else { return }
                move(value.translation.width < 0 ? 1 : -1)
            })
            arrow(1, icon: "chevron.right", title: "Next arena")
        }
        .padding(8)
        .background(.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 16))
    }

    private func arrow(_ step: Int, icon: String, title: String) -> some View {
        Button { move(step) } label: {
            Image(systemName: icon)
                .font(.system(size: 17, weight: .semibold))
                .frame(width: 44, height: 44)
                .background(.white.opacity(0.1), in: Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
    }

    private func move(_ step: Int) {
        index = (index + step + arenas.count) % arenas.count
        split = 0.5
    }
}
