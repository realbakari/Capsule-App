import SwiftUI

struct ThreadView: View {
    @Environment(Workspace.self) private var workspace
    let threadID: String
    @State private var model: ThreadModel?

    var body: some View {
        Group {
            if let model {
                TranscriptView(model: model, threadID: threadID)
            } else {
                ProgressView()
            }
        }
        .task(id: threadID) {
            let model = workspace.model(for: threadID)
            self.model = model
            workspace.markViewed(threadID)
            await workspace.load(model)
        }
        .onAppear { workspace.show(threadID) }
        .onDisappear { workspace.hide(threadID) }
    }
}

/// What the transcript shows, in order.
enum TranscriptItem: Identifiable, Equatable {
    case loadOlder
    /// What follows a message that was jumped to and isn't here yet.
    case gap
    case day(String)
    case message(ChatMessage)
    /// A turn's work: live steps, or a settled turn's fold holding its interim messages.
    case work(runID: String, interim: [ChatMessage], answerAt: String?)
    case liveReply(runID: String)
    case runProblem(runID: String)
    /// A turn that only compacted the agent's context, shown as one divider.
    case compaction(runID: String)

    var id: String {
        switch self {
        case .loadOlder: "older"
        case .gap: "gap"
        case .day(let key): "d-\(key)"
        case .message(let m): "m-\(m.id)"
        case .work(let id, _, _): "w-\(id)"
        case .liveReply(let id): "r-\(id)"
        case .runProblem(let id): "p-\(id)"
        case .compaction(let id): "c-\(id)"
        }
    }

    /// "/compact" and its alias ask the agent to summarise its own history.
    static func isCompaction(_ message: ChatMessage) -> Bool {
        guard message.role == .user else { return false }
        let text = message.content.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return ["/compact", "/context-compact"].contains { text == $0 || text.hasPrefix($0 + " ") || text.hasPrefix($0 + "\n") }
    }

    /// `streaming` is the runs with a reply in flight; their text is read by the
    /// reply's own view, so a streamed character never rebuilds this list.
    ///
    /// A settled turn reads prompt, fold, answer: the agent's earlier messages
    /// fold with its steps, and only its answer stays open.
    static func build(messages: [ChatMessage], runs: [String: Run], streaming: Set<String>, hasOlder: Bool, gap: String? = nil) -> [TranscriptItem] {
        var items: [TranscriptItem] = hasOlder ? [.loadOlder] : []
        var answers: [String: ChatMessage] = [:]
        var interim: [String: [ChatMessage]] = [:]
        var compactions = Set<String>()
        for message in messages {
            guard let runID = message.runId, runs[runID] != nil else { continue }
            if isCompaction(message) { compactions.insert(runID) }
            if message.role == .assistant { answers[runID] = message }
        }
        for message in messages where message.role == .assistant {
            guard let runID = message.runId, let run = runs[runID], !run.status.isLive, answers[runID]?.id != message.id else { continue }
            interim[runID, default: []].append(message)
        }
        // A long answer that only a line such as "Done." follows is still the answer, so it stays in view.
        for (runID, earlier) in interim where answers[runID].map({ $0.content.count < 200 }) == true {
            if let answered = earlier.last(where: { $0.content.count > 600 }) { interim[runID]?.removeAll { $0.id == answered.id } }
        }
        let folded = Set(interim.values.flatMap { $0.map(\.id) })

        var placed = Set<String>()
        var lastDay: String?
        func dayBreak(_ message: ChatMessage) {
            // A separator where the day changes, so "yesterday's" reply isn't mistaken for today's.
            if let day = message.createdAt.dayKey, day != lastDay {
                let today = DateKey.date(day).map { Calendar.current.isDateInToday($0) } == true
                if lastDay != nil || (messages.count > 1 && !today) { items.append(.day(day)) }
                lastDay = day
            }
        }
        func placeWork(_ runID: String) {
            guard placed.insert(runID).inserted, let run = runs[runID] else { return }
            items.append(.work(runID: runID, interim: interim[runID] ?? [], answerAt: answers[runID]?.createdAt))
            if !streaming.contains(runID), TurnEnding.of(run, answered: answers[runID] != nil) != nil { items.append(.runProblem(runID: runID)) }
        }
        for message in messages {
            defer { if message.id == gap { items.append(.gap) } }
            let runID = message.runId.flatMap { runs[$0] != nil ? $0 : nil }
            if let runID, compactions.contains(runID) {
                if placed.insert(runID).inserted { dayBreak(message); items.append(.compaction(runID: runID)) }
                continue
            }
            if folded.contains(message.id) {
                // Its prompt is on an earlier page: the fold still goes before the answer.
                if let runID { placeWork(runID) }
                continue
            }
            dayBreak(message)
            if message.role != .user, let runID { placeWork(runID) }
            items.append(.message(message))
            if message.role == .user, let runID { placeWork(runID) }
        }
        // A live turn's reply is shown once the user message is there to anchor it.
        // Parts already saved are above it as messages; this is the part still being written.
        for runID in streaming.sorted() where placed.contains(runID) && runs[runID]?.status.isLive == true {
            items.append(.liveReply(runID: runID))
        }
        // What the agent is doing now is told where the reader is: after everything it has said so far.
        if let index = items.lastIndex(where: { if case .work(let id, _, _) = $0 { runs[id]?.status.isLive == true } else { false } }), index < items.count - 1 {
            items.append(items.remove(at: index))
        }
        return items
    }

