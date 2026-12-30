import SwiftUI

/// One step the agent took, folded from the several updates a tool call sends.
nonisolated struct ToolStep: Identifiable, Equatable {
    enum State: Equatable {
        case running, done, failed
        /// Its turn ended before the step reported back.
        case unfinished
    }
    let id: String
    var title: String
    /// What the computer calls a step whose title is a name for programs.
    var plainName: String? = nil
    var kind: String?
    var state: State
    /// What the tool was given, when it differs from the title.
    var input: String? = nil
    /// What it returned (direct mode), or the runtime's summary (Gateway). For
    /// long output, its first lines; `outputTail` holds the last.
    var output: String? = nil
    /// The last lines of a long output, where errors and summaries print.
    var outputTail: String? = nil
    /// Lines the computer dropped between `output` and `outputTail`.
    var omittedLines: Int? = nil
    var outputTruncated = false
    /// How a command exited, when the agent said.
    var exitCode: Int? = nil
    /// The file it worked on, when the agent said.
    var file: String? = nil
    /// What the agent said this step was for: "Run the converter tests".
    var purpose: String? = nil
    /// What it changed, file by file, with the lines when the computer sent them.
    var changes: [UnifiedDiff.FilePatch] = []
    /// It returned or made pictures, which are kept on the computer.
    var hasPictures = false
    /// You let this one run, rather than a rule or your permission setting.
    var allowed = false
    /// When the call was first seen, for ordering it among the turn's notes and messages.
    var startedAt = ""

    static func fold(_ events: [RunEvent]) -> [ToolStep] {
        var order: [String] = []
        var steps: [String: ToolStep] = [:]
        var allowed: Set<String> = []
        for event in events where isAllowance(event) {
            if let call = event.data?["toolCallId"]?.string { allowed.insert(call) }
        }
        for event in events where event.type == "tool" {
            let key = event.data?["toolCallId"]?.string ?? event.id
            let status = event.data?["status"]?.string
            let state: State = status == "failed" ? .failed : status == "completed" ? .done : .running
            var step = steps[key] ?? {
                order.append(key)
                return ToolStep(id: key, title: event.data?["title"]?.string ?? event.message, kind: event.data?["kind"]?.string, state: state,
                                startedAt: event.timestamp)
            }()
            step.state = state
            if step.kind == nil { step.kind = event.data?["kind"]?.string }
            if let name = event.data?["plainName"]?.string, !name.isEmpty { step.plainName = name }
            if let title = event.data?["title"]?.string, !title.isEmpty, step.title.isEmpty { step.title = title }
            if let details = event.data?["details"] {
                if let input = details["input"]?.string, !input.isEmpty { step.input = input }
                if let purpose = details["purpose"]?.string, !purpose.isEmpty { step.purpose = purpose }
                if case .array(let changes)? = details["changes"] { step.changes = changes.compactMap(Self.change) }
                if case .array(let files)? = details["locations"], let file = files.first?.string { step.file = file }
                if let output = details["output"]?.string, !output.isEmpty { step.output = output }
                if let tail = details["outputTail"]?.string { step.outputTail = tail }
                if case .number(let omitted)? = details["omittedLines"] { step.omittedLines = Int(omitted) }
                if case .bool(true)? = details["truncated"] { step.outputTruncated = true }
                if case .array(let pictures)? = details["pictures"], !pictures.isEmpty { step.hasPictures = true }
                if case .number(let code)? = details["exitCode"] { step.exitCode = Int(code) }
            } else if let text = event.data?["data"]?["text"]?.string, !text.isEmpty, state != .running {
                step.output = Self.stripSummary(text)
            }
            steps[key] = step
        }
        return order.compactMap { key in
            guard var step = steps[key] else { return nil }
            if step.kind == nil, step.plainName == nil { step.kind = inferKind(step.title) }
            step.allowed = allowed.contains(key)
            return step
        }
    }

    private static func change(_ value: JSONValue) -> UnifiedDiff.FilePatch? {
        guard let path = value["path"]?.string else { return nil }
        func count(_ key: String) -> Int { if case .number(let number)? = value[key] { Int(number) } else { 0 } }
        var hunks: [String] = []
        if case .array(let pieces)? = value["patch"] { hunks = pieces.compactMap(\.string) }
        let body = hunks.joined(separator: "\n")
        let lines = body.isEmpty ? [] : UnifiedDiff.parse("diff --git a/file b/file\n--- a/file\n+++ b/file\n\(body)").files.first?.lines ?? []
        return UnifiedDiff.FilePatch(path: path, lines: lines.filter { $0.kind != .meta }, added: count("added"), removed: count("removed"), isBinary: false)
    }

    var added: Int { changes.reduce(0) { $0 + $1.added } }
    var removed: Int { changes.reduce(0) { $0 + $1.removed } }

    /// You allowed a request. The step it allowed is listed already, so this isn't news of its own.
    static func isAllowance(_ event: RunEvent) -> Bool {
        event.type == "approval.resolved" && event.data?["decision"]?.string?.hasPrefix("approved") == true && event.data?["question"]?.bool != true
    }

    /// Nothing runs once its turn is over, whatever the last update said.
    func settled(_ live: Bool) -> ToolStep {
        guard !live, state == .running else { return self }
        var step = self
        step.state = .unfinished
        return step
    }

    /// Whether the middle of the output was dropped, leaving a head and a tail.
    var isOutputSplit: Bool { outputTail != nil && (omittedLines ?? 0) > 0 }

    /// The output as the computer kept it: the head, a line saying how much
    /// was dropped, then the tail.
    static func keptOutput(head: String, tail: String?, omitted: Int?) -> String {
        guard let tail, let omitted, omitted > 0 else { return head }
        let gap = omitted == 1 ? String(localized: "… 1 line not kept …")
            : String(localized: "… \(omitted.formatted()) lines not kept …")
        return "\(head)\n\(gap)\n\(tail)"
    }

    /// The command itself. A step titled only by its tool ("Bash") is named by the command it ran.
    var command: String {
        if let plainName { return plainName }
        let named = Self.commandTitle(fullTitle)
        let toolOnly = ["bash", "shell", "terminal", "execute", "run", "command"].contains(named.lowercased())
        // "WebSearch" is named by what it looked for, as "Bash" is by what it ran.
        let lookup = (kind == "search" || kind == "fetch") && !named.contains(" ")
        guard toolOnly || lookup, let input, let line = input.split(whereSeparator: \.isNewline).first.map(String.init),
              !line.trimmingCharacters(in: .whitespaces).isEmpty else { return named }
        let command = toolOnly ? Self.commandTitle(input) : line
        return command.count > 80 ? String(command.prefix(79)) + "…" : command
    }

    /// A title is cut to one short line, so the command it was cut from says more.
    private var fullTitle: String {
        guard kind == "execute", title.contains(" "), let input,
              case let whole = input.split(whereSeparator: \.isWhitespace).joined(separator: " "),
              // The title may still be in the shell that the command itself was taken out of.
              case let cut = Self.insideShell(title), whole.hasPrefix(title) || (!cut.isEmpty && whole.hasPrefix(cut)) else { return title }
        return input
    }

    /// One quoted run or character of a shell word. A command substitution is
    /// not one: it runs something, so a line that starts with it is kept.
    private static let shellWord = #"(?:"(?:\\[\s\S]|[^"\\$`]|\$(?!\())*"|'[^']*'|\\[\s\S]|\$(?!\()|[^\s;&|<>()"'\\$`])"#
    private static let setup: String = {
        let assignment = #"[A-Za-z_]\w*="# + shellWord + "*"
        return #"^(?:cd\s+"# + shellWord + #"+|(?:export\s+)?"# + assignment + #"(?:\s+"# + assignment
            + #")*|set\s+[-+]\w+(?:\s+\w+)?)\s*(?:&&|;|\n)\s*(?=\S)"#
    }()

    /// What a command's row says: what it does, without the shell, folder and
    /// variables every command of a turn starts with. For reading only.
    static func commandTitle(_ text: String) -> String {
        var script = insideShell(text)
        while let range = script.range(of: setup, options: .regularExpression), !range.isEmpty { script.removeSubrange(range) }
        return script.split(whereSeparator: \.isNewline).map { $0.trimmingCharacters(in: .whitespaces) }.first { !$0.isEmpty } ?? text
    }

    private static func insideShell(_ text: String) -> String {
        var script = unwrapShell(text).trimmingCharacters(in: .whitespacesAndNewlines)
        // A title cut short has lost the quote that closes the script.
        if script != text.trimmingCharacters(in: .whitespacesAndNewlines), let quote = script.first, quote == "'" || quote == "\"",
           !script.dropFirst().contains(quote) {
            script.removeFirst()
        }
        return script
    }

    /// The command without the shell that wraps it: `/bin/zsh -lc "git status"` → `git status`.
    static func unwrapShell(_ text: String) -> String {
        let trimmed = text.trimmingCharacters(in: .whitespaces)
        for prefix in ["/bin/zsh -lc ", "/bin/bash -lc ", "/bin/zsh -c ", "/bin/bash -c ", "zsh -lc ", "bash -lc ", "sh -c ", "/bin/sh -c "]
        where trimmed.hasPrefix(prefix) {
            var inner = String(trimmed.dropFirst(prefix.count))
            if let quote = inner.first, quote == "\"" || quote == "'", inner.count >= 2, inner.last == quote {
                inner = String(inner.dropFirst().dropLast())
            }
            return inner
        }
        return trimmed
    }

    /// Gateway summaries read "tool call (completed): ```console …```"; keep the body.
    static func stripSummary(_ text: String) -> String {
        var body = text
        if let colon = body.range(of: "): ") { body = String(body[colon.upperBound...]) }
        body = body.trimmingCharacters(in: .whitespacesAndNewlines)
        if body.hasPrefix("```") {
            body = String(body.drop { $0 != "\n" && $0 != " " }).trimmingCharacters(in: .whitespaces)
            if body.hasSuffix("```") { body = String(body.dropLast(3)) }
        }
        return body.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Some agents name the tool instead of sending a kind; read the name.
    static func inferKind(_ title: String) -> String? {
        let name = title.lowercased()
        if name.contains("terminal") || name.contains("shell") || name.contains("bash") || name.contains("exec") || name.hasPrefix("run") { return "execute" }
        if name.contains("edit") || name.contains("write") || name.contains("patch") || name.contains("replace") { return "edit" }
        if name.contains("read") || name.contains("view") || name.contains("open") { return "read" }
        if name.contains("search") || name.contains("grep") || name.contains("find") || name.contains("glob") || name.contains("list") { return "search" }
        if name.contains("fetch") || name.contains("web") || name.contains("http") { return "fetch" }
        if name.contains("delete") || name.contains("remove") { return "delete" }
        return nil
    }

    /// "Ran npm test" — a verb for the kind, so a collapsed live row reads as a sentence.
    var sentence: String {
        if let plainName { return plainName }
        if let purpose { return purpose }
        let verb: String = switch kind {
        case "execute": state == .running ? String(localized: "Running") : String(localized: "Ran")
        case "edit": state == .running ? String(localized: "Editing") : String(localized: "Edited")
        case "read": state == .running ? String(localized: "Reading") : String(localized: "Read")
        case "search": state == .running ? String(localized: "Searching") : String(localized: "Searched")
        case "fetch": state == .running ? String(localized: "Fetching") : String(localized: "Fetched")
        case "think": String(localized: "Thinking")
        default: ""
        }
        if kind == "edit", changes.count > 1 { return "\(verb) \(String(localized: "\(changes.count) files"))" }
        let subject = kind == "edit" || kind == "read" ? ((title.contains(" ") ? title : file ?? title) as NSString).lastPathComponent : command
        return verb.isEmpty ? title : "\(verb) \(subject)"
    }
}

nonisolated struct PlanEntry: Identifiable, Equatable {
    let id: String
    let content: String
    let status: String

    var isDone: Bool { status == "completed" }
    var isActive: Bool { status == "inProgress" || status == "in_progress" }

    static func latest(in events: [RunEvent]) -> [PlanEntry] {
        guard let plan = events.last(where: { $0.type == "plan" }),
              case .array(let entries)? = plan.data?["entries"] else { return [] }
        return entries.enumerated().compactMap { index, entry in
            guard let content = entry["content"]?.string else { return nil }
            return PlanEntry(id: entry["id"]?.string ?? "\(index)", content: content, status: entry["status"]?.string ?? "pending")
        }
    }
}

/// One row in a turn's work, in the order it happened.
nonisolated enum WorkEntry: Identifiable, Equatable {
    case step(ToolStep)
    /// Bookkeeping the computer recorded: an answer given, context compacted.
    case note(id: String, symbol: String, text: String, at: String)
    /// What the agent reasoned between steps, consecutive updates joined.
    case thought(id: String, text: String, at: String)
    /// A progress note the agent wrote before its final answer.
    case message(ChatMessage)

    var id: String {
        switch self {
        case .step(let step): "s-\(step.id)"
        case .note(let id, _, _, _): "n-\(id)"
        case .thought(let id, _, _): "t-\(id)"
        case .message(let message): "m-\(message.id)"
        }
    }

    private var at: String {
        switch self {
        case .step(let step): step.startedAt
        case .note(_, _, _, let at), .thought(_, _, let at): at
        case .message(let message): message.createdAt
        }
    }

    private static let notes: [String: String] = [
        "approval.resolved": "hand.raised",
        "question.answered": "questionmark.bubble",
        "goal": "target",
        "compaction": "arrow.down.right.and.arrow.up.left",
    ]

    /// A check of the goal says what it found, not only that it ran.
    private static func noteText(_ event: RunEvent) -> String {
        if event.type == "approval.resolved", let target = event.data?["target"]?.string, target != Approval.unreportedTarget { return "\(event.message) \(target)" }
        guard event.type == "goal", let reason = event.data?["reason"]?.string, !reason.isEmpty else { return event.message }
        return "\(event.message). \(reason)"
    }

    /// Steps, notes, reasoning and interim messages merged by time. Event types the
    /// phone doesn't know are left out rather than shown raw.
    static func timeline(events: [RunEvent], interim: [ChatMessage] = []) -> [WorkEntry] {
        var entries: [WorkEntry] = ToolStep.fold(events).map(WorkEntry.step)
        var thought: (id: String, text: String, at: String)?
        func closeThought() {
            if let open = thought, !open.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                entries.append(.thought(id: open.id, text: open.text, at: open.at))
            }
            thought = nil
        }
        let hasSteps = !entries.isEmpty
        for event in events {
            if event.type == "thinking" {
                let chunk = event.message
                if var open = thought {
                    // A segment is a new stretch of reasoning: its own paragraph, not a continuation.
                    if event.data?["segment"]?.bool == true {
                        open.text = open.text.isEmpty ? chunk : open.text + "\n\n" + chunk
                    } else {
                        open.text = chunk.hasPrefix(open.text) ? chunk : open.text + chunk
                    }
                    thought = open
                } else {
                    thought = (event.id, chunk, event.timestamp)
                }
                continue
            }
            // Tool updates arrive between reasoning chunks; only a different kind of row ends a thought.
            if event.type == "tool" || (hasSteps && ToolStep.isAllowance(event)) { continue }
            closeThought()
            if let symbol = notes[event.type], !event.message.isEmpty {
                entries.append(.note(id: event.id, symbol: symbol, text: noteText(event), at: event.timestamp))
            }
        }
        closeThought()
        entries += interim.map(WorkEntry.message)
        return entries.enumerated().sorted { ($0.element.at, $0.offset) < ($1.element.at, $1.offset) }.map(\.element)
    }
}

