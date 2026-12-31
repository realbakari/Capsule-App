import SwiftUI

/*
 * What needs you, then what happened while you were away, then the rest. A
 * conversation is in one place only. The project rides on each row, and a row
 * that wants you says what for, so nothing has to be opened to find out.
 */
struct ThreadListView: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(Workspace.self) private var workspace
    @Binding var selection: String?
    @Binding var channel: String?
    @State private var allChannels = false
    @State private var query = ""
    @State private var showArchived = false
    @AppStorage("threads.groupByProject") private var groupByProject = false
    @State private var showSettings = false
    @State private var newThreadProject: Project?
    @State private var projectFilter: String?
    @State private var inspectProject: ChatThread?
    @State private var renaming: ChatThread?
    @State private var renameText = ""
    @State private var snoozing: ChatThread?
    /// Conversations put away stay folded until asked for.
    @State private var showSnoozed = false
    @State private var showSettled = false
    /// Moves on when a snoozed conversation's time comes.
    @State private var now = Date.now
    @State private var searchResponse: (request: MessageQuery, hits: [SearchResults.MessageHit], failed: Bool)?
    @State private var retry = 0
    /// All of "While you were away", not only its first rows.
    @State private var wholeBrief = false
    /// The list is moving because a finger moved it, not because its rows changed.
    @State private var scrolling = false

    private struct MessageQuery: Equatable {
        let host: UUID?
        let sample: Bool
        let online: Bool
        let text: String
        let retry: Int
        var canSearch: Bool { (sample || online) && text.count >= 2 }
    }

    private var request: MessageQuery {
        MessageQuery(host: workspace.activeHostID, sample: workspace.isSample, online: workspace.isConnected,
                     text: query.trimmingCharacters(in: .whitespacesAndNewlines), retry: retry)
    }

    private var searchingMessages: Bool { request.canSearch && searchResponse?.request != request }
    private var searchFailed: Bool { searchResponse?.request == request && searchResponse?.failed == true }
    private var messageHits: [SearchResults.MessageHit] {
        guard let searchResponse, searchResponse.request == request else { return [] }
        return SearchResults.filtered(searchResponse.hits, threads: workspace.threads,
                                      project: projectFilter, includeArchived: showArchived)
    }
    @State private var searchFocused = false
    @Environment(\.horizontalSizeClass) private var horizontalSize
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        List {
            if projectFilter != nil || showArchived {
                HStack {
                    Label(projectFilter.flatMap { workspace.project($0)?.name } ?? String(localized: "All projects"),
                          systemImage: "folder").lineLimit(1)
                    if showArchived { Image(systemName: "archivebox").accessibilityLabel("Including archived") }
                    Spacer()
                    Button("Clear filters") { projectFilter = nil; showArchived = false }
                        .buttonStyle(.borderless).frame(minHeight: 44)
                }
                .font(.subheadline).foregroundStyle(Color.textSecondary)
                .listRowBackground(Color.screen)
            }
            if request.text.isEmpty && projectFilter == nil {
                OtherComputersSection(open: { hostID, threadID in
                    Task {
                        await workspace.activate(hostID)
                        selection = threadID
                    }
                })
            }
            if let error = workspace.syncError, workspace.isConnected, !workspace.threads.isEmpty {
                // The list below is from the last refresh that worked.
                HStack(spacing: 10) {
                    Text("Couldn't refresh. \(error)").font(.footnote).foregroundStyle(Color.textSecondary)
                    Spacer(minLength: 0)
                    Button("Try again") { Task { await workspace.refresh() } }
                        .font(.footnote.weight(.semibold)).buttonStyle(.borderless).frame(minHeight: 44)
                }
                .listRowInsets(EdgeInsets(top: 4, leading: WorkspaceLayout.gutter, bottom: 4, trailing: WorkspaceLayout.gutter))
                .listRowBackground(Color.screen)
                .listRowSeparator(.hidden)
            }
            conversationRows
            // Nothing matched anywhere: the full-screen "No Results" says it alone.
            let nothingAnywhere = visible.isEmpty && channels.isEmpty && messageHits.isEmpty && !searchingMessages && !searchFailed && request.canSearch
            if !request.text.isEmpty, !nothingAnywhere, !workspace.threads.isEmpty {
                Section {
                    SectionDivider(label: "In messages").listDividerRow()
                    ForEach(messageHits) { hit in
                        Button {
                            workspace.pendingJump = (hit.sessionId, hit.id)
                            selection = hit.sessionId
                        } label: {
                            MessageHitRow(title: hit.sessionTitle, excerpt: hit.excerpt, fromAgent: hit.role == "assistant", query: request.text)
                        }
                        .buttonStyle(RowButtonStyle())
                        .listRowInsets(EdgeInsets(top: 10, leading: WorkspaceLayout.gutter, bottom: 10, trailing: WorkspaceLayout.gutter))
                        .listRowBackground(Color.screen)
                    }
                    // A row, not a footer: a plain list paints footers black in dark mode.
                    Group {
                        if !request.online && !request.sample { Text("Searching messages needs your computer. Showing title matches only.") }
                        else if !request.canSearch { Text("Type at least two characters to search messages.") }
                        else if searchingMessages { ProgressView("Searching messages…").frame(maxWidth: .infinity) }
                        else if searchFailed {
                            Button("Couldn’t search messages. Try again", systemImage: "arrow.clockwise") { retry += 1 }
                                .frame(minHeight: 44)
                        }
                        else if messageHits.isEmpty { Text("No messages match.") }
                    }
                    .font(.footnote)
                    .foregroundStyle(Color.textSecondary)
                    .listRowInsets(EdgeInsets(top: 6, leading: WorkspaceLayout.gutter, bottom: 6, trailing: WorkspaceLayout.gutter))
                    .listRowBackground(Color.screen)
                    .listRowSeparator(.hidden)
                }
            }
        }
        .task(id: request) { [request] in
            searchResponse = nil
            guard request.canSearch else { return }
            do {
                try await Task.sleep(for: .milliseconds(250))
                let hits = try await workspace.searchMessages(request.text)
                guard !Task.isCancelled, request == self.request else { return }
                searchResponse = (request, hits, false)
            } catch {
                guard !Task.isCancelled, request == self.request else { return }
                searchResponse = (request, [], true)
            }
        }
        .onChange(of: workspace.activeHostID) { projectFilter = nil; showArchived = false }
        .listStyle(.plain)
        .onScrollPhaseChange { _, phase in scrolling = phase != .idle }
        .scrollContentBackground(.hidden)
        .contentMargins(.top, 0, for: .scrollContent)
        .background(Color.screen)
        .overlay { emptyState.allowsHitTesting(workspace.threads.isEmpty) }
        .scrollEdgeEffectHidden(true, for: .top)
        // A heading passing under the search bar would otherwise read through its placeholder.
        .scrollEdgeEffectStyle(.hard, for: .bottom)
        .safeAreaInset(edge: .top, spacing: 0) { CoveredBanner() }
        .animation(reduceMotion ? nil : .smooth(duration: 0.22), value: workspace.connectionState)
        .searchable(text: $query, isPresented: $searchFocused, prompt: Text("Search titles and messages"))
        .background {
            // Keyboard shortcuts with no visible button of their own.
            Group {
                Button("Search") { searchFocused = true }.keyboardShortcut("f", modifiers: .command)
                Button("Refresh") { Task { await workspace.refreshNow() } }.keyboardShortcut("r", modifiers: .command)
                Button("Settings") { showSettings = true }.keyboardShortcut(",", modifiers: .command)
                if workspace.canControl, let startProject {
                    Button("New conversation") { newThreadProject = startProject }.keyboardShortcut("n", modifiers: .command)
                }
                ForEach(Array(sections.flatMap(shown).prefix(9).enumerated()), id: \.element.id) { index, thread in
                    Button("Open \(thread.title)") { selection = thread.id }
                        .keyboardShortcut(KeyEquivalent(Character(String(index + 1))), modifiers: .command)
                }
            }
            .opacity(0)
            .accessibilityHidden(true)
        }
        .refreshable { await workspace.refreshNow() }
        .navigationTitle("Conversations")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(removing: .title)
        .toolbar { toolbarContent }
        .modifier(MinimizeOnScroll())
        .sheet(isPresented: $showSettings) { SettingsView() }
        #if DEBUG
        // `-CapsuleSheet settings|pairing|new` opens that sheet over the list.
        .task {
            let sheet = UserDefaults.standard.string(forKey: "CapsuleSheet")
            if sheet == "settings" || sheet == "pairing" { showSettings = true }
            if sheet == "new" { try? await Task.sleep(for: .milliseconds(500)); newThreadProject = startProject }
        }
        #endif
        .overlay(alignment: .bottom) {
            VStack(spacing: 8) {
                if let error = workspace.actionError {
                    ErrorStrip(message: error) { workspace.actionError = nil }
                        .padding(.horizontal, WorkspaceLayout.gutter)
                }
                UndoToast(action: Bindable(workspace).undo, failed: { workspace.actionError = $0.localizedDescription })
            }
            .padding(.bottom, 80)
            .animation(reduceMotion ? nil : .snappy(duration: 0.25), value: workspace.actionError)
        }
        .alert("Rename conversation", isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } })) {
            TextField("Title", text: $renameText)
            Button("Cancel", role: .cancel) { renaming = nil }
            Button("Rename") {
                guard let thread = renaming else { return }
                let old = thread.title
                let new = renameText.trimmingCharacters(in: .whitespacesAndNewlines)
                renaming = nil
                guard !new.isEmpty, new != old else { return }
                act("Renamed") { try await workspace.rename(thread, to: new) } undo: { try await workspace.rename(thread, to: old) }
            }
        }
        .sheet(item: $snoozing) { thread in SnoozeSheet(title: thread.title) { snooze(thread, until: $0) } }
        .task(id: nextWake) {
            guard let nextWake else { return }
            // In case the computer isn't there to say so.
            try? await Task.sleep(for: .seconds(max(0, nextWake.timeIntervalSinceNow) + 0.5))
            if !Task.isCancelled { now = .now }
        }
        .sheet(item: $inspectProject) { thread in
            ProjectInspector(projectID: thread.projectId,
                             projectName: workspace.project(thread.projectId)?.name ?? String(localized: "Project"),
                             threadID: thread.id, onAsked: { selection = thread.id })
        }
        .sheet(item: $newThreadProject) { project in
            NewThreadView(project: project) { thread in selection = thread.id }
        }
        .onChange(of: selection) { _, id in
            if let id { workspace.markViewed(id) }
        }
    }

    // Labels are rows, not section headers: a plain list pins headers and paints
    // a band behind them as the list scrolls under the top bar.
    private var conversationRows: some View {
        // Channels come after what waits for you and before the rest.
        let news: Set<String> = ["waiting", Self.awayID]
        return Group {
            ForEach(sections.filter { news.contains($0.id) }) { section in Section { rows(of: section) } }
            if !channels.isEmpty { Section { channelRows } }
            ForEach(sections.filter { !news.contains($0.id) }) { section in Section { rows(of: section) } }
        }
    }

    private static let channelCount = 4
    private var channels: [ChannelSummary] {
        guard projectFilter == nil else { return [] }
        return workspace.channels(archived: showArchived || !request.text.isEmpty).filter { request.text.isEmpty || $0.channel.name.localizedStandardContains(request.text) }
    }

    @ViewBuilder private var channelRows: some View {
        let shown = allChannels || channels.count <= Self.channelCount + 1 ? channels : Array(channels.prefix(Self.channelCount))
        SectionDivider(label: "Channels").listDividerRow()
        ForEach(shown) { summary in
            Button { channel = summary.id } label: { ChannelRow(summary: summary, outOfTouch: workspace.isOutOfTouch) }
                .buttonStyle(RowButtonStyle())
                .accessibilityAddTraits(channel == summary.id && horizontalSize == .regular ? .isSelected : [])
                .listRowInsets(EdgeInsets(top: 0, leading: WorkspaceLayout.gutter, bottom: 0, trailing: WorkspaceLayout.gutter))
                .listRowBackground(channel == summary.id && horizontalSize == .regular ? Color.subtleStrong : Color.screen)
                .listRowSeparator(.hidden)
        }
        if shown.count < channels.count { showMore(channels.count - shown.count) { allChannels = true } }
    }

    @ViewBuilder private func rows(of section: ListSection) -> some View {
        let away = section.id == Self.awayID
        if let title = section.title, let shelf = section.shelf {
            let open = isOpen(shelf)
            ShelfHeader(label: title, count: section.threads.count, open: open) {
                withAnimation(reduceMotion ? nil : .smooth(duration: 0.26)) { if shelf == .snoozed { showSnoozed.toggle() } else { showSettled.toggle() } }
            }
        } else if let project = section.project {
            ProjectHeading(name: project.name, icon: project.icon).listDividerRow()
        } else if let title = section.title {
            divider(title, section: section, away: away)
        }
        ForEach(shown(section)) { thread in
            row(thread, away: away, underProject: section.project != nil)
        }
        if section.hidden > 0 { showMore(section.hidden) { wholeBrief = true } }
    }

    private func isOpen(_ shelf: ThreadShelf) -> Bool { shelf == .snoozed ? showSnoozed : showSettled }
    private func shown(_ section: ListSection) -> [ChatThread] { section.shelf.map(isOpen) == false ? [] : section.threads }

    private func divider(_ title: LocalizedStringResource, section: ListSection, away: Bool) -> some View {
        let dismiss: (() -> Void)? = away ? { dismissBrief() } : nil
        return SectionDivider(label: title, detail: section.detail, dismiss: dismiss).listDividerRow()
    }

    private func showMore(_ count: Int, _ show: @escaping () -> Void) -> some View {
        Button("Show \(count) more") {
            withAnimation(reduceMotion ? nil : .smooth(duration: 0.26), show)
        }
        .font(.footnote.weight(.semibold))
        .foregroundStyle(Color.textSecondary)
        .buttonStyle(.borderless)
        .frame(minHeight: 44)
        .listRowInsets(EdgeInsets(top: 0, leading: WorkspaceLayout.gutter, bottom: 0, trailing: WorkspaceLayout.gutter))
        .listRowBackground(Color.screen)
        .listRowSeparator(.hidden)
    }

    private func dismissBrief() {
        withAnimation(reduceMotion ? nil : .smooth(duration: 0.26)) { workspace.dismissBrief(); wholeBrief = false }
    }

    private func row(_ thread: ChatThread, away: Bool = false, underProject: Bool = false) -> some View {
        let project = workspace.project(thread.projectId)
        let status = workspace.status(of: thread)
        let selected = selection == thread.id && horizontalSize == .regular
        let asks = workspace.request(from: thread)
        return Group {
            if status == .needsApproval {
                WaitingCard(thread: thread, project: project, approval: asks, news: workspace.news(of: thread), scrolling: scrolling) { selection = thread.id }
            } else {
                Button { selection = thread.id } label: {
                    ThreadRow(
                        title: thread.title,
                        project: project?.name,
                        projectIcon: project?.iconDataUrl,
                        underProject: underProject,
                        agent: AgentName.display(thread.harnessId ?? thread.agentId),
                        harness: Harness(thread.harnessId ?? thread.agentId),
                        updatedAt: thread.updatedAt,
                        pinned: thread.pinned == true,
                        archived: thread.isArchived,
                        status: status,
                        run: workspace.latestRuns[thread.id],
                        outcome: workspace.outcome(of: thread),
                        away: away,
                        wakesAt: workspace.shelf(of: thread, now: now) == .snoozed ? thread.wakesAt : nil,
                        outOfTouch: workspace.isOutOfTouch
                    )
                }
                .buttonStyle(RowButtonStyle())
            }
        }
        .contextMenu {
            if UIApplication.shared.supportsMultipleScenes {
                Button("Open in New Window", systemImage: "macwindow.badge.plus") { openWindow(id: "thread", value: thread.id) }
            }
            Button("Project", systemImage: "folder") { inspectProject = thread }
            Divider()
            readToggle(thread, status)
            TriageMenu(thread: thread) { toggleShelf(thread) } snooze: { snooze(thread, until: $0) } pickTime: { snoozing = thread }
            if workspace.canControl {
                Button(thread.pinned == true ? "Unpin" : "Pin", systemImage: thread.pinned == true ? "pin.slash" : "pin") {
                    act(thread.pinned == true ? "Unpinned" : "Pinned") { try await workspace.setPinned(thread, thread.pinned != true) }
                        undo: { try await workspace.setPinned(thread, thread.pinned == true) }
                }
                Button("Rename", systemImage: "pencil") { renameText = thread.title; renaming = thread }
                if workspace.mayArchive(thread) {
                    Button(thread.isArchived ? "Restore" : "Archive", systemImage: thread.isArchived ? "tray.and.arrow.up" : "archivebox") {
                        act(thread.isArchived ? "Restored" : "Archived") { try await workspace.setArchived(thread, !thread.isArchived) }
                            undo: { try await workspace.setArchived(thread, thread.isArchived) }
                    }
                }
            }
        }
        .accessibilityAddTraits(selected ? .isSelected : [])
        .listRowInsets(status == .needsApproval
            ? EdgeInsets(top: 4, leading: WorkspaceLayout.gutter, bottom: 4, trailing: WorkspaceLayout.gutter)
            : EdgeInsets(top: 0, leading: WorkspaceLayout.gutter, bottom: 0, trailing: WorkspaceLayout.gutter))
        .listRowBackground(selected ? Color.subtleStrong : Color.screen)
        .listRowSeparator(.hidden)
        .swipeActions(edge: .leading) {
            readToggle(thread, status).tint(Color.unreadDot)
            if workspace.canControl {
                Button(thread.pinned == true ? "Unpin" : "Pin", systemImage: thread.pinned == true ? "pin.slash" : "pin") {
                    act(thread.pinned == true ? "Unpinned" : "Pinned") { try await workspace.setPinned(thread, thread.pinned != true) }
                        undo: { try await workspace.setPinned(thread, thread.pinned == true) }
                }
                .tint(.orange)
            }
        }
        .swipeActions(edge: .trailing) {
            let shelf = workspace.shelf(of: thread, now: now)
            if shelf != .active, workspace.canTriage, !thread.isArchived {
                Button(shelf == .snoozed ? "Wake now" : "Return to active", systemImage: shelf == .snoozed ? "bell" : "tray.and.arrow.up") { toggleShelf(thread) }
                    .tint(Color.success)
            } else if workspace.maySettle(thread) {
                Button("Settle", systemImage: "tray.and.arrow.down") { toggleShelf(thread) }.tint(Color.success)
                Button("Snooze", systemImage: "moon.zzz") { snoozing = thread }.tint(.blue)
            }
            if workspace.canControl, workspace.mayArchive(thread) {
                Button(thread.isArchived ? "Restore" : "Archive", systemImage: thread.isArchived ? "tray.and.arrow.up" : "archivebox") {
                    act(thread.isArchived ? "Restored" : "Archived") { try await workspace.setArchived(thread, !thread.isArchived) }
                        undo: { try await workspace.setArchived(thread, thread.isArchived) }
                }
                .tint(.gray)
            }
        }
    }

    @ViewBuilder private func readToggle(_ thread: ChatThread, _ status: ThreadStatus) -> some View {
        if status == .unread {
            Button("Mark as read", systemImage: "envelope.open") { workspace.markViewed(thread.id) }
        } else {
            Button("Mark as unread", systemImage: "envelope.badge") { workspace.markUnread(thread.id) }
        }
    }

    /// Settles an active conversation; brings back one put away.
    private func toggleShelf(_ thread: ChatThread) {
        switch workspace.shelf(of: thread) {
        case .active: act("Settled") { try await workspace.triage(thread, .settle) } undo: { try await workspace.triage(thread, .unsettle) }
        case .settled: act("Returned to active") { try await workspace.triage(thread, .unsettle) } undo: { try await workspace.triage(thread, .settle) }
        case .snoozed:
            let until = thread.wakesAt ?? .now
            act("Awake again") { try await workspace.triage(thread, .wake) } undo: { try await workspace.triage(thread, .snooze(until: until)) }
        }
    }

    private func snooze(_ thread: ChatThread, until date: Date) {
        act("Snoozed until \(SnoozePreset.when(date))") { try await workspace.triage(thread, .snooze(until: date)) } undo: { try await workspace.triage(thread, .wake) }
    }

    /// Runs a reversible thread action and offers Undo for a few seconds.
    private func act(_ done: LocalizedStringResource, _ action: @escaping () async throws -> Void,
                     undo reverse: @escaping () async throws -> Void) {
        workspace.actionError = nil
        Task {
            do {
                try await action()
                Haptics.success()
                workspace.undo = UndoToast.Action(label: done, reverse: reverse)
            } catch {
                workspace.actionError = error.localizedDescription
                Haptics.warning()
            }
        }
    }

    @ToolbarContentBuilder private var toolbarContent: some ToolbarContent {
        ToolbarItem(placement: .topBarLeading) {
            HostMenu(showSettings: $showSettings)
                .buttonStyle(.plain)
        }
        .sharedBackgroundVisibility(.hidden)
        if workspace.isSample {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Exit") { workspace.endSample() }
                    .accessibilityLabel(Text("Exit sample workspace"))
            }
        }
        ToolbarItem(placement: .topBarTrailing) { moreMenu }
        DefaultToolbarItem(kind: .search, placement: .bottomBar)
        if workspace.canControl, !workspace.projects.isEmpty {
            ToolbarSpacer(.fixed, placement: .bottomBar)
            ToolbarItem(placement: .bottomBar) { newThreadMenu }
        }
    }

    private var moreMenu: some View {
        Menu {
            Menu {
                Picker("Project", selection: $projectFilter) {
                    Text("All projects").tag(String?.none)
                    ForEach(workspace.projects) { project in
                        Text(project.name).tag(Optional(project.id))
                    }
                }
            } label: {
                Label("Project", systemImage: "folder")
                Text(projectFilter.flatMap { workspace.project($0)?.name } ?? String(localized: "All projects"))
            }
            Toggle(isOn: $showArchived) { Label("Show archived", systemImage: "archivebox") }
            Toggle(isOn: $groupByProject) { Label("Group by project", systemImage: "rectangle.3.group") }
        } label: {
            Label("More", systemImage: projectFilter == nil && !showArchived ? "ellipsis" : "line.3.horizontal.decrease")
        }
    }

    private var newThreadMenu: some View {
        Menu {
            Section("New conversation in") {
                ForEach(workspace.projects) { project in
                    Button(project.name) { newThreadProject = project }
                }
            }
        } label: {
            Label("New conversation", systemImage: "square.and.pencil")
        } primaryAction: {
            newThreadProject = startProject
        }
        .accessibilityHint(Text("Touch and hold to choose the project."))
    }

    // MARK: Data

    /// Where a new thread starts: the project the list is filtered to, else the most recently active one.
    private var startProject: Project? {
        projectFilter.flatMap { workspace.project($0) }
            ?? workspace.threads.max { $0.updatedAt < $1.updatedAt }.flatMap { workspace.project($0.projectId) }
            ?? workspace.projects.first
    }

    private struct ListSection: Identifiable {
        let id: String
        /// Nil in the plain list, whose order speaks for itself.
        let title: LocalizedStringResource?
        var detail: String? = nil
        let threads: [ChatThread]
        /// Left out until asked for.
        var hidden = 0
        /// Set for conversations put away, whose rows fold under the label.
        var shelf: ThreadShelf? = nil
        /// Set when every row belongs to one project, which the heading then names for all of them.
        var project: (name: String, icon: String?)? = nil
    }

    private static let awayID = "away"
    private static let awayRows = 4

    private var visible: [ChatThread] {
        let trimmed = request.text
        return workspace.threads.filter { thread in
            (showArchived || !thread.isArchived)
                && (projectFilter == nil || thread.projectId == projectFilter)
                && (trimmed.isEmpty || thread.title.localizedStandardContains(trimmed)
                    || (workspace.project(thread.projectId)?.name.localizedStandardContains(trimmed) ?? false))
        }
    }

    private var sections: [ListSection] {
        (groupByProject ? projectSections : statusSections) + shelves
    }

    /// Settled or snoozed. A search looks through everything, so there they're ordinary rows.
    private func isPutAway(_ thread: ChatThread) -> Bool { request.text.isEmpty && workspace.shelf(of: thread, now: now) != .active }

    /// What was put away, below everything: the next to come back first, then the last settled.
    private var shelves: [ListSection] {
        let away = visible.filter(isPutAway)
        let snoozed = away.filter { workspace.shelf(of: $0, now: now) == .snoozed }.sorted { ($0.wakesAt ?? .distantFuture) < ($1.wakesAt ?? .distantFuture) }
        let settled = away.filter { workspace.shelf(of: $0, now: now) == .settled }.sorted { ($0.settledAt ?? "") > ($1.settledAt ?? "") }
        return [ListSection(id: "snoozed", title: "Snoozed", threads: snoozed, shelf: .snoozed),
                ListSection(id: "settled", title: "Settled", threads: settled, shelf: .settled)].filter { !$0.threads.isEmpty }
    }

    private var nextWake: Date? {
        workspace.threads.compactMap(\.wakesAt).filter { $0 > now }.min()
    }

    /// What waits on you, longest first, above everything: an agent has stopped until you answer.
    private var waiting: [ChatThread] {
        visible.filter { workspace.status(of: $0) == .needsApproval }
            .sorted { (workspace.request(from: $0)?.createdAt ?? $0.updatedAt) < (workspace.request(from: $1)?.createdAt ?? $1.updatedAt) }
    }

    /// What happened since you left. These rows aren't repeated further down.
    private var brief: Brief? { request.text.isEmpty && projectFilter == nil ? workspace.brief() : nil }

    private func awaySection(_ brief: Brief?) -> ListSection {
        let threads = (brief?.items ?? []).compactMap { workspace.thread($0.threadID) }
        let shown = wholeBrief || threads.count <= Self.awayRows + 1 ? threads : Array(threads.prefix(Self.awayRows))
        return ListSection(id: Self.awayID, title: "While you were away", detail: brief?.summary, threads: shown, hidden: threads.count - shown.count)
    }

    private func quiet(without brief: Brief?) -> [ChatThread] {
        let told = Set(brief?.items.map(\.threadID) ?? [])
        return visible.filter { workspace.status(of: $0) != .needsApproval && !told.contains($0.id) && !isPutAway($0) }.sorted { $0.updatedAt > $1.updatedAt }
    }

    private var waitingSection: ListSection { ListSection(id: "waiting", title: "Waiting on you", threads: waiting) }

    /// One section per project, most recently active first.
    private var projectSections: [ListSection] {
        let brief = brief
        var order: [String] = []
        var byProject: [String: [ChatThread]] = [:]
        for thread in quiet(without: brief) {
            if byProject[thread.projectId] == nil { order.append(thread.projectId) }
            byProject[thread.projectId, default: []].append(thread)
        }
        let projects = order.map { id in
            let project = workspace.project(id)
            return ListSection(id: "project-\(id)", title: nil, threads: byProject[id] ?? [],
                               project: (project?.name ?? String(localized: "Other"), project?.iconDataUrl))
        }
        return ([waitingSection, awaySection(brief)] + projects).filter { !$0.threads.isEmpty }
    }

    private var statusSections: [ListSection] {
        let brief = brief
        let quiet = quiet(without: brief)
        let failed = quiet.filter { workspace.status(of: $0) == .failed }
        let others = quiet.filter { workspace.status(of: $0) != .failed }
        let pinned = others.filter { $0.pinned == true }.sorted { ($0.pinOrder ?? 0) < ($1.pinOrder ?? 0) }
        let rest = failed + pinned + others.filter { $0.pinned != true }
        // Alone, the plain list needs no label: its order speaks for itself.
        let recent = ListSection(id: "all", title: waiting.isEmpty && brief == nil && channels.isEmpty ? nil : "Recent", threads: rest)
        return [waitingSection, awaySection(brief), recent].filter { !$0.threads.isEmpty }
    }

    @ViewBuilder private var emptyState: some View {
        if workspace.threads.isEmpty {
            if let error = workspace.syncError, workspace.isConnected {
                // Connected, but the computer couldn't answer: say so rather than "no conversations".
                ContentUnavailableView {
                    Label("Your computer couldn't load conversations", systemImage: "exclamationmark.triangle")
                } description: {
                    Text(error)
                } actions: {
                    Button("Try again") { Task { await workspace.refresh() } }
                        .buttonStyle(.bordered)
                }
            } else if workspace.isConnected && !workspace.isSyncing {
                ContentUnavailableView {
                    Label("No conversations yet", systemImage: "bubble.left.and.bubble.right")
                } description: {
                    if workspace.projects.isEmpty { Text("Add a project in Capsule on your computer first.") }
                    else if workspace.canControl { Text("Start one here, or in Capsule on your computer.") }
                    else { Text("Start a conversation in Capsule on your computer and it appears here.") }
                } actions: {
                    if workspace.canControl, let startProject {
                        Button("New conversation") { newThreadProject = startProject }
                            .buttonStyle(.bordered)
                            .controlSize(.large)
                    }
                }
            } else if workspace.connectionState == .unauthorized {
                ContentUnavailableView("Pairing ended", systemImage: "lock.slash",
                                       description: Text("Pair this device again to see your conversations."))
            } else if workspace.isDeviceOffline {
                ContentUnavailableView("This device is offline", systemImage: "wifi.slash",
                                       description: Text("Your conversations load when it's back on a network."))
            } else if !workspace.isConnected {
                ContentUnavailableView("Waiting for your computer", systemImage: "desktopcomputer",
                                       description: Text("Open Capsule on your computer and keep this device on the same network."))
            } else {
                ProgressView()
            }
        } else if visible.isEmpty, channels.isEmpty {
            if request.text.isEmpty {
                ContentUnavailableView("Nothing here", systemImage: "line.3.horizontal.decrease",
                                       description: Text("No conversations match this filter."))
            } else if request.canSearch && messageHits.isEmpty && !searchingMessages && !searchFailed {
                ContentUnavailableView.search(text: query)
            }
        }
    }
}

