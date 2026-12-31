import Foundation

/// What's typed but not sent in each thread, kept across launches.
nonisolated enum Drafts {
    private static func key(_ threadID: String) -> String { "draft.\(threadID)" }

    static func load(_ threadID: String) -> String { UserDefaults.standard.string(forKey: key(threadID)) ?? "" }

    static func save(_ text: String, for threadID: String) {
        UserDefaults.standard.set(text.isEmpty ? nil : text, forKey: key(threadID))
    }

    /// The first message of a thread not made yet.
    static func newThread(in projectID: String?) -> String { "new-\(projectID ?? "")" }

    /// The project was changed while writing: the text goes along. With nothing written, the
    /// other project's own draft comes back; if both have text, both are kept, this one first.
    /// Returns what the box should hold.
    static func moveNewThread(_ text: String, from old: String?, to new: String?) -> String {
        guard !text.isEmpty else { return load(newThread(in: new)) }
        let waiting = load(newThread(in: new))
        let kept = waiting.isEmpty || waiting == text ? text : text + "\n\n" + waiting
        save("", for: newThread(in: old))
        save(kept, for: newThread(in: new))
        return kept
    }

    static func removeAll(startingWith prefix: String) {
        for name in UserDefaults.standard.dictionaryRepresentation().keys where name.hasPrefix(key(prefix)) { UserDefaults.standard.removeObject(forKey: name) }
    }

    /// What stays in the box once `sent` has gone: anything typed after it while it was on its way.
    /// If the sent part itself was edited meanwhile, all of it stays; that text exists nowhere else.
    static func remaining(_ current: String, afterSending sent: String) -> String {
        guard current.hasPrefix(sent) else { return current }
        return String(current.dropFirst(sent.count).drop(while: \.isWhitespace))
    }
}
