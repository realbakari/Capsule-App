import ActivityKit
import AppIntents
import Foundation

/*
 * Shared by the app and the widget extension.
 *
 * A Live Activity for one running turn: what the agent is doing, for how
 * long, and — when it stops to ask — the request, with Allow once and Deny.
 * The app starts and updates it from its own connection; nothing is pushed
 * through any server.
 */
nonisolated struct CapsuleActivityAttributes: ActivityAttributes, Sendable {
    nonisolated struct ContentState: Codable, Hashable, Sendable {
        enum Phase: String, Codable, Hashable, Sendable { case working, approval, finished, failed, stopped }
        var phase: Phase
        /// "Running npm test", "Editing Forecast.swift"…
        var step: String?
        var startedAt: Date
        var finishedAt: Date?
        var approvalID: String?
        var approvalAction: String?
        /// The command or file the agent asked about.
        var approvalDetail: String?
        /// A question is answered in the app: no buttons here, only a way in.
        var isQuestion: Bool? = nil
        /// The agent offered no "allow once"; only Deny is shown.
        var denyOnly: Bool? = nil
        /// When the app last heard this, for an activity it can no longer keep up to date.
        var updatedAt: Date? = nil
    }

    var threadID: String
    var threadTitle: String
    var projectName: String
    /// Which paired computer the turn runs on, so an answer goes to it after switching computers.
    var hostID: String? = nil
}

/// `capsule://thread?id=…&host=…`: a thread on one of this phone's paired computers. With `fp`
/// instead of `host`, on any device paired with the computer that has that certificate.
nonisolated enum ThreadLink {
    static func url(threadID: String, hostID: String? = nil, fingerprint: String? = nil) -> URL? {
        var components = URLComponents()
        components.scheme = "capsule"
        components.host = "thread"
        let items: [(name: String, value: String?)] = [("id", threadID), ("host", hostID), ("fp", fingerprint)]
        components.queryItems = items.filter { $0.value != nil }.map { URLQueryItem(name: $0.name, value: $0.value) }
        return components.url
    }
}

/// What the Home Screen widget shows. Written by the app, read by the widget.
nonisolated struct WidgetSnapshot: Codable, Sendable, Equatable {
    nonisolated struct Item: Codable, Sendable, Equatable, Identifiable {
        var id: String
        var title: String
        var project: String
        var needsYou: Bool
    }
    var computerName: String
    /// Whose threads these are; the app may show another computer by the time one is tapped.
    var hostID: String? = nil
    var needsYou: Int
    var working: Int
    var items: [Item]
    var updatedAt: Date
    var connected: Bool

    static let key = "widget.snapshot.v1"

    static func load() -> WidgetSnapshot? {
        guard let data = SharedStore.defaults?.data(forKey: key) else { return nil }
        return try? JSONDecoder().decode(WidgetSnapshot.self, from: data)
    }

    func save() {
        SharedStore.defaults?.set(try? JSONEncoder().encode(self), forKey: Self.key)
    }

    static func clear() { SharedStore.defaults?.removeObject(forKey: key) }

    static let placeholder = WidgetSnapshot(computerName: "Capsule", needsYou: 1, working: 1, items: [
        Item(id: "a", title: "Fix the flaky date tests", project: "weather-app", needsYou: true),
        Item(id: "b", title: "Show the hourly forecast as a chart", project: "weather-app", needsYou: false),
    ], updatedAt: .now, connected: true)
}

/*
 * Allow once and Deny on the Live Activity. They run in the app's process,
 * after the person unlocks the phone, and answer at most once: perform() can
 * be re-run by the system, so a decision already sent is not sent again. One
 * that couldn't be confirmed can be pressed again.
 */
nonisolated enum ApprovalHandling {
    /// Set by the app at launch; the widget extension never sets it.
    nonisolated(unsafe) static var answer: (@MainActor (_ approvalID: String, _ hostID: String?, _ allow: Bool) async -> Bool)?
}

struct AllowOnceIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Allow once"
    static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
    static let isDiscoverable = false

    @Parameter(title: "Approval") var approvalID: String
    @Parameter(title: "Computer") var hostID: String?

    init() {}
    init(approvalID: String, hostID: String?) { self.approvalID = approvalID; self.hostID = hostID }

    @MainActor func perform() async throws -> some IntentResult {
        _ = await ApprovalHandling.answer?(approvalID, hostID, true)
        return .result()
    }
}

struct DenyIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Deny"
    static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
    static let isDiscoverable = false

    @Parameter(title: "Approval") var approvalID: String
    @Parameter(title: "Computer") var hostID: String?

    init() {}
    init(approvalID: String, hostID: String?) { self.approvalID = approvalID; self.hostID = hostID }

    @MainActor func perform() async throws -> some IntentResult {
        _ = await ApprovalHandling.answer?(approvalID, hostID, false)
        return .result()
    }
}
