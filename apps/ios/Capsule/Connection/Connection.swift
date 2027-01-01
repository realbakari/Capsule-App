import Foundation

/*
 * One live connection to a paired computer.
 *
 * The protocol is the one the browser workspace speaks: the first frame
 * carries the bearer token (never the URL), the computer answers `ready`
 * with the scopes it granted, and from then on calls are `{id, channel,
 * args}` frames answered by `result`, with `event` frames in between.
 *
 * Two rules matter more than the rest:
 *  - A call in flight when the socket drops fails. It is never replayed on
 *    the next connection: it may have started a turn or resolved an
 *    approval already, and doing it twice is worse than asking again.
 *  - Close code 4401 means the pairing is over (revoked or expired). The
 *    connection stops retrying instead of hammering a door that is shut.
 */
nonisolated enum ConnectionState: Equatable, Sendable {
    case idle
    case connecting(attempt: Int)
    case ready(scopes: [String])
    case waiting(retryAt: Date, reason: String)
    /// Something answered at the address with another certificate. Nothing was sent to it.
    case untrusted
    case unauthorized
}

nonisolated enum ServerEvent: Sendable {
    case run(Run)
    case runEvent(RunEvent)
    case message(ChatMessage)
    case approval(Approval)
    case followUps(sessionID: String, FollowUps)
    /// The computer took these out of the conversation, such as a message the agent never read.
    case messagesRemoved(sessionID: String, ids: [String])
    /// Something else changed on the computer.
    case state(command: String?)

    /// News the lists don't show. Everything else means reading them again, a new kind included.
    private static let elsewhere: Set<String> = [
        "update-status", "clone-progress", "remote-updated", "provider-usage", "terminal-command", "long-command", "files-updated", "git-updated",
        "project-actions-updated", "skills-updated", "teams-updated", "notes-updated", "automations-updated", "status-line-updated",
        "settings-updated", "config-updated", "open-browser", "open-session", "harness-configuration", "app-shutting-down",
    ]
    static func changesLists(_ command: String?) -> Bool { !(command.map(elsewhere.contains) ?? false) }
}

nonisolated enum Signal: Sendable {
    case state(ConnectionState)
    case event(ServerEvent)
    /// The computer extended the pairing; this is its new end.
    case renewed(Date)
    /// The address didn't answer at all (not a refusal or a bad certificate).
    case unreachable
    /// What the computer said about itself when it accepted the connection. `uploads` is the kinds of
    /// file it takes; nil from a computer that doesn't say. `takesPosts` is whether it lets a paired device write in a channel,
    /// and `takesChannelFiles` whether such a message keeps its files.
    case hello(version: String?, protocolVersion: Int, uploads: [String]?, takesPosts: Bool, takesChannelFiles: Bool)
    /// It answered here, and can be reached at these too.
    case reached(PairedHost.Place, reports: [PairedHost.Place])
    /// Its name at the relay, or nil when it uses none.
    case relay(PairedHost.Place?)
}

nonisolated struct RemoteError: LocalizedError, Sendable {
    let message: String
    /// The computer may have done it all the same: no answer came, not a refusal.
    var mayHaveArrived = false
    var errorDescription: String? { message }

    static let disconnected = RemoteError(message: String(localized: "Lost the connection to your computer. Check the conversation before trying again — the request may have gone through."), mayHaveArrived: true)
    static let notConnected = RemoteError(message: String(localized: "Not connected to your computer."))
    /// No answer in time. A read can simply be repeated; a write may have been done all the same.
    static func timedOut(_ channel: String) -> RemoteError {
        switch channel {
        case "sendMessage", "updateFollowUps":
            RemoteError(message: String(localized: "Your computer didn't confirm the message in time. It may have arrived: check the conversation before sending it again."), mayHaveArrived: true)
        case "createSession", "resolveApproval", "answerAgentQuestion", "stopRun", "forceStopRun",
             "renameSession", "archiveSession", "restoreSession", "pinSession", "setSessionTurnMode", "updateChannel":
            RemoteError(message: String(localized: "Your computer didn't confirm this in time. It may have gone through: check before trying again."), mayHaveArrived: true)
        default:
            RemoteError(message: String(localized: "Your computer took too long to answer. Try again."))
        }
    }
    static let tooMany = RemoteError(message: String(localized: "Too many requests are waiting. Try again in a moment."))
}