/// A section label with a hairline running to the trailing edge, or to the button that clears the section.
struct SectionDivider: View {
    let label: LocalizedStringResource
    var detail: String? = nil
    var dismiss: (() -> Void)? = nil
    @Environment(\.displayScale) private var scale
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        HStack(spacing: 10) {
            let large = typeSize.isAccessibilitySize
            let line = large ? AnyLayout(VStackLayout(alignment: .leading, spacing: 2)) : AnyLayout(HStackLayout(spacing: 6))
            line {
                Text(label).font(.subheadline.weight(.semibold)).foregroundStyle(Color.textSecondary)
                if let detail { Text(verbatim: detail).font(.subheadline).foregroundStyle(Color.textMuted).lineLimit(large ? nil : 1) }
            }
            .textCase(nil)
            .layoutPriority(1)
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)
            Rectangle().fill(Color.hairline).frame(height: 1 / scale).accessibilityHidden(true)
            if let dismiss {
                Button(action: dismiss) {
                    Image(systemName: "xmark").font(.caption2.weight(.bold)).foregroundStyle(Color.textMuted)
                        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
                        .frame(width: 24, height: 24).background(Color.subtle, in: .circle)
                        .frame(width: 44, height: 44).contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(Text("Dismiss summary"))
                // Full-size target around the circle, without making the row taller.
                .padding(-10)
            }
        }
        .padding(.top, 6)
        .padding(.bottom, 2)
    }
}

