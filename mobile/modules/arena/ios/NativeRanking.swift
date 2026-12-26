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
    let nickname: String?
    let token: String?

    init(unavailable reason: String) {
        state = "incomplete"
        self.reason = reason
        id = nil
        points = nil
        parts = nil
        nickname = nil
        token = nil
    }

    init(practice score: PersonalScore) {
        state = score.state == "verified" ? "practice" : "incomplete"
        points = score.points
        parts = score.parts
        reason = score.reason
        id = nil
        nickname = nil
        token = nil
    }
}

struct AppBoard: Decodable {
    struct Entry: Decodable {
        let rank, points: Int
        let nickname: String
        let yours: Bool
    }
    let enabled: Bool
    let nickname: String?
    let entries: [Entry]
    let recent: PersonalScore?
    let best: Entry?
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
    private struct Grant: Decodable { let id, token, nickname: String? }
    private struct Failure: Decodable { let error: String }

    @Published private(set) var board: AppBoard?
    @Published private(set) var result: PersonalScore?
    @Published private(set) var message: String?
    @Published private(set) var busy = false
    @Published private(set) var nickname: String?
    var clock: ((Bool) -> Void)?
    var progress: ((String?) -> Void)?
    var present: (() -> Void)?
    private let device = DCAppAttestService.shared
    private let installation = "tramped.app-attest.v1"
    private let network = URLSession(configuration: .ephemeral)
    private var token: String?
    private var socket: URLSessionWebSocketTask?
    private var runID: String?
    private var attempt: Task<Void, Never>?
    private var playing = false
    private var checking = false
    var active: Bool { attempt != nil || playing }
    var practiceOnly: Bool { !device.isSupported || board?.enabled == false }
    var startLabel: String { practiceOnly ? "Practice routine" : "Start routine" }
    func showBoard() {
        result = nil
        message = nil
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

    private func request<T: Decodable>(_ query: String = "", body: [String:String]? = nil) async throws -> T {
        guard let url = URL(string: host + "/api/ios" + query) else { throw URLError(.badURL) }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        if let token { req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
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
        let challenge: Challenge = try await request(body: body)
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
        return try await request(body: body)
    }

    func browse() async {
        guard !busy else { return }
        result = nil
        message = nil
        busy = true
        defer { busy = false }
        if token == nil, UserDefaults.standard.string(forKey: installation) != nil {
            let grant: Grant? = try? await authorize("resume")
            token = grant?.token
        }
        do {
            let table: AppBoard = try await request("?event=trampoline")
            board = table
            nickname = table.nickname
        } catch { message = error.localizedDescription }
    }

    func openRecent() async {
        guard let id = board?.recent?.id, !busy else { return }
        message = nil
        busy = true
        defer { busy = false }
        do {
            let score: PersonalScore = try await request("?run=" + id)
            runID = id
            result = score
        } catch { message = error.localizedDescription }
    }

    func publish(as name: String) async {
        guard let id = runID, !busy, result?.state == "verified" else { return }
        message = nil
        busy = true
        defer { busy = false }
        do {
            let score: PersonalScore = try await authorize("publish", fields: ["id":id,"nickname":name])
            token = score.token ?? token
            nickname = score.nickname
            result = score
        } catch {
            if let saved: PersonalScore = try? await request("?run=" + id),
               ["published","review"].contains(saved.state) {
                result = saved
                nickname = saved.nickname
            } else { message = error.localizedDescription }
        }
    }

    func start() {
        guard !active else { return }
        result = nil
        message = nil
        runID = nil
        checking = false
        if practiceOnly {
            practice()
            return
        }
        attempt = Task { [weak self] in await self?.connect() }
        progress?("Connecting…")
    }

    private func practice() {
        playing = true
        progress?("Practice · 0/10")
        clock?(true)
    }

    private func connect() async {
        do {
            let grant: Grant = try await authorize("begin")
            try Task.checkCancellation()
            token = grant.token ?? token
            nickname = grant.nickname
            guard let id = grant.id, let token, var url = URLComponents(string: host) else {
                throw URLError(.badServerResponse)
            }
            runID = id
            url.scheme = url.scheme == "https" ? "wss" : "ws"
            url.path = "/api/ranked"
            url.queryItems = [URLQueryItem(name:"run", value:id)]
            guard let endpoint = url.url else { throw URLError(.badURL) }
            var req = URLRequest(url: endpoint, timeoutInterval: 15)
            req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
            let channel = network.webSocketTask(with: req)
            channel.maximumMessageSize = 4096
            socket = channel
            channel.resume()
            while !Task.isCancelled {
                let message = try await channel.receive()
                try Task.checkCancellation()
                guard case let .string(text) = message else { throw URLError(.badServerResponse) }
                let score = try JSONDecoder().decode(PersonalScore.self, from: Data(text.utf8))
                if score.state == "ready", score.id == id, !playing {
                    playing = true
                    progress?("Routine · 0/10")
                    clock?(true)
                } else {
                    try await Task.sleep(nanoseconds: 380_000_000)
                    conclude(score)
                    return
                }
            }
        } catch {
            guard !Task.isCancelled else { return }
            // An unavailable start can still be played locally. Never
            // switch a started live attempt to a local verdict.
            if runID == nil && (error is BoardUnavailable || (error as? URLError)?.code == .notConnectedToInternet) {
                practice()
                return
            }
            if checking, let id = runID {
                for _ in 0..<3 {
                    try? await Task.sleep(nanoseconds: 600_000_000)
                    guard !Task.isCancelled else { return }
                    if let saved: PersonalScore = try? await request("?run=" + id),
                       saved.state != "live", !Task.isCancelled {
                        conclude(saved)
                        return
                    }
                }
            }
            guard !Task.isCancelled else { return }
            let reason = (error as? RankingFailure)?.message ?? "Couldn’t verify the routine. Check your connection and try again."
            conclude(PersonalScore(unavailable: reason))
        }
    }

    func frame(_ text: String, count: Int) {
        guard playing, !checking else { return }
        guard let socket else {
            if (0...10).contains(count) {
                progress?("Practice · \(count)/10")
            } else if count == 11, let score = try? JSONDecoder().decode(PersonalScore.self, from: Data(text.utf8)) {
                checking = true
                attempt = Task { [weak self] in
                    try? await Task.sleep(nanoseconds: 380_000_000)
                    if !Task.isCancelled { self?.conclude(PersonalScore(practice: score)) }
                }
            } else if count != -1 {
                conclude(PersonalScore(unavailable: "The practice routine was interrupted."))
            }
            return
        }
        switch count {
        case -1:
            socket.send(.string(text)) { [weak socket] error in
                if error != nil { socket?.cancel(with: .goingAway, reason: nil) }
            }
        case 0...10: progress?("Routine · \(count)/10")
        case 11:
            checking = true
            progress?("Checking…")
        default: conclude(PersonalScore(unavailable: "The routine was interrupted."))
        }
    }

    func cancel() {
        attempt?.cancel()
        attempt = nil
        socket?.cancel(with: .goingAway, reason: nil)
        socket = nil
        if playing { clock?(false) }
        playing = false
        progress?(nil)
    }

    private func conclude(_ score: PersonalScore) {
        cancel()
        result = score
        present?()
    }
}
