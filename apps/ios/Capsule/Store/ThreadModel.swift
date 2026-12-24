import Foundation
import Observation

/*
 * One open thread: its transcript, its turns, and what is happening in the
 * live one. Kept apart from the workspace so a streaming tool event in one
 * thread does not invalidate the thread list or any other transcript.
 *
 * Within a thread the same rule applies one level down. Each turn's tool log
 * and each turn's streaming reply is its own observable object, created when
 * data for it arrives (never while a view renders). A view observes only the
 * turn it shows, so a tool event in the live turn does not re-run every
 * other turn's work log, and a streamed character does not re-run the whole
 * transcript.
 */
@Observable
final class ThreadModel {
    let threadID: String

    private(set) var messages: [ChatMessage] = []
    private(set) var hasOlder = false
    private(set) var runs: [String: Run] = [:]
    /// One per run, made when the run is first seen.
    private(set) var logs: [String: RunLog] = [:]
    /// Present only while a turn is streaming a reply that isn't saved yet.
    private(set) var replies: [String: LiveReply] = [:]
    /// Messages waiting for the running turn to finish; the computer sends them in order.
    private(set) var followUps = FollowUps(queue: [], blocked: nil)
    var isLoading = false
    var isLoadingOlder = false
    var loadError: String?
    /// Settled turns whose folded work is open.
    var openFolds: Set<String> = []
    /// The message box. Kept here, not in the view, so it can't follow the view to another thread.
    var draft: String { didSet { if draft != oldValue { Drafts.save(draft, for: threadID) } } }
    /// Files and the skill going with it. In memory: they last as long as the app does.
    var attachments: [PendingAttachment] = []
    var skill: SkillInfo?
    /// Why the page before the first message didn't load. `loadError` is about the thread itself.
    var olderError: String?
    /// Questions half answered, by approval. In memory only: an answer can be a secret.
    var answersInProgress: [String: QuestionCard.Progress] = [:]
    /// The last request answered from this device in each turn, so its card leaves a trace. In memory only.
    var answered: [String: AnsweredRequest] = [:]
    /// A message is on its way to the computer.
    var isSending = false
    /// Why the last message didn't go, shown over the message box.
    var sendError: String?

    init(threadID: String) {
        self.threadID = threadID
        draft = Drafts.load(threadID)
    }

    var liveRun: Run? {
        runs.values.filter { $0.status.isLive }.max { $0.createdAt < $1.createdAt }
    }

    // MARK: Applying data

    func replaceMessages(_ page: MessagePage) {
        // Keep anything that arrived live while the page was in flight.
        let ids = Set(page.messages.map(\.id))
        let newer = messages.filter { !ids.contains($0.id) && $0.createdAt >= (page.messages.last?.createdAt ?? "") }
        // Earlier pages stay, unless something is missing between them and this one.
        let first = page.messages.first?.createdAt ?? ""
        let older = page.hasMore && messages.contains { ids.contains($0.id) }
            ? messages.filter { !ids.contains($0.id) && $0.createdAt < first } : []
        messages = older + page.messages + newer
        if older.isEmpty { hasOlder = page.hasMore }
        // A reply saved while its event was missed would otherwise show twice.
        for message in page.messages where message.role == .assistant {
            if let runID = message.runId, let reply = replies[runID], message.content.hasPrefix(reply.text) { replies[runID] = nil }
        }
    }

    func prependOlder(_ page: MessagePage) {
        let ids = Set(messages.map(\.id))
        messages = page.messages.filter { !ids.contains($0.id) } + messages
        hasOlder = page.hasMore
    }

    func restore(cached: [ChatMessage]) {
        guard messages.isEmpty else { return }
        messages = cached
        hasOlder = true
    }

    func apply(message: ChatMessage) {
        if let index = messages.firstIndex(where: { $0.id == message.id }) {
            messages[index] = message
        } else {
            let at = messages.lastIndex { $0.createdAt <= message.createdAt }.map { $0 + 1 } ?? 0
            messages.insert(message, at: at)
        }
        if message.role == .assistant, let runID = message.runId { replies[runID] = nil }
    }

    func apply(runs list: [Run]) {
        for run in list { apply(run: run) }
    }

    /// Turns running when the connection dropped, whose steps have a hole in them.
    @ObservationIgnored private var interrupted: Set<String> = []

    func noteInterruption() { interrupted.formUnion(runs.values.lazy.filter(\.status.isLive).map(\.id)) }

    var runsToReload: [String] { interrupted.union(liveRun.map { [$0.id] } ?? []).filter { runs[$0] != nil }.sorted() }

    /// `watching`: the thread is on screen.
    func apply(run: Run, watching: Bool = false) {
        guard run.supersedes(runs[run.id]) else { return }
        // Stopped or failed while being read: what was on screen stays open.
        if watching, runs[run.id]?.status.isLive == true, [.cancelled, .failed, .blocked].contains(run.status) { openFolds.insert(run.id) }
        if runs[run.id] != run { runs[run.id] = run }
        if logs[run.id] == nil { logs[run.id] = RunLog(runID: run.id) }
        if !run.status.isLive, messages.contains(where: { $0.runId == run.id && $0.role == .assistant }) {
            replies[run.id] = nil
        }
    }

    func apply(followUps value: FollowUps) {
        if followUps != value { followUps = value }
    }

    func setEvents(_ list: [RunEvent], for runID: String) {
        log(for: runID).replace(with: list)
    }

