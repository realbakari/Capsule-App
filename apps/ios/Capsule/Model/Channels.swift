import Foundation

/*
 * A channel as the computer sends it: agents from several projects in one place, with threads
 * and tasks. The records are `packages/shared/src/channels.ts`; what the app has no use for is left out.
 */
nonisolated struct Channel: Codable, Hashable, Sendable, Identifiable {
    let id: String
    var name: String
    /// What it is about.
    var goal: String?
    var members: [ChannelMember]
    var pins: [Int]?
    /// The last message the person has seen, here or on the computer.
    var seenTo: Int?
    /// Why its agents wait for the person.
    var paused: String?
    var endedAt: String?

    func member(_ name: String) -> ChannelMember? { members.first { $0.name == name } }
}

nonisolated struct ChannelMember: Codable, Hashable, Sendable, Identifiable {
    /// The conversation it works in.
    let sessionId: String
    /// What follows the @: `codex`, or `codex-2` for a second one.
    var name: String
    var harnessId: String
    var projectId: String?
    var role: String?
    var id: String { sessionId }
}

nonisolated struct ChannelSummary: Codable, Hashable, Sendable, Identifiable {
    struct Last: Codable, Hashable, Sendable { var from, text, at: String }

    var channel: Channel
    /// By conversation: "working", "needs-you", "queued", "idle"…
    var states: [String: String]
    var unread: Int
    /// How many of the unread ask the person something.
    var asked: Int
    /// The thread each agent at work was asked in, by its conversation.
    var answering: [String: Int]
    /// Names of agents whose last turn did not finish.
    var stalled: [String]
    var last: Last?
    var id: String { channel.id }

    /// At work on a thread of the channel, or about to be. In one thread, if given.
    func working(in root: Int? = nil) -> [ChannelMember] {
        channel.members.filter { member in
            guard let at = answering[member.sessionId], ["working", "needs-you", "queued"].contains(states[member.sessionId]) else { return false }
            return root == nil || at == root
        }
    }
}

nonisolated struct ChannelMessage: Codable, Hashable, Sendable, Identifiable {
    struct Task: Codable, Hashable, Sendable {
        var state: String
        var owner: String?
        /// What the agent that finished it says it did not check.
        var notChecked: String?
        var isDone: Bool { state == "done" }
        /// The message to begin with when it is sent back.
        func opening(missing: String) -> String { (owner.map { "@\($0) " } ?? "") + missing }
    }
    /// Another message this one points to by number, and the message its thread began with.
    struct Ref: Codable, Hashable, Sendable { var seq, root: Int }
    struct Reply: Codable, Hashable, Sendable {
        var seq: Int
        var at, from, text: String
    }

    let seq: Int
    /// The message that began its thread; nil for one that begins its own.
    var thread: Int?
    var task: Task?
    var runId: String?
    var refs: [Ref]?
    /// A member's name, `you`, or `capsule` for what the app noticed.
    var from: String
    /// Empty when only files were sent.
    var text: String
    var files: [MessageAttachment]?
    var createdAt: String
    var replies: Int?
    var lastReply: Reply?
    var id: Int { seq }
    var isMine: Bool { from == "you" }
    var isNotice: Bool { from == "capsule" }
    /// What it says, or the names of its files when it has no words.
    var words: String { text.isEmpty ? (files ?? []).map(\.name).joined(separator: ", ") : text }
}

