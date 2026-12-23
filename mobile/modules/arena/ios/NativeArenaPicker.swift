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

struct NativeArenaSettings: View {
    let arenas: [NativeArena]
    let previewURL: URL?
    let choose: (NativeArena) -> Void
    let close: () -> Void
    private let fromSettings: Bool
    @State private var selected: NativeArena

    init(arenas: [NativeArena], current: NativeArena, fromSettings: Bool, previewURL: URL?,
         choose: @escaping (NativeArena) -> Void, close: @escaping () -> Void) {
        self.arenas = arenas
        self.fromSettings = fromSettings
        self.previewURL = previewURL
        self.choose = choose
        self.close = close
        _selected = State(initialValue: current)
    }

    var body: some View {
        Group {
            if fromSettings {
                NavigationStack {
                    List {
                        Section("Arena") {
                            NavigationLink {
                                browser
                            } label: {
                                LabeledContent("Choose arena", value: selected.title)
                            }
                            .accessibilityIdentifier("chooseArenaSetting")
                        }
                    }
                    .navigationTitle("Settings")
                    .toolbar {
                        ToolbarItem(placement: .confirmationAction) { Button("Done", action: close) }
                    }
                }
            } else {
                browser
            }
        }
        .preferredColorScheme(.dark)
    }

    private var browser: some View {
        NativeArenaPicker(arenas: arenas, current: selected.id, previewURL: previewURL,
                          choose: { arena in
                              selected = arena
                              choose(arena)
                          }, close: fromSettings ? nil : close)
    }
}

private struct NativeArenaPicker: View {
    let arenas: [NativeArena]
    let previewURL: URL?
    let choose: (NativeArena) -> Void
    let close: (() -> Void)?
    @Environment(\.dismiss) private var dismiss
    @State private var arenaID: String
    @State private var sport: ArenaPreviewSport = .trampoline
    @State private var previewState: ArenaPreviewState = .loading
    private let badges: [String: UIImage]

    init(arenas: [NativeArena], current: String, previewURL: URL?,
         choose: @escaping (NativeArena) -> Void, close: (() -> Void)?) {
        self.arenas = arenas
        self.previewURL = previewURL
        self.choose = choose
        self.close = close
        _arenaID = State(initialValue: current)
        badges = Dictionary(uniqueKeysWithValues: arenas.compactMap { arena in
            guard let art = arena.art, let bytes = Data(base64Encoded: art),
                  let badge = UIImage(data: bytes) else { return nil }
            return (arena.id, badge)
        })
    }

    private let base = Color(red: 0.06, green: 0.12, blue: 0.21)
    private let gold = Color(red: 1, green: 0.72, blue: 0.29)
    private var arena: NativeArena { arenas.first { $0.id == arenaID } ?? arenas[0] }

    var body: some View {
        ZStack {
            base.ignoresSafeArea()
            if let previewURL {
                ArenaPreviewSurface(url: previewURL, arena: arenaID, sport: sport, state: $previewState)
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

            if previewURL == nil || previewState == .unavailable {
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