/// Names the project its rows belong to, larger than they are: it is what you look for when scrolling.
struct ProjectHeading: View {
    let name: String
    let icon: String?
    /// How far the rows below move in, so their titles start under the name.
    static let iconSize: CGFloat = 28
    static let gap: CGFloat = 10
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        HStack(spacing: Self.gap) {
            ProjectIcon(name: name, dataURL: icon, size: Self.iconSize)
            Text(verbatim: name).font(.title2.weight(.bold)).foregroundStyle(Color.textPrimary)
                .lineLimit(typeSize.isAccessibilitySize ? nil : 1)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.top, 14)
        .padding(.bottom, 2)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

extension View {
    /// A `SectionDivider` placed as a list row: screen-coloured, no separator, tight insets.
    func listDividerRow() -> some View {
        listRowInsets(EdgeInsets(top: 10, leading: WorkspaceLayout.gutter, bottom: 2, trailing: WorkspaceLayout.gutter))
            .listRowBackground(Color.screen)
            .listRowSeparator(.hidden)
    }
}

/*
 * A conversation whose agent has stopped for you, with the request in full.
 *
 * A request can be answered here only when the card shows all of it and nothing
 * in it needs a second look (`QuickAnswer`); anything else opens the conversation.
 */
struct WaitingCard: View {
    @Environment(Workspace.self) private var workspace
    @Environment(\.dynamicTypeSize) private var typeSize
    let thread: ChatThread
    let project: Project?
    /// Nil when the turn waits but its request hasn't arrived.
    let approval: Approval?
    let news: ThreadNews?
    let scrolling: Bool
    let open: () -> Void
    @State private var sending: Workspace.Decision?
    /// When the card came to rest where it is: a tap meant for what was there before must not answer it.
    @State private var settled = Date.now

