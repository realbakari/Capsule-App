import Foundation

/*
 * A request as one sentence that says what would happen: "Run npm test in
 * weather-app". The list and the card both use it, so they never disagree.
 *
 * What doesn't fit in the sentence is shown in full under it. Nothing is
 * shortened here, because the end of a command matters as much as its start.
 */
nonisolated struct RequestSummary: Equatable, Sendable {
    /// "Run", "Edit"; or the agent's own words when the kind of request isn't known.
    var verb: String
    /// The command, file or address, when it fits in the sentence.
    var code: String?
    /// Said in its place when it doesn't: "this command".
    var noun: String?
    /// The project's name, when the request is known to stay in it.
    var place: String?
    /// The whole request, when the sentence can't hold it.
    var body: String?
    /// What to look twice at. Empty means nothing was recognised, never that it's safe, and nothing may say so.
    var risks: [String] = []

    /// The sentence as plain text, for VoiceOver and for lines without styling.
    var text: String {
        let what = [verb, code?.showingHidden ?? noun].compactMap(\.self).joined(separator: " ")
        return place.map { String(localized: "\(what) in \($0)") } ?? what
    }

    init(_ approval: Approval, project: Project? = nil) {
        let details = approval.details
        let kind = details?["subject"]?["kind"]?.string ?? details?["kind"]?.string ?? ""
        let whole = approval.subject ?? approval.namedTarget
        let words: (verb: String, noun: String)? = switch kind {
        case "execute": (String(localized: "Run"), String(localized: "this command"))
        case "edit": (String(localized: "Edit"), String(localized: "this file"))
        case "read": (String(localized: "Read"), String(localized: "this file"))
        case "delete": (String(localized: "Delete"), String(localized: "this file"))
        case "move": (String(localized: "Move"), String(localized: "this file"))
        case "search": (String(localized: "Search"), String(localized: "for this"))
        case "fetch": (String(localized: "Open"), String(localized: "this address"))
        default: nil
        }
        if let words {
            verb = words.verb
            // A file in the project is named from its folder down, with the project after it.
            let inside = ["edit", "read", "delete", "move"].contains(kind) ? whole.flatMap { Self.inside(project?.workingDirectory, $0) } : nil
            if let inside, Self.fits(inside) {
                code = inside
                place = project?.name
            } else if let whole, Self.fits(whole) {
                code = whole
            } else {
                noun = words.noun
                body = whole
            }
        } else {
            verb = approval.action
            body = whole
        }
        let command = details?["subject"]?["command"]?.string ?? (kind == "execute" ? whole : nil)
        if kind == "execute", let project {
            let target = approval.namedTarget
            if target == nil || target == whole || Self.same(target, project.workingDirectory) { place = project.name }
        }
        risks = Self.risks(kind: kind, command: command)
    }

    /// The computer sends some folders with "~" for its home, which only a path right under a user's folder can match.
    private static func same(_ target: String?, _ folder: String?) -> Bool {
        guard let target, let folder else { return false }
        guard target.hasPrefix("~/"), !folder.hasPrefix("~") else { return target == folder }
        let parts = folder.split(separator: "/")
        return parts.count > 2 && ["Users", "home"].contains(parts[0]) && target == "~/" + parts.dropFirst(2).joined(separator: "/")
    }

    /// A path without the project's folder in front, or nil when it isn't plainly inside it.
    private static func inside(_ folder: String?, _ path: String) -> String? {
        guard let folder, !path.split(separator: "/").contains("..") else { return nil }
        let depth = folder.split(separator: "/").count - (path.hasPrefix("~/") && !folder.hasPrefix("~") ? 1 : 0)
        let parts = path.split(separator: "/")
        guard depth > 0, parts.count > depth else { return nil }
        let head = (path.hasPrefix("/") ? "/" : "") + parts.prefix(depth).joined(separator: "/")
        return same(head, folder) ? parts.dropFirst(depth).joined(separator: "/") : nil
    }

    private static func fits(_ text: String) -> Bool {
        !text.isEmpty && text.count <= 60 && text.showingHidden == text && !text.contains(where: \.isNewline)
    }

    // Where a command can start: the line, after an operator, or behind a word that runs another.
    private static let start = #"(?:^|[;&|(\n`]|\$\(|\b(?:sudo|doas|env|exec|time|nohup|xargs|command)\s+(?:-\S+\s+)*|-exec\s+)\s*(?:[\w.~/-]*/)?"#

    /// The same warnings, in the same words, as the computer's.
    private static var patterns: [(String, String)] { [
        (start + #"(?:rm|rmdir|unlink|shred|trash)\b|\bfind\b[^\n]*\s-delete\b|\bgit\s+(?:-\S+\s+)*clean\b"#, String(localized: "Deletes files")),
        (start + #"(?:sudo|doas)\b"#, String(localized: "Runs as administrator")),
        (#"\b(?:curl|wget)\b[^\n;]*\|\s*(?:sudo\s+)?(?:\S*/)?(?:sh|bash|zsh|python3?|node|ruby|perl)\b"#, String(localized: "Downloads and runs code")),
        (#"\bgit\b[^\n;&|]*\s(?:reset\s[^\n;&|]*--hard|push\s[^\n;&|]*(?:--force\S*|-f)(?=\s|$)|branch\s[^\n;&|]*-D\b|filter-branch|restore\b|checkout\s[^\n;&|]*--(?=\s))"#, String(localized: "Discards Git work")),
        (#"\bgit\b[^\n;&|]*\spush\b|\b(?:npm|pnpm|yarn|cargo)\s+publish\b|\bgh\s+(?:pr|release|repo|issue)\s+(?:create|merge|delete|edit|close|comment)\b|\bdocker\s+push\b"#, String(localized: "Sends work out")),
        (start + #"(?:chmod|chown)\s[^\n;&|]*-\w*R"#, String(localized: "Changes many permissions")),
        (start + #"(?:dd|mkfs\S*|diskutil)\b"#, String(localized: "Writes to a disk")),
        (start + #"(?:kill|pkill|killall)\b"#, String(localized: "Stops other programs")),
    ] }

    static func risks(kind: String, command: String?) -> [String] {
        var found = kind == "delete" ? [String(localized: "Deletes files")] : []
        guard let command else { return found }
        let all = NSRange(command.startIndex..., in: command)
        for (pattern, label) in patterns where !found.contains(label) {
            let regex = try? NSRegularExpression(pattern: pattern, options: [.anchorsMatchLines])
            if regex?.firstMatch(in: command, range: all) != nil { found.append(label) }
        }
        return found
    }
}