    /// The settled turn whose fold holds this message, if any.
    static func fold(holding messageID: String, in items: [TranscriptItem]) -> String? {
        for case .work(let runID, let interim, _) in items where interim.contains(where: { $0.id == messageID }) { return runID }
        return nil
    }
}

struct TranscriptView: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dismiss) private var dismiss
    @Environment(\.horizontalSizeClass) private var horizontalSize
    @Environment(\.sidebarRoom) private var sidebarRoom
    @Environment(Workspace.self) private var workspace
    @Bindable var model: ThreadModel
    let threadID: String
    @State private var visibleDecisions: Set<String> = []
    @State private var position = ScrollPosition(edge: .bottom)
    @State private var nearBottom = true
    @State private var settled = false
    @State private var missingResult = false
    @State private var highlight: String?
    @State private var diffRun: DiffRequest?
    @State private var showProject = false
    /// A file a reply named, opened from its code span.
    @State private var openedFile: OpenedFile?
    @State private var outsideFile: String?
    @State private var updating = false
    @State private var jumping: Task<Void, Never>?
    /// A finger is on the transcript: new text must not pull it away.
    @State private var dragging = false
    @State private var renaming = false
    @State private var renameText = ""
    @State private var pickingSnooze = false

    /// The first row on screen, and this view, which a rotation replaces.
    @State private var reading: String?
    @State private var viewID = UUID()
    private struct OpenPlace: Equatable { let changes: String?, project: Bool, reading: String? }

    /// Rotating a phone or folding one gives the conversation a new view. It carries on where the old one was.
    private func takeOver() {
        guard model.place.take(for: viewID, isWide: horizontalSize == .regular) else { return }
        let place = model.place
        if let changes = place.changes { diffRun = DiffRequest(runID: changes) }
        showProject = place.showsProject
        guard let row = place.reading else { return }
        settled = true
        nearBottom = false
        Task {
            // Once now, and once the rows have measured their text at the new width.
            for wait in [0, 150] {
                try? await Task.sleep(for: .milliseconds(wait))
                guard !dragging, workspace.pendingJump == nil else { return }
                position.scrollTo(id: row, anchor: .top)
            }
        }
    }

    private var inspectorShown: Binding<Bool> {
        Binding(get: { diffRun != nil || showProject }, set: { if !$0 { closeInspector() } })
    }

    @ViewBuilder private var panel: some View {
        if let request = diffRun {
            DiffView(runID: request.runID, turns: reviewableRuns, threadID: threadID, close: closeInspector).id(request.runID)
        } else if showProject, let thread {
            ProjectInspector(projectID: thread.projectId,
                             projectName: workspace.project(thread.projectId)?.name ?? String(localized: "Project"),
                             threadID: thread.id, close: closeInspector)
        }
    }

    private func closeInspector() {
        diffRun = nil
        showProject = false
    }

    private var thread: ChatThread? { workspace.thread(threadID) }

    private func transcript(approvals: [Approval]) -> some View {
        let items = TranscriptItem.build(messages: model.messages, runs: model.runs, streaming: Set(model.replies.keys), hasOlder: model.hasOlder, gap: model.gap)
        return ScrollView {
            // Not lazy: exact heights are what let the transcript open at, and
            // stay pinned to, the newest message. Pages come 60 messages at a
            // time, and settled turns fold, which keeps the row count down.
            VStack(alignment: .leading, spacing: 10) {
                ForEach(items) { item in
                    row(item, highlight: highlight)
                        .background(highlight == item.id ? Color.attention.opacity(0.12) : .clear,
                                    in: .rect(cornerRadius: 12))
                }
                ForEach(approvals) { approval in
                    let runIsLive = model.runs[approval.runId]?.status.isLive ?? true
                    Group {
                        if approval.isQuestion {
                            QuestionCard(approval: approval, runIsLive: runIsLive, model: model)
                        } else {
                            ApprovalCard(approval: approval, runIsLive: runIsLive)
                        }
                    }
                    .onScrollVisibilityChange(threshold: 0.01) { visible in
                        if visible { visibleDecisions.insert(approval.id) }
                        else { visibleDecisions.remove(approval.id) }
                    }
                    .onDisappear { visibleDecisions.remove(approval.id) }
                }
                if model.loadError != nil, !model.messages.isEmpty, !model.isLoading, workspace.isConnected {
                    Button { Task { await workspace.load(model) } } label: {
                        Label("Couldn't update this conversation · Try again", systemImage: "arrow.clockwise")
                            .font(.subheadline).foregroundStyle(Color.textMuted).frame(maxWidth: .infinity, minHeight: 44).contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                }
                if model.messages.isEmpty && approvals.isEmpty {
                    if workspace.isMissing(threadID) {
                        ContentUnavailableView("Conversation not found", systemImage: "text.bubble",
                                               description: Text("It may have been deleted on your computer."))
                            .padding(.top, 60)
                    } else if model.isLoading {
                        ProgressView("Loading conversation…")
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 60)
                    } else if let error = model.loadError, workspace.isConnected {
                        ContentUnavailableView {
                            Label("Couldn’t load conversation", systemImage: "text.bubble")
                        } description: {
                            Text(Notice.firstLine(error) ?? String(localized: "Try loading this conversation again."))
                        } actions: {
                            Button("Retry") { Task { await workspace.load(model) } }
                        }
                    } else {
                        emptyThread
                    }
                }
            }
            .scrollTargetLayout()
            .padding(.horizontal, WorkspaceLayout.gutter)
            .padding(.vertical, 20)
            .frame(maxWidth: 760)
            .frame(maxWidth: .infinity)
        }
        .scrollPosition($position)
        .onScrollTargetVisibilityChange(idType: String.self, threshold: 0.01) { visible in
            let shown = Set(visible)
            reading = items.first { shown.contains($0.id) }?.id ?? reading
        }
        .onAppear { takeOver() }
        .onDisappear { model.place.leave(viewID) }
        .onChange(of: OpenPlace(changes: diffRun?.runID, project: showProject, reading: nearBottom ? nil : reading)) { _, open in
            (model.place.changes, model.place.showsProject, model.place.reading) = (open.changes, open.project, open.reading)
        }
        // Also for a hit in the thread already open, which loads nothing.
        .onChange(of: JumpRequest(loading: model.isLoading, messageID: workspace.pendingJump?.messageID), initial: true) { _, _ in
            // Opened from a search result: page back to the message and show it.
            guard !model.isLoading, let jump = workspace.pendingJump, jump.threadID == threadID else { return }
            workspace.pendingJump = nil
            jumping?.cancel()
            highlight = nil
            jumping = Task {
            let found = await workspace.reveal(jump.messageID, in: model)
            guard !Task.isCancelled else { return }
            guard found else { missingResult = true; return }
            settled = true
            nearBottom = false
            // A progress note the agent wrote mid-turn lives in that turn's fold: open it and go there.
            let target: String
            let current = TranscriptItem.build(messages: model.messages, runs: model.runs, streaming: [], hasOlder: model.hasOlder)
            if let runID = TranscriptItem.fold(holding: jump.messageID, in: current) {
                model.openFolds.insert(runID)
                target = "w-\(runID)"
            } else {
                target = "m-\(jump.messageID)"
            }
            withAnimation(reduceMotion ? nil : .snappy) { position.scrollTo(id: target, anchor: target.hasPrefix("w-") ? .top : .center) }
            highlight = "m-\(jump.messageID)"
            try? await Task.sleep(for: .seconds(2))
            // Cancelled: the highlight belongs to the next jump now.
            guard !Task.isCancelled else { return }
            withAnimation(reduceMotion ? nil : .easeOut(duration: 0.25)) { highlight = nil }
            }
        }
        .onDisappear {
            jumping?.cancel()
            highlight = nil
            // Another thread takes this one's place: the inspector goes, so its room does too.
            if horizontalSize == .regular, diffRun != nil || showProject { sidebarRoom?(false) }
        }
        .alert("Couldn’t locate that message", isPresented: $missingResult) {
            Button("OK", role: .cancel) {}
        } message: {
            Text("The message may have been removed or be outside the loaded history. You can still read this conversation.")
        }
        .defaultScrollAnchor(.bottom, for: .initialOffset)
        .defaultScrollAnchor(nearBottom && !dragging ? .bottom : nil, for: .sizeChanges)
        .onScrollPhaseChange { _, phase in dragging = phase == .tracking || phase == .interacting }
        .scrollDismissesKeyboard(.interactively)
        // Over the plain screen colour there is no edge: the cover under the bar hides what
        // scrolls up, so the title never sits on a line of text.
        .scrollEdgeEffectHidden(true, for: .top)
        .onScrollGeometryChange(for: Bool.self) { geometry in
            // Compare the viewport and content in the same coordinates, including the composer exactly once.
            geometry.visibleRect.maxY >= geometry.contentSize.height - 60
        } action: { _, isNear in
            nearBottom = isNear
        }
        .onChange(of: items.last?.id) { _, _ in follow() }
        // The first full load lands at the newest message, not wherever a cached page left off.
        .onChange(of: model.isLoading) { wasLoading, loading in
            guard wasLoading, !loading, !settled, workspace.pendingJump?.threadID != threadID else { return }
            settled = true
            // Twice: once now, once after the rows have measured their text.
            position.scrollTo(edge: .bottom)
            Task {
                try? await Task.sleep(for: .milliseconds(150))
                guard nearBottom, highlight == nil, !Task.isCancelled else { return }
                position.scrollTo(edge: .bottom)
            }
        }
        .onChange(of: approvals.count) { _, _ in follow() }
        .overlay(alignment: .bottom) {
            JumpToEnd(shown: !nearBottom && visibleDecisions.isEmpty, waiting: approvals.first { model.runs[$0.runId]?.status.isLive ?? true }, action: jumpToEnd)
        }
        .background { Color.screen.ignoresSafeArea() }
    }

    var body: some View {
        let approvals = workspace.approvals(for: model)
        transcript(approvals: approvals)
        .modifier(TextLinks(openFile: openFileLink))
        .alert("Outside this project", isPresented: Binding(get: { outsideFile != nil }, set: { if !$0 { outsideFile = nil } })) {
            Button("OK", role: .cancel) { outsideFile = nil }
        } message: {
            Text("\(outsideFile ?? "") is outside this conversation's project, so it can't be opened from your phone.")
        }
        .sheet(item: $openedFile) { file in
            NavigationStack {
                FilePreviewView(projectID: file.projectID, path: file.ref.path, threadID: threadID, root: file.root, line: file.ref.line)
                    .toolbar { ToolbarItem(placement: .cancellationAction) { Button(role: .close) { openedFile = nil } } }
            }
            .environment(\.fileAsked, FileAsked { openedFile = nil })
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            CoveredBanner()
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            // Nothing can be sent to a conversation that's gone.
            Group {
                if !workspace.isMissing(threadID) { ComposerView(model: model, onSent: jumpToEnd) }
                else if !model.messages.isEmpty { MissingNote() }
            }
                .background {
                    LinearGradient(colors: [.clear, Color.screen.opacity(0.94), Color.screen],
                                   startPoint: .top, endPoint: .bottom)
                        .padding(.top, -20)
                        .ignoresSafeArea(edges: .bottom)
                        .allowsHitTesting(false)
                }
        }
        .navigationTitle(thread.map { $0.title.isEmpty ? String(localized: "Untitled conversation") : $0.title } ?? "")
        .task(id: model.isLoading) {
            // Only once it takes long enough that the saved copy could be mistaken for the latest.
            guard model.isLoading, !model.messages.isEmpty else { updating = false; return }
            try? await Task.sleep(for: .milliseconds(700))
            if !Task.isCancelled { updating = true }
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbarTitleMenu { titleMenu }
        .sheet(isPresented: $pickingSnooze) {
            if let thread { SnoozeSheet(title: thread.title) { snooze(thread, until: $0) } }
        }
        .alert("Rename conversation", isPresented: $renaming) {
            TextField("Title", text: $renameText)
            Button("Cancel", role: .cancel) {}
            Button("Rename") {
                let new = renameText.trimmingCharacters(in: .whitespacesAndNewlines)
                guard let thread, !new.isEmpty, new != thread.title else { return }
                act { try await workspace.rename(thread, to: new) }
            }
        }
        .toolbar {
            // Drawn here, not by `navigationSubtitle`, which drops the text's colour.
            ToolbarItem(placement: .subtitle) {
                // The system's title menu leaves out what is under the title.
                Menu { titleMenu } label: {
                    subtitle(needsYou: !approvals.isEmpty).font(.caption).foregroundStyle(Color.textMuted).lineLimit(1)
                }
                .buttonStyle(.plain)
            }
            // Everything in it is about a conversation that's still there.
            if !workspace.isMissing(threadID) {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        if let thread {
                            Section {
                                if let name = AgentName.display(thread.harnessId ?? thread.agentId) {
                                    Label {
                                        Text(name)
                                        if let model = workspace.modelName(of: thread) { Text(verbatim: model) }
                                    } icon: { Image(systemName: "terminal") }
                                }
                                Button("Copy conversation title", systemImage: "doc.on.doc") { UIPasteboard.general.string = thread.title }
                                Button("Copy link", systemImage: "link") {
                                    UIPasteboard.general.url = workspace.threadLink(threadID)
                                    Haptics.tap()
                                }
                            }
                        }
                        if let reviewable = latestReviewableRun {
                            Button("Latest turn's changes", systemImage: "plusminus") { showProject = false; diffRun = DiffRequest(runID: reviewable.id) }
                                .keyboardShortcut("d", modifiers: [.command, .shift])
                        }
                        Button("Project", systemImage: "folder") { diffRun = nil; showProject = true }
                            .keyboardShortcut("p", modifiers: [.command, .shift])
                        if workspace.isSample {
                            Button("Exit sample workspace", systemImage: "rectangle.portrait.and.arrow.right") { workspace.endSample() }
                        }
                    } label: {
                        Label("Conversation", systemImage: "ellipsis")
                    }
                }
            }
        }
        // A column beside the transcript on a wide iPad, a sheet on iPhone. The
        // inspector isn't attached at all on compact width: even hidden, it
        // takes over the app's navigation stack there.
        .modifier(SidePanel(regular: horizontalSize == .regular, isPresented: inspectorShown) { panel })
        .onChange(of: diffRun != nil || showProject) { _, open in
            if horizontalSize == .regular { sidebarRoom?(open) }
        }
        #if DEBUG
        // `-CapsuleSheet changes|project` opens that sheet once the thread loads.
        .task(id: model.isLoading) {
            // Launch arguments can't be removed from defaults, so remember it fired.
            guard !model.isLoading, !DebugLaunch.sheetShown, let sheet = UserDefaults.standard.string(forKey: "CapsuleSheet") else { return }
            DebugLaunch.sheetShown = true
            if sheet == "changes", let run = latestReviewableRun { diffRun = DiffRequest(runID: run.id) }
            if sheet == "project" || sheet == "pulls" || sheet == "files" { showProject = true }
        }
        #endif
        .modifier(ArrivalHaptics(approvals: approvals.count, liveRunID: model.liveRun?.id))
        .refreshable { await workspace.load(model) }
    }

    /// What's happening, then where: "Needs you · weather-app".
    private func subtitle(needsYou: Bool) -> Text {
        let project = thread.flatMap { workspace.project($0.projectId)?.name } ?? ""
        if updating { return Text("Updating…") }
        guard let run = model.liveRun else { return Text(verbatim: project) }
        let state = workspace.isOutOfTouch ? Text("Was working")
            : needsYou || run.status == .approvalRequired ? Text("Needs you").fontWeight(.semibold).foregroundStyle(Color.attention)
            : run.status == .queued ? Text("Queued") : Text("Working")
        return project.isEmpty ? state : Text("\(state) · \(project)")
    }

    /// What you can do to the thread itself, under its title.
    @ViewBuilder private var titleMenu: some View {
        if let thread {
            if workspace.canControl {
                Button("Rename", systemImage: "pencil") { renameText = thread.title; renaming = true }
                Button(thread.pinned == true ? "Unpin" : "Pin", systemImage: thread.pinned == true ? "pin.slash" : "pin") {
                    act { try await workspace.setPinned(thread, thread.pinned != true) }
                }
            }
            Button("Mark as unread", systemImage: "envelope.badge") {
                workspace.markUnread(thread.id)
                leave()
            }
            TriageMenu(thread: thread) {
                let shelf = workspace.shelf(of: thread)
                if shelf == .active { settle(thread) } else { act { try await workspace.triage(thread, shelf == .snoozed ? .wake : .unsettle) } }
            } snooze: { snooze(thread, until: $0) } pickTime: { pickingSnooze = true }
            if workspace.canControl, workspace.mayArchive(thread) {
                Button(thread.isArchived ? "Restore" : "Archive", systemImage: thread.isArchived ? "tray.and.arrow.up" : "archivebox") {
                    let archiving = !thread.isArchived
                    act {
                        try await workspace.setArchived(thread, archiving)
                        // The list shows it, and that's where archiving goes.
                        workspace.undo = UndoToast.Action(label: archiving ? "Archived" : "Restored") { try await workspace.setArchived(thread, !archiving) }
                        if archiving { leave() }
                    }
                }
            }
        }
    }

    private func settle(_ thread: ChatThread) {
        act {
            try await workspace.triage(thread, .settle)
            workspace.undo = UndoToast.Action(label: "Settled") { try await workspace.triage(thread, .unsettle) }
            leave()
        }
    }

    private func snooze(_ thread: ChatThread, until date: Date) {
        act {
            try await workspace.triage(thread, .snooze(until: date))
            workspace.undo = UndoToast.Action(label: "Snoozed until \(SnoozePreset.when(date))") { try await workspace.triage(thread, .wake) }
            leave()
        }
    }

    /// Back to the list, where there is one to go back to.
    private func leave() { if horizontalSize == .compact { dismiss() } }

    private func act(_ action: @escaping () async throws -> Void) {
        Task {
            do {
                try await action()
                Haptics.success()
            } catch {
                model.sendError = error.localizedDescription
                Haptics.warning()
            }
        }
    }

    /// A tapped file name. An absolute path opens only inside the project's folder; the computer serves nothing else.
    private func openFileLink(_ ref: FileRef) {
        guard let projectID = thread?.projectId else { return }
        if let found = FileRef.locate(ref.path, ownFolder: workspace.ownFolder(threadID: threadID), project: workspace.project(projectID)?.workingDirectory) {
            openedFile = OpenedFile(projectID: projectID, ref: FileRef(path: found.path, line: ref.line, name: ref.name), root: found.root)
        } else {
            outsideFile = ref.path
        }
    }

    @ViewBuilder private func row(_ item: TranscriptItem, highlight: String?) -> some View {
        switch item {
        case .loadOlder:
            Button {
                let reading = model.messages.first?.id
                Task {
                    await workspace.loadOlder(model)
                    // Stay on the message that was at the top; the older ones are above it.
                    if let reading, reading != model.messages.first?.id { position.scrollTo(id: "m-\(reading)", anchor: .top) }
                }
            } label: {
                if model.isLoadingOlder { ProgressView().frame(maxWidth: .infinity) }
                else if model.olderError != nil { Label("Couldn't load earlier messages · Try again", systemImage: "arrow.clockwise").frame(maxWidth: .infinity) }
                else { Text("Show earlier messages").frame(maxWidth: .infinity) }
            }
            .buttonStyle(.borderless)
            .font(.subheadline)
            .foregroundStyle(Color.textMuted)
            .disabled(!workspace.isConnected)
        case .gap:
            Button { Task { await workspace.loadBetween(model) } } label: {
                Group {
                    if model.isLoadingGap { ProgressView() }
                    else if model.gapFailed { Label("Couldn't load what comes next · Try again", systemImage: "arrow.clockwise") }
                    else { Label("Show what comes next", systemImage: "ellipsis") }
                }
                .frame(maxWidth: .infinity, minHeight: 44)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .font(.subheadline)
            .foregroundStyle(Color.textMuted)
            .disabled(!workspace.isConnected || model.isLoadingGap)
        case .day(let key):
            DaySeparator(key: key)
        case .message(let message):
            MessageView(message: message, model: model, actions: message.role == .assistant)
        case .work(let runID, let interim, let answerAt):
            if let run = model.runs[runID], let log = model.logs[runID] {
                VStack(alignment: .leading, spacing: 8) {
                    // In the order it happened: before the step now running, after a finished turn's fold.
                    if run.status.isLive, let answered = model.answered[runID] { AnsweredRow(answered: answered) }
                    WorkLogView(run: run, log: log, model: model, interim: interim, answerAt: answerAt, highlight: highlight) {
                        showProject = false; diffRun = DiffRequest(runID: runID)
                    }
                    if !run.status.isLive, let answered = model.answered[runID] { AnsweredRow(answered: answered) }
                }
            }
        case .compaction(let runID):
            CompactionDivider(run: model.runs[runID])
        case .liveReply(let runID):
            if let reply = model.replies[runID] {
                LiveReplyView(reply: reply, follow: follow)
            }
        case .runProblem(let runID):
            if let run = model.runs[runID],
               let ending = TurnEnding.of(run, answered: model.messages.contains { $0.runId == runID && $0.role == .assistant }) {
                RunProblem(run: run, ending: ending, model: model)
            }
        }
    }

    @ViewBuilder private var emptyThread: some View {
        // Nothing saved and no connection says nothing about the thread; don't call it empty.
        if workspace.isConnected {
            ContentUnavailableView("No messages yet", systemImage: "text.bubble",
                                   description: Text(workspace.canControl ? "Send the first message below." : "Messages sent from your computer appear here."))
                .padding(.top, 60)
        } else {
            ContentUnavailableView("Not loaded yet", systemImage: "arrow.trianglehead.2.clockwise",
                                   description: Text("This conversation loads when your computer is connected."))
                .padding(.top, 60)
        }
    }

    /// Finished turns with a saved checkpoint, newest first: the ones whose changes can be shown.
    private var reviewableRuns: [Run] {
        model.runs.values
            .filter { !$0.status.isLive && $0.checkpointRef != nil }
            .sorted { $0.createdAt > $1.createdAt }
    }

    private var latestReviewableRun: Run? { reviewableRuns.first }

    private func jumpToEnd() {
        nearBottom = true
        follow()
    }

    private func follow() {
        guard nearBottom, !dragging else { return }
        withAnimation(reduceMotion ? nil : .snappy) { position.scrollTo(edge: .bottom) }
    }
}

