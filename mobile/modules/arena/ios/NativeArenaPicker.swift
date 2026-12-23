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

    var badge: UIImage? {
        guard let art, let data = Data(base64Encoded: art) else { return nil }
        return UIImage(data: data)
    }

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
    @State private var selected: NativeArena
    @State private var previewPage: ArenaPreviewPage?

    init(arenas: [NativeArena], current: NativeArena, fromSettings: Bool, previewURL: URL?,
         choose: @escaping (NativeArena) -> Void, close: @escaping () -> Void) {
        self.arenas = arenas
        self.fromSettings = fromSettings
        self.choose = choose
        self.close = close
        _selected = State(initialValue: current)
        _previewPage = State(initialValue: previewURL.map {
            ArenaPreviewPage(url: $0, preloadInSettings: fromSettings)
        })
    }

    var body: some View {
        Group {
            if fromSettings {
                NavigationStack {
                    ArenaSettingsHome(arena: selected, close: close) { browser }
                        .toolbar(.hidden, for: .navigationBar)
                        .onAppear { previewPage?.prepare() }
                }
            } else {
                browser
            }
        }
        .preferredColorScheme(.dark)
    }

    private var browser: some View {
        NativeArenaPicker(arenas: arenas, current: selected.id, previewPage: previewPage,
                          choose: { arena in
                              selected = arena
                              choose(arena)
                          }, close: fromSettings ? nil : close)
    }
}

private struct ArenaSettingsHome<Destination: View>: View {
    let arena: NativeArena
    let close: () -> Void
    @ViewBuilder let destination: () -> Destination

    @ScaledMetric(relativeTo: .largeTitle) private var titleSize: CGFloat = 64
    @ScaledMetric(relativeTo: .title2) private var venueSize: CGFloat = 30
    private let chalk = Color(red: 1, green: 0.976, blue: 0.92)
    private let navy = Color(red: 0.03, green: 0.075, blue: 0.18)
    private let orange = Color(red: 1, green: 0.71, blue: 0.29)

    private var heading: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                Text("TRAMPED")
                    .font(.system(.subheadline, design: .default, weight: .black).italic())
                    .tracking(1.2)
                    .accessibilityHidden(true)
                Spacer()
                Button(action: close) {
                    Image(systemName: "xmark")
                        .font(.system(size: 16, weight: .bold))
                        .frame(width: 44, height: 44)
                        .background(navy.opacity(0.55), in: Circle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Done")
            }
            Text("Settings")
                .font(.system(size: titleSize, weight: .black).italic())
                .textCase(.uppercase)
                .minimumScaleFactor(0.5)
                .lineLimit(1)
                .accessibilityAddTraits(.isHeader)
        }
        .padding(.horizontal, 24)
        .padding(.top, 8)
        .padding(.bottom, 44)
        .background {
            ZStack {
                RadialGradient(colors: [Color(red: 0.24, green: 0.49, blue: 0.94),
                                        Color(red: 0.06, green: 0.19, blue: 0.57)],
                               center: .topTrailing, startRadius: 5, endRadius: 440)
                SettingsPrint(ink: chalk, accent: orange)
            }
            .ignoresSafeArea(edges: .top)
            .clipShape(SettingsPanel(cut: 25))
            .overlay(alignment: .bottom) {
                Canvas { context, size in
                    var edge = Path()
                    edge.move(to: CGPoint(x: 0, y: size.height - 2))
                    edge.addLine(to: CGPoint(x: size.width, y: 2))
                    context.stroke(edge, with: .color(orange), lineWidth: 4)
                }
                .frame(height: 29)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
            }
        }
    }

    private var arenaCard: some View {
        NavigationLink(destination: destination) {
            VStack(alignment: .leading, spacing: 0) {
                ZStack(alignment: .topTrailing) {
                    LinearGradient(colors: [Color(red: 0.08, green: 0.18, blue: 0.43),
                                            Color(red: 0.12, green: 0.34, blue: 0.78)],
                                   startPoint: .bottomLeading, endPoint: .topTrailing)
                    SettingsPrint(ink: chalk, accent: orange, card: true)
                    Group {
                        if let badge = arena.badge {
                            Image(uiImage: badge).resizable().scaledToFit().padding(10)
                        } else {
                            Image(systemName: "sportscourt")
                                .font(.system(size: 33, weight: .semibold))
                        }
                    }
                    .frame(width: 76, height: 76)
                    .foregroundStyle(chalk)
                    .background(navy.opacity(0.64), in: RoundedRectangle(cornerRadius: 16))
                    .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(chalk.opacity(0.28)) }
                    .padding(16)
                    .accessibilityHidden(true)
                }
                .frame(height: 138)

                VStack(alignment: .leading, spacing: 4) {
                    Text(arena.title)
                        .font(.system(size: venueSize, weight: .black).italic())
                        .textCase(.uppercase)
                        .minimumScaleFactor(0.65)
                    Text(arena.venue)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(chalk.opacity(0.78))
                }
                .padding(.horizontal, 18)
                .padding(.vertical, 16)

                HStack {
                    Text("Choose arena")
                        .font(.headline.weight(.bold))
                    Spacer()
                    Image(systemName: "arrow.up.right")
                        .font(.system(size: 15, weight: .bold))
                }
                .foregroundStyle(navy)
                .padding(.horizontal, 18)
                .padding(.vertical, 14)
                .background(orange)
            }
            .background(Color(red: 0.065, green: 0.15, blue: 0.32))
            .clipShape(.rect(cornerRadius: 19))
            .overlay { RoundedRectangle(cornerRadius: 19).strokeBorder(chalk.opacity(0.22)) }
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("chooseArenaSetting")
        .accessibilityLabel("Choose arena, current arena \(arena.title)")
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                heading
                VStack(alignment: .leading, spacing: 12) {
                    HStack(spacing: 9) {
                        Capsule().fill(orange).frame(width: 22, height: 3)
                        Text("Arena")
                            .font(.system(.footnote, design: .monospaced, weight: .bold))
                            .tracking(2)
                            .textCase(.uppercase)
                            .accessibilityAddTraits(.isHeader)
                    }
                    arenaCard
                }
                .frame(maxWidth: 540)
                .frame(maxWidth: .infinity)
                .padding(.horizontal, 24)
                .padding(.bottom, 24)
            }
        }
        .foregroundStyle(chalk)
        .background(navy.ignoresSafeArea())
    }
}

