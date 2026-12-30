import Foundation

/*
 * Parts of a reply quoted at the head of a message. The computer keeps them in
 * the message as Markdown (`packages/shared/src/quotes.ts` is the original);
 * they are shown apart from what the person wrote.
 */
nonisolated struct QuotedPart: Hashable, Sendable {
    var text: String
    var comment: String?

    /// A sent message's quoted parts, and the words under them. A command goes ahead of what was quoted.
    static func read(_ content: String) -> (quotes: [QuotedPart], text: String) {
        let (quotes, rest) = split(content)
        if !quotes.isEmpty { return (quotes, rest) }
        if content.range(of: #"^/[\w:-]+(?=\s|$)"#, options: .regularExpression) != nil, let gap = content.range(of: "\n\n>") {
            let after = split(String(content[content.index(gap.lowerBound, offsetBy: 2)...]))
            if !after.quotes.isEmpty, after.text.isEmpty { return (after.quotes, String(content[..<gap.lowerBound])) }
        }
        return ([], content)
    }

    /// What the person wrote, for a line that names the message. With nothing written, what they quoted.
    static func ownWords(_ content: String) -> String {
        let (quotes, text) = read(content)
        return text.isEmpty ? quotes.lazy.compactMap(\.comment).first ?? quotes.first?.text ?? content : text
    }

    private static func split(_ content: String) -> (quotes: [QuotedPart], text: String) {
        var lines = content.components(separatedBy: "\n")[...]
        var quotes: [QuotedPart] = []
        while lines.first?.hasPrefix(">") == true {
            let quoted = lines.prefix { $0.hasPrefix(">") }
            let rest = lines.dropFirst(quoted.count)
            // Lazy continuation is ordinary Markdown, not a part Capsule put there.
            guard rest.first?.isEmpty != false else { break }
            lines = rest.dropFirst()
            var part = QuotedPart(text: quoted.map { String($0.dropFirst($0.hasPrefix("> ") ? 2 : 1)) }.joined(separator: "\n"))
            if let note = lines.first, note.hasPrefix("Comment: "), lines.dropFirst().first?.isEmpty != false {
                part.comment = String(note.dropFirst("Comment: ".count))
                lines = lines.dropFirst(2)
            }
            quotes.append(part)
        }
        return (quotes, quotes.isEmpty ? content : lines.joined(separator: "\n"))
    }
}