/// How a settled turn's fold reads.
nonisolated enum TurnLabel {
    /// When a turn ended, short enough for a phone row: the time today, then "Yesterday", then the day.
    /// The full date and time go to VoiceOver.
    static func stamp(_ date: Date, now: Date = .now, calendar: Calendar = .current) -> String {
        if calendar.isDate(date, inSameDayAs: now) { return date.formatted(date: .omitted, time: .shortened) }
        if let yesterday = calendar.date(byAdding: .day, value: -1, to: now), calendar.isDate(date, inSameDayAs: yesterday) {
            return String(localized: "Yesterday")
        }
        let sameYear = calendar.component(.year, from: date) == calendar.component(.year, from: now)
        return sameYear ? date.formatted(.dateTime.day().month(.abbreviated)) : date.formatted(.dateTime.day().month(.abbreviated).year())
    }

    /// "42s", "3m 5s", "1h 2m"; whole units drop their zero.
    static func duration(_ seconds: TimeInterval) -> String {
        let total = Int(seconds.rounded())
        if total < 60 { return "\(total)s" }
        let minutes = total / 60, rest = total % 60
        if minutes < 60 { return rest == 0 ? "\(minutes)m" : "\(minutes)m \(rest)s" }
        let hours = minutes / 60, restMinutes = minutes % 60
        return restMinutes == 0 ? "\(hours)h" : "\(hours)h \(restMinutes)m"
    }

    /// When the turn ended: the run's own time, else its answer's.
    static func end(_ run: Run, answerAt: String?) -> Date? {
        (run.completedAt ?? answerAt).flatMap(Timestamp.date)
    }

    static func fold(_ run: Run, answerAt: String?) -> String {
        let seconds = Timestamp.date(run.createdAt).flatMap { start in end(run, answerAt: answerAt).map { $0.timeIntervalSince(start) } }
        let duration = seconds.flatMap { $0 >= 0 ? Self.duration($0) : nil }
        if run.status == .cancelled {
            if run.error?.hasPrefix("Interrupted") == true {
                return duration.map { String(localized: "Interrupted after \($0)") } ?? String(localized: "Interrupted")
            }
            return duration.map { String(localized: "You stopped after \($0)") } ?? String(localized: "You stopped this turn")
        }
        return duration.map { String(localized: "Worked for \($0)") } ?? String(localized: "Worked")
    }
}