private struct SettingsPanel: Shape {
    let cut: CGFloat

    func path(in rect: CGRect) -> Path {
        Path { path in
            path.move(to: .zero)
            path.addLine(to: CGPoint(x: rect.maxX, y: 0))
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - cut))
            path.addLine(to: CGPoint(x: 0, y: rect.maxY))
            path.closeSubpath()
        }
    }
}

private struct SettingsPrint: View {
    let ink: Color
    let accent: Color
    var card = false

    var body: some View {
        Canvas { context, size in
            let width = size.width, height = size.height
            let origin = CGPoint(x: width * (card ? 0.4 : 0.83), y: height * 0.64)
            var rings = context
            rings.translateBy(x: origin.x, y: origin.y)
            rings.rotate(by: .degrees(-24))
            for index in 0..<8 {
                let radius = CGFloat(index) * 10 + (card ? 80 : 110)
                let ring = Path(ellipseIn: CGRect(x: -radius, y: -radius * 0.44,
                                                width: radius * 2, height: radius * 0.88))
                rings.stroke(ring, with: .color(ink.opacity(0.32 - Double(index) * 0.03)),
                             lineWidth: index == 0 ? 2 : 0.8)
            }
            if card {
                var sweep = Path()
                sweep.move(to: CGPoint(x: width * 0.03, y: height * 0.95))
                sweep.addQuadCurve(to: CGPoint(x: width * 0.65, y: height * 0.23),
                                   control: CGPoint(x: width * 0.28, y: height * 1.04))
                context.stroke(sweep, with: .color(accent), style: StrokeStyle(lineWidth: 4, lineCap: .round))
            } else {
                var dots = Path()
                for x in stride(from: width * 0.54, to: width, by: 5) {
                    for y in stride(from: 0.0, to: height * 0.53, by: 5) where x + y * 1.5 > width * 0.74 {
                        dots.addEllipse(in: CGRect(x: x, y: y, width: 1.5, height: 1.5))
                    }
                }
                context.fill(dots, with: .color(ink.opacity(0.22)))
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

private struct NativeArenaPicker: View {
    let arenas: [NativeArena]
    let previewPage: ArenaPreviewPage?
    let choose: (NativeArena) -> Void
    let close: (() -> Void)?
    @Environment(\.dismiss) private var dismiss
    @State private var arenaID: String
    @State private var sport: ArenaPreviewSport = .trampoline
    @State private var previewState: ArenaPreviewState = .loading
    private let badges: [String: UIImage]

    init(arenas: [NativeArena], current: String, previewPage: ArenaPreviewPage?,
         choose: @escaping (NativeArena) -> Void, close: (() -> Void)?) {
        self.arenas = arenas
        self.previewPage = previewPage
        self.choose = choose
        self.close = close
        _arenaID = State(initialValue: current)
        badges = Dictionary(uniqueKeysWithValues: arenas.compactMap { arena in
            guard let badge = arena.badge else { return nil }
            return (arena.id, badge)
        })
    }

    private let base = Color(red: 0.06, green: 0.12, blue: 0.21)
    private let gold = Color(red: 1, green: 0.72, blue: 0.29)
    private var arena: NativeArena { arenas.first { $0.id == arenaID } ?? arenas[0] }

    var body: some View {
        ZStack {
            base.ignoresSafeArea()
            if let previewPage {
                ArenaPreviewSurface(page: previewPage, arena: arenaID, sport: sport, state: $previewState)
                    .ignoresSafeArea()
                    .accessibilityHidden(true)
                    .allowsHitTesting(false)
            }

            LinearGradient(stops: [
                .init(color: base.opacity(0.98), location: 0),
                .init(color: base.opacity(0.75), location: 0.18),
                .init(color: base.opacity(0.22), location: 0.32),
                .init(color: .clear, location: 0.48)
            ], startPoint: .top, endPoint: .bottom)
            .ignoresSafeArea()
            .allowsHitTesting(false)

            TabView(selection: $arenaID) {
                ForEach(Array(arenas.enumerated()), id: \.element.id) { index, entry in
                    Color.clear
                        .contentShape(Rectangle())
                        .overlay(alignment: .topLeading) {
                            VenueHeader(arena: entry, badge: badges[entry.id], index: index + 1,
                                        count: arenas.count, gold: gold)
                                .padding(.horizontal, 20)
                                .padding(.top, 66)
                        }
                        .tag(entry.id)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .never))
            .accessibilityIdentifier("arenaPages")

            if previewPage == nil || previewState == .unavailable {
                Text("Arena preview unavailable").font(.callout.weight(.medium))
                    .padding(12).background(base, in: Capsule())
                    .allowsHitTesting(false)
            } else if previewState == .loading {
                ProgressView("Loading arena").tint(.white)
                    .padding(12).background(base, in: Capsule())
                    .allowsHitTesting(false)
            }

            VStack {
                controls
                Spacer(minLength: 0)
            }
        }
        .foregroundStyle(.white)
        .toolbar(.hidden, for: .navigationBar)
    }

    private var controls: some View {
        HStack(spacing: 12) {
            Button(action: leaveBrowser) {
                Image(systemName: "chevron.backward")
                    .font(.system(size: 16, weight: .semibold))
                    .frame(width: 44, height: 44)
                    .background(.black.opacity(0.4), in: Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Back")
            .accessibilityIdentifier("closeArenaBrowser")

            Picker("Apparatus", selection: $sport) {
                Text("Trampoline").tag(ArenaPreviewSport.trampoline)
                Text("Double Mini").tag(ArenaPreviewSport.doubleMini)
            }
            .pickerStyle(.segmented)
            .accessibilityIdentifier("arenaApparatus")
            .frame(maxWidth: 340)

            Button {
                choose(arena)
                leaveBrowser()
            } label: {
                Text("Use")
                    .font(.subheadline.weight(.bold))
                    .foregroundStyle(base)
                    .padding(.horizontal, 14)
                    .frame(minHeight: 44)
                    .background(gold, in: Capsule())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Use \(arena.title)")
            .accessibilityIdentifier("useArena")
        }
        .padding(.horizontal, 16)
        .padding(.top, 6)
    }

    private func leaveBrowser() {
        if let close { close() } else { dismiss() }
    }
}

private struct VenueHeader: View {
    let arena: NativeArena
    let badge: UIImage?
    let index: Int
    let count: Int
    let gold: Color

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            if let badge {
                Image(uiImage: badge)
                    .resizable()
                    .scaledToFit()
                    .frame(width: 58, height: 58)
                    .saturation(arena.earned ? 1 : 0.18)
                    .accessibilityLabel(arena.earned ? "Badge earned" : "Badge available")
            }
            VStack(alignment: .leading, spacing: 3) {
                if let series = arena.series {
                    Text(series)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(gold)
                }
                Text(arena.title)
                    .font(.title2.bold())
                    .accessibilityAddTraits(.isHeader)
                Text(arena.venue)
                    .font(.subheadline)
                    .foregroundStyle(.white.opacity(0.8))
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text("\(index) / \(count)")
                .font(.caption.monospacedDigit().weight(.semibold))
                .foregroundStyle(.white.opacity(0.78))
                .accessibilityLabel("Arena \(index) of \(count)")
        }
        .shadow(color: .black.opacity(0.35), radius: 5, y: 2)
    }
}