private struct JumpRequest: Equatable { let loading: Bool; let messageID: String? }

/// Goes to the newest message, and says what is down there: a decision waiting outranks new text.
struct JumpToEnd: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let shown: Bool
    let waiting: Approval?
    let action: () -> Void

    var body: some View {
        // The container animates, so the button comes and goes without the transcript moving with it.
        ZStack {
            if shown {
                Button(action: action) {
                    HStack(spacing: 6) {
                        if let waiting {
                            Image(systemName: waiting.isQuestion ? "questionmark.bubble.fill" : "hand.raised.fill")
                                .foregroundStyle(Color.attention)
                            Text(waiting.isQuestion ? "Question waiting" : "Approval waiting")
                                .padding(.trailing, 14)
                        } else {
                            Image(systemName: "arrow.down")
                                .font(.body.weight(.medium))
                                .dynamicTypeSize(...DynamicTypeSize.xxLarge)
                                .accessibilityLabel(Text("Scroll to end"))
                        }
                    }
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Color.textPrimary)
                    .dynamicTypeSize(...DynamicTypeSize.accessibility1)
                    .padding(.leading, waiting == nil ? 0 : 14)
                    .frame(minWidth: 44, minHeight: 44)
                    .glassSurface(cornerRadius: 22)
                }
                .buttonStyle(.plain)
                .padding(16)
                .transition(.scale(scale: 0.85).combined(with: .opacity))
            }
        }
        .animation(reduceMotion ? nil : .snappy(duration: 0.25), value: shown)
    }
}

