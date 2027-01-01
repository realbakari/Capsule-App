import Foundation

/*
 * The desktop's records, as they arrive over the paired socket.
 *
 * Every field the app does not strictly need is optional: the desktop adds
 * fields release by release, and a phone that refused a thread because one
 * new key changed type would be worse than one that ignores it.
 */

nonisolated struct Project: Codable, Identifiable, Hashable, Sendable {
    let id: String
    var name: String
    var description: String?
    var workingDirectory: String?
    /// The project's own icon, as a data URL the computer resolved.
    var iconDataUrl: String?
    var updatedAt: String?
    /// The agent a conversation here starts with, when the project names one.
    var defaultAgentId: String? = nil
}

nonisolated struct ChatThread: Codable, Identifiable, Hashable, Sendable {
    let id: String
    var projectId: String
    var agentId: String?
    var title: String
    var state: String?
    var harnessId: String?
    /// How the agent session stands: "running", "waiting", "closed"…
    var harnessState: String?
    /// The live agent session's id; `direct:` when Capsule runs the agent itself.
    var openclawSessionKey: String?
    /// "plan" or "act": how the computer sends the next message.
    var turnMode: String?
    /// The worktree this thread works in, when it has one of its own.
    var workingDirectory: String?
    var pinned: Bool?
    var pinOrder: Double?
    var createdAt: String
    var updatedAt: String
    /// What the agent keeps working toward. Absent from an older Capsule.
    var goal: ThreadGoal?
    /// The model chosen for this conversation; nil leaves it to the agent.
    var modelOverride: String?
    /// When it was put away as done.
    var settledAt: String?
    /// Out of the way until then.
    var snoozedUntil: String?
    /// The newest moment read, here or on the computer.
    var lastViewedAt: String?

    /// A goal cleared while its agent wasn't running is kept only so the agent can be told.
    var shownGoal: ThreadGoal? { goal?.forget == true ? nil : goal }
    var isArchived: Bool { state == "archived" }
    var isPlanning: Bool { turnMode == "plan" }
    /// Its agent is running now, rather than waiting to be started by the next message.
    var isLive: Bool { openclawSessionKey != nil && ["spawning", "running", "waiting"].contains(harnessState ?? "") }
    /// The direct route asks again for each request, so it can't allow for a whole thread.
    var isDirect: Bool { openclawSessionKey?.hasPrefix("direct:") == true }
}

/// A value from the computer's fixed lists. One added by a newer Capsule reads as `unknown`
/// instead of failing the whole list it came in.
nonisolated protocol OpenEnum: RawRepresentable, Codable where RawValue == String {
    static var unknown: Self { get }
}