/*
 * The work behind a turn, inline in the transcript. A live turn
 * shows the one step in progress as a chip, so a glance says what the agent
 * is doing; tapping it opens the steps before it. Once it settles, everything between the prompt and
 * the answer folds under one line, "Worked for 3m", with the time it ended:
 * the steps, its reasoning, and the progress notes it wrote along the way.
 */
struct WorkLogView: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(Workspace.self) private var workspace
    let run: Run
    /// This turn's log alone: other turns' tool events don't re-run this view.
    let log: RunLog
    let model: ThreadModel
    /// Assistant messages before the final answer; they fold with the steps.
    var interim: [ChatMessage] = []
    /// When the final answer arrived, for the duration if the run didn't say.
    var answerAt: String? = nil
    var highlight: String? = nil
    let showChanges: () -> Void
    @State private var liveExpanded = false

    private var live: Bool { run.status.isLive }
    /// An approval or question card for this turn is in the transcript.
    private var waitingOnCard: Bool {
        run.status == .approvalRequired && workspace.approvals(for: model).contains { $0.runId == run.id }
    }
    private var expanded: Bool { live ? liveExpanded : model.openFolds.contains(run.id) }

    private func toggle() {
        if live { liveExpanded.toggle() }
        else if model.openFolds.contains(run.id) { model.openFolds.remove(run.id) }
        else { model.openFolds.insert(run.id) }
    }

    var body: some View {
        let events = log.events
        let entries = WorkEntry.timeline(events: events, interim: live ? [] : interim)
        let steps = ToolStep.fold(events).map { $0.settled(live) }
        let plan = PlanEntry.latest(in: events)
        VStack(alignment: .leading, spacing: 2) {
            // While it waits, the card says so; this row only leads to the steps before it.
            if !waitingOnCard || !entries.isEmpty {
                if live, run.status != .approvalRequired { stepChip(steps: steps) } else { summaryRow(steps: steps) }
                // Settled work is set apart from the answer under it.
                if !live { Divider().overlay(Color.hairline) }
            }
            if !plan.isEmpty, expanded || live {
                PlanCard(entries: plan).padding(.vertical, 6)
            }
            if expanded {
                if log.hasEarlier { earlierRow }
                if let error = log.error, !log.loaded {
                    HStack(spacing: 8) {
                        Text(error).font(.footnote).foregroundStyle(Color.failure).lineLimit(2)
                        Button("Try again") { Task { await workspace.loadEvents(for: run.id, in: model) } }
                            .font(.footnote.weight(.medium)).buttonStyle(InlineButtonStyle()).foregroundStyle(Color.textPrimary)
                    }
                    .padding(.leading, 32)
                } else if entries.isEmpty {
                    Text(log.loaded ? "No tool steps were recorded." : "Loading steps…")
                        .font(.footnote)
                        .foregroundStyle(Color.textTertiary)
                        .padding(.leading, 32)
                        .padding(.vertical, 4)
                } else {
                    ForEach(entries) { entry in
                        EntryRow(model: model, entry: entry, live: live, waiting: run.status == .approvalRequired)
                            .background(highlight == entry.id ? Color.attention.opacity(0.12) : .clear, in: .rect(cornerRadius: 10))
                    }
                }
            }
        }
        .animation(reduceMotion ? nil : .smooth(duration: 0.25), value: expanded)
        .task(id: live) {
            if live, !log.loaded { await workspace.loadEvents(for: run.id, in: model) }
        }
        .task(id: expanded) {
            if expanded, !log.loaded { await workspace.loadEvents(for: run.id, in: model) }
        }
    }

    /// The computer sends a turn's newest 200 steps; older ones are a page back.
    private var earlierRow: some View {
        HStack(spacing: 8) {
            Text("Earlier steps are on your computer.").font(.footnote).foregroundStyle(Color.textTertiary)
            if log.earlier != nil {
                if log.isLoadingEarlier { ProgressView().controlSize(.mini) } else {
                    Button("Show earlier") { Task { await workspace.loadEarlierEvents(for: run.id, in: model) } }
                        .font(.footnote.weight(.medium)).buttonStyle(InlineButtonStyle()).foregroundStyle(Color.textPrimary)
                        .disabled(!workspace.isConnected)
                }
            }
        }
        .padding(.leading, 32)
        .frame(minHeight: StepLine.height)
        // Its target reaches over the first step's, which is drawn after it.
        .zIndex(1)
    }

    /// The one step in progress. Tapping it opens the steps before it.
    private func stepChip(steps: [ToolStep]) -> some View {
        // Open, the list under it names the step.
        let current = expanded ? nil : steps.last { $0.state == .running }
        return Button {
            Haptics.selection()
            toggle()
        } label: {
            HStack(spacing: 8) {
                Group {
                    if let current { Image(systemName: Icons.tool(kind: current.kind)).font(.footnote).foregroundStyle(Color.textMuted) }
                    else { ProgressView().controlSize(.mini) }
                }
                .frame(minWidth: 16)
                .accessibilityHidden(true)
                Text(current?.sentence ?? stateWord)
                    .foregroundStyle(Color.textSecondary)
                    .lineLimit(typeSize.isAccessibilitySize ? 3 : 1)
                    .multilineTextAlignment(.leading)
                    .shimmering()
                TimelineView(.periodic(from: .now, by: 1)) { _ in
                    if let elapsed { Text(elapsed).monospacedDigit().foregroundStyle(Color.textTertiary).fixedSize() }
                }
                Image(systemName: "chevron.down")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(Color.textTertiary)
                    .rotationEffect(.degrees(expanded ? 180 : 0))
            }
            .font(.subheadline)
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Color.hairline, lineWidth: 0.5))
            .frame(minHeight: 44)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityHint(Text(expanded ? "Hides the work." : "Shows each step."))
    }

    private func summaryRow(steps: [ToolStep]) -> some View {
        let stacked = typeSize >= .xxLarge
        let layout = stacked ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
                             : AnyLayout(HStackLayout(spacing: 8))
        return layout {
            Button {
                Haptics.selection()
                toggle()
            } label: {
                layout {
                    HStack(spacing: 8) {
                        statusTile
                        summaryText(steps: steps)
                            .font(.subheadline)
                            .foregroundStyle(run.status == .failed ? Color.failure : Color.textMuted)
                            .lineLimit(stacked ? nil : 1)
                        Image(systemName: "chevron.down")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(Color.textTertiary)
                            .rotationEffect(.degrees(expanded ? 180 : 0))
                    }
                    if !live, let end = TurnLabel.end(run, answerAt: answerAt) {
                        Text(TurnLabel.stamp(end))
                            .font(.caption.monospacedDigit())
                            .foregroundStyle(Color.textMuted)
                            .accessibilityLabel(Text("Ended \(end.formatted(date: .abbreviated, time: .shortened))"))
                    }
                }
                .frame(minHeight: 44)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityHint(Text(expanded ? "Hides the work." : "Shows each step."))
            if !stacked { Spacer(minLength: 0) }
            if !live, run.checkpointRef != nil {
                Button(action: showChanges) {
                    Label("Changes", systemImage: "plusminus")
                        .font(.caption.weight(.medium))
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(Color.subtle, in: .capsule)
                        .overlay(Capsule().strokeBorder(Color.hairline, lineWidth: 0.5))
                        .frame(minHeight: 44)
                        .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .foregroundStyle(Color.textSecondary)
            }
        }
    }

    @ViewBuilder private func summaryText(steps: [ToolStep]) -> some View {
        if waitingOnCard {
            Text(steps.count == 1 ? String(localized: "1 step so far") : String(localized: "\(steps.count) steps so far"))
        } else if run.status == .approvalRequired {
            Text(stateWord)
        } else {
            Text(TurnLabel.fold(run, answerAt: answerAt))
        }
    }

    private var stateWord: String {
        switch run.status {
        case .queued: String(localized: "Queued")
        case .approvalRequired: String(localized: "Waiting for you")
        default: String(localized: "Working")
        }
    }

    private var elapsed: String? {
        guard let start = Timestamp.date(run.createdAt) else { return nil }
        return TurnLabel.duration(max(1, Date.now.timeIntervalSince(start)))
    }

    @ViewBuilder private var statusTile: some View {
        switch run.status {
        // The words say it; only trouble earns a mark.
        case .approvalRequired where waitingOnCard: EmptyView()
        case .queued, .running, .waiting, .completed, .cancelled: EmptyView()
        case .approvalRequired:
            IconTile(symbol: "hand.raised.fill", tint: .attention, background: .attentionBackground)
        case .failed, .blocked:
            IconTile(symbol: "exclamationmark", tint: .failure, background: .failureBackground)
        case .unknown:
            IconTile(symbol: "circle.dotted", tint: .textMuted)
        }
    }
}

/// What you answered, where the card was.
struct AnsweredRow: View {
    let answered: AnsweredRequest

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: answered.allowed ? "checkmark.circle.fill" : "xmark.circle.fill")
                .foregroundStyle(answered.allowed ? Color.success : Color.textMuted)
                .accessibilityHidden(true)
            Text("\(Text(verbatim: answered.outcome).fontWeight(.semibold).foregroundStyle(answered.allowed ? Color.success : Color.textSecondary)) · \(answered.request)")
                .foregroundStyle(Color.textMuted)
                .fixedSize(horizontal: false, vertical: true)
        }
        .font(.subheadline)
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }
}

