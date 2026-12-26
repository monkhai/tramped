import SwiftUI

struct NativeLeaderboard: View {
    @ObservedObject var ranking: NativeRanking
    let close: () -> Void
    let play: () -> Void
    let home: () -> Void
    @Environment(\.verticalSizeClass) private var height
    @Environment(\.accessibilityReduceMotion) private var reduce
    @State private var name = ""
    @State private var expanded: Int?
    private let ink = Color(red: 0.04, green: 0.10, blue: 0.20)
    private let panel = Color(red: 0.08, green: 0.17, blue: 0.30)
    private let gold = Color(red: 1, green: 0.72, blue: 0.30)
    private let chalk = Color(red: 1, green: 0.98, blue: 0.92)
    private func points(_ value: Int) -> String { String(format: "%.2f", Double(value) / 100) }

    var body: some View {
        ZStack {
            if ranking.openingGym {
                Rectangle().fill(.ultraThinMaterial).ignoresSafeArea()
                VStack(spacing: 12) {
                    HStack(spacing: 12) {
                        ProgressView().accessibilityHidden(true)
                        Text(ranking.startStatus).font(.headline)
                    }
                    .padding(.horizontal, 24).padding(.vertical, 16)
                    .background(ink.opacity(0.78), in: Capsule())
                    .overlay(Capsule().stroke(chalk.opacity(0.2)))
                    Button("Cancel", action: close).font(.subheadline.bold())
                        .frame(minWidth: 104, minHeight: 44)
                        .background(ink.opacity(0.65), in: Capsule())
                }.offset(y: 28)
            } else {
                menu
                    .background(LinearGradient(colors: [panel,ink], startPoint: .topLeading, endPoint: .center).ignoresSafeArea())
            }
        }
        .animation(reduce ? nil : .easeInOut(duration: 0.2), value: ranking.openingGym)
        .foregroundStyle(chalk).tint(gold)
        .onChange(of: ranking.openingGym) { if $0 { name = ""; expanded = nil } }
        .task { if !ranking.openingGym && ranking.result == nil { await ranking.browse() } }
    }

    private var menu: some View {
        VStack(spacing: 0) {
            HStack {
                Label("iOS  /  TRAMPOLINE", systemImage: "trophy.fill")
                    .font(.caption.weight(.heavy)).tracking(1).foregroundStyle(gold)
                Spacer()
                Button(action: close) {
                    Image(systemName: "xmark").font(.headline).frame(width: 44, height: 44)
                        .background(.white.opacity(0.09), in: Circle())
                }.accessibilityLabel("Close leaderboard").disabled(ranking.busy)
            }.padding(.horizontal, 20).padding(.vertical, height == .compact ? 2 : 8)
            if ranking.result?.state == "incomplete" {
                ViewThatFits(in: .vertical) {
                    contents.fixedSize(horizontal: false, vertical: true)
                    scrollingContents
                }.frame(maxHeight: .infinity)
            } else {
                scrollingContents
            }
        }
    }

    private var scrollingContents: some View {
        ScrollView { contents }
            .scrollBounceBehavior(.basedOnSize)
            .scrollDismissesKeyboard(.interactively)
    }

    private var contents: some View {
        VStack(alignment: .leading, spacing: height == .compact ? 9 : 16) {
            if let result = ranking.result {
                scorecard(result).transition(.opacity)
            } else {
                standings.transition(.opacity)
            }
            if let message = ranking.message {
                Text(message).font(.subheadline).foregroundStyle(.orange)
                    .accessibilityLabel("Leaderboard message, \(message)")
                if ranking.result == nil {
                    action("Retry") { Task { await ranking.browse() } }
                }
            }
            if ranking.busy { ProgressView().frame(maxWidth: .infinity) }
        }.frame(maxWidth: 520, alignment: .leading)
            .padding(.horizontal, 20).padding(.vertical, height == .compact ? 8 : 20)
            .frame(maxWidth: .infinity)
            .disabled(ranking.busy)
            .animation(reduce ? nil : .easeInOut(duration: 0.3), value: ranking.result?.state)
    }

    private func title(_ text: String) -> some View {
        Text(text.uppercased()).font(.system(size: 33, weight: .black)).italic()
            .tracking(-1).minimumScaleFactor(0.74).accessibilityAddTraits(.isHeader)
    }

    private func action(_ label: String, primary: Bool = true, perform: @escaping () -> Void) -> some View {
        Button(action: perform) {
            Text(label).font(.headline).frame(maxWidth: .infinity, minHeight: 49)
                .foregroundStyle(primary ? ink : chalk)
                .background(primary ? gold : panel, in: Capsule())
        }
    }