/// What the computer recorded of the work on a task.
nonisolated struct TaskReport: Codable, Hashable, Sendable {
    struct Change: Codable, Hashable, Sendable {
        /// The agent, its conversation, and its latest turn that changed something.
        var member, sessionId, runId: String
        var files: Int
        var added, removed: Int?
        /// It also changed files that were not recorded.
        var lost: Bool?
    }
    struct Check: Codable, Hashable, Sendable {
        var command, by: String
        /// "passed", "failed", "unknown" when it was not recorded, or "none" when it ran no test.
        var result: String
        /// Files were changed after it ran.
        var stale: Bool?
        var stands: Bool { result == "passed" && stale != true }
    }
    var changes: [Change]
    var checks: [Check]
    /// Who opened another agent's changes after the last of them was made.
    var readers: [String]

    /// The checks that failed, then those that prove nothing now.
    var openChecks: [Check] { checks.filter { $0.result == "failed" } + checks.filter { $0.result != "failed" && !$0.stands } }

    /// What to write to a task's owner when it is sent back: the checks that failed, or else the ones to run again.
    var missing: String {
        func names(_ checks: [Check]) -> String { checks.prefix(3).map { "`\($0.command)`" }.formatted(.list(type: .and)) }
        let failed = checks.filter { $0.result == "failed" }, stale = checks.filter { $0.stale == true }
        if !failed.isEmpty { return String(localized: "\(names(failed)) failed.") }
        return stale.isEmpty ? "" : String(localized: "Run \(names(stale)) again. Files have changed since.")
    }
}

nonisolated struct ChannelPage: Codable, Hashable, Sendable {
    var posts: [ChannelMessage]
    /// Older ones are on the computer and not here.
    var more: Bool
    var tasks: [ChannelMessage]
    var pinned: [ChannelMessage]
}

/// A channel's feed, or one of its threads.
nonisolated struct ChannelPlace: Hashable, Sendable {
    let channelID: String
    var root: Int?
    var draftKey: String { "channel-\(channelID)-\(root.map(String.init) ?? "")" }
}

/// What the person does in a channel. Its agents and settings are changed on the computer.
nonisolated enum ChannelOp: Equatable, Sendable {
    case post(String, replyTo: Int?, task: Bool, files: [MessageAttachment] = [])
    case task(Int, done: Bool)
    case pin(Int, Bool)
    case seen, stop, proceed, retry

    var value: JSONValue {
        switch self {
        case .post(let text, let root, let task, let files):
            var fields: [String: JSONValue] = ["type": .string("post"), "text": .string(text)]
            if let root { fields["replyTo"] = .number(Double(root)) }
            if task { fields["task"] = .bool(true) }
            // The computer knows each by the path it gave; the rest it keeps itself.
            if !files.isEmpty { fields["files"] = .array(files.map { .object(["name": .string($0.name), "path": .string($0.path ?? "")]) }) }
            return .object(fields)
        case .task(let seq, let done): return .object(["type": .string("task"), "seq": .number(Double(seq)), "state": .string(done ? "done" : "open")])
        case .pin(let seq, let on): return .object(["type": .string("pin"), "seq": .number(Double(seq)), "pinned": .bool(on)])
        case .seen: return .object(["type": .string("seen")])
        case .stop: return .object(["type": .string("stop")])
        case .proceed: return .object(["type": .string("continue")])
        case .retry: return .object(["type": .string("retry")])
        }
    }
}