private struct EntryRow: View {
    let model: ThreadModel
    let entry: WorkEntry
    let live: Bool
    let waiting: Bool

    var body: some View {
        switch entry {
        case .step(let step):
            StepRow(step: step.settled(live), waiting: waiting && step.state == .running)
        case .note(_, let symbol, let text, _):
            HStack(spacing: 8) {
                IconTile(symbol: symbol, tint: .textTertiary, background: .clear)
                Text(text).font(.footnote).foregroundStyle(Color.textTertiary).lineLimit(2)
            }
            .frame(minHeight: StepLine.height)
        case .thought(_, let text, _):
            ThoughtRow(text: text)
        case .message(let message):
            MessageView(message: message, model: model)
                .padding(.leading, 32)
                .padding(.vertical, 4)
        }
    }
}

/// Every line of the work is one height, so the list keeps an even rhythm and a step
/// doesn't grow when its output arrives. The tap target reaches past it on both sides.
private enum StepLine {
    static let height: CGFloat = 36
    static let overlap: CGFloat = 4

    /// Inside a button's label; the button gives `overlap` back with negative padding.
    struct Target: ViewModifier {
        func body(content: Content) -> some View {
            content.frame(minHeight: height).padding(.vertical, overlap).contentShape(.rect)
        }
    }
}

