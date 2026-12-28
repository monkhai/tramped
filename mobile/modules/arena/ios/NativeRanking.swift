import Foundation
import DeviceCheck
import CryptoKit
import SwiftUI

struct PersonalScore: Decodable {
    let id: String?
    let state: String
    let points: Int?
    let parts: [String: Int]?
    let reason: String?
    let ticket: String?
    let nickname: String?
    let rank: Int?
    let retry: Bool?
    let retryMs: Int?
    let nonce: String?
    let repeats: Int?

    init(unavailable reason: String) {
        state = "incomplete"
        self.reason = reason
        id = nil
        points = nil
        parts = nil
        ticket = nil
        nickname = nil
        rank = nil
        retry = nil
        retryMs = nil
        nonce = nil
        repeats = nil
    }

    init(practice score: PersonalScore) {
        state = score.state == "verified" ? "practice" : "incomplete"
        points = score.points
        parts = score.parts
        reason = score.reason
        id = nil
        ticket = nil
        nickname = nil
        rank = nil
        retry = nil
        retryMs = nil
        nonce = nil
        repeats = score.repeats
    }
}

struct AppBoard: Decodable {
    struct Skill: Decodable {
        let label: String
        let difficulty: Int
        let `repeat`: Bool
    }
    struct Entry: Decodable {
        let rank, points: Int
        let nickname: String
        let skills: [Skill]?
    }
    let enabled: Bool
    let entries: [Entry]
}

private struct RankingFailure: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

private struct BoardUnavailable: LocalizedError {
    var errorDescription: String? { "iOS posting is paused. Practice is available." }
}

@MainActor
final class NativeRanking: ObservableObject {
    private struct Features: Decodable { let leaderboard: Bool }
    private struct Challenge: Decodable { let nonce: String; let enroll: Bool }
    private struct Grant: Decodable { let id, token: String }
    private struct Retry: Encodable { let retry = true; let proof: String }
    private struct IdleConnection {
        let socket: URLSessionWebSocketTask
        let id, token, nonce: String
        let until: TimeInterval
        var available: Bool { socket.state == .running && ProcessInfo.processInfo.systemUptime < until }
    }
    private struct Unposted { let id, token, ticket: String }
    private struct Discarded: Decodable {}
    private struct Failure: Decodable { let error: String }

    @Published private(set) var board: AppBoard?
    @Published private(set) var result: PersonalScore?
    @Published private(set) var message: String?
    @Published private(set) var busy = false
    @Published var openingGym = false
    var clock: ((Bool) -> Void)?
    enum Progress {
        case count(String, Int)
        case status(String)
        var label: String {
            switch self {
            case let .count(kind, number): return "\(kind) · \(number)/10"
            case let .status(text): return text
            }
        }
    }
    var progress: ((Progress?) -> Void)?
    var present: (() -> Void)?
    private let device = DCAppAttestService.shared
    private let installation = "tramped.app-attest.v1"
    private let network = URLSession(configuration: .ephemeral)
    private var token: String?
    private var socket: URLSessionWebSocketTask?
    private var idle: IdleConnection?
    private var previous: Unposted?
    private var reuseUntil: TimeInterval = 0
    private var boardUntil: TimeInterval = 0
    private var ending = false
    @Published private var reusing = false
    private var runID: String?
    private var attempt: Task<Void, Never>?
    private var playing = false
    enum Finish { case outBounce, checking }
    private(set) var finish: Finish?
    private var waitingScore: PersonalScore?
    var active: Bool { attempt != nil || playing }
    var practiceOnly: Bool { !device.isSupported || board?.enabled == false }
    var startLabel: String { practiceOnly ? "Practice routine" : "Start routine" }
    var startStatus: String { practiceOnly || reusing || idle?.available == true ? "Starting…" : "Connecting…" }
    func showBoard() {
        dismissScore()
        present?()
    }
    private var host: String {
        #if targetEnvironment(simulator)
        // Simulator previews can browse the local API. Posting still requires
        // production App Attest and never falls back to a browser session.
        if ProcessInfo.processInfo.arguments.contains("--local-leaderboard") {
            return "http://localhost:5292"
        }
        #endif
        return "https://tramped.vercel.app"
    }