struct OpenedFile: Identifiable, Hashable {
    let projectID: String
    let ref: FileRef
    /// The thread's own folder, when the file is in it.
    let root: String?
    /// The conversation that names it, when that isn't the one on screen.
    var threadID: String?
    var id: String { "\(ref.path):\(ref.line ?? 0)" }
}

struct DiffRequest: Identifiable {
    let runID: String
    var id: String { runID }
}

struct TypingIndicator: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var phase = false

    var body: some View {
        HStack(spacing: 4) {
            ForEach(0..<3, id: \.self) { index in
                Circle()
                    .frame(width: 5, height: 5)
                    .opacity(reduceMotion ? 0.5 : (phase ? 1 : 0.25))
                    .animation(reduceMotion ? nil : .easeInOut(duration: 0.6).repeatForever().delay(Double(index) * 0.2), value: phase)
            }
        }
        .foregroundStyle(Color.textTertiary)
        .onAppear { phase = true }
        .accessibilityHidden(true)
    }
}

/// A reply as it streams. It alone observes the text, so each new chunk
/// re-renders this view and keeps the transcript following — nothing else.
private struct LiveReplyView: View {
    let reply: LiveReply
    let follow: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            // The words arriving are the sign of life; the dots only stand in until there are some.
            if reply.shown.isEmpty { TypingIndicator() } else { MarkdownView(streaming: reply.blocks) }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel(Text("Agent is replying: \(reply.shown)"))
        .onChange(of: reply.shown) { follow() }
    }
}

