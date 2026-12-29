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
    /// The last message of a page that was jumped to, when what follows it isn't here yet.
    private(set) var gap: String?
    var isLoadingGap = false
    var gapFailed = false
    /// The first message after the gap.
    var afterGap: ChatMessage? {
        guard let gap, let index = messages.firstIndex(where: { $0.id == gap }), messages.indices.contains(index + 1) else { return nil }
        return messages[index + 1]
    }
    /// What was open and where it was read, for when a rotation or a folding screen builds the conversation anew.
    @ObservationIgnored var place = Place()
    struct Place {
        /// The turn whose changes were open.
        var changes: String?
        var showsProject = false
        /// The row at the top; nil when the newest was in view.
        var reading: String?

        /// The view showing it, how wide its window was, and when it went.
        fileprivate var view: UUID?
        fileprivate var isWide = false
        fileprivate var left: Date?

        /// True for a view that takes over from one of another width: the old one goes in the same moment,
        /// just before or just after this. Opened any other way, a conversation starts at its newest message.
        mutating func take(for view: UUID, isWide: Bool, now: Date = .now) -> Bool {
            let takesOver = self.view != nil && self.isWide != isWide && left.map { now.timeIntervalSince($0) < 1 } ?? true
            if !takesOver { self = Place() }
            (self.view, self.isWide, left) = (view, isWide, nil)
            return takesOver
        }

        mutating func leave(_ view: UUID, now: Date = .now) { if self.view == view { left = now } }
    }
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
    var draft: String { didSet { if draft != oldValue, editing == nil { Drafts.save(draft, for: threadID) } } }
    /// Files and the skill going with it, kept across launches like the text.
    var attachments: [PendingAttachment] = [] { didSet { if attachments != oldValue { keep() } } }
    var skill: SkillInfo? { didSet { if skill != oldValue { keep() } } }
    /// The last message sent from here, until the computer answers for it.
    private(set) var unconfirmed: Unconfirmed? { didSet { if unconfirmed != oldValue { keep() } } }
    /// A queued message being changed in the message box, and what the box held before.
    private(set) var editing: QueuedEdit?
    /// All of a message the computer had cut short, by message.
    private(set) var whole: [String: String] = [:]
    /// Where the turns before the ones here start; nil when there are none.
    @ObservationIgnored private(set) var earlierRuns: RunPage.Cursor?
    @ObservationIgnored private var hasRuns = false
    /// False for the sample workspace, which leaves nothing behind.
    @ObservationIgnored private let keeps: Bool
    /// Why the page before the first message didn't load. `loadError` is about the thread itself.
    var olderError: String?
    /// Questions half answered, by approval. In memory only: an answer can be a secret.
    var answersInProgress: [String: QuestionCard.Progress] = [:]
    /// The last request answered from this device in each turn, so its card leaves a trace. In memory only.
    var answered: [String: AnsweredRequest] = [:]
    /// A message is on its way to the computer.
    var isSending = false
    /// Ends the wait for the message being sent.
    @ObservationIgnored private var arrived: (() -> Void)?
    /// Why the last message didn't go, shown over the message box.
    var sendError: String?

    init(threadID: String, keeps: Bool = true) {
        self.threadID = threadID
        self.keeps = keeps
        draft = Drafts.load(threadID)
        guard keeps else { return }
        let kept = DraftFiles.load(threadID)
        attachments = kept.files
        skill = kept.draft.skill
        unconfirmed = kept.draft.unconfirmed
        if unconfirmed != nil { sendError = RemoteError.timedOut("sendMessage").message }
    }

    private func keep() { if keeps { DraftFiles.save(attachments, skill: skill, unconfirmed: unconfirmed, for: threadID) } }

    // MARK: Sending

    /// Noted before a message goes: if the app is closed before the answer, it's still known that it went.
    func willSend(_ text: String, typed: String, files: [PendingAttachment], skillID: String?) {
        isSending = true
        unconfirmed = Unconfirmed(text: text, typed: typed, files: files.map(\.id), skillID: skillID, sentAt: .now,
                                  after: messages.last?.createdAt, queued: Set(followUps.queue.map(\.id)))
    }

    /// The computer has it: only what went leaves the box, which stays open meanwhile.
    func didSend() {
        isSending = false
        if let sent = unconfirmed { clear(sent) }
        sendError = nil
    }

    /// The text stays in the box: nothing is lost, and nothing is sent again behind anyone's back.
    func sendFailed(_ error: any Error) {
        isSending = false
        sendError = error.localizedDescription
        if (error as? RemoteError)?.mayHaveArrived != true { unconfirmed = nil }
        // Its message can arrive before the news that the connection was lost.
        settleUnconfirmed()
    }

    /// Waits for the message, not for its answer: the computer answers only once the agent has started,
    /// which can take longer than a request may. A failure after that shows on the turn, with Retry.
    func untilArrived(_ send: @escaping @MainActor () async throws -> Void) async throws {
        let (outcome, settle) = AsyncThrowingStream<Never, any Error>.makeStream()
        arrived = { settle.finish() }
        Task {
            do { try await send(); settle.finish() } catch { settle.finish(throwing: error) }
        }
        for try await _ in outcome {}
        arrived = nil
    }

    /// A message nobody answered for turned up in the conversation or its queue: it did arrive.
    private func settleUnconfirmed() {
        guard let sent = unconfirmed,
              messages.contains(where: sent.matches) || followUps.queue.contains(where: sent.matches) else { return }
        // Still being sent: whoever sends it clears the box.
        if isSending { arrived?(); return }
        clear(sent)
        sendError = nil
    }

    private func clear(_ sent: Unconfirmed) {
        unconfirmed = nil
        if skill?.id == sent.skillID { skill = nil }
        attachments.removeAll { sent.files.contains($0.id) }
        if let editing {
            // A queued message is in the box; what went is in what waits behind it.
            let waiting = Drafts.remaining(editing.draft, afterSending: sent.typed)
            self.editing = QueuedEdit(item: editing.item, draft: waiting)
            Drafts.save(waiting, for: threadID)
        } else {
            draft = Drafts.remaining(draft, afterSending: sent.typed)
        }
    }

    func show(whole text: String, of messageID: String) { whole[messageID] = text }

    // MARK: Changing a queued message

    /// Takes a waiting message into the box. What was being written waits meanwhile, and is what's kept if the app is closed.
    func beginEditing(_ item: QueuedPrompt) {
        let draft = editing?.draft ?? draft
        editing = QueuedEdit(item: item, draft: draft)
        self.draft = item.content
        sendError = nil
    }

    /// `keeping`: words that found no place on the computer, so they stay in the box before what was there.
    func endEditing(keeping text: String? = nil) {
        guard let editing else { return }
        self.editing = nil
        draft = [text ?? "", editing.draft].filter { !$0.isEmpty }.joined(separator: "\n\n")
        // The box may hold the same words as before the editing began, or none.
        Drafts.save(draft, for: threadID)
    }

    /// Words that found no place on the computer go after what's being written, never over it.
    func giveBack(_ text: String) {
        func joined(_ draft: String) -> String { [draft, text].filter { !$0.isEmpty }.joined(separator: "\n\n") }
        if let editing {
            let waiting = joined(editing.draft)
            self.editing = QueuedEdit(item: editing.item, draft: waiting)
            Drafts.save(waiting, for: threadID)
        } else {
            draft = joined(draft)
        }
    }

    /// A question closed before it was answered here. What was typed for it, and its photos, go to the
    /// message box, which says so. A secret goes with its question.
    func keepAnswer(to approval: Approval) {
        guard let progress = answersInProgress.removeValue(forKey: approval.id) else { return }
        var kept: [String] = [], photos: [PendingAttachment] = []
        for question in approval.questions where !question.secret {
            guard let draft = progress.drafts[question.id] else { continue }
            let other = draft.other.trimmingCharacters(in: .whitespacesAndNewlines)
            if !other.isEmpty { kept.append(other) }
            photos += draft.photos
        }
        guard !kept.isEmpty || !photos.isEmpty else { return }
        for index in photos.indices where photos[index].uploaded == nil {
            if photos[index].data.isEmpty { photos[index].reading = false; photos[index].error = String(localized: "Couldn't read that photo.") }
            else { photos[index].error = nil; photos[index].waiting = true }
        }
        draft = ([draft] + kept).filter { !$0.isEmpty }.joined(separator: "\n\n")
        attachments += photos.prefix(max(0, ComposerView.maxFiles - attachments.count))
        sendError = String(localized: "The question closed before you answered. What you wrote is in the message box.")
    }

    // MARK: Leaving

    /// Whether nothing would be lost by reading it from the computer again.
    var isIdle: Bool { liveRun == nil && !isSending && !isLoading && attachments.isEmpty && answersInProgress.isEmpty && editing == nil && sendError == nil }

    /// Back to the newest messages: pages read back through don't stay in memory once the conversation is left.
    func trim(to count: Int = 60) {
        whole = [:]
        guard messages.count > count else { return }
        messages = Array(messages.suffix(count))
        hasOlder = true
        if let gap, !messages.contains(where: { $0.id == gap }) { self.gap = nil }
        let shown = Set(messages.compactMap(\.runId)), first = messages[0].createdAt
        let kept = runs.filter { $0.value.status.isLive || shown.contains($0.key) || $0.value.createdAt >= first }
        guard kept.count < runs.count else { return }
        runs = kept
        logs = logs.filter { kept[$0.key] != nil }
        openFolds.formIntersection(kept.keys)
        earlierRuns = kept.values.min { ($0.createdAt, $0.id) < ($1.createdAt, $1.id) }.map { RunPage.Cursor(createdAt: $0.createdAt, id: $0.id) }
    }

    var liveRun: Run? {
        runs.values.filter { $0.status.isLive }.max { $0.createdAt < $1.createdAt }
    }

    // MARK: Applying data

    /// `held` is what was here when the page was asked for.
    func replaceMessages(_ page: MessagePage, held: Set<String> = []) {
        // Keep anything that arrived live while the page was in flight. One that was here before and
        // isn't on the newest page was taken out on the computer.
        let ids = Set(page.messages.map(\.id))
        let newer = messages.filter { !ids.contains($0.id) && !held.contains($0.id) && $0.createdAt >= (page.messages.last?.createdAt ?? "") }
        // Earlier pages stay, unless something is missing between them and this one.
        let first = page.messages.first?.createdAt ?? ""
        let older = page.hasMore && messages.contains { ids.contains($0.id) }
            ? messages.filter { !ids.contains($0.id) && $0.createdAt < first } : []
        messages = older + page.messages + newer
        if afterGap == nil { gap = nil }
        if older.isEmpty { hasOlder = page.hasMore }
        // A reply saved while its event was missed would otherwise show twice.
        for message in page.messages where message.role == .assistant {
            if let runID = message.runId, let reply = replies[runID], message.content.hasPrefix(reply.text) { replies[runID] = nil }
        }
        settleUnconfirmed()
    }

    func remove(messages ids: [String]) {
        guard messages.contains(where: { ids.contains($0.id) }) else { return }
        // The gap moves back with the message it was marked by.
        if let gap, ids.contains(gap), let index = messages.firstIndex(where: { $0.id == gap }) {
            self.gap = messages[..<index].last { !ids.contains($0.id) }?.id
        }
        messages.removeAll { ids.contains($0.id) }
        if afterGap == nil { gap = nil }
    }

    /// Puts the page around a message before what is here, with a gap between when they don't meet.
    /// False when the message isn't on it: an older computer sent its newest page instead.
    func show(around messageID: String, _ page: MessagePage) -> Bool {
        guard let last = page.messages.last, page.messages.contains(where: { $0.id == messageID }) else { return false }
        let ids = Set(page.messages.map(\.id))
        let meets = messages.contains { ids.contains($0.id) }
        // One gap at a time: what an earlier jump brought goes, and what follows its gap stays.
        let kept = !meets && gap != nil ? messages.drop { $0.id != afterGap?.id } : messages[...]
        let first = page.messages[0].createdAt
        let before = meets ? kept.filter { !ids.contains($0.id) && $0.createdAt < first } : []
        let after = kept.filter { !ids.contains($0.id) && $0.createdAt >= last.createdAt }
        messages = before + page.messages + after
        if before.isEmpty { hasOlder = page.hasMore }
        if !meets { gap = after.isEmpty ? nil : last.id } else if afterGap == nil { gap = nil }
        return true
    }

    /// The page around the message the gap was marked by, whose later half is what comes next.
    /// False when that message isn't on it.
    func fillGap(_ page: MessagePage) -> Bool {
        guard let gap, let index = messages.firstIndex(where: { $0.id == gap }), let start = page.messages.firstIndex(where: { $0.id == gap }) else { return false }
        let held = Set(messages.map(\.id)), next = page.messages[(start + 1)...]
        let new = next.filter { !held.contains($0.id) }
        messages.insert(contentsOf: new, at: index + 1)
        // It ends where the page reaches what was already here.
        self.gap = new.count < next.count ? nil : new.last?.id
        return true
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
        if message.role == .user { settleUnconfirmed() }
    }

    func apply(runs list: [Run]) {
        for run in list { apply(run: run) }
    }

    /// The newest turns. Ones read back through stay, unless something is missing between them and these.
    func apply(newest page: RunPage) {
        let joins = hasRuns && page.runs.contains { runs[$0.id] != nil }
        apply(runs: page.runs)
        if !joins { earlierRuns = page.hasMore ? page.before : nil }
        hasRuns = true
    }

    func apply(older page: RunPage) {
        apply(runs: page.runs)
        earlierRuns = page.hasMore ? page.before : nil
    }

    var lacksRuns: Bool { missingRuns() != nil }

    /// Where to look for the turns of messages that are here without them: the newest such message,
    /// or the newest before `page`. A turn begins just after its message, so within that second.
    func missingRuns(before page: RunPage.Cursor? = nil) -> RunPage.Cursor? {
        guard earlierRuns != nil || gap != nil else { return nil }
        return messages.last { message in
            message.runId.map { runs[$0] == nil } ?? false && page.map { message.createdAt < $0.createdAt } ?? true
        }.map { RunPage.Cursor(createdAt: $0.createdAt.prefix(19) + "~", id: "") }
    }

    /// Turns running when the connection dropped, whose steps have a hole in them.
    @ObservationIgnored private var interrupted: Set<String> = []

    func noteInterruption() { interrupted.formUnion(runs.values.lazy.filter(\.status.isLive).map(\.id)) }

    var runsToReload: [String] { interrupted.union(liveRun.map { [$0.id] } ?? []).filter { runs[$0] != nil }.sorted() }

    /// `watching`: the thread is on screen.
    func apply(run: Run, watching: Bool = false) {
        guard run.supersedes(runs[run.id]) else { return }
        var run = run
        // The list of latest turns leaves these out.
        if let known = runs[run.id] {
            if run.prompt?.isEmpty != false { run.prompt = known.prompt }
            run.skillId = run.skillId ?? known.skillId
        }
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
        settleUnconfirmed()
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

/// A queued message taken into the message box to be changed.
struct QueuedEdit: Equatable {
    let item: QueuedPrompt
    /// What was being written before; it comes back afterwards.
    let draft: String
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
