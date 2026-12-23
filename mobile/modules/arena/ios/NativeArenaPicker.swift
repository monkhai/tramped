import SwiftUI

final class NativeArena: Decodable, Identifiable {
    let id: String
    let city: String
    let year: Int?
    let venue: String
    let series: String?
    private let art: String?

    var title: String {
        year.map { "\(city) \($0)" } ?? city
    }

    private(set) lazy var badge: UIImage? = {
        guard let art, let data = Data(base64Encoded: art) else { return nil }
        return UIImage(data: data)
    }()

    static let selectionKey = "tramped.arena.v1"

    static func badgeKey(_ id: String) -> String {
        "tramped.badges.v1." + id
    }

    var earned: Bool {
        UserDefaults.standard.string(forKey: Self.badgeKey(id)) == "1"
    }
}

struct NativeArenaSettings: View {
    let arenas: [NativeArena]
    let choose: (NativeArena) -> Void
    let close: () -> Void
    private let fromSettings: Bool
    @AppStorage(Gymnast.key) private var athlete = Gymnast.male
    @State private var selected: NativeArena
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    let images: ArenaPreviewImages

    init(arenas: [NativeArena], current: NativeArena, fromSettings: Bool, images: ArenaPreviewImages,
         choose: @escaping (NativeArena) -> Void, close: @escaping () -> Void) {
        self.arenas = arenas
        self.fromSettings = fromSettings
        self.choose = choose
        self.close = close
        _selected = State(initialValue: current)
        self.images = images
    }

    var body: some View {
        Group {
            if fromSettings {
                NavigationStack {
                    ArenaSettingsHome(arena: selected, images: images, athlete: $athlete, close: close) { browser }
                        .toolbar(.hidden, for: .navigationBar)
                        .onAppear {
                            // Back can leave an unrelated venue in the preview cache.
                            guard let index = arenas.firstIndex(where: { $0.id == selected.id }) else { return }
                            images.prepare(arenas, index: index, wide: verticalSizeClass == .compact, sport: .trampoline)
                        }
                }
            } else {
                browser
            }
        }
        .preferredColorScheme(.dark)
        .statusBarHidden(true)
    }

    private var browser: some View {
        NativeArenaPicker(arenas: arenas, current: selected.id, images: images, athlete: athlete,
                          choose: { arena in
                              selected = arena
                              choose(arena)
                          }, close: fromSettings ? nil : close)
    }
}

private enum Poster {
    static let chalk = Color(red: 1, green: 0.976, blue: 0.92)
    static let navy = Color(red: 0.03, green: 0.075, blue: 0.18)
    static let blue = Color(red: 0.06, green: 0.23, blue: 0.59)
    static let gold = Color(red: 1, green: 0.72, blue: 0.29)
}

private struct PosterArrow: View {
    var forward = false

    var body: some View {
        Image(systemName: forward ? "chevron.forward" : "chevron.backward")
            .font(.system(size: 17, weight: .bold))
            .foregroundStyle(Poster.blue)
            .frame(width: 44, height: 44)
            .background(Poster.chalk, in: Circle())
    }
}

// The same camera is used in every venue. A single transparent layer
// stays centered over the court even while the page edges slide past.
private struct GymnastPreview: View {
    let athlete: Gymnast
    let sport: ArenaPreviewSport

    var body: some View {
        GeometryReader { geometry in
            let size = geometry.size
            if let image = athlete.preview(sport, wide: size.width > size.height) {
                Image(uiImage: image).resizable().scaledToFill()
                    .frame(width: size.width, height: size.height)
                    .clipped()
            }
        }
        .accessibilityHidden(true)
        .allowsHitTesting(false)
    }
}

private struct GymnastControl: View {
    @Binding var athlete: Gymnast

