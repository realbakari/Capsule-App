import Foundation

/*
 * "While you were away": what happened since you last had the app open, in
 * one place, so coming back is reading a summary rather than opening every
 * thread. Each line is a turn that finished, failed or stopped, with the
 * first line of what the agent said. What waits on you isn't repeated here:
 * it leads the list just below.
 */
nonisolated struct Brief: Equatable, Sendable {
    nonisolated struct Item: Identifiable, Equatable, Sendable {
        enum Outcome: Equatable, Sendable { case finished, failed, stopped }
        let threadID: String
        let title: String
        let outcome: Outcome
        /// The first sentence of the agent's reply, or of the error.
        let line: String?
        let at: Date
        var id: String { threadID }
    }

    let since: Date
    let items: [Item]

    var finished: Int { items.filter { $0.outcome == .finished }.count }
    var failed: Int { items.filter { $0.outcome == .failed }.count }

    /// "2 finished · 1 failed"
    var summary: String? {
        var parts: [String] = []
        if finished > 0 { parts.append(String(localized: "\(finished) finished")) }
        if failed > 0 { parts.append(String(localized: "\(failed) failed")) }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }

    /// The first sentence of a reply, without Markdown, short enough for one line.
    static func headline(_ markdown: String) -> String? {
        // The first line of prose: not a heading, a table row, or code inside a fence.
        var inFence = false
        var firstBlock: String?
        for raw in markdown.components(separatedBy: "\n") {
            let line = raw.trimmingCharacters(in: .whitespaces)
            if line.hasPrefix("```") { inFence.toggle(); continue }
            if inFence || line.isEmpty || line.hasPrefix("#") || line.hasPrefix("|") { continue }
            firstBlock = line
            break
        }
        guard var text = firstBlock else { return nil }
        while let first = text.first, "#>-*• ".contains(first) { text.removeFirst() }
        for marker in ["**", "__", "`"] { text = text.replacingOccurrences(of: marker, with: "") }
        // The sentence that says what happened: skip openers like "Done." or "Sure!".
        var sentences = text.components(separatedBy: ". ").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        while sentences.count > 1, sentences[0].split(separator: " ").count <= 2 { sentences.removeFirst() }
        text = sentences.first ?? text
        if sentences.count > 1, !text.hasSuffix(".") { text += "." }
        text = text.trimmingCharacters(in: .whitespaces)
        guard !text.isEmpty else { return nil }
        return text.count > 120 ? String(text.prefix(117)) + "…" : text
    }
}

extension Workspace {
    private static let awayKey = "brief.since"

    /// When the app last went to the background; the brief covers what happened after.
    var awaySince: Date? {
        get { UserDefaults.standard.object(forKey: Self.awayKey) as? Date }
        set { UserDefaults.standard.set(newValue, forKey: Self.awayKey) }
    }

    /// Called when the app leaves the screen. A brief still showing keeps its start.
    func noteAway() {
        if awaySince == nil || briefDismissed {
            awaySince = .now
            briefDismissed = false
        }
    }

    /// Read it: the next brief starts from now.
    func dismissBrief() {
        awaySince = nil
        briefDismissed = true
    }

    /// How a conversation's last turn ended, in one sentence: the agent's, or the error's.
    func outcome(of thread: ChatThread) -> String? {
        guard let run = latestRuns[thread.id], !run.status.isLive else { return nil }
        let reply = { self.cachedReply(threadID: thread.id, runID: run.id).flatMap(Brief.headline) }
        return [.failed, .blocked].contains(run.status) ? run.error.flatMap(Brief.headline) ?? reply() : reply()
    }

    func brief() -> Brief? {
        guard let since = awaySince, !briefDismissed else { return nil }
        var items: [Brief.Item] = []
        let open = Dictionary(uniqueKeysWithValues: threads.filter { !$0.isArchived }.map { ($0.id, $0) })
        for (threadID, run) in latestRuns {
            guard let thread = open[threadID] else { continue }
            let title = thread.title.isEmpty ? String(localized: "Untitled conversation") : thread.title
            guard !run.status.isLive, run.status != .unknown, !pendingApprovals.contains(where: { $0.runId == run.id }), let at = Timestamp.date(run.completedAt ?? run.updatedAt), at > since else { continue }
            // What finished with the app open wasn't missed, and neither was what you've read since.
            if let returned, returned > since, at > returned { continue }
            if lastViewed[threadID] != Self.markedUnread, let seen = seen(thread), seen >= (run.completedAt ?? run.updatedAt) { continue }
            // Put away by hand since.
            if shelf(of: thread) != .active { continue }
            let outcome: Brief.Item.Outcome = switch run.status {
            case .completed: .finished
            case .cancelled: .stopped
            default: .failed
            }
            items.append(.init(threadID: threadID, title: title, outcome: outcome, line: self.outcome(of: thread), at: at))
        }
        guard !items.isEmpty else { return nil }
        items.sort { $0.at > $1.at }
        return Brief(since: since, items: items)
    }
}