actor Connection {
    private var host: PairedHost
    private let token: String
    private let trust: PinnedTrust
    private var session: URLSession
    private let continuation: AsyncStream<Signal>.Continuation
    nonisolated let signals: AsyncStream<Signal>

    private var task: URLSessionWebSocketTask?
    private var generation = 0
    private var nextID = 1
    private var pending: [Int: CheckedContinuation<Data, Error>] = [:]
    private var failures = 0
    private var stopped = true
    private var isReady = false
    private var retryTask: Task<Void, Never>?
    private var handshakeExpired = false
    /// The place being tried, counted through `host.places`; a round ends when each has been.
    private var turn = 0
    /// Something at one of the places in this round had another certificate.
    private var refusedInRound = false
    private var place: PairedHost.Place
    /// This device is on mobile data, where a home network can't be.
    private var mobileData: Bool
    /// The relay led there last, on the network this device is still on.
    private var relayWorked = false

    init(host: PairedHost, token: String, mobileData: Bool = false) {
        self.host = host
        self.mobileData = mobileData
        place = host.places[0]
        self.token = token
        self.trust = PinnedTrust(fingerprint: host.fingerprint)
        self.session = trust.makeSession()
        (signals, continuation) = AsyncStream.makeStream(bufferingPolicy: .bufferingNewest(512))
    }

    deinit {
        continuation.finish()
        session.invalidateAndCancel()
    }

    // MARK: Lifecycle

    func start() {
        guard stopped else { return }
        stopped = false
        connect()
    }

    /// Closes the socket and stops retrying. Pending calls fail.
    func stop() {
        stopped = true
        retryTask?.cancel()
        retryTask = nil
        drop(error: RemoteError.disconnected, emit: .idle)
        task?.cancel(with: .goingAway, reason: nil)
        task = nil
    }

    /// Points at a new address (found by discovery or typed in) and tries it now, before the others.
    func relocate(to newHost: PairedHost) {
        host = newHost
        guard !stopped else { return }
        startOver()
    }

    private func startOver() {
        retryTask?.cancel()
        failures = 0
        turn = 0
        refusedInRound = false
        connect()
    }

    /// The network changed or the app came back: a socket can look open long after it died.
    /// Asks it at once, and starts over if there's no answer.
    func checkNow() async {
        if isReady, await ping(generation: generation, patience: .seconds(3)) { return }
        reconnectNow()
    }

    /// This device moved to another network, so what was learned about the last one no longer holds.
    func networkChanged(mobileData: Bool) async {
        self.mobileData = mobileData
        relayWorked = false
        // Perhaps home again, where its own address is the shorter way. Not while an answer is still awaited.
        if isReady, place == host.relay, !mobileData, pending.isEmpty { startOver() } else { await checkNow() }
    }

    /// Skips the backoff, for when the network or the app just came back.
    func reconnectNow() {
        guard !stopped, !isReady else { return }
        startOver()
    }

    private func connect() {
        task?.cancel(with: .goingAway, reason: nil)
        generation += 1
        let current = generation
        // The old socket's end is no longer listened to, so what was asked on it fails here.
        failPending(RemoteError.disconnected)
        isReady = false
        handshakeExpired = false
        _ = trust.takeRefusal()
        continuation.yield(.state(.connecting(attempt: failures + 1)))

        let places = host.places(relayFirst: mobileData || relayWorked)
        place = places[turn % places.count]
        guard let url = host.at(place == host.relay ? place.behindRelay : place).socketURL else { addressInvalid(); return }
        var request = URLRequest(url: url)
        // With somewhere else to look, a silent address isn't worth a long wait.
        request.timeoutInterval = place == host.relay ? 15 : host.relay != nil ? 3 : host.places.count > 1 ? 6 : 15
        if let origin = host.originHeader { request.setValue(origin, forHTTPHeaderField: "origin") }
        // A new session each time: one kept across a change of network can hold on to a route that is gone.
        session.finishTasksAndInvalidate()
        session = trust.makeSession(through: place == host.relay ? place : nil)
        let socket = session.webSocketTask(with: request)
        socket.maximumMessageSize = 32 * 1024 * 1024
        task = socket
        socket.resume()

        Task { await self.handshake(socket, generation: current) }
    }

    /// A stored address that can't be one. Looking for the computer on the network, or
    /// editing the address, can still fix it, so this waits instead of giving up.
    private func addressInvalid() {
        task = nil
        failures += 1
        let delay = 30.0
        drop(error: RemoteError.notConnected, emit: .waiting(retryAt: .now + delay, reason: String(localized: "This computer's address isn't valid. Edit it in Settings.")))
        continuation.yield(.unreachable)
        scheduleRetry(after: delay)
    }

    private func handshake(_ socket: URLSessionWebSocketTask, generation current: Int) async {
        do {
            let hello = try JSONSerialization.data(withJSONObject: ["token": token])
            try await socket.send(.string(String(decoding: hello, as: UTF8.self)))
        } catch {
            await lost(socket, generation: current, error: error)
            return
        }
        // The computer must answer within ten seconds or the attempt is over.
        let timeout = Task { [weak self] in
            try? await Task.sleep(for: .seconds(10))
            guard !Task.isCancelled else { return }
            await self?.handshakeTimedOut(socket, generation: current)
        }
        await receiveLoop(socket, generation: current, timeout: timeout)
    }

    private func handshakeTimedOut(_ socket: URLSessionWebSocketTask, generation current: Int) {
        guard current == generation, !isReady else { return }
        handshakeExpired = true
        socket.cancel(with: .goingAway, reason: nil)
    }

    private func receiveLoop(_ socket: URLSessionWebSocketTask, generation current: Int, timeout: Task<Void, Never>) async {
        defer { timeout.cancel() }
        while current == generation {
            let message: URLSessionWebSocketTask.Message
            do {
                message = try await socket.receive()
            } catch {
                await lost(socket, generation: current, error: error)
                return
            }
            let data: Data
            switch message {
            case .string(let text): data = Data(text.utf8)
            case .data(let bytes): data = bytes
            @unknown default: continue
            }
            if handle(frame: data, timeout: timeout) == false {
                socket.cancel(with: .protocolError, reason: nil)
                await lost(socket, generation: current, error: RemoteError.disconnected)
                return
            }
        }
    }

    /// Returns false when the frame is unreadable, which ends the connection.
    private func handle(frame data: Data, timeout: Task<Void, Never>) -> Bool {
        guard let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let type = object["type"] as? String else { return false }
        switch type {
        case "ready":
            timeout.cancel()
            failures = 0
            isReady = true
            let scopes = object["scopes"] as? [String] ?? []
            if let expires = (object["expiresAt"] as? NSNumber)?.doubleValue {
                continuation.yield(.renewed(Date(timeIntervalSince1970: expires / 1000)))
            }
            continuation.yield(.hello(version: object["version"] as? String, protocolVersion: (object["protocol"] as? NSNumber)?.intValue ?? 0,
                                      uploads: object["uploads"] as? [String], takesPosts: object["channelPosts"] as? Bool ?? false, takesChannelFiles: object["channelFiles"] as? Bool ?? false))
            let answered = place, viaRelay = place == host.relay, port = (object["port"] as? NSNumber)?.intValue
            let reports = (object["addresses"] as? [String] ?? []).map { PairedHost.Place(host: $0, port: port ?? answered.port) }
            host.reached(at: answered, reports: reports)
            learnRelay(object["relay"] as? String)
            relayWorked = viaRelay
            turn = 0
            refusedInRound = false
            continuation.yield(.reached(answered, reports: reports))
            continuation.yield(.state(.ready(scopes: scopes)))
            startKeepAlive(generation: generation)
        case "relay":
            learnRelay(object["relay"] as? String)
        case "result":
            guard let id = (object["id"] as? NSNumber)?.intValue, let waiter = pending.removeValue(forKey: id) else { break }
            if let error = object["error"] as? String {
                waiter.resume(throwing: RemoteError(message: error))
            } else {
                let value = object["result"] ?? NSNull()
                let encoded = (try? JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed])) ?? Data("null".utf8)
                waiter.resume(returning: encoded)
            }
        case "event":
            guard let name = object["event"] as? String, let payload = object["payload"] else { break }
            if let event = Self.decodeEvent(name: name, payload: payload) { continuation.yield(.event(event)) }
        default:
            break
        }
        return true
    }

    private func learnRelay(_ name: String?) {
        host.relay = host.fingerprint == nil ? nil : name.flatMap(HostAddress.relay)
        continuation.yield(.relay(host.relay))
    }

    static func decodeEvent(name: String, payload: Any) -> ServerEvent? {
        guard let data = try? JSONSerialization.data(withJSONObject: payload, options: [.fragmentsAllowed]) else { return nil }
        let decoder = JSONDecoder()
        switch name {
        case "capsule:event:run":
            // The run channel carries both run records and their log events.
            if let event = try? decoder.decode(RunEvent.self, from: data) { return .runEvent(event) }
            if let run = try? decoder.decode(Run.self, from: data) { return .run(run) }
            return nil
        case "capsule:event:message":
            return (try? decoder.decode(ChatMessage.self, from: data)).map(ServerEvent.message)
        case "capsule:event:approval":
            return (try? decoder.decode(Approval.self, from: data)).map(ServerEvent.approval)
        case "capsule:event:state":
            if let object = payload as? [String: Any], object["command"] as? String == "follow-ups-updated",
               let sessionID = object["sessionId"] as? String, let value = object["followUps"],
               let raw = try? JSONSerialization.data(withJSONObject: value),
               let followUps = try? decoder.decode(FollowUps.self, from: raw) {
                return .followUps(sessionID: sessionID, followUps)
            }
            let command = (payload as? [String: Any])?["command"] as? String
            if command == "messages-removed", let object = payload as? [String: Any],
               let sessionID = object["sessionId"] as? String, let ids = object["messageIds"] as? [String] {
                return .messagesRemoved(sessionID: sessionID, ids: ids)
            }
            return .state(command: command)
        default:
            return nil
        }
    }

    private func startKeepAlive(generation current: Int) {
        Task { [weak self] in
            while true {
                try? await Task.sleep(for: .seconds(25))
                guard let self, await self.ping(generation: current) else { return }
            }
        }
    }

    /// A ping that goes unanswered means the socket is dead even if iOS hasn't said so.
    private func ping(generation current: Int, patience: Duration = .seconds(10)) async -> Bool {
        guard current == generation, isReady, let socket = task else { return false }
        let answered: Bool = await withCheckedContinuation { done in
            let once = Once()
            socket.sendPing { error in if once.claim() { done.resume(returning: error == nil) } }
            Task {
                try? await Task.sleep(for: patience)
                if once.claim() { done.resume(returning: false) }
            }
        }
        if !answered, current == generation {
            socket.cancel(with: .goingAway, reason: nil)
            await lost(socket, generation: current, error: RemoteError.disconnected)
            return false
        }
        return true
    }

    private func lost(_ socket: URLSessionWebSocketTask, generation current: Int, error: Error) async {
        guard current == generation else { return }
        generation += 1
        task = nil
        let answeredBefore = isReady
        isReady = false
        if socket.closeCode.rawValue == 4401 {
            stopped = true
            drop(error: RemoteError(message: String(localized: "This pairing expired or was removed on your computer. Pair again to continue.")), emit: .unauthorized)
            return
        }
        guard !stopped else { drop(error: RemoteError.disconnected, emit: .idle); return }
        let refused = trust.takeRefusal()
        if refused { refusedInRound = true }
        let nowhere = (error as? URLError).map { [.cannotConnectToHost, .cannotFindHost, .timedOut, .networkConnectionLost].contains($0.code) } ?? false
        // One that worked a moment ago is tried again first; the rest take their turns, at once.
        if !answeredBefore {
            turn += 1
            if turn % host.places.count != 0 {
                if nowhere || refused { continuation.yield(.unreachable) }
                scheduleRetry(after: 0.2)
                return
            }
        }
        let onlyRefused = refusedInRound
        refusedInRound = false
        if onlyRefused {
            // Trying again there won't help, but the computer may be found at another address.
            failures += 1
            drop(error: RemoteError.disconnected, emit: .untrusted)
            continuation.yield(.unreachable)
            scheduleRetry(after: 30)
            return
        }
        let delay = Self.backoff(failures: failures)
        failures += 1
        let reason = handshakeExpired ? String(localized: "Your computer didn't answer.") : Self.describe(error, closeCode: socket.closeCode)
        drop(error: RemoteError.disconnected, emit: .waiting(retryAt: .now + delay, reason: reason))
        if nowhere { continuation.yield(.unreachable) }
        scheduleRetry(after: delay)
    }

    private func scheduleRetry(after delay: Double) {
        retryTask?.cancel()
        retryTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(delay))
            guard !Task.isCancelled else { return }
            await self?.retry()
        }
    }

    private func retry() {
        guard !stopped, !isReady else { return }
        connect()
    }

    private func drop(error: Error, emit state: ConnectionState) {
        isReady = false
        failPending(error)
        continuation.yield(.state(state))
    }

    private func failPending(_ error: Error) {
        let waiting = pending
        pending.removeAll()
        for waiter in waiting.values { waiter.resume(throwing: error) }
    }

    /// 1.5 s doubling to 30 s, with jitter so several phones don't retry in step.
    static func backoff(failures: Int) -> Double {
        let base = min(30, 1.5 * pow(2, Double(min(failures, 5))))
        return base * Double.random(in: 0.8...1.2)
    }

    /// Why there's no connection when this device has no network at all.
    nonisolated static let noNetwork = String(localized: "No network connection.")

    static func describe(_ error: Error, closeCode: URLSessionWebSocketTask.CloseCode) -> String {
        if closeCode.rawValue == 1013 { return String(localized: "This device fell behind; refreshing.") }
        if closeCode == .goingAway { return String(localized: "Your computer closed the connection.") }
        if let url = error as? URLError {
            switch url.code {
            case .notConnectedToInternet: return noNetwork
            case .cannotConnectToHost, .cannotFindHost, .timedOut: return String(localized: "Can't reach your computer.")
            case .serverCertificateUntrusted, .serverCertificateHasUnknownRoot, .secureConnectionFailed:
                return String(localized: "Couldn't verify your computer's identity.")
            default: break
            }
        }
        return String(localized: "Connection lost.")
    }

    // MARK: Calls

    func call(_ channel: String, _ args: [JSONValue] = [], timeout: Duration = .seconds(30)) async throws -> Data {
        guard isReady, let socket = task else { throw RemoteError.notConnected }
        guard pending.count < 64 else { throw RemoteError.tooMany }
        let id = nextID
        nextID += 1
        struct Frame: Encodable { let id: Int; let channel: String; let args: [JSONValue] }
        let frame = try JSONEncoder().encode(Frame(id: id, channel: channel, args: args))
        // A reply that never comes must not leave a spinner forever.
        Task { [weak self] in
            try? await Task.sleep(for: timeout)
            await self?.expire(id: id, error: .timedOut(channel))
        }
        return try await withCheckedThrowingContinuation { waiter in
            pending[id] = waiter
            Task {
                do {
                    try await socket.send(.string(String(decoding: frame, as: UTF8.self)))
                } catch {
                    self.expire(id: id, error: .disconnected)
                }
            }
        }
    }

    private func expire(id: Int, error: RemoteError) {
        pending.removeValue(forKey: id)?.resume(throwing: error)
    }

    func call<T: Decodable & Sendable>(_ channel: String, _ args: [JSONValue] = [], as type: T.Type, timeout: Duration = .seconds(30)) async throws -> T {
        let data = try await call(channel, args, timeout: timeout)
        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            throw RemoteError(message: String(localized: "Your computer sent data this app doesn't understand (\(channel)). Update Capsule on your computer and on this device."), mayHaveArrived: true)
        }
    }
}

/// A flag that can be claimed once, from any thread.
nonisolated final class Once: @unchecked Sendable {
    private let lock = NSLock()
    private var done = false
    func claim() -> Bool {
        lock.lock(); defer { lock.unlock() }
        if done { return false }
        done = true
        return true
    }
}