    private var large: Bool { typeSize.isAccessibilitySize }
    private var name: String { thread.title.isEmpty ? String(localized: "Untitled conversation") : thread.title }

    var body: some View {
        let summary = approval.flatMap { $0.isQuestion ? nil : RequestSummary($0, project: project) }
        VStack(alignment: .leading, spacing: 12) {
            Button(action: open) { words(summary) }
                .buttonStyle(RowButtonStyle())
                .accessibilityHint(Text("Opens the conversation."))
            if workspace.mayControl { answers(summary) }
        }
        .decisionCard(flagged: summary?.risks.isEmpty == false)
        .onAppear { settled = .now }
        .onChange(of: approval?.id) { settled = .now; sending = nil }
        .onGeometryChange(for: CGFloat.self) { $0.frame(in: .global).minY } action: { _ in if !scrolling { settled = .now } }
        .accessibilityElement(children: .contain)
    }

    private func words(_ summary: RequestSummary?) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(name).font(.title3.weight(.semibold)).foregroundStyle(Color.textPrimary).lineLimit(large ? nil : 1)
                Spacer(minLength: 0)
                Group {
                    if let more = news?.more, more > 0 { Text("\(more) more") }
                    Text((approval?.createdAt ?? thread.updatedAt).relativeTime)
                }
                .font(.subheadline.monospacedDigit()).foregroundStyle(Color.textMuted).fixedSize()
            }
            if let summary {
                RequestSentence(summary: summary, font: .body)
                if let body = summary.body {
                    Text(verbatim: body.showingHidden).font(.footnote.monospaced()).foregroundStyle(Color.textSecondary).lineLimit(large ? 6 : 3)
                }
                RequestRisks(risks: summary.risks)
            } else if let news {
                Text(verbatim: news.text).font(.body.weight(.medium)).foregroundStyle(Color.textPrimary).lineLimit(large ? 8 : 3)
            } else {
                Text("Needs your approval").font(.body.weight(.medium)).foregroundStyle(Color.textPrimary)
            }
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                let id = thread.harnessId ?? thread.agentId
                if let harness = Harness(id) { HarnessMark(harness, size: 12).alignmentGuide(.firstTextBaseline) { $0[.bottom] - 1 }.accessibilityHidden(true) }
                Text(verbatim: origin(summary, agent: AgentName.display(id))).lineLimit(large ? nil : 2)
            }
            .font(.footnote)
            .foregroundStyle(Color.textMuted)
        }
        .multilineTextAlignment(.leading)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
    }

    /// Who asks and why; the project too, unless the sentence names it.
    private func origin(_ summary: RequestSummary?, agent: String?) -> String {
        let who = [agent, summary?.place == nil ? project?.name ?? String(localized: "No project") : nil].compactMap(\.self).joined(separator: " · ")
        guard let approval, !approval.isQuestion, let reason = ApprovalCard.reason(approval) else { return who }
        return who.isEmpty ? reason.showingHidden : "\(who): \(reason.showingHidden)"
    }

    @ViewBuilder private func answers(_ summary: RequestSummary?) -> some View {
        if let approval, let summary, QuickAnswer.offered(approval, summary) {
            let line = large ? AnyLayout(VStackLayout(spacing: 8)) : AnyLayout(HStackLayout(spacing: 10))
            line {
                DecisionButton(title: "Deny", busy: sending == .deny, prominent: false) { decide(approval, .deny) }
                DecisionButton(title: "Allow once", busy: sending == .once, prominent: true) { decide(approval, .once) }
            }
            .disabled(sending != nil || !workspace.canControl)
            .opacity(workspace.canControl ? 1 : 0.5)
        } else {
            DecisionButton(title: approval?.isQuestion == true ? "Answer" : "Review", busy: false, prominent: false, action: open)
        }
    }

    private func decide(_ approval: Approval, _ decision: Workspace.Decision) {
        guard ApprovalCard.accepts(tapAt: .now, arrived: settled) else { return }
        sending = decision
        workspace.actionError = nil
        Haptics.tap()
        Task {
            do {
                try await workspace.resolve(approval, decision)
                Haptics.success()
            } catch {
                workspace.actionError = error.localizedDescription
                Haptics.warning()
            }
            sending = nil
        }
    }
}