nonisolated extension OpenEnum {
    init(from decoder: Decoder) throws {
        self = Self(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .unknown
    }
}

/// A finish line the agent checks its own work against.
nonisolated struct ThreadGoal: Codable, Hashable, Sendable {
    enum Status: String, OpenEnum, Sendable {
        case active, paused, blocked, usageLimited = "usage-limited", budgetLimited = "budget-limited", complete, ended, unknown
    }
    var objective: String
    var status: Status
    /// How many times the agent checked and found it not met yet.
    var checks: Int?
    var lastCheck: String?
    var forget: Bool?

    /// Active with no turn running was interrupted, so it reads as paused.
    func label(working: Bool) -> String {
        switch status {
        case .active: working ? String(localized: "Working toward") : String(localized: "Paused")
        case .paused: String(localized: "Paused")
        case .blocked: String(localized: "Blocked")
        case .usageLimited: String(localized: "Usage limit reached")
        case .budgetLimited: String(localized: "Budget reached")
        case .complete: String(localized: "Goal met")
        case .ended: String(localized: "Goal ended")
        case .unknown: String(localized: "Goal")
        }
    }

    var checksLabel: String? {
        guard let checks, checks > 0 else { return nil }
        return checks == 1 ? String(localized: "1 check") : String(localized: "\(checks) checks")
    }

    func canResume(working: Bool) -> Bool {
        switch status {
        case .active, .paused, .blocked, .usageLimited, .budgetLimited: !working
        case .complete, .ended, .unknown: false
        }
    }

    /// How a message about the goal reads in the conversation, or nil for an ordinary message.
    enum Prompt: Equatable { case set(String), resumed }
    static func prompt(_ content: String) -> Prompt? {
        let text = content.trimmingCharacters(in: .whitespacesAndNewlines)
        guard text.lowercased().hasPrefix("/goal"), let next = text.dropFirst(5).first, next.isWhitespace else { return nil }
        let rest = text.dropFirst(5).trimmingCharacters(in: .whitespacesAndNewlines)
        if ["resume", "continue"].contains(rest.lowercased()) { return .resumed }
        if ["pause", "stop", "clear", "off", "none", "reset"].contains(rest.lowercased()) { return nil }
        return .set(rest)
    }
}

nonisolated struct ChatMessage: Codable, Identifiable, Hashable, Sendable {
    enum Role: String, OpenEnum, Sendable { case user, assistant, system, unknown }
    let id: String
    var sessionId: String
    var role: Role
    var content: String
    var contentTruncated: Bool?
    var attachments: [MessageAttachment]?
    var kind: String?
    var runId: String?
    var createdAt: String
}

/// A file sent with a message. `path` is on the computer and never opened here.
nonisolated struct MessageAttachment: Codable, Hashable, Sendable {
    var name: String
    /// Where the computer stored it; the phone only ever echoes back paths it was given.
    var path: String?
    var size: Double?
    var mimeType: String?
    /// A small preview of an image, as a data URI, made by the computer.
    var thumbnail: String?

    var isImage: Bool { mimeType?.hasPrefix("image/") == true || thumbnail != nil }
}

/// What a picture was sent with: a message of a conversation, or one in a channel.
nonisolated enum PictureSource: Hashable, Sendable {
    case message(String), channel(String, seq: Int)
}

nonisolated struct MessagePage: Codable, Sendable {
    var messages: [ChatMessage]
    var hasMore: Bool
}

nonisolated enum RunStatus: String, OpenEnum, Sendable {
    case queued, running, waiting
    case approvalRequired = "approval_required"
    case completed, failed, cancelled, blocked, unknown

    /// Statuses the desktop will still change on its own.
    var isLive: Bool {
        switch self {
        case .queued, .running, .waiting, .approvalRequired: true
        default: false
        }
    }
}

nonisolated struct Run: Codable, Identifiable, Hashable, Sendable {
    let id: String
    var sessionId: String
    var projectId: String?
    var agentId: String?
    /// The skill its message went with.
    var skillId: String?
    var status: RunStatus
    /// Cut short when it comes in a list; `getRun` has all of it.
    var prompt: String?
    var result: String?
    /// In place of the result when it comes in a list.
    var hasResult: Bool?
    var error: String?
    var checkpointRef: String?
    var createdAt: String
    var updatedAt: String
    var completedAt: String?

    /// Whether this copy of a turn should replace `known`. Answers and events can arrive
    /// out of order; a turn that ended must not look like it's running again.
    func supersedes(_ known: Run?) -> Bool {
        guard let known else { return true }
        guard known.id == id else { return known.createdAt <= createdAt }
        return known.status.isLive || !status.isLive || known.updatedAt < updatedAt
    }
}

nonisolated struct RunPage: Codable, Sendable {
    nonisolated struct Cursor: Codable, Sendable, Equatable { var createdAt: String; var id: String }
    /// Newest first.
    var runs: [Run]
    var hasMore: Bool
    /// Where the next page back starts.
    var before: Cursor?
}

nonisolated struct RunEvent: Codable, Identifiable, Hashable, Sendable {
    let id: String
    var runId: String
    var sessionId: String?
    var timestamp: String
    var type: String
    var message: String
    var data: JSONValue?
}

nonisolated struct RunEventPage: Codable, Sendable {
    nonisolated struct Cursor: Codable, Sendable, Equatable { var timestamp: String; var id: String }
    var events: [RunEvent]
    var hasMore: Bool?
    /// Where the next page back starts, when there is one.
    var before: Cursor?
}

nonisolated struct Approval: Codable, Identifiable, Hashable, Sendable {
    enum Status: String, OpenEnum, Sendable {
        case pending, unknown
        case approvedOnce = "approved_once"
        case approvedSession = "approved_session"
        case denied, cancelled
    }
    let id: String
    var runId: String
    var agentId: String?
    var agentName: String?
    var action: String
    var target: String
    var reason: String
    var status: Status
    var details: JSONValue?
    var createdAt: String
    var resolvedAt: String?
}

extension Approval {
    /// The command, page or file the tool wants, as the computer shows it (`requestOperation`).
    nonisolated var subject: String? {
        let preview = details?["preview"]?.string.flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 }
        // What else a request asks for, such as leaving the sandbox, comes after its command.
        if details?["insists"] != nil, let preview { return preview }
        for key in ["command", "url"] {
            if let named = details?["subject"]?[key]?.string, !named.isEmpty { return named }
        }
        if let preview { return preview }
        if case .object(let input)? = details?["rawInput"], let command = input["command"]?.string { return command }
        if let title = details?["title"]?.string, !title.isEmpty { return title }
        return nil
    }

    /// What the computer sends in place of a target the agent didn't name.
    nonisolated static let unreportedTarget = "Target not reported by the agent"

    /// Where it would act, unless the agent didn't say.
    nonisolated var namedTarget: String? {
        let target = target.trimmingCharacters(in: .whitespacesAndNewlines)
        return target.isEmpty || target == Self.unreportedTarget ? nil : target
    }

    /// Set when the agent stopped to ask rather than to be allowed something.
    nonisolated var questions: [AgentQuestion] {
        guard case .array(let list)? = details?["questions"] else { return [] }
        return list.compactMap(AgentQuestion.init(json:))
    }

    nonisolated var isQuestion: Bool { !questions.isEmpty }

    /// False when the agent offered no "allow once": the computer refuses it, so the phone doesn't offer it.
    nonisolated var canApproveOnce: Bool { details?["canApproveOnce"]?.bool != false }

    /// Whether one yes may cover the whole conversation. The computer says so for each request. An older one that says nothing takes it on the Gateway route only.
    nonisolated func canApproveThread(direct: Bool) -> Bool { details?["canApproveSession"]?.bool ?? !direct }

    /// One line for a list or the Lock Screen: the question, or what it wants to do.
    nonisolated var headline: String { questions.first?.question ?? action }
}

