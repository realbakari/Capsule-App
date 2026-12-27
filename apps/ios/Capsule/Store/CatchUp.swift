import Foundation

/*
 * Reading the lists again after the connection was away, without losing what
 * arrives by itself while they're being read. The computer answers with four
 * separate lists, and its events keep coming meanwhile; whatever an event
 * changed since the question was asked is newer than the answer.
 */

/// The lists as the computer sent them.
nonisolated struct Lists: Sendable {
    var projects: [Project] = []
    var threads: [ChatThread] = []
    var runs: [Run] = []
    var approvals: [Approval] = []
}

/// What was known when the lists were asked for.
nonisolated struct Asked: Sendable {
    var at = Date.now
    var runs: [String: Run] = [:]
    var approvals: [Approval] = []
}

nonisolated enum CatchUp {
    /// The newest turn of each thread, by thread.
    static func runs(_ read: [Run], asked: [String: Run], now: [String: Run]) -> [String: Run] {
        var latest = Dictionary(read.map { ($0.sessionId, $0) }, uniquingKeysWith: { $0.createdAt >= $1.createdAt ? $0 : $1 })
        for (threadID, run) in now where run != asked[threadID] && run.supersedes(latest[threadID]) {
            // Two readings can overlap: between two live copies of one turn, the later one stands.
            if let listed = latest[threadID], listed.id == run.id, listed.updatedAt > run.updatedAt { continue }
            latest[threadID] = run
        }
        return latest
    }

    /// The pending ones. `settled` were answered since the connection began, so an answer read before that is out of date.
    static func approvals(_ read: [Approval], asked: [Approval], now: [Approval], settled: Set<String>) -> [Approval] {
        let pending = read.filter { $0.status == .pending && !settled.contains($0.id) }
        let known = Set(asked.map(\.id)).union(pending.map(\.id))
        return pending + now.filter { !known.contains($0.id) }
    }
}

/// Does something soon after it's first asked for, and no more often than that. Asking again
/// doesn't put it off: with an agent writing, something asks many times a second.
final class Pacer {
    private let pause: Duration
    private var waiting: Task<Void, Never>?

    init(pause: Duration) { self.pause = pause }

    func request(_ work: @escaping () async -> Void) {
        guard waiting == nil else { return }
        waiting = Task { [weak self, pause] in
            try? await Task.sleep(for: pause)
            guard !Task.isCancelled else { return }
            self?.waiting = nil
            await work()
        }
    }

    func cancel() {
        waiting?.cancel()
        waiting = nil
    }
}

/// A read that news keeps asking for: one runs, and however much is asked meanwhile, one more follows it.
final class OneAtATime {
    private var running = false
    private var again = false

    func ask(_ read: @escaping () async -> Void) {
        guard !running else { again = true; return }
        running = true
        Task {
            repeat { again = false; await read() } while again
            running = false
        }
    }
}