/// Whether a request may be allowed without opening its conversation: from the list, a notification or the Lock Screen.
nonisolated enum QuickAnswer {
    /// Only when the sentence holds the whole request, nothing in it was flagged or asks for more than its command says, and the computer takes a one-time yes.
    static func offered(_ approval: Approval, _ summary: RequestSummary? = nil) -> Bool {
        let summary = summary ?? RequestSummary(approval)
        return !approval.isQuestion && approval.canApproveOnce && summary.code != nil && summary.body == nil && summary.risks.isEmpty
            && approval.details?["truncated"]?.bool != true && approval.details?["insists"]?.bool != true
            // Its sentence leaves out the program that Git would start.
            && approval.details?["runsHeldGit"]?.bool != true
    }
}

/// Any other conversation: its title, and a second line only when there's news.
struct ThreadRow: View {
    let title: String
    let project: String?
    let projectIcon: String?
    /// Listed under its project's heading, which shows the icon once for every row.
    var underProject = false
    let agent: String?
    var harness: Harness? = nil
    let updatedAt: String
    let pinned: Bool
    let archived: Bool
    let status: ThreadStatus
    var run: Run? = nil
    /// How the last turn ended, in the agent's words or the error's.
    var outcome: String? = nil
    /// Listed under "While you were away", where a stopped turn is news too.
    var away = false
    /// Snoozed until then.
    var wakesAt: Date? = nil
    /// No connection: a turn that was running may have ended since.
    var outOfTouch = false
    @Environment(\.dynamicTypeSize) private var typeSize
    /// The icon in the heading grows with this, so the titles stay under the project's name.
    @ScaledMetric(relativeTo: .footnote) private var iconScale: CGFloat = 1