/// A question an agent stopped to ask, with the choices it offered.
nonisolated struct AgentQuestion: Identifiable, Hashable, Sendable {
    nonisolated struct Option: Hashable, Sendable {
        var label: String
        var description: String?
    }
    /// Answers are keyed by it.
    var id: String
    var header: String?
    var question: String
    var options: [Option]
    var multiSelect: Bool
    /// Free text is accepted alongside, or instead of, the options.
    var allowOther: Bool
    /// Masked while typed; the computer keeps it out of the transcript.
    var secret: Bool

    init(id: String, header: String? = nil, question: String, options: [Option] = [], multiSelect: Bool = false,
         allowOther: Bool = true, secret: Bool = false) {
        self.id = id; self.header = header; self.question = question; self.options = options
        self.multiSelect = multiSelect; self.allowOther = allowOther; self.secret = secret
    }

    init?(json: JSONValue) {
        guard let id = json["id"]?.string, let question = json["question"]?.string, !question.isEmpty else { return nil }
        let options: [Option] = if case .array(let list)? = json["options"] {
            list.compactMap { item in item["label"]?.string.map { Option(label: $0, description: item["description"]?.string) } }
        } else { [] }
        self.init(id: id, header: json["header"]?.string, question: question, options: options,
                  multiSelect: json["multiSelect"]?.bool == true,
                  allowOther: json["allowOther"]?.bool ?? options.isEmpty, secret: json["secret"]?.bool == true)
    }
}

nonisolated struct TurnDiff: Codable, Sendable, Equatable {
    nonisolated struct File: Codable, Sendable, Hashable, Identifiable {
        var path: String
        var added: Int?
        var removed: Int?
        var status: String?
        var id: String { path }
    }
    var patch: String
    var files: [File]
    var patchTruncated: Bool?
    var filesTruncated: Bool?
    var available: Bool?
}

/// Any JSON value, for the open-ended `data` on events and approvals.
nonisolated enum JSONValue: Codable, Hashable, Sendable {
    case string(String), number(Double), bool(Bool), null
    case array([JSONValue]), object([String: JSONValue])

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(Double.self) { self = .number(v) }
        else if let v = try? c.decode(String.self) { self = .string(v) }
        else if let v = try? c.decode([JSONValue].self) { self = .array(v) }
        else { self = .object(try c.decode([String: JSONValue].self)) }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let v): try c.encode(v)
        case .number(let v): try c.encode(v)
        case .bool(let v): try c.encode(v)
        case .null: try c.encodeNil()
        case .array(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        }
    }

    subscript(key: String) -> JSONValue? {
        if case .object(let o) = self { return o[key] }
        return nil
    }

    var string: String? {
        if case .string(let s) = self { return s }
        return nil
    }

    var bool: Bool? {
        if case .bool(let b) = self { return b }
        return nil
    }
}

/// ISO-8601 timestamps from the desktop, with or without fractional seconds.
nonisolated enum Timestamp {
    private static let fractional = Date.ISO8601FormatStyle(includingFractionalSeconds: true)
    private static let plain = Date.ISO8601FormatStyle()

    static func date(_ value: String) -> Date? {
        (try? fractional.parse(value)) ?? (try? plain.parse(value))
    }
}

// MARK: Project inspection (read-only on every pairing)

nonisolated struct FileEntry: Codable, Identifiable, Hashable, Sendable {
    var name: String
    var path: String
    var type: String
    /// The line a search named after the file, as in `src/app.ts:12`.
    var line: Int?
    var id: String { path }
    var isDirectory: Bool { type == "directory" }
}

