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
    let rank: Int?
    let retry: Bool?
    let repeats: Int?

    init(unavailable reason: String) {
        state = "incomplete"
        self.reason = reason
        id = nil
        points = nil
        parts = nil
        ticket = nil
        rank = nil
        retry = nil
        repeats = nil
    }

    init(practice score: PersonalScore) {
        state = score.state == "verified" ? "practice" : "incomplete"
        points = score.points
        parts = score.parts
        reason = score.reason
        id = nil
        ticket = nil
        rank = nil
        retry = nil
        repeats = score.repeats
    }
}

struct AppBoard: Decodable {
    struct Entry: Decodable {
        let rank, points: Int
        let nickname: String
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
    private struct Challenge: Decodable { let nonce: String; let enroll: Bool }
    private struct Grant: Decodable { let id, token: String }
    private struct Discarded: Decodable {}
    private struct Failure: Decodable { let error: String }

    @Published private(set) var board: AppBoard?
    @Published private(set) var result: PersonalScore?
    @Published private(set) var message: String?
    @Published private(set) var busy = false
    @Published var openingGym = false
    var clock: ((Bool) -> Void)?
    var progress: ((String?) -> Void)?
    var present: (() -> Void)?
    private let device = DCAppAttestService.shared
    private let installation = "tramped.app-attest.v1"
    private let network = URLSession(configuration: .ephemeral)
    private var token: String?
    private var socket: URLSessionWebSocketTask?
    private var idle: URLSessionWebSocketTask?
    private var reuseUntil: TimeInterval = 0
    private var runID: String?
    private var attempt: Task<Void, Never>?
    private var playing = false
    enum Finish { case outBounce, checking }
    private(set) var finish: Finish?
    private var waitingScore: PersonalScore?
    var active: Bool { attempt != nil || playing }
    var practiceOnly: Bool { !device.isSupported || board?.enabled == false }
    var startLabel: String { practiceOnly ? "Practice routine" : "Start routine" }
    func showBoard() {
        dismissScore()
        board = nil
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
        idle?.cancel(with: .normalClosure, reason: nil)
        idle = nil
    }

    func dismissScore(retrying: Bool = false) {
        if !retrying { closeIdle() }
        if let id = runID, let ticket = result?.ticket ?? waitingScore?.ticket, let bearer = token {
            Task {
                // The ticket expires independently if dismissal happens offline.
                let _: Discarded? = try? await request(body: ["action":"discard","id":id,"ticket":ticket], bearer: bearer)
            }
        }
        token = nil
        runID = nil
        waitingScore = nil
        result = nil
        message = nil
    }

    func browse() async {
        guard !busy else { return }
        message = nil
        busy = true
        defer { busy = false }
        do {
            // Keep the result visible until the standings include the new post.
            board = try await request("?event=trampoline")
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
        playing = true
        progress?("Practice · 0/10")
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

    private func connect() async {
        do {
            let grant: Grant = try await authorize("begin")
            try Task.checkCancellation()
            token = grant.token
            let id = grant.id
            runID = id
            let channel: URLSessionWebSocketTask
            if let previous = idle, previous.state == .running, ProcessInfo.processInfo.systemUptime < reuseUntil {
                // The new grant still comes from App Attest. Only the transport
                // survives the previous routine, never its controls or ticket.
                idle = nil
                channel = previous
                socket = channel
                let data = try JSONEncoder().encode(["retry": id, "token": grant.token])
                try await channel.send(.string(String(decoding: data, as: UTF8.self)))
            } else {
                closeIdle()
                channel = try open(grant)
                socket = channel
            }
            while !Task.isCancelled {
                let message = try await channel.receive()
                try Task.checkCancellation()
                guard case let .string(text) = message else { throw URLError(.badServerResponse) }
                let score = try JSONDecoder().decode(PersonalScore.self, from: Data(text.utf8))
                if !playing {
                    guard score.state == "ready", score.id == id else { throw URLError(.badServerResponse) }
                    playing = true
                    progress?("Routine · 0/10")
                    clock?(true)
                } else {
                    guard score.state == "verified" || score.state == "incomplete" else { throw URLError(.badServerResponse) }
                    // The server's idle window starts on the verdict, even
                    // when the gymnast is still in the air.
                    if score.retry == true { reuseUntil = ProcessInfo.processInfo.systemUptime + 15 }
                    if score.state == "incomplete" { try await Task.sleep(nanoseconds: 380_000_000) }
                    conclude(score)
                    return
                }
            }
        } catch {
            guard !Task.isCancelled else { return }
            // An unavailable start can still be played locally. Never
            // switch a started live attempt to a local verdict.
            if runID == nil && (error is BoardUnavailable || (error as? URLError)?.code == .notConnectedToInternet) {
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
            else { progress?("Checking…") }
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
        case 0...10: progress?("\(title) · \(count)/10")
        case 11:
            guard let score = try? JSONDecoder().decode(PersonalScore.self, from: Data(text.utf8)) else {
                conclude(PersonalScore(unavailable: "The routine was interrupted."))
                return
            }
            finish = score.state == "verified" ? .outBounce : .checking
            if finish == .outBounce { progress?("\(title) · 10/10") }
            else if socket != nil { progress?("Checking…") }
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
        stop()
        dismissScore()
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
        if score.retry == true {
            idle = socket
            socket = nil
        } else { closeIdle() }
        stop()
        openingGym = false
        if score.ticket == nil {
            token = nil
            runID = nil
        }
        result = score
        present?()
    }
}