    private var large: Bool { typeSize.isAccessibilitySize }
    /// Weight carries what's new. Every title stays full strength: a dimmed one is hard to read.
    private var emphasised: Bool { away || [.unread, .failed].contains(status) }
    private var name: String { title.isEmpty ? String(localized: "Untitled conversation") : title }
    private var origin: String { [project ?? String(localized: "No project"), agent].compactMap(\.self).joined(separator: ", ") }

    var body: some View {
        let line = large ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4)) : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 10))
        line {
            // Centred on the title's own line, however many lines follow.
            if !underProject {
                ProjectIcon(name: project ?? "?", dataURL: projectIcon, size: 24).alignmentGuide(.firstTextBaseline) { $0[.bottom] - 5 }
            }
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    heading
                    if !large { Spacer(minLength: 0); when }
                }
                news
                if large { when }
            }
        }
        .foregroundStyle(Color.textMuted)
        .padding(.vertical, 11)
        .padding(.leading, underProject && !large ? ProjectHeading.iconSize * min(iconScale, 1.8) + ProjectHeading.gap : 0)
        .frame(maxWidth: .infinity, minHeight: 46, alignment: .leading)
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
    }

    private var heading: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            // Marked unread by hand: "Done" says it for a turn that finished.
            if status == .unread, run?.status != .completed {
                Circle().fill(Color.textPrimary).frame(width: 7, height: 7).alignmentGuide(.firstTextBaseline) { $0[.bottom] + 2 }.accessibilityLabel(Text("New"))
            }
            Text(name)
                .font(.title3.weight(emphasised ? .semibold : .regular))
                .foregroundStyle(Color.textPrimary)
                .lineLimit(large ? nil : 2)
                .multilineTextAlignment(.leading)
                .accessibilityLabel(Text(verbatim: "\(name), \(origin)"))
            if pinned { Image(systemName: "pin.fill").font(.footnote).accessibilityLabel(Text("Pinned")) }
            if archived { Image(systemName: "archivebox").font(.footnote).accessibilityLabel(Text("Archived")) }
        }
    }

    private var when: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            // A running turn's own clock is under its title.
            if status != .working { Text(updatedAt.relativeTime).font(.subheadline.monospacedDigit()) }
            if let harness { HarnessMark(harness, size: 16).alignmentGuide(.firstTextBaseline) { $0[.bottom] - 2 }.accessibilityHidden(true) }
        }
        .fixedSize()
        .layoutPriority(1)
    }

    @ViewBuilder private var news: some View {
        if status == .working, outOfTouch {
            Text("Was working").font(.subheadline.weight(.medium))
        } else if status == .working {
            // Minutes are enough here; the conversation itself counts seconds.
            TimelineView(.everyMinute) { context in
                HStack(spacing: 6) {
                    WorkingPulse()
                    Text("Working").fontWeight(.medium)
                    if let start = run.flatMap({ Timestamp.date($0.createdAt) }), let elapsed = RowStatus.elapsed(from: start, to: context.date) {
                        Text(elapsed).monospacedDigit()
                    }
                }
                .font(.subheadline)
                .foregroundStyle(Color.textSecondary)
            }
        } else if let wakesAt {
            HStack(alignment: .firstTextBaseline, spacing: 5) {
                Image(systemName: "moon.zzz").imageScale(.small).accessibilityHidden(true)
                Text("Back \(SnoozePreset.when(wakesAt))")
            }
            .font(.subheadline)
        } else if let shown = RowStatus.of(status, run: run?.status, away: away) {
            HStack(alignment: .firstTextBaseline, spacing: 5) {
                Image(systemName: shown.symbol).imageScale(.small).foregroundStyle(shown.tint).accessibilityHidden(true)
                let word = Text(verbatim: shown.text).fontWeight(.medium).foregroundStyle(shown.tint)
                (outcome.map { Text("\(word) · \($0)") } ?? word)
                    .lineLimit(large ? 4 : 2)
                    .multilineTextAlignment(.leading)
            }
            .font(.subheadline)
        }
    }
}