nonisolated struct FilePreview: Codable, Sendable, Equatable {
    var path: String
    var kind: String
    var language: String?
    var contents: String?
    var dataUrl: String?
    var truncated: Bool
    var size: Double
    var detail: String?
}

nonisolated struct GitChange: Codable, Identifiable, Hashable, Sendable {
    var path: String
    var code: String
    var added: Int?
    var removed: Int?
    var id: String { path }
}

nonisolated struct GitStatus: Codable, Sendable, Equatable {
    var available: Bool
    var isRepo: Bool
    var branch: String?
    var dirty: Bool
    var changed: Int
    var summary: String
    var files: [GitChange]
    var branches: [String]
    var ahead: Int?
    var behind: Int?
    var added: Int?
    var removed: Int?
    /// The remote branch this one follows; nil when it was never pushed.
    var upstream: String? = nil
    /// Where a push goes; nil when there is nowhere.
    var pushRemote: String? = nil
    var defaultBranch: String? = nil
    /// A merge, rebase or the like that Git left part-way.
    var operation: GitOperation? = nil
}

nonisolated struct GitOperation: Codable, Sendable, Equatable { var kind: String }

nonisolated struct GitPullRequest: Codable, Identifiable, Hashable, Sendable {
    var number: Int
    var url: String
    var title: String
    var isDraft: Bool
    var state: String
    var mergeState: String?
    var reviewDecision: String?
    var checks: String?
    var checksSummary: String?
    var author: String?
    var headRefName: String?
    var updatedAt: String?
    var id: Int { number }
}

nonisolated struct PullRequestList: Codable, Sendable {
    var items: [GitPullRequest]?
    var error: String?
}

nonisolated struct AgentInfo: Codable, Identifiable, Hashable, Sendable {
    let id: String
    var name: String
    var kind: String?
}

// MARK: Follow-ups (messages queued behind a running turn)

nonisolated struct QueuedPrompt: Codable, Identifiable, Hashable, Sendable {
    let id: String
    var content: String
    var createdAt: String
    var attachments: [MessageAttachment]? = nil
    var skillId: String? = nil

    /// What goes with it, in words: a lone file's name, or how many.
    var attachmentLabel: String? {
        guard let attachments, let first = attachments.first else { return nil }
        return attachments.count == 1 ? first.name : String(localized: "\(attachments.count) files")
    }
}

nonisolated struct FollowUps: Codable, Sendable, Equatable {
    var queue: [QueuedPrompt]
    /// Why the next queued message couldn't be sent; it stays first and is retried.
    var blocked: String?
    /// Why the whole queue waits for you: the turn before it was stopped, blocked or failed.
    var held: String?
}

// MARK: Search

nonisolated struct SearchResults: Codable, Sendable, Equatable {
    nonisolated struct MessageHit: Codable, Identifiable, Hashable, Sendable {
        let id: String
        var sessionId: String
        var projectId: String?
        var sessionTitle: String
        var role: String
        var excerpt: String
    }
    var messages: [MessageHit]

    static func filtered(_ hits: [MessageHit], threads: [ChatThread], project: String?, includeArchived: Bool) -> [MessageHit] {
        let visibleIDs = Set(threads.lazy.filter {
            (project == nil || $0.projectId == project) && (includeArchived || !$0.isArchived)
        }.map(\.id))
        return hits.filter { visibleIDs.contains($0.sessionId) }
    }
}

// MARK: Modes and skills

/// A command the agent itself accepts, sent as "/name args" in a message.
nonisolated struct AgentCommandInfo: Codable, Identifiable, Hashable, Sendable {
    var name: String
    var description: String
    var id: String { name }
}

nonisolated struct SkillInfo: Codable, Identifiable, Hashable, Sendable {
    nonisolated struct Provider: Codable, Hashable, Sendable {
        let name: String
    }
    var provider: Provider?
    let id: String
    var name: String
    var description: String?
    var status: String?
}

// MARK: Usage limits (as reported by a running agent; observations, not balances)

nonisolated struct ProviderUsageSnapshot: Codable, Sendable {
    nonisolated struct Window: Codable, Sendable, Hashable {
        var usedPercent: Double
        var resetsAtMs: Double
        var windowDurationMins: Double?
    }
    nonisolated struct Report: Codable, Sendable, Hashable {
        var providerId: String
        var observedAtMs: Double
        var tier: String
        var window: Window
        var weekly: Window
    }
    nonisolated struct Source: Codable, Sendable, Hashable, Identifiable {
        var sessionId: String
        var title: String
        var report: Report
        var id: String { sessionId }
    }
    var reports: [Source]
}
