import SwiftUI

struct NativeLeaderboard: View {
    @ObservedObject var ranking: NativeRanking
    let close: () -> Void
    let play: () -> Void
    @Environment(\.accessibilityReduceMotion) private var reduce
    @State private var name = ""
    private let ink = Color(red: 0.04, green: 0.10, blue: 0.20)
    private let panel = Color(red: 0.08, green: 0.17, blue: 0.30)
    private let gold = Color(red: 1, green: 0.72, blue: 0.30)
    private let chalk = Color(red: 1, green: 0.98, blue: 0.92)
    private func points(_ value: Int) -> String { String(format: "%.2f", Double(value) / 100) }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Label("iOS  /  TRAMPOLINE", systemImage: "trophy.fill")
                    .font(.caption.weight(.heavy)).tracking(1).foregroundStyle(gold)
                Spacer()
                Button(action: close) {
                    Image(systemName: "xmark").font(.headline).frame(width: 44, height: 44)
                        .background(.white.opacity(0.09), in: Circle())
                }.accessibilityLabel("Close leaderboard").disabled(ranking.busy || ranking.openingGym)
            }.padding(.horizontal, 20).padding(.vertical, 8)
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if let result = ranking.result {
                        scorecard(result).transition(.opacity.combined(with: .move(edge: .bottom)))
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
                }.frame(maxWidth: 520, alignment: .leading).padding(20)
                    .frame(maxWidth: .infinity)
                    .disabled(ranking.busy || ranking.openingGym)
                    .animation(reduce ? nil : .easeInOut(duration: 0.3), value: ranking.result?.state)
            }.scrollDismissesKeyboard(.interactively)
        }
        .background(LinearGradient(colors: [panel,ink], startPoint: .topLeading, endPoint: .center).ignoresSafeArea())
        .foregroundStyle(chalk).tint(gold)
        .task { if ranking.result == nil { await ranking.browse() } }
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
                        HStack {
                            Text("\(row.rank)").frame(width: 44, alignment: .leading)
                                .foregroundStyle(row.rank == 1 ? gold : chalk)
                            Text(row.nickname).lineLimit(2)
                            Spacer()
                            Text(points(row.points))
                        }.font(.headline).monospacedDigit().padding(14)
                    }
                }.background(panel, in: RoundedRectangle(cornerRadius: 18))
                if ranking.practiceOnly {
                    Text(board.enabled ? "This device can practice offline." : "iOS posting is paused. You can still practice.")
                        .font(.subheadline).foregroundStyle(chalk.opacity(0.8))
                }
                action(ranking.openingGym ? "Opening gym…" : ranking.startLabel, perform: play)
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
        }
        if verified {
            Text("Post now or leave this score behind.")
                .font(.subheadline).foregroundStyle(chalk.opacity(0.82))
            TextField("Public nickname", text: $name)
                .textInputAutocapitalization(.never).autocorrectionDisabled().padding(14)
                .background(panel, in: RoundedRectangle(cornerRadius: 14))
                .submitLabel(.done)
            let nickname = name.trimmingCharacters(in: .whitespacesAndNewlines)
            let canPost = (2...16).contains(nickname.count)
            action(ranking.busy ? "Posting…" : "Post score") {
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
        if !verified {
            action("View leaderboard", primary: published || review) { Task { await ranking.browse() } }
        }
        action(verified || published || review ? "Play again" : "Try again",
               primary: !verified && !published && !review, perform: play)
        action("Free play", primary: false, perform: close)
    }

    private func part(_ label: String, _ value: Int?) -> some View {
        VStack(spacing: 5) {
            Text(label).font(.caption).foregroundStyle(chalk.opacity(0.8))
            Text(points(value ?? 0)).font(.title3.bold()).monospacedDigit()
        }.frame(maxWidth: .infinity)
    }
}