/// "Run `npm test` in weather-app", with the command itself set apart.
struct RequestSentence: View {
    let summary: RequestSummary
    let font: Font

    var body: some View {
        sentence
            .foregroundStyle(Color.textPrimary)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityLabel(Text(verbatim: summary.text))
    }

    private var sentence: Text {
        let verb = Text(verbatim: summary.verb).font(font.weight(.semibold))
        let what = summary.code.map { Text(verbatim: $0).font(font.monospaced()) } ?? summary.noun.map { Text(verbatim: $0).font(font) }
        let action = what.map { Text("\(verb) \($0)") } ?? verb
        return summary.place.map { Text("\(action) \(Text("in \($0)").font(font).foregroundStyle(Color.textMuted))") } ?? action
    }
}

/// What to look twice at, in words as well as colour.
struct RequestRisks: View {
    let risks: [String]

    var body: some View {
        if !risks.isEmpty {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Image(systemName: "exclamationmark.triangle.fill").imageScale(.small).accessibilityHidden(true)
                Text(verbatim: risks.joined(separator: " · "))
            }
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Color.failure)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// The symbol and word that open a row's second line.
nonisolated enum RowStatus {
    static func of(_ status: ThreadStatus, run: RunStatus?, away: Bool = false) -> (symbol: String, text: String, tint: Color)? {
        switch status {
        case .failed: ("exclamationmark.triangle.fill", String(localized: "Failed"), .failure)
        // Marked unread by hand while nothing finished: the dot says it.
        case .unread: run == .completed ? ("checkmark", String(localized: "Done"), .success) : nil
        case .stopped: away ? ("stop.fill", String(localized: "Stopped"), .textMuted) : nil
        // A finished turn can already be read and still be in the summary.
        case .idle: away && run == .completed ? ("checkmark", String(localized: "Done"), .success) : nil
        // The card and the running clock say these.
        case .needsApproval, .working: nil
        }
    }

    /// Whole minutes, once there is one.
    static func elapsed(from start: Date, to now: Date) -> String? {
        let minutes = Int(now.timeIntervalSince(start) / 60)
        return minutes < 1 ? nil : TurnLabel.duration(TimeInterval(minutes * 60))
    }
}

/// A small dot that breathes while an agent is working; still under Reduce Motion.
struct WorkingPulse: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var on = false

    var body: some View {
        Circle()
            .frame(width: 6, height: 6)
            .opacity(reduceMotion ? 0.7 : (on ? 1 : 0.4))
            .animation(reduceMotion ? nil : .easeInOut(duration: 1.6).repeatForever(autoreverses: true), value: on)
            .onAppear { on = true }
            .accessibilityHidden(true)
    }
}

/// Agent ids as people say them.
enum AgentName {
    static func display(_ id: String?) -> String? {
        guard let id, !id.isEmpty else { return nil }
        switch id.lowercased() {
        case "codex": return "Codex"
        case "claude", "claude-code", "claudecode": return "Claude Code"
        case "grok", "grok-build": return "Grok Build"
        case "antigravity": return "Antigravity"
        case "gemini": return "Gemini"
        case "gemini-flash": return "Gemini Flash"
        case "iflow": return "iFlow"
        case "kilocode": return "Kilo Code"
        case "openclaw": return "OpenClaw"
        case "opencode": return "OpenCode"
        case "coding": return String(localized: "Coding agent")
        default: return id.prefix(1).uppercased() + id.dropFirst()
        }
    }
}

/*
 * Which computer this is and whether it's live, in one control: a dot for
 * the connection, the computer's name, and a menu to switch computers or
 * open settings.
 */
struct HostMenu: View {
    @Environment(Workspace.self) private var workspace
    @Binding var showSettings: Bool

    var body: some View {
        Menu {
            Section {
                ForEach(workspace.hosts) { host in
                    Button {
                        Task { await workspace.activate(host.id) }
                    } label: {
                        if host.id == workspace.activeHostID {
                            Label(host.name, systemImage: "checkmark")
                        } else {
                            Text(host.name)
                        }
                        let state = host.isExpired ? String(localized: "Pairing ended") : workspace.watchers[host.id].map(Self.summary)
                        let detail = [host.distinguisher(among: workspace.hosts), state].compactMap(\.self)
                        if !detail.isEmpty { Text(verbatim: detail.joined(separator: " · ")) }
                    }
                }
            }
            if !workspace.isSample && !workspace.isConnected {
                Button("Reconnect", systemImage: "arrow.clockwise") { Task { await workspace.retryNow() } }
            }
            Button("Settings", systemImage: "gearshape") { showSettings = true }
        } label: {
            // Which computer you're looking at, and whether it's reachable. The
            // app's own name adds nothing here; the computer's is what changes.
            VStack(alignment: .leading, spacing: 1) {
                HStack(alignment: .firstTextBaseline, spacing: 5) {
                    Text(title)
                        .font(.title3.weight(.semibold))
                        .tracking(-0.3)
                        .foregroundStyle(Color.textPrimary)
                        .lineLimit(1)
                    Image(systemName: "chevron.down")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(Color.textMuted)
                        .overlay(alignment: .topTrailing) {
                            // Another computer is waiting on you.
                            if workspace.otherHostsNeedYou > 0 {
                                Circle().fill(Color.attention).frame(width: 7, height: 7).offset(x: 4, y: -2)
                            }
                        }
                }
                Text(statusLine)
                    .font(.footnote)
                    .foregroundStyle(statusColor)
                    .lineLimit(1)
            }
            .frame(maxWidth: 260, alignment: .leading)
            .contentShape(.rect)
        }
        .accessibilityLabel(Text("\(title), \(statusLine)"))
        .accessibilityValue(workspace.otherHostsNeedYou > 0 ? Text("Another computer needs you") : Text(""))
    }

    static func summary(_ watcher: HostWatcher) -> String {
        switch watcher.standing {
        case .connected: break
        case .connecting: return String(localized: "Connecting…")
        case .offline: return String(localized: "Offline · retrying")
        case .untrusted: return String(localized: "Couldn't verify")
        case .ended: return String(localized: "Pairing ended")
        case .idle: return String(localized: "Not connected")
        }
        return activity(needsYou: watcher.needsYou, working: watcher.working) ?? String(localized: "Connected")
    }

