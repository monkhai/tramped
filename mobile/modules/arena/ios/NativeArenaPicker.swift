import SwiftUI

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
    private let art: Data?

    var leotardName: String { winner == nil ? "Tramped" : title }

    var title: String {
        year.map { "\(city) \($0)" } ?? city
    }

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

    static let leotardKey = "tramped.leotard.v1"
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
    let equip: (NativeArena) -> Void
    let close: () -> Void
    private let fromSettings: Bool
    @AppStorage(Gymnast.key) private var athlete = Gymnast.male
    @State private var selected: NativeArena
    @State private var leotard: NativeArena
    @State private var showingLeotards = false
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    let images: ArenaPreviewImages

    init(arenas: [NativeArena], current: NativeArena, currentLeotard: NativeArena,
         fromSettings: Bool, images: ArenaPreviewImages,
         choose: @escaping (NativeArena) -> Void, equip: @escaping (NativeArena) -> Void,
         close: @escaping () -> Void) {
        self.arenas = arenas
        self.fromSettings = fromSettings
        self.choose = choose
        self.equip = equip
        self.close = close
        _selected = State(initialValue: current)
        _leotard = State(initialValue: currentLeotard)
        self.images = images
    }

    var body: some View {
        NavigationStack {
            Group {
                if fromSettings {
                    ArenaSettingsHome(arena: selected, leotard: leotard, images: images, athlete: $athlete, close: close,
                                      openLeotards: { showingLeotards = true }) { browser }
                        .toolbar(.hidden, for: .navigationBar)
                        .onAppear {
                            // Back can leave an unrelated venue in the preview cache.
                            guard let index = arenas.firstIndex(where: { $0.id == selected.id }) else { return }
                            images.prepare(arenas, index: index, wide: verticalSizeClass == .compact, sport: .trampoline)
                        }
                } else {
                    browser
                }
            }
            .navigationDestination(isPresented: $showingLeotards) {
                LeotardPicker(arenas: arenas, current: leotard, athlete: athlete) { choice in
                    leotard = choice
                    equip(choice)
                    if fromSettings { showingLeotards = false } else { close() }
                }
            }
        }
        .preferredColorScheme(.dark)
        .statusBarHidden(true)
    }

    private var browser: some View {
        NativeArenaPicker(arenas: arenas, current: selected.id, leotard: leotard, images: images, athlete: athlete,
                          openLeotards: fromSettings ? nil : { showingLeotards = true },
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
    let leotard: NativeArena
    let images: ArenaPreviewImages
    @Binding var athlete: Gymnast
    let close: () -> Void
    let openLeotards: () -> Void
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

                VStack(spacing: h < 720 ? 6 : 10) {
                    GymnastControl(athlete: $athlete)
                    NavigationLink(destination: destination) {
                        arenaCard(wide: wide)
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("chooseArenaSetting")
                    .accessibilityLabel("Choose arena, current arena \(arena.title)")
                    .accessibilityHint(arena.venue)

                    Button(action: openLeotards) {
                        HStack(spacing: 12) {
                            Swatch(leotard: leotard, athlete: athlete)
                                .frame(width: 36, height: 45)
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Choose leotard")
                                    .font(.caption.weight(.heavy))
                                    .tracking(1)
                                    .foregroundStyle(Poster.gold)
                                Text(leotard.leotardName)
                                    .font(.system(.headline, weight: .black).italic())
                            }
                            .textCase(.uppercase)
                            .lineLimit(1)
                            .minimumScaleFactor(0.65)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            Image(systemName: "chevron.forward").font(.headline)
                        }
                        .padding(.horizontal, 16)
                        .frame(height: wide || h < 720 ? 54 : 64)
                        .foregroundStyle(Poster.chalk)
                        .background(LinearGradient(colors: [Poster.blue, Poster.navy],
                                                   startPoint: .leading, endPoint: .trailing))
                        .clipShape(RoundedRectangle(cornerRadius: 16))
                        .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(Poster.chalk.opacity(0.25)) }
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("chooseLeotardSetting")
                    .accessibilityLabel("Choose leotard, current leotard \(leotard.leotardName)")
                }
                .frame(width: w * (wide ? 0.385 : 0.875), height: h * (wide ? 0.78 : 0.385))
                .position(x: w * (wide ? 0.745 : 0.5), y: h * (wide ? 0.5 : 0.755))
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
                    .frame(width: 40, height: 40)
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
                        .font(.system(size: wide ? min(23, titleSize) : titleSize, weight: .black).italic())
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
        .padding(wide ? 10 : 12)
        .background {
            if let image = images.image(arena, sport: .trampoline, wide: wide, required: true) {
                Image(uiImage: image).resizable().scaledToFill()
                PreviewAthlete(leotard: leotard, athlete: athlete, sport: .trampoline, wide: wide)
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
    let leotard: NativeArena
    let images: ArenaPreviewImages
    let athlete: Gymnast
    let openLeotards: (() -> Void)?
    let choose: (NativeArena) -> Void
    let close: (() -> Void)?
    @Environment(\.dismiss) private var dismiss
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @State private var index: Int
    @State private var sport: ArenaPreviewSport = .trampoline

    init(arenas: [NativeArena], current: String, leotard: NativeArena, images: ArenaPreviewImages, athlete: Gymnast,
         openLeotards: (() -> Void)?, choose: @escaping (NativeArena) -> Void, close: (() -> Void)?) {
        self.arenas = arenas
        self.images = images
        self.leotard = leotard
        self.athlete = athlete
        self.openLeotards = openLeotards
        self.choose = choose
        self.close = close
        _index = State(initialValue: arenas.firstIndex { $0.id == current } ?? 0)
    }

    private var arena: NativeArena { arenas[index] }

    var body: some View {
        ZStack {
            Poster.navy.ignoresSafeArea()
            ArenaPreviewSurface(arenas: arenas, images: images, sport: sport, index: $index)
                .overlay { PreviewAthlete(leotard: leotard, athlete: athlete, sport: sport, wide: verticalSizeClass == .compact) }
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
                if let openLeotards {
                    Button(action: openLeotards) {
                        Label("Choose leotard", systemImage: "tshirt")
                            .font(.subheadline.bold())
                            .padding(.horizontal, 16)
                            .frame(minHeight: 44)
                            .background(Poster.navy.opacity(0.9), in: Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("chooseLeotard")
                }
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

private struct Swatch: View {
    let leotard: NativeArena
    let athlete: Gymnast
    var fullSize = false

    var body: some View {
        if let image = leotard.garment(athlete, fullSize: fullSize) {
            Image(uiImage: image).resizable().scaledToFit().accessibilityHidden(true)
        }
    }
}

private struct LeotardPicker: View {
    let arenas: [NativeArena]
    let current: NativeArena
    let athlete: Gymnast
    let equip: (NativeArena) -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @State private var index: Int

    init(arenas: [NativeArena], current: NativeArena, athlete: Gymnast, equip: @escaping (NativeArena) -> Void) {
        self.arenas = arenas
        self.current = current
        self.athlete = athlete
        self.equip = equip
        _index = State(initialValue: arenas.firstIndex { $0.id == current.id } ?? 0)
    }

    private var preview: NativeArena { arenas[index] }
    private var compact: Bool { verticalSizeClass == .compact }

    var body: some View {
        VStack(spacing: compact ? 8 : 18) {
            ZStack {
                Text("Leotards").font(.title2.weight(.black).italic()).textCase(.uppercase)
                HStack {
                    Button { dismiss() } label: { PosterArrow() }
                        .accessibilityLabel("Back")
                        .accessibilityIdentifier("closeLeotards")
                    Spacer()
                    Button { equip(preview) } label: {
                        Text("Use").font(.subheadline.bold())
                            .foregroundStyle(Poster.navy)
                            .padding(.horizontal, 16)
                            .frame(minHeight: 44)
                            .background(Poster.gold, in: Capsule())
                    }
                    .accessibilityIdentifier("useLeotard")
                    .accessibilityLabel("Use \(preview.leotardName) leotard")
                }
            }
            .padding(.horizontal, 16)
            let layout = compact ? AnyLayout(HStackLayout()) : AnyLayout(VStackLayout(spacing: 18))
            layout {
                HStack {
                    Button { step(-1) } label: { PosterArrow() }
                        .accessibilityLabel("Previous leotard")
                    Swatch(leotard: preview, athlete: athlete, fullSize: true)
                        .shadow(color: .black.opacity(0.4), radius: 14, y: 12)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .contentShape(Rectangle())
                        .gesture(DragGesture().onEnded { drag in
                            if abs(drag.translation.width) > 42 { step(drag.translation.width < 0 ? 1 : -1) }
                        })
                    Button { step(1) } label: { PosterArrow(forward: true) }
                        .accessibilityLabel("Next leotard")
                }
                .background {
                    ForEach(1...10, id: \.self) { i in
                        Ellipse().stroke(Poster.chalk.opacity(0.13), lineWidth: 1)
                            .scaleEffect(CGFloat(i) / 10).rotationEffect(.degrees(-24))
                    }
                }
                VStack(spacing: 6) {
                    Text(preview.series ?? "Training")
                        .font(.caption.weight(.heavy)).tracking(1.2)
                        .textCase(.uppercase).foregroundStyle(Poster.gold)
                    Text(preview.leotardName)
                        .font(.system(compact ? .title2 : .largeTitle, weight: .black).italic())
                        .tracking(-0.6).textCase(.uppercase)
                        .accessibilityAddTraits(.isHeader)
                    Text(preview.winner.map { $0 + " · " + (preview.team ?? "") } ?? "Original leotard")
                        .font(.headline)
                }
                .lineLimit(1)
                .minimumScaleFactor(0.62)
                .frame(maxWidth: .infinity)
            }
            .padding(.horizontal, 16)
            strip
        }
        .padding(.vertical, 8)
        .foregroundStyle(Poster.chalk)
        .buttonStyle(.plain)
        .background {
            RadialGradient(colors: [Poster.blue, Poster.navy], center: .center,
                           startRadius: 0, endRadius: 450).ignoresSafeArea()
        }
        .toolbar(.hidden, for: .navigationBar)
    }

    private func step(_ delta: Int) {
        index = (index + delta + arenas.count) % arenas.count
    }

    private var strip: some View {
        ScrollViewReader { reader in
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: 8) {
                    ForEach(arenas.indices, id: \.self) { i in
                        let entry = arenas[i]
                        Button { index = i } label: {
                            VStack(spacing: 4) {
                                Swatch(leotard: entry, athlete: athlete).frame(height: compact ? 42 : 58)
                                Text(entry.year.map(String.init) ?? "Home").font(.caption.bold())
                            }
                            .frame(width: compact ? 60 : 74, height: compact ? 72 : 94)
                            .background(Poster.chalk.opacity(i == index ? 0.14 : 0.05), in: RoundedRectangle(cornerRadius: 13))
                            .overlay {
                                RoundedRectangle(cornerRadius: 13)
                                    .strokeBorder(i == index ? Poster.gold : Poster.chalk.opacity(0.16), lineWidth: i == index ? 2 : 1)
                            }
                            .overlay(alignment: .topTrailing) {
                                if entry.id == current.id {
                                    Image(systemName: "checkmark.circle.fill").foregroundStyle(Poster.gold).padding(4)
                                }
                            }
                        }
                        .id(i)
                        .accessibilityLabel(entry.leotardName + (entry.winner.map { ", " + $0 } ?? ""))
                        .accessibilityAddTraits(i == index ? .isSelected : [])
                    }
                }
                .padding(.horizontal, 16)
            }
            .frame(height: compact ? 72 : 94)
            .onAppear { reader.scrollTo(index, anchor: .center) }
            .onChange(of: index) { i in reader.scrollTo(i, anchor: .center) }
        }
    }
}