    func leaderboardAvailable() async -> Bool {
        guard let url = URL(string: host + "/api/features") else { return false }
        let request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 3)
        guard let (data, response) = try? await network.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200 else { return false }
        return (try? JSONDecoder().decode(Features.self, from: data))?.leaderboard == true
    }

    private func request<T: Decodable>(_ query: String = "", body: [String:String]? = nil, bearer: String? = nil) async throws -> T {
        guard let url = URL(string: host + "/api/ios" + query) else { throw URLError(.badURL) }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        if let bearer { req.setValue("Bearer " + bearer, forHTTPHeaderField: "Authorization") }
        if let body {
            req.httpMethod = "POST"
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try JSONEncoder().encode(body)
        }
        let (data, response) = try await network.data(for: req)
        let decoder = JSONDecoder()
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            if (response as? HTTPURLResponse)?.statusCode == 503 && body?["intent"] == "begin" {
                throw BoardUnavailable()
            }
            let error = try? decoder.decode(Failure.self, from: data)
            throw RankingFailure(error?.error ?? "Standings are unavailable. Try again later.")
        }
        return try decoder.decode(T.self, from: data)
    }

    // The installation ID is public. Its private key remains inside App Attest.
    // The server binds each short-lived nonce to one operation and its fields.
    private func authorize<T: Decodable>(_ intent: String, fields: [String:String] = [:]) async throws -> T {
        guard device.isSupported else {
            throw RankingFailure("Verified routines require a supported iPhone. Free play is available.")
        }
        let key: String
        if let saved = UserDefaults.standard.string(forKey: installation) {
            key = saved
        } else {
            guard intent == "begin" else { throw RankingFailure("Start a routine on this iPhone first.") }
            key = try await device.generateKey()
            UserDefaults.standard.set(key, forKey: installation)
        }
        var body = fields
        body["action"] = "challenge"
        body["intent"] = intent
        body["keyId"] = key
        let challenge: Challenge = try await request(body: body, bearer: token)
        try Task.checkCancellation()
        let digest = Data(SHA256.hash(data: Data(challenge.nonce.utf8)))
        let proof: Data
        do {
            if challenge.enroll {
                proof = try await device.attestKey(key, clientDataHash: digest)
            } else {
                proof = try await device.generateAssertion(key, clientDataHash: digest)
            }
        } catch let error as DCError where error.code == .invalidKey {
            UserDefaults.standard.removeObject(forKey: installation)
            token = nil
            throw RankingFailure("This installation needs a new key. Start another routine to reconnect.")
        }
        try Task.checkCancellation()
        body["action"] = "authorize"
        body["nonce"] = challenge.nonce
        body["proof"] = proof.base64EncodedString()
        return try await request(body: body, bearer: token)
    }

    private func closeIdle() {
        idle?.socket.cancel(with: .normalClosure, reason: nil)
        idle = nil
    }

    private func discardPrevious() {
        guard let score = previous else { return }
        previous = nil
        Task {
            // The ticket expires independently if dismissal happens offline.
            let _: Discarded? = try? await request(body: ["action":"discard","id":score.id,"ticket":score.ticket], bearer: score.token)
        }
    }

    func dismissScore(retrying: Bool = false) {
        if let runID, let ticket = result?.ticket ?? waitingScore?.ticket, let token {
            previous = Unposted(id: runID, token: token, ticket: ticket)
        }
        if !retrying { discardPrevious() }
        token = nil
        runID = nil
        waitingScore = nil
        result = nil
        message = nil
    }

    func browse() async {
        guard !busy else { return }
        if result == nil && board != nil && ProcessInfo.processInfo.systemUptime < boardUntil { return }
        message = nil
        busy = true
        defer { busy = false }
        do {
            // Keep the result visible until the standings include the new post.
            board = try await request("?event=trampoline")
            boardUntil = ProcessInfo.processInfo.systemUptime + 5
            dismissScore()
        } catch {
            board = nil
            dismissScore()
            message = error.localizedDescription
        }
    }

    func publish(as name: String) async {
        guard let id = runID, !busy, result?.state == "verified", let ticket = result?.ticket else { return }
        message = nil
        busy = true
        defer { busy = false }
        let fields = ["id":id, "ticket":ticket, "nickname":name]
        boardUntil = 0
        do {
            do {
                result = try await authorize("publish", fields: fields)
            } catch is URLError {
                // A fresh proof can retry the same post after a lost response.
                result = try await authorize("publish", fields: fields)
            }
            token = nil
            runID = nil
        } catch { message = error.localizedDescription }
    }

    func start() {
        guard !active else { return }
        dismissScore(retrying: true)
        if practiceOnly {
            practice()
            return
        }
        attempt = Task { [weak self] in await self?.connect() }
    }

    private func practice() {
        closeIdle()
        discardPrevious()
        playing = true
        progress?(.count("Practice", 0))
        clock?(true)
    }

    private func open(_ grant: Grant) throws -> URLSessionWebSocketTask {
        guard var url = URLComponents(string: host) else { throw URLError(.badServerResponse) }
        url.scheme = url.scheme == "https" ? "wss" : "ws"
        url.path = "/api/ranked"
        url.queryItems = [URLQueryItem(name:"run", value:grant.id)]
        guard let endpoint = url.url else { throw URLError(.badURL) }
        var req = URLRequest(url: endpoint, timeoutInterval: 15)
        req.setValue("Bearer " + grant.token, forHTTPHeaderField: "Authorization")
        let channel = network.webSocketTask(with: req)
        channel.maximumMessageSize = 4096
        channel.resume()
        return channel
    }

    private func receive(_ channel: URLSessionWebSocketTask) async throws -> PersonalScore {
        let message = try await channel.receive()
        try Task.checkCancellation()
        guard case let .string(text) = message else { throw URLError(.badServerResponse) }
        return try JSONDecoder().decode(PersonalScore.self, from: Data(text.utf8))
    }

    private func startStream() async throws -> URLSessionWebSocketTask {
        // A fresh assertion answers the challenge sent with the verdict.
        // Only the original installation can restart this idle stream.
        if let saved = idle, saved.available, let key = UserDefaults.standard.string(forKey: installation) {
            reusing = true
            idle = nil
            socket = saved.socket
            let digest = Data(SHA256.hash(data: Data(saved.nonce.utf8)))
            let proof: Data
            do {
                proof = try await device.generateAssertion(key, clientDataHash: digest)
            } catch let error as DCError where error.code == .invalidKey {
                UserDefaults.standard.removeObject(forKey: installation)
                throw RankingFailure("This installation needs a new key. Start another routine to reconnect.")
            }
            try Task.checkCancellation()
            let data = try JSONEncoder().encode(Retry(proof: proof.base64EncodedString()))
            do {
                try await saved.socket.send(.string(String(decoding: data, as: UTF8.self)))
                let ready = try await receive(saved.socket)
                guard ready.state == "ready", let id = ready.id, id != saved.id else { throw URLError(.badServerResponse) }
                token = saved.token
                runID = id
                return saved.socket
            } catch {
                try Task.checkCancellation()
                // A stale socket may close before the first frame. Never
                // retry a rejected proof, or resume an attempt in play.
                let code = saved.socket.closeCode
                guard code == .normalClosure || code == .goingAway || code == .abnormalClosure else { throw error }
                saved.socket.cancel(with: .goingAway, reason: nil)
                socket = nil
                reusing = false
            }
        }
        closeIdle()
        let grant: Grant = try await authorize("begin")
        if Task.isCancelled {
            let _: Discarded? = try? await request(body: ["action":"cancel","id":grant.id], bearer: grant.token)
            throw CancellationError()
        }
        token = grant.token
        runID = grant.id
        let channel = try open(grant)
        socket = channel
        let ready = try await receive(channel)
        guard ready.state == "ready", ready.id == grant.id else { throw URLError(.badServerResponse) }
        return channel
    }

    private func connect() async {
        do {
            let channel = try await startStream()
            try Task.checkCancellation()
            previous = nil
            playing = true
            progress?(.count("Routine", 0))
            clock?(true)
            let score = try await receive(channel)
            guard score.state == "verified" || score.state == "incomplete" else { throw URLError(.badServerResponse) }
            // The window starts on the verdict, even during an out-bounce.
            reuseUntil = ProcessInfo.processInfo.systemUptime + Double(score.retryMs ?? 0) / 1000
            if !ending && score.state == "incomplete" { try await Task.sleep(nanoseconds: 380_000_000) }
            conclude(score)
        } catch {
            guard !Task.isCancelled else { return }
            // An unavailable start can still be played locally. Never
            // switch a started live attempt to a local verdict.
            if socket == nil && runID == nil && (error is BoardUnavailable || (error as? URLError)?.code == .notConnectedToInternet) {
                if error is BoardUnavailable { board = AppBoard(enabled: false, entries: board?.entries ?? []) }
                practice()
                return
            }
            let reason = (error as? RankingFailure)?.message ?? "Couldn’t verify the routine. Check your connection and try again."
            conclude(PersonalScore(unavailable: reason))
        }
    }

    func frame(_ text: String, count: Int) {
        guard playing else { return }
        if count == -3, finish == .outBounce {
            finish = .checking
            if let waitingScore { conclude(waitingScore) }
            else { progress?(.status("Checking…")) }
            return
        }
        guard finish == nil else { return }
        let title = socket == nil ? "Practice" : "Routine"
        switch count {
        case -1:
            guard let socket else { return }
            socket.send(.string(text)) { [weak socket] error in
                if error != nil { socket?.cancel(with: .goingAway, reason: nil) }
            }
        case 0...10: progress?(.count(title, count))
        case 11:
            guard let score = try? JSONDecoder().decode(PersonalScore.self, from: Data(text.utf8)) else {
                conclude(PersonalScore(unavailable: "The routine was interrupted."))
                return
            }
            finish = score.state == "verified" ? .outBounce : .checking
            if finish == .outBounce { progress?(.count(title, 10)) }
            else if socket != nil { progress?(.status("Checking…")) }
            // The local result only controls playback on a live connection.
            guard socket == nil else { return }
            if finish == .outBounce { waitingScore = PersonalScore(practice: score) }
            else {
                attempt = Task { [weak self] in
                    try? await Task.sleep(nanoseconds: 380_000_000)
                    if !Task.isCancelled { self?.conclude(PersonalScore(practice: score)) }
                }
            }
        default: conclude(PersonalScore(unavailable: "The routine was interrupted."))
        }
    }

    private func stop() {
        ending = false
        reusing = false
        discardPrevious()
        if !playing, let id = runID, let bearer = token {
            Task {
                let _: Discarded? = try? await request(body: ["action":"cancel","id":id], bearer: bearer)
            }
        }
        attempt?.cancel()
        attempt = nil
        socket?.cancel(with: .goingAway, reason: nil)
        socket = nil
        if playing { clock?(false) }
        playing = false
        finish = nil
        progress?(nil)
    }

    func cancel() {
        closeIdle()
        stop()
        dismissScore()
    }

    func endRoutine() {
        guard playing, let channel = socket else { cancel(); return }
        ending = true
        finish = .checking
        progress?(.status("Ending…"))
        channel.send(.string(#"{"end":true}"#)) { error in
            if error != nil { channel.cancel(with: .goingAway, reason: nil) }
        }
        Task { [weak self] in
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            if let self, self.socket === channel, self.ending { self.cancel() }
        }
    }

    func interruptStart() {
        conclude(PersonalScore(unavailable: "The game was interrupted. Start a new routine."))
    }

    private func conclude(_ score: PersonalScore) {
        if finish == .outBounce {
            waitingScore = score
            return
        }
        waitingScore = nil
        let wasEnding = ending
        if score.retry == true, let channel = socket, let id = runID, let bearer = token, let nonce = score.nonce {
            idle = IdleConnection(socket: channel, id: id, token: bearer, nonce: nonce, until: reuseUntil)
            socket = nil
        } else { closeIdle() }
        stop()
        openingGym = false
        if score.ticket == nil {
            token = nil
            runID = nil
        }
        result = score
        if wasEnding { dismissScore() }
        else { present?() }
    }
}