/// The agent's reasoning between steps, folded to one line.
private struct ThoughtRow: View {
    let text: String
    @State private var open = false

    var body: some View {
        Button {
            Haptics.selection()
            open.toggle()
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                IconTile(symbol: "brain", tint: .textMuted, background: .clear)
                Text(open ? text : String(localized: "Thought"))
                    .font(open ? .footnote : .subheadline)
                    .italic(open)
                    .foregroundStyle(Color.textMuted)
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: "chevron.down")
                    .font(.caption2.weight(.semibold)).imageScale(.small)
                    .foregroundStyle(Color.textTertiary)
                    .rotationEffect(.degrees(open ? 180 : 0))
            }
            .modifier(StepLine.Target())
        }
        .buttonStyle(.plain)
        .padding(.vertical, -StepLine.overlap)
        .textSelection(.enabled)
        .accessibilityHint(Text(open ? "Hides the reasoning." : "Shows what the agent was thinking."))
    }
}

private struct StepRow: View {
    let step: ToolStep
    var waiting = false
    @State private var open = false
    @State private var showAllInput = false
    @State private var showAllOutput = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6 + StepLine.overlap) {
            Button {
                Haptics.selection()
                open.toggle()
            } label: {
                // Open, the header spells out the command only when no Input block below says it already.
                let spelled = open && !showsInput
                HStack(alignment: spelled ? .top : .center, spacing: 8) {
                    IconTile(symbol: Icons.tool(kind: step.kind), tint: step.state == .failed ? .failure : .textMuted,
                             background: .clear)
                    Text(spelled || waiting ? step.command : step.sentence)
                        .font(spelled ? .footnote.monospaced() : .subheadline)
                        .foregroundStyle(step.state == .failed ? Color.failure : Color.textMuted)
                        .lineLimit(spelled ? 6 : 1)
                        .truncationMode(.middle)
                        .multilineTextAlignment(.leading)
                        .padding(.top, spelled ? 4 : 0)
                        .shimmering(!waiting && step.state == .running)
                    if step.added + step.removed > 0 { LineCounts(added: step.added, removed: step.removed).padding(.top, spelled ? 6 : 0) }
                    Spacer(minLength: 0)
                    if step.state == .unfinished {
                        Text("Not finished").font(.caption).foregroundStyle(Color.textTertiary).accessibilityHidden(true)
                    }
                    if step.state == .failed {
                        Image(systemName: "xmark.circle.fill").font(.caption).foregroundStyle(Color.failure)
                    }
                    if hasDetail {
                        Image(systemName: "chevron.down")
                            .font(.caption2.weight(.semibold)).imageScale(.small)
                            .foregroundStyle(Color.textTertiary)
                            .rotationEffect(.degrees(open ? 180 : 0))
                            .padding(.top, spelled ? 8 : 0)
                    }
                }
                .modifier(StepLine.Target())
            }
            .buttonStyle(.plain)
            .padding(.vertical, -StepLine.overlap)
            .accessibilityElement(children: .combine)
            .accessibilityValue(Text(waiting ? "Waiting" : step.state == .running ? "Running" : step.state == .failed ? "Failed" : step.state == .unfinished ? "Not finished" : "Done"))
            .accessibilityHint(hasDetail ? Text(open ? "Hides the output." : "Shows what it ran and returned.") : Text(""))

            if open {
                ForEach(step.changes) { change in StepChange(change: change, named: step.changes.count > 1) }
                if showsInput, let input = step.input {
                    DetailBlock(label: "Input", text: input, limit: 12, showAll: $showAllInput)
                }
                if let output = step.output {
                    // A split output is short by construction (12 lines, then 40), and its tail is the point.
                    DetailBlock(label: outputLabel, text: ToolStep.keptOutput(head: output, tail: step.outputTail, omitted: step.omittedLines),
                                limit: step.isOutputSplit ? .max : 16, showAll: $showAllOutput, truncated: step.outputTruncated)
                }
                if step.hasPictures { Text("This step returned a picture. Open it in Capsule on your computer.").font(.caption).foregroundStyle(Color.textTertiary) }
                if step.allowed { Text("You allowed this.").font(.caption).foregroundStyle(Color.textTertiary) }
            }
        }
        .padding(.bottom, open && hasDetail ? 4 : 0)
    }

    private var outputLabel: LocalizedStringKey {
        if let code = step.exitCode, code != 0 { return "Output · exit \(code)" }
        return step.state == .failed && step.exitCode == nil ? "Error" : "Output"
    }

    /// The input differs from what the header already names.
    private var showsInput: Bool {
        step.input.map { step.plainName != nil || step.purpose != nil || ($0 != step.title && ToolStep.unwrapShell($0) != step.command) } ?? false
    }

    private var hasDetail: Bool { step.output != nil || showsInput || step.allowed || step.hasPictures || step.changes.contains { !$0.lines.isEmpty } }
}