/// Where the message box was, once the conversation is deleted on the computer.
private struct MissingNote: View {
    var body: some View {
        Text("This conversation is no longer on your computer.")
            .font(.footnote)
            .foregroundStyle(Color.textMuted)
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .glassSurface(cornerRadius: 20, interactive: false)
            .padding(.horizontal, WorkspaceLayout.gutter)
            .padding(.bottom, 8)
            .frame(maxWidth: .infinity)
    }
}

/// Felt as well as seen: an approval arriving, a turn finishing.
private struct ArrivalHaptics: ViewModifier {
    let approvals: Int
    let liveRunID: String?

    func body(content: Content) -> some View {
        content
            .sensoryFeedback(.warning, trigger: approvals) { old, new in new > old }
            .sensoryFeedback(.success, trigger: liveRunID) { old, new in old != nil && new == nil }
    }
}

/// "Today", "Yesterday", or the date, centred between messages.
private struct DaySeparator: View {
    let key: String

    var body: some View {
        Text(label)
            .font(.caption.weight(.medium))
            .foregroundStyle(Color.textTertiary)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 2)
            .accessibilityAddTraits(.isHeader)
    }

    private var label: String {
        guard let date = DateKey.date(key) else { return key }
        let calendar = Calendar.current
        if calendar.isDateInToday(date) { return String(localized: "Today") }
        if calendar.isDateInYesterday(date) { return String(localized: "Yesterday") }
        let sameYear = calendar.component(.year, from: date) == calendar.component(.year, from: .now)
        return sameYear ? date.formatted(.dateTime.weekday(.wide).day().month(.wide))
                        : date.formatted(.dateTime.day().month(.wide).year())
    }
}

