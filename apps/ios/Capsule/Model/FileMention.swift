import Foundation

/// "@" and the start of a file's name at the end of the message, as the computer's own message box reads it.
nonisolated enum FileMention {
    /// What to look for, or nil when no name is being typed. An address like me@example.com isn't one.
    static func query(in text: String) -> String? {
        guard let match = text.firstMatch(of: #/(?:^|[\s\p{Ps}\p{Pi}"'`])@(\S+)$/#) else { return nil }
        return String(match.1)
    }

    /// The message with the name being typed replaced by the file's path in the project.
    static func complete(_ text: String, with path: String) -> String {
        guard let query = query(in: text) else { return text }
        return text.dropLast(query.count + 1) + "@\(path) "
    }
}