/// The lines a step changed in one file, as the turn's diff draws them.
private struct StepChange: View {
    let change: UnifiedDiff.FilePatch
    /// Several files need their names; one is already named by its step.
    let named: Bool

    var body: some View {
        if named || !change.lines.isEmpty {
            VStack(alignment: .leading, spacing: 4) {
                if named {
                    HStack(spacing: 6) {
                        Text((change.path as NSString).lastPathComponent).foregroundStyle(Color.textSecondary).lineLimit(1).truncationMode(.middle)
                        LineCounts(added: change.added, removed: change.removed)
                    }
                    .font(.footnote)
                }
                if !change.lines.isEmpty {
                    PatchExcerpt(file: change)
                        .clipShape(.rect(cornerRadius: 10, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(Color.hairline, lineWidth: 0.5))
                }
            }
            .padding(.leading, 32)
        }
    }
}

/// A tool's input or output: monospace, scrolls sideways, long text folds.
private struct DetailBlock: View {
    let label: LocalizedStringKey
    let text: String
    let limit: Int
    @Binding var showAll: Bool
    var truncated = false

    var body: some View {
        let lines = text.components(separatedBy: "\n")
        let shown = showAll ? lines : Array(lines.prefix(limit))
        VStack(alignment: .leading, spacing: 4) {
            Text(label)
                .font(.caption2.weight(.semibold))
                .foregroundStyle(Color.textTertiary)
                .textCase(.uppercase)
            // Wrapped like a diff: a sideways scroll with no indicator read as cut-off text.
            Text(shown.joined(separator: "\n"))
                .font(.caption.monospaced())
                .typesettingLanguage(.explicit(Locale.Language(identifier: "zxx")))
                .foregroundStyle(Color.textSecondary)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.codeBackground, in: .rect(cornerRadius: 10, style: .continuous))
            if lines.count > limit {
                Button(showAll ? "Show less" : "Show all \(lines.count) lines") { showAll.toggle() }
                    .font(.caption.weight(.medium))
                    .buttonStyle(InlineButtonStyle())
                    .foregroundStyle(Color.textMuted)
                    // Clear of the next line's target, which would take the taps meant for this.
                    .padding(.top, 2)
                    .padding(.bottom, 13)
            } else if truncated {
                Text("Shortened by your computer.").font(.caption).foregroundStyle(Color.textTertiary)
            }
        }
        .padding(.leading, 32)
    }
}

private struct PlanCard: View {
    let entries: [PlanEntry]

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Label("Plan", systemImage: "list.bullet.clipboard")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Color.textSecondary)
                Spacer()
                Text("\(entries.filter(\.isDone).count)/\(entries.count)")
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(Color.textTertiary)
            }
            ForEach(entries) { entry in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Image(systemName: entry.isDone ? "checkmark.circle.fill" : entry.isActive ? "circle.dotted.circle" : "circle")
                        .font(.footnote)
                        .foregroundStyle(entry.isDone ? Color.success : entry.isActive ? Color.textPrimary : Color.textTertiary)
                        .symbolEffect(.pulse, isActive: entry.isActive)
                    Text(entry.content)
                        .font(.footnote)
                        .foregroundStyle(entry.isDone ? Color.textTertiary : Color.textPrimary)
                        .strikethrough(entry.isDone, color: Color.textTertiary)
                }
                .accessibilityElement(children: .combine)
                .accessibilityValue(Text(entry.isDone ? "Done" : entry.isActive ? "In progress" : "To do"))
            }
        }
        .padding(12)
        .background(Color.card, in: .rect(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Color.hairline, lineWidth: 0.5))
    }
}