    @ViewBuilder private func standing(_ row: AppBoard.Entry) -> some View {
        let open = expanded == row.rank
        let canExpand = row.skills?.isEmpty == false
        let line = HStack {
            Text("\(row.rank)").frame(width: 44, alignment: .leading)
                .foregroundStyle(row.rank == 1 ? gold : chalk)
            Text(row.nickname).lineLimit(2)
            if canExpand {
                Image(systemName: "chevron.down").font(.caption.bold())
                    .foregroundStyle(open ? gold : chalk.opacity(0.7))
                    .rotationEffect(.degrees(open ? 180 : 0))
            }
            Spacer()
            Text(points(row.points))
        }.font(.headline).monospacedDigit().padding(14).contentShape(Rectangle())
        if let skills = row.skills, !skills.isEmpty {
            Button {
                withAnimation(reduce ? nil : .easeInOut(duration: 0.2)) {
                    expanded = open ? nil : row.rank
                }
            } label: { line }
            .buttonStyle(.plain)
            .accessibilityLabel("Routine by \(row.nickname), rank \(row.rank), \(points(row.points)) points")
            .accessibilityValue(open ? "Expanded" : "Collapsed")
            if open {
                VStack(spacing: 9) {
                    HStack {
                        Text("SKILL")
                        Spacer()
                        Text("DIFFICULTY")
                    }.font(.caption2.bold()).foregroundStyle(chalk.opacity(0.76))
                    ForEach(skills.indices, id: \.self) { i in
                        let skill = skills[i]
                        HStack(alignment: .firstTextBaseline) {
                            Text("\(i+1)").frame(width: 23, alignment: .leading)
                                .foregroundStyle(chalk.opacity(0.7))
                            Text(skill.label)
                            if skill.repeat {
                                Text("Repeat").font(.caption).foregroundStyle(chalk.opacity(0.7))
                            }
                            Spacer(minLength: 4)
                            Text(points(skill.difficulty)).bold()
                        }.accessibilityElement(children: .combine)
                    }
                }.font(.subheadline).monospacedDigit().padding(12)
                    .background(ink, in: RoundedRectangle(cornerRadius: 12))
                    .padding([.horizontal,.bottom], 9).transition(.opacity)
            }
        } else {
            line
        }
    }

    private var standings: some View {
        Group {
            title("Leaderboard")
            if let board = ranking.board {
                VStack(spacing: 0) {
                    HStack {
                        Text("RANK").frame(width: 44, alignment: .leading)
                        Text("GYMNAST")
                        Spacer()
                        Text("SCORE")
                    }.font(.caption.weight(.bold)).foregroundStyle(chalk.opacity(0.76)).padding(14)
                    if board.entries.isEmpty {
                        Divider()
                        Text(board.enabled ? "No scores yet. Land ten consecutive skills to be first." : "No scores yet.")
                            .multilineTextAlignment(.center).padding(.horizontal,24).padding(.vertical,36)
                    }
                    ForEach(board.entries, id: \.rank) { row in
                        Divider()
                        standing(row)
                    }
                }.background(panel, in: RoundedRectangle(cornerRadius: 18))
                if ranking.practiceOnly {
                    Text(board.enabled ? "This device can practice offline." : "iOS posting is paused. You can still practice.")
                        .font(.subheadline).foregroundStyle(chalk.opacity(0.8))
                }
                action(ranking.startLabel, perform: play)
            }
        }
    }

    @ViewBuilder private func scorecard(_ score: PersonalScore) -> some View {
        let verified = score.state == "verified"
        let published = score.state == "published"
        let review = score.state == "review"
        let practice = score.state == "practice"
        title(practice ? "Practice score" : verified ? "Routine complete" : published ? "Score posted" : review ? "Under review" : "Routine incomplete")
        if let value = score.points, let parts = score.parts {
            Text(points(value)).font(.system(size: 64, weight: .black)).monospacedDigit().foregroundStyle(gold)
            HStack(spacing: 0) {
                part("Center", parts["center"])
                part("Flight time", parts["flight"])
                part("Difficulty", parts["difficulty"])
            }.padding(.vertical, 16).background(panel, in: RoundedRectangle(cornerRadius: 16))
            if let repeats = score.repeats {
                Text(repeats == 1 ? "1 repeat earned no extra difficulty." : "\(repeats) repeats earned no extra difficulty.")
                    .font(.subheadline).foregroundStyle(chalk.opacity(0.82))
            }
        }
        if verified {
            Text("Post now or leave this score behind.")
                .font(.subheadline).foregroundStyle(chalk.opacity(0.82))
            if score.nickname == nil {
                TextField("Public nickname", text: $name)
                    .textInputAutocapitalization(.never).autocorrectionDisabled().padding(14)
                    .background(panel, in: RoundedRectangle(cornerRadius: 14))
                    .submitLabel(.done)
                Text("We’ll hold your name for 12 months after your last ranked game. Reinstalling the app removes access.")
                    .font(.footnote).foregroundStyle(chalk.opacity(0.8)).multilineTextAlignment(.center)
            }
            let nickname = score.nickname ?? name.trimmingCharacters(in: .whitespacesAndNewlines)
            let canPost = (2...16).contains(nickname.count)
            let post = score.nickname.map { "Post as " + $0 } ?? "Post score"
            action(ranking.busy ? "Posting…" : post) {
                Task { await ranking.publish(as: nickname) }
            }.disabled(!canPost).opacity(canPost ? 1 : 0.5)
        } else if published {
            if let rank = score.rank {
                Text("#\(rank) on the iOS leaderboard")
            } else {
                Text("This score didn’t change the top ten.")
            }
        } else if practice {
            Text("Practice scores can’t be posted.")
        } else if review {
            Text("Your score will appear if approved.")
        } else {
            Text(score.reason ?? "This attempt can’t be posted.")
        }
        if published || review { action("View leaderboard") { Task { await ranking.browse() } } }
        action(verified || published || review ? "Play again" : "Try again",
               primary: !verified && !published && !review, perform: play)
        if !verified && !published && !review {
            action("View leaderboard", primary: false) { Task { await ranking.browse() } }
        }
        HStack(spacing: 12) {
            action("Free play", primary: false, perform: close)
            action("Home", primary: false, perform: home)
        }
    }

    private func part(_ label: String, _ value: Int?) -> some View {
        VStack(spacing: 5) {
            Text(label).font(.caption).foregroundStyle(chalk.opacity(0.8))
            Text(points(value ?? 0)).font(.title3.bold()).monospacedDigit()
        }.frame(maxWidth: .infinity)
    }
}