#if DEBUG
enum DebugLaunch {
    static var sheetShown = false
    static var diffFileShown = false
}
#endif

/// An inspector column at regular width, a sheet otherwise.
private struct SidePanel<Panel: View>: ViewModifier {
    let regular: Bool
    @Binding var isPresented: Bool
    @ViewBuilder let panel: () -> Panel

    func body(content: Content) -> some View {
        if regular {
            content.inspector(isPresented: $isPresented) {
                panel().inspectorColumnWidth(min: 340, ideal: 420, max: 560)
            }
        } else {
            content.sheet(isPresented: $isPresented, content: panel)
        }
    }
}

/// How a turn ended, when that needs saying: "Worked for 12s" alone looks like an answer that never came.
nonisolated enum TurnEnding: Equatable {
    /// In the agent's or the computer's words.
    case failed(String)
    case stoppedEarly, noReply, interrupted

    static func of(_ run: Run, answered: Bool) -> TurnEnding? {
        switch run.status {
        case .failed, .blocked:
            if let error = run.error, !error.isEmpty { return .failed(error) }
            return .stoppedEarly
        case .cancelled:
            // Stopping it yourself needs no explaining; Capsule quitting under it does.
            return run.error?.hasPrefix("Interrupted") == true ? .interrupted : nil
        case .completed:
            let replied = answered || run.hasResult == true || run.result?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false
            return replied ? nil : .noReply
        default:
            return nil
        }
    }

    var text: String {
        switch self {
        case .failed(let error): error
        case .stoppedEarly: String(localized: "The agent stopped before finishing.")
        case .noReply: String(localized: "The agent finished without replying.")
        case .interrupted: String(localized: "Interrupted when Capsule quit on your computer.")
        }
    }

    /// Something went wrong, rather than just not answering.
    var isFailure: Bool { switch self { case .failed, .stoppedEarly: true; case .noReply, .interrupted: false } }
}