    func setEvents(_ page: RunEventPage, for runID: String) {
        let log = log(for: runID)
        interrupted.remove(runID)
        log.replace(with: page.events)
        log.setEarlier(page)
    }

    func apply(event: RunEvent) {
        if event.type == "assistant" {
            if let reply = replies[event.runId] {
                reply.append(event.message)
            } else {
                // The next part of a reply, after an earlier part was saved.
                let saved = messages.last { $0.runId == event.runId && $0.role == .assistant }?.content ?? ""
                let reply = LiveReply(after: saved)
                reply.append(event.message)
                if !reply.text.isEmpty { replies[event.runId] = reply }
            }
            return
        }
        log(for: event.runId).append(event)
    }

    /// Only called from data paths, never from a view body.
    private func log(for runID: String) -> RunLog {
        if let log = logs[runID] { return log }
        let log = RunLog(runID: runID)
        logs[runID] = log
        return log
    }
}

/// What you decided, in the words the card used.
nonisolated struct AnsweredRequest: Equatable {
    let request: String
    let decision: Workspace.Decision

    var allowed: Bool { decision != .deny }
    var outcome: String {
        switch decision {
        case .once: String(localized: "Allowed once")
        case .thread: String(localized: "Allowed for this conversation")
        case .deny: String(localized: "Denied")
        }
    }
}

/// The tool and plan events of one turn.
@Observable
final class RunLog {
    let runID: String
    private(set) var events: [RunEvent] = []
    private(set) var loaded = false
    /// Why the steps couldn't be loaded, shown with a retry.
    private(set) var error: String?
    /// The computer sends the newest steps first; this is where the older ones start.
    private(set) var earlier: RunEventPage.Cursor?
    /// True when older steps exist but the computer gave no way to page back to them.
    private(set) var earlierUnreachable = false
    var isLoadingEarlier = false
    var hasEarlier: Bool { earlier != nil || earlierUnreachable }

    func fail(_ message: String) { error = message }

    init(runID: String) {
        self.runID = runID
    }

    func replace(with list: [RunEvent]) {
        let ids = Set(list.map(\.id))
        let merged = (list + events.filter { !ids.contains($0.id) }).sorted { $0.timestamp < $1.timestamp }
        if merged != events { events = merged }
        loaded = true
        error = nil
    }

    func setEarlier(_ page: RunEventPage) {
        earlier = page.hasMore == true ? page.before : nil
        earlierUnreachable = page.hasMore == true && page.before == nil
    }

    func prepend(_ page: RunEventPage) {
        let ids = Set(events.map(\.id))
        // By time: steps missed while away can be older than ones already here.
        events = (page.events.filter { !ids.contains($0.id) } + events).sorted { $0.timestamp < $1.timestamp }
        setEarlier(page)
    }

    func append(_ event: RunEvent) {
        guard !events.contains(where: { $0.id == event.id }) else { return }
        events.append(event)
    }
}

/// A reply as it streams, before the computer saves it as a message.
@Observable
final class LiveReply {
    /// Everything received so far. Not observed: words can arrive faster than they're worth drawing.
    @ObservationIgnored private(set) var text = ""
    /// What's on screen, at most a few words behind.
    private(set) var shown = ""
    private(set) var blocks: [MarkdownBlock] = []
    @ObservationIgnored private let saved: String
    @ObservationIgnored private var markdown = StreamedMarkdown()
    @ObservationIgnored private var redraw: Task<Void, Never>?
    @ObservationIgnored private var drawn = ContinuousClock.now - .seconds(1)
    /// About twelve updates a second.
    static let pace: Duration = .milliseconds(80)

    init(after saved: String = "") { self.saved = saved }

    /// Some agents send the whole reply so far, others only the new part.
    func append(_ chunk: String) {
        let chunk = !saved.isEmpty && chunk.hasPrefix(saved) ? String(chunk.dropFirst(saved.count).drop(while: \.isNewline)) : chunk
        text = chunk.hasPrefix(text) ? chunk : text + chunk
        guard redraw == nil else { return }
        let wait = Self.pace - (ContinuousClock.now - drawn)
        guard wait > .zero else { draw(); return }
        redraw = Task { [weak self] in
            try? await Task.sleep(for: wait)
            self?.redraw = nil
            self?.draw()
        }
    }

    private func draw() {
        guard shown != text else { return }
        drawn = .now
        blocks = markdown.update(text)
        shown = text
    }
}

/// Markdown that grows at its end. Blocks before the last blank line are kept as they are, so a
/// long reply costs no more to follow than its last paragraph.
struct StreamedMarkdown {
    private var kept: [MarkdownBlock] = []
    private var text = ""
    /// What follows the kept blocks, as received.
    private var tail = ""

    mutating func update(_ new: String) -> [MarkdownBlock] {
        if new.utf8.starts(with: text.utf8) {
            tail += String(decoding: new.utf8.dropFirst(text.utf8.count), as: UTF8.self)
        } else {
            kept = []
            tail = new
        }
        text = new
        let parsed = MarkdownBlock.parsed(tail)
        let all = kept + parsed.blocks.map { MarkdownBlock(id: kept.count + $0.id, kind: $0.kind) }
        // A line feed may still follow a carriage return and make one line break of the two.
        if parsed.settled.lines > 0, tail.utf8.last != 13 {
            kept = Array(all.prefix(kept.count + parsed.settled.blocks))
            tail = parsed.lines.dropFirst(parsed.settled.lines).joined(separator: "\n")
        }
        return all
    }
}