    /// "1 needs you · 2 working"; nil when nothing is going on.
    nonisolated static func activity(needsYou: Int, working: Int) -> String? {
        var parts: [String] = []
        if needsYou > 0 { parts.append(String(localized: "\(needsYou) need you")) }
        if working > 0 { parts.append(String(localized: "\(working) working")) }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }

    private func count(_ status: ThreadStatus) -> Int { workspace.threads.count { !$0.isArchived && workspace.status(of: $0) == status } }
    private var activity: String? { Self.activity(needsYou: count(.needsApproval), working: count(.working)) }

    private var title: String {
        if workspace.isSample { return String(localized: "Sample workspace") }
        return workspace.activeHost?.name ?? String(localized: "Capsule")
    }

    /// Quiet when all is well; coloured only when something needs attention.
    private var statusColor: Color {
        let calm: Color = count(.needsApproval) > 0 ? .attention : .textMuted
        if workspace.isSample { return calm }
        return switch workspace.connectionState {
        case .ready: calm
        case .waiting: .attention
        case .unauthorized, .untrusted: .failure
        default: .textMuted
        }
    }

    private var statusLine: String {
        if workspace.isSample { return activity ?? String(localized: "On this device") }
        return switch workspace.connectionState {
        case .ready: activity ?? String(localized: "Connected")
        case .connecting: String(localized: "Connecting…")
        case .waiting: String(localized: "Offline · retrying")
        case .untrusted: String(localized: "Couldn't verify")
        case .unauthorized: String(localized: "Pairing ended")
        case .idle: String(localized: "Not connected")
        }
    }

}

/// Lets the bars get out of the way while reading, where the system supports it.
struct MinimizeOnScroll: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 27, *) {
            content.toolbarMinimizationBehavior(.onScrollDown, for: .bottomBar)
        } else {
            content
        }
    }
}

/// A row that dims slightly while pressed, like a native cell, without a full-width flash.
struct RowButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .opacity(configuration.isPressed ? 0.55 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
            .contentShape(.hoverEffect, .rect(cornerRadius: 10))
            .hoverEffect(.highlight)
    }
}

/// Keep Undo available for seven seconds after a thread action.
struct UndoToast: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    struct Action: Identifiable {
        let id = UUID()
        let label: LocalizedStringResource
        let reverse: () async throws -> Void
    }
    @Binding var action: Action?
    let failed: (Error) -> Void

    var body: some View {
        if let current = action {
            HStack(spacing: 14) {
                Text(current.label).font(.subheadline.weight(.medium)).foregroundStyle(Color.textPrimary)
                Button("Undo") {
                    let reverse = current.reverse
                    action = nil
                    Task {
                        do { try await reverse(); Haptics.tap() } catch { failed(error); Haptics.warning() }
                    }
                }
                .font(.subheadline.weight(.semibold))
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(.rect)
                .foregroundStyle(Color.unreadDot)
            }
            .padding(.horizontal, 18)
            .glassSurface(cornerRadius: 22, interactive: false)
            .transition(.move(edge: .bottom).combined(with: .opacity))
            .task(id: current.id) {
                do { try await Task.sleep(for: .seconds(7)) } catch { return }
                if action?.id == current.id { withAnimation(reduceMotion ? nil : .smooth(duration: 0.26)) { action = nil } }
            }
            .accessibilityElement(children: .contain)
            .onAppear { AccessibilityNotification.Announcement(String(localized: current.label)).post() }
        }
    }
}

/// A message that matched a search: its thread, and the excerpt with the match emphasised.
struct MessageHitRow: View {
    let title: String
    let excerpt: String
    let fromAgent: Bool
    let query: String

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 6) {
                Image(systemName: fromAgent ? "sparkle" : "person.fill")
                    .font(.caption)
                    .foregroundStyle(Color.textTertiary)
                Text(title).font(.body.weight(.medium)).foregroundStyle(Color.textSecondary).lineLimit(1)
            }
            Text(highlighted).font(.body).foregroundStyle(Color.textPrimary).lineLimit(3)
        }
        .accessibilityElement(children: .combine)
    }

    private var highlighted: AttributedString {
        // Excerpts are raw Markdown; drop the markers so they read as text.
        let plain = excerpt.replacingOccurrences(of: "\n", with: " ")
            .replacingOccurrences(of: "**", with: "")
            .replacingOccurrences(of: "__", with: "")
            .replacingOccurrences(of: "`", with: "")
        var text = AttributedString(plain)
        let needle = query.trimmingCharacters(in: .whitespaces)
        if !needle.isEmpty, let range = text.range(of: needle, options: .caseInsensitive) {
            text[range].font = .callout.weight(.semibold)
            text[range].backgroundColor = Color.attention.opacity(0.18)
        }
        return text
    }
}

/*
 * Threads waiting on an approval on a paired computer you aren't looking at.
 * Opening one makes that computer the active one.
 */
private struct OtherComputersSection: View {
    @Environment(Workspace.self) private var workspace
    let open: (UUID, String) -> Void

    private var items: [(host: PairedHost, thread: ChatThread, approval: Approval)] {
        workspace.hosts.compactMap { host -> [(PairedHost, ChatThread, Approval)]? in
            guard let watcher = workspace.watchers[host.id] else { return nil }
            return watcher.pendingApprovals.compactMap { approval in
                guard let sessionID = watcher.latestRuns.values.first(where: { $0.id == approval.runId })?.sessionId,
                      let thread = watcher.thread(sessionID) else { return nil }
                return (host, thread, approval)
            }
        }.flatMap { $0 }
    }

    var body: some View {
        if !items.isEmpty {
            Section {
                ForEach(items, id: \.approval.id) { item in
                    Button { open(item.host.id, item.thread.id) } label: {
                        HStack(alignment: .firstTextBaseline, spacing: 10) {
                            Image(systemName: "hand.raised.fill").font(.subheadline).foregroundStyle(Color.attention)
                            VStack(alignment: .leading, spacing: 3) {
                                Text(item.host.name).font(.subheadline.weight(.medium)).foregroundStyle(Color.textMuted)
                                Text(item.thread.title.isEmpty ? String(localized: "Untitled conversation") : item.thread.title)
                                    .font(.body.weight(.medium)).foregroundStyle(Color.textPrimary).lineLimit(2)
                                Text(verbatim: item.approval.isQuestion ? item.approval.headline : RequestSummary(item.approval).text).font(.subheadline).foregroundStyle(Color.textSecondary).lineLimit(1)
                            }
                            Spacer(minLength: 0)
                            Image(systemName: "arrow.left.arrow.right").font(.caption).foregroundStyle(Color.textTertiary)
                                .accessibilityHidden(true)
                        }
                        .contentShape(.rect)
                    }
                    .buttonStyle(RowButtonStyle())
                    .accessibilityHint(Text("Switches to \(item.host.name) and opens the conversation."))
                    .listRowInsets(EdgeInsets(top: 14, leading: WorkspaceLayout.gutter, bottom: 14, trailing: WorkspaceLayout.gutter))
                    .listRowBackground(Color.screen)
                    .listRowSeparatorTint(Color.hairline)
                }
            } header: {
                SectionDivider(label: "On your other computers")
            }
        }
    }
}