    var body: some View {
        HStack(spacing: 8) {
            Text("Gymnast")
                .font(.headline.weight(.bold))
                .foregroundStyle(Poster.chalk)
            Spacer(minLength: 0)
            HStack(spacing: 0) {
                ForEach(Gymnast.allCases, id: \.self) { choice in
                    let active = choice == athlete
                    Button { athlete = choice } label: {
                        Text(choice.rawValue.capitalized)
                            .font(.subheadline.weight(.bold))
                            .foregroundStyle(active ? Poster.navy : Poster.chalk)
                            .frame(maxWidth: 92, minHeight: 36)
                            .background(active ? Poster.gold : .clear, in: Capsule())
                            .frame(minWidth: 44, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("gymnast-" + choice.rawValue)
                    .accessibilityAddTraits(active ? .isSelected : [])
                }
            }
            .padding(.horizontal, 4)
            .background(.black.opacity(0.4), in: Capsule())
            .overlay { Capsule().strokeBorder(Poster.chalk.opacity(0.23)) }
        }
        .lineLimit(1)
        .minimumScaleFactor(0.7)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Gymnast")
    }
}

private struct ArenaSettingsHome<Destination: View>: View {
    let arena: NativeArena
    let images: ArenaPreviewImages
    @Binding var athlete: Gymnast
    let close: () -> Void
    @ViewBuilder let destination: () -> Destination

    @ScaledMetric(relativeTo: .title2) private var titleSize: CGFloat = 28

    var body: some View {
        GeometryReader { geometry in
            let size = geometry.size
            let w = size.width, h = size.height
            let wide = w > h
            let name = TrampedArtwork.posterName("settings", size: size, athlete: athlete)
            ZStack(alignment: .topLeading) {
                Poster.navy
                if let image = TrampedArtwork.image(name) {
                    Image(uiImage: image)
                        .resizable()
                        .accessibilityHidden(true)
                }
                // The back arrow and logo are printed together by poster.mjs.
                Button(action: close) {
                    Color.clear.contentShape(Rectangle())
                        .frame(width: w * (wide ? 0.25 : 0.56), height: max(44, h * 0.065))
                }
                .accessibilityIdentifier("Done")
                .accessibilityLabel("Back to games")
                .position(x: w * (wide ? 0.2 : 0.325), y: h * (wide ? 0.12 : 0.106))

                VStack(spacing: min(16, h * (wide ? 0.035 : 0.017))) {
                    GymnastControl(athlete: $athlete)
                    NavigationLink(destination: destination) {
                        arenaCard(wide: wide)
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("chooseArenaSetting")
                    .accessibilityLabel("Choose arena, current arena \(arena.title)")
                    .accessibilityHint(arena.venue)
                }
                .frame(width: w * (wide ? 0.36 : 0.875), height: h * (wide ? 0.74 : 0.358))
                .position(x: w * (wide ? 0.745 : 0.5), y: h * (wide ? 0.5 : 0.765))
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Settings")
        }
        .ignoresSafeArea()
    }

    private func arenaCard(wide: Bool) -> some View {
        VStack(spacing: 0) {
            if let badge = arena.badge {
                Image(uiImage: badge).resizable().scaledToFit()
                    .frame(width: 50, height: 50)
                    .shadow(color: .black.opacity(0.55), radius: 5, y: 2)
                    .frame(maxWidth: .infinity, alignment: .trailing)
            }
            Spacer(minLength: 4)
            HStack(alignment: .bottom, spacing: 10) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Choose arena")
                        .font(.caption.weight(.heavy))
                        .tracking(1.2)
                        .textCase(.uppercase)
                        .foregroundStyle(Poster.gold)
                    Text(arena.title)
                        .font(.system(size: titleSize, weight: .black).italic())
                        .tracking(-0.6)
                        .textCase(.uppercase)
                        .minimumScaleFactor(0.6)
                        .lineLimit(2)
                    Text(arena.venue)
                        .font(.subheadline.weight(.medium))
                        .minimumScaleFactor(0.7)
                        .lineLimit(2)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .foregroundStyle(Poster.chalk)
                .shadow(color: .black.opacity(0.6), radius: 4, y: 1)
                PosterArrow(forward: true)
            }
        }
        .padding(wide ? 16 : 18)
        .background {
            if let image = images.image(arena, sport: .trampoline, wide: wide, required: true) {
                Image(uiImage: image).resizable().scaledToFill()
                    .overlay {
                        if let gymnast = athlete.preview(.trampoline, wide: wide) {
                            Image(uiImage: gymnast).resizable().scaledToFill()
                        }
                    }
            }
            LinearGradient(stops: [
                .init(color: .clear, location: 0.27),
                .init(color: Poster.navy.opacity(0.74), location: 0.76),
                .init(color: Poster.navy.opacity(0.98), location: 1)
            ], startPoint: .top, endPoint: .bottom)
        }
        .clipShape(RoundedRectangle(cornerRadius: 18))
        .overlay { RoundedRectangle(cornerRadius: 18).strokeBorder(Poster.chalk.opacity(0.25)) }
        .contentShape(Rectangle())
    }
}

private struct NativeArenaPicker: View {
    let arenas: [NativeArena]
    let images: ArenaPreviewImages
    let athlete: Gymnast
    let choose: (NativeArena) -> Void
    let close: (() -> Void)?
    @Environment(\.dismiss) private var dismiss
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @State private var index: Int
    @State private var sport: ArenaPreviewSport = .trampoline

    init(arenas: [NativeArena], current: String, images: ArenaPreviewImages, athlete: Gymnast,
         choose: @escaping (NativeArena) -> Void, close: (() -> Void)?) {
        self.arenas = arenas
        self.images = images
        self.athlete = athlete
        self.choose = choose
        self.close = close
        _index = State(initialValue: arenas.firstIndex { $0.id == current } ?? 0)
    }

    private var arena: NativeArena { arenas[index] }

    var body: some View {
        ZStack {
            Poster.navy.ignoresSafeArea()
            ArenaPreviewSurface(arenas: arenas, images: images, sport: sport, index: $index)
                .overlay { GymnastPreview(athlete: athlete, sport: sport) }
                .ignoresSafeArea()
                .accessibilityIdentifier("arenaPages")

            LinearGradient(stops: [
                .init(color: Poster.navy.opacity(0.98), location: 0),
                .init(color: Poster.navy.opacity(0.75), location: 0.18),
                .init(color: Poster.navy.opacity(0.22), location: 0.32),
                .init(color: .clear, location: 0.48)
            ], startPoint: .top, endPoint: .bottom)
            .ignoresSafeArea()
            .allowsHitTesting(false)

            if verticalSizeClass == .compact {
                // Keep the venue legible over light scoreboards in landscape.
                LinearGradient(stops: [
                    .init(color: Poster.navy.opacity(0.9), location: 0),
                    .init(color: Poster.navy.opacity(0.75), location: 0.34),
                    .init(color: .clear, location: 0.49)
                ], startPoint: .leading, endPoint: .trailing)
                .mask(LinearGradient(stops: [
                    .init(color: .black, location: 0.34),
                    .init(color: .clear, location: 0.57)
                ], startPoint: .top, endPoint: .bottom))
                .ignoresSafeArea()
                .allowsHitTesting(false)
            }

            VStack(spacing: 14) {
                controls
                VenueHeader(arena: arena, compact: verticalSizeClass == .compact)
                    .allowsHitTesting(false)
                Spacer(minLength: 0)
                paging
            }
            .padding(.horizontal, 16)
            .padding(.top, 6)
            .padding(.bottom, 10)
        }
        .foregroundStyle(Poster.chalk)
        .toolbar(.hidden, for: .navigationBar)
        .accessibilityScrollAction { edge in
            switch edge {
            case .leading: step(1)
            case .trailing: step(-1)
            default: break
            }
        }
    }

    private func step(_ distance: Int) {
        index = (index + distance + arenas.count) % arenas.count
    }

    private var paging: some View {
        let wide = verticalSizeClass == .compact
        return HStack(spacing: 20) {
            Button { step(-1) } label: { PosterArrow() }
                .accessibilityLabel("Previous arena")
            if wide { Spacer() }
            Text("\(index + 1) / \(arenas.count)")
                .font(.subheadline.monospacedDigit().bold())
                .padding(.horizontal, 16)
                .frame(minHeight: 36)
                .background(Poster.navy.opacity(0.85), in: Capsule())
                .accessibilityLabel("Arena \(index + 1) of \(arenas.count)")
            if wide { Spacer() }
            Button { step(1) } label: { PosterArrow(forward: true) }
                .accessibilityLabel("Next arena")
        }
        .buttonStyle(.plain)
    }

    private var controls: some View {
        HStack(spacing: 10) {
            Button(action: leaveBrowser) { PosterArrow() }
                .accessibilityLabel("Back")
                .accessibilityIdentifier("closeArenaBrowser")

            Spacer(minLength: 0)
            HStack(spacing: 3) {
                apparatusButton("Trampoline", .trampoline)
                apparatusButton("Double Mini", .doubleMini)
            }
            .padding(3)
            .frame(maxWidth: 360)
            .background(Poster.navy.opacity(0.87), in: Capsule())
            .overlay { Capsule().strokeBorder(Poster.chalk.opacity(0.26)) }
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("arenaApparatus")
            Spacer(minLength: 0)

            Button {
                choose(arena)
                leaveBrowser()
            } label: {
                Text("Use")
                    .font(.subheadline.bold())
                    .foregroundStyle(Poster.navy)
                    .padding(.horizontal, 14)
                    .frame(minHeight: 44)
                    .background(Poster.gold, in: Capsule())
            }
            .accessibilityLabel("Use \(arena.title)")
            .accessibilityIdentifier("useArena")
        }
        .buttonStyle(.plain)
    }

    private func apparatusButton(_ title: String, _ value: ArenaPreviewSport) -> some View {
        Button { sport = value } label: {
            Text(title)
                .font(.subheadline.bold())
                .minimumScaleFactor(0.7)
                .lineLimit(1)
                .frame(maxWidth: .infinity, minHeight: 44)
                .foregroundStyle(sport == value ? Poster.blue : Poster.chalk)
                .background(sport == value ? Poster.chalk : .clear, in: Capsule())
                .contentShape(Rectangle())
        }
        .accessibilityAddTraits(sport == value ? .isSelected : [])
    }

    private func leaveBrowser() {
        if let close { close() } else { dismiss() }
    }
}

private struct VenueHeader: View {
    let arena: NativeArena
    let compact: Bool

    var body: some View {
        HStack(spacing: 12) {
            if let badge = arena.badge {
                Image(uiImage: badge)
                    .resizable()
                    .scaledToFit()
                    .frame(width: 56, height: 56)
                    .saturation(arena.earned ? 1 : 0.22)
                    .accessibilityLabel(arena.earned ? "Badge earned" : "Badge available")
            }
            VStack(alignment: .leading, spacing: 3) {
                Text(arena.series ?? "Practice")
                    .font(.caption.weight(.heavy))
                    .tracking(1)
                    .textCase(.uppercase)
                    .foregroundStyle(Poster.gold)
                Text(arena.title)
                    .font(.system(compact ? .title3 : .title, weight: .black).italic())
                    .tracking(-0.6)
                    .textCase(.uppercase)
                    .accessibilityAddTraits(.isHeader)
                Text(arena.venue)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(Poster.chalk.opacity(0.92))
            }
            .lineLimit(1)
            .minimumScaleFactor(0.65)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .shadow(color: .black.opacity(0.6), radius: 5, y: 2)
    }
}