/// Why a turn failed or has no answer, with a way to send its message again on the thread's latest turn.
struct RunProblem: View {
    @Environment(Workspace.self) private var workspace
    let run: Run
    let ending: TurnEnding
    let model: ThreadModel
    @State private var retrying = false
    @State private var retryError: String?
    /// Set when the limit lifts while this is on screen.
    @State private var now = Date.now

    /// A time in the agent's words counts from when it said them.
    private var limit: UsageLimit.Result { UsageLimit.detect(ending.text, now: Timestamp.date(run.completedAt ?? run.updatedAt) ?? .now) }

    /// Only the newest turn: retrying an old failure would answer a conversation that moved on.
    private var canRetry: Bool {
        workspace.mayControl && run.prompt?.isEmpty == false
            && model.runs.values.allSatisfy { $0.id == run.id || $0.createdAt <= run.createdAt }
    }

    /// "Usage limit reached. Resets at 4:00 PM."
    static func limitTitle(_ limit: UsageLimit.Result, now: Date) -> String? {
        guard limit.limited else { return nil }
        guard let resets = limit.resetsAt, resets > now else { return String(localized: "Usage limit reached.") }
        return String(localized: "Usage limit reached. Resets at \(UsageLimit.formatReset(resets, now: now)).")
    }

    var body: some View {
        let limit = limit, title = Self.limitTitle(limit, now: now)
        // Trying before the limit lifts only fails again, so it's there but not urged.
        let waiting = limit.resetsAt.map { $0 > now } ?? false
        let failed = ending.isFailure
        HStack(alignment: .top, spacing: 10) {
            IconTile(symbol: title != nil ? "hourglass" : failed ? "exclamationmark.triangle.fill" : "text.bubble",
                     tint: title != nil ? .attention : failed ? .failure : .textMuted, background: .clear)
            VStack(alignment: .leading, spacing: 8) {
                if let title { Text(title).font(.footnote.weight(.semibold)).foregroundStyle(Color.textPrimary) }
                Text(ending.text)
                    .font(.footnote)
                    .foregroundStyle(title == nil ? Color.textPrimary : Color.textMuted)
                    .textSelection(.enabled)
                if let retryError {
                    Text(retryError).font(.footnote).foregroundStyle(Color.failure)
                }
                if canRetry {
                    Button {
                        Task { await retry() }
                    } label: {
                        HStack(spacing: 6) {
                            if retrying { ProgressView().controlSize(.mini) } else { Image(systemName: "arrow.clockwise") }
                            Text(failed ? "Retry" : "Send again")
                        }
                        .font(.footnote.weight(.semibold))
                        .padding(.horizontal, waiting ? 0 : 12)
                        .padding(.vertical, 6)
                        .background(waiting ? Color.clear : Color.subtleStrong, in: .capsule)
                        .frame(minWidth: 44, minHeight: 44, alignment: .leading)
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .padding(.vertical, -8)
                    .foregroundStyle(waiting ? Color.textSecondary : Color.textPrimary)
                    .disabled(retrying || !workspace.canControl)
                    .accessibilityHint(Text("Sends the same message again."))
                }
            }
            .padding(.top, 3)
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(title == nil && failed ? Color.failureBackground : Color.subtle, in: .rect(cornerRadius: 14, style: .continuous))
        .task(id: limit.resetsAt) {
            guard let resets = limit.resetsAt, resets > .now else { return }
            try? await Task.sleep(for: .seconds(resets.timeIntervalSinceNow))
            if !Task.isCancelled { now = .now }
        }
    }

    private func retry() async {
        retrying = true
        defer { retrying = false }
        do {
            try await workspace.retry(run, in: model)
            retryError = nil
            Haptics.success()
        } catch {
            retryError = error.localizedDescription
            Haptics.warning()
        }
    }
}

/// Compacting is bookkeeping, not conversation: one line instead of a "/compact" bubble and its summary.
struct CompactionDivider: View {
    let run: Run?

    static func label(_ run: Run?) -> String {
        switch run?.status {
        case nil, .queued?, .running?, .waiting?, .approvalRequired?: String(localized: "Compacting context")
        case .failed?, .blocked?: String(localized: "Context compaction failed")
        case .cancelled?: String(localized: "Context compaction stopped")
        case .completed?, .unknown?: String(localized: "Context compacted")
        }
    }

    var body: some View {
        let failed = run?.status == .failed || run?.status == .blocked
        let reason = failed ? Notice.firstLine(run?.error) : nil
        HStack(spacing: 10) {
            Rectangle().fill(Color.hairline).frame(height: 1)
            Text(reason.map { "\(Self.label(run)): \($0)" } ?? Self.label(run))
                .font(.caption.weight(.medium))
                .foregroundStyle(failed ? Color.failure : Color.textTertiary)
                .lineLimit(2)
                .multilineTextAlignment(.center)
                .shimmering(run?.status.isLive ?? true)
                .layoutPriority(1)
            Rectangle().fill(Color.hairline).frame(height: 1)
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }
}