/// Names after an @, by the computer's own rules (`readMentions` and `channelRecipients`), so the app can say who a message starts.
nonisolated enum ChannelNaming {
    private static let named = try! NSRegularExpression(pattern: #"(?<![A-Za-z0-9_@.]|(?<!@[A-Za-z0-9_-]{1,64})/)@([a-z0-9](?:[a-z0-9-]*[a-z0-9])?)(?![A-Za-z0-9_-]|/(?!@))"#, options: .caseInsensitive)
    /// Code, quoted lines and links, which only show a name. The same as `spokenText` on the computer.
    private static let shown = try! NSRegularExpression(pattern: #"(`{3,}|~{3,})[\s\S]*?\1|(?<!`)(`+)(?!`)[^\n]*?(?<!`)\2(?!`)|^[ \t]*>.*$|\[[^\]\n]*\]\([^)\n]*\)|\bhttps?://[^\s<>)]+"#, options: [.caseInsensitive, .anchorsMatchLines])
    /// Code first, so nothing inside it is taken for a name or a number.
    private static let marked = try! NSRegularExpression(pattern: #"```[\s\S]*?(?:```|\z)|`[^`\n]*`|\[[^\]\n]*\]\([^)\n]*\)|(?<![A-Za-z0-9_@/.*])@([a-z0-9](?:[a-z0-9-]*[a-z0-9])?)(?![A-Za-z0-9_/*-])|(?<![A-Za-z0-9_#&/\[])#(\d{1,9})(?![A-Za-z0-9_-])"#, options: .caseInsensitive)
    static let refScheme = "capsule-message"

    static func mentions(in message: String, members: [ChannelMember]) -> [String] {
        let text = shown.stringByReplacingMatches(in: message, range: NSRange(message.startIndex..., in: message), withTemplate: " ")
        var found: [String] = []
        for match in named.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
            guard let range = Range(match.range(at: 1), in: text) else { continue }
            let name = text[range].lowercased()
            for member in members where (name == "all" || member.name == name) && !found.contains(member.name) { found.append(member.name) }
        }
        return found
    }

    /// Those it names, or in a thread the agent that last wrote there, or was last asked.
    static func recipients(of text: String, in channel: Channel, thread: [ChannelMessage]) -> [String] {
        let named = mentions(in: text, members: channel.members)
        if !named.isEmpty { return named }
        if let last = thread.last(where: { channel.member($0.from) != nil }) { return [last.from] }
        return thread.lazy.reversed().map { mentions(in: $0.text, members: channel.members) }.first { !$0.isEmpty } ?? []
    }

    /// What follows an @ at the very end, while a name is being typed.
    static func query(in text: String) -> String? {
        guard let at = text.lastIndex(of: "@") else { return nil }
        let name = text[text.index(after: at)...]
        guard name.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-") }) else { return nil }
        return at == text.startIndex || text[text.index(before: at)].isWhitespace ? name.lowercased() : nil
    }

    /// Puts the name where one is being typed, or at the end.
    static func complete(_ text: String, with name: String) -> String {
        if let query = query(in: text) { return "\(text.dropLast(query.count))\(name) " }
        return "\(text)\(text.isEmpty || text.last!.isWhitespace ? "" : " ")@\(name) "
    }

    /// The names to choose from while one is typed, and "all" for everyone.
    static func choices(for text: String, members: [ChannelMember]) -> [String] {
        guard let query = query(in: text) else { return [] }
        return (members.map(\.name) + (members.count > 1 ? ["all"] : [])).filter { $0.hasPrefix(query) }
    }

    /// How a message begins, on one line and without its Markdown signs, as `messagePreview` on the computer writes it.
    static func preview(_ text: String) -> String {
        text.replacing(#/```[\w-]*|[*`]+|^#+\s/#.anchorsMatchLineEndings(), with: "").split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }

    /// The longest message the computer takes, in its own units (`TEAM_MESSAGE_LIMIT`).
    static let limit = 4000

    /// The text with its names in bold and its message numbers as links to them.
    static func marked(_ message: ChannelMessage, members: [ChannelMember]) -> String {
        let names = Set(members.map(\.name) + ["all", "you"]), text = message.text
        var result = text
        for match in marked.matches(in: text, range: NSRange(text.startIndex..., in: text)).reversed() {
            guard let whole = Range(match.range, in: text), let place = Range(match.range, in: result) else { continue }
            if let name = Range(match.range(at: 1), in: text), names.contains(text[name].lowercased()) {
                // Bold inside bold, or right after a letter, would show its asterisks instead.
                let line = text[..<whole.lowerBound].split(separator: "\n", omittingEmptySubsequences: false).last ?? ""
                if line.last?.isLetter == true || line.components(separatedBy: "**").count.isMultiple(of: 2) { continue }
                result.replaceSubrange(place, with: "**\(text[whole])**")
            } else if let number = Range(match.range(at: 2), in: text), let ref = message.refs?.first(where: { String($0.seq) == text[number] }) {
                result.replaceSubrange(place, with: "[\(text[whole])](\(refScheme)://\(ref.root))")
            }
        }
        return result
    }
}
