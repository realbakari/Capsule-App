import SwiftUI

/*
 * A channel, or one of its threads: what was said, what its agents wait for you to
 * decide, and a box to write in. A message's replies are one tap away and never in
 * the feed, so the feed stays the length of what was started.
 */
struct ChannelScreen: View {
    @Environment(Workspace.self) private var workspace
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    let place: ChannelPlace
    /// Nothing was opened over it.
    let isOnTop: Bool
    /// Opens a thread of the channel, or the conversation an agent works in.
    let open: (OpenPlace) -> Void
    @State private var showDetails = false
    @State private var changes: TurnChoice?
    @State private var error: String?
    /// Where the person had read to when it opened. What came after is new until they write.
    @State private var readTo: Int?
    /// The thread opened last, and the newest reply of each when it was left.
    @State private var opened: Int?
    @State private var repliesRead: [Int: Int] = [:]
    /// The message at the top when earlier ones were asked for.
    @State private var reading: Int?
    @State private var openedFile: OpenedFile?
    /// Whose task was opened again, until the message box has the name.
    @State private var beginning: String?
    @State private var position = ScrollPosition(edge: .bottom)
    @State private var nearBottom = true
    @State private var dragging = false

    private struct TurnChoice: Identifiable { let id: String; let threadID: String }

    private var summary: ChannelSummary? { workspace.channel(place.channelID) }
    private var page: ChannelPage? { workspace.channelPages[place.channelID] }
    private var messages: [ChannelMessage]? { place.root == nil ? page?.posts : workspace.channelThreads[place] }

    var body: some View {
        Group {
            if let summary { content(summary) }
            else if workspace.isConnected, !workspace.channelsLoaded {
                ProgressView("Loading channel…").frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.screen)
            } else {
                ContentUnavailableView("Channel not found", systemImage: "number", description: Text("It may have been deleted on your computer."))
                    .background(Color.screen)
            }
        }
        .navigationTitle(place.root == nil ? Text(verbatim: "#\(summary?.channel.name ?? "")") : Text("Thread"))
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            workspace.watch(place)
            markRepliesRead()
        }
        .onDisappear { workspace.unwatch(place) }
    }

    private func content(_ summary: ChannelSummary) -> some View {
        let channel = summary.channel, asks = workspace.approvals(in: place)
        return ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if place.root == nil, let page, page.more, page.posts.count < ChannelPage.most {
                    Button { reading = page.posts.first?.seq; workspace.readEarlier(place) } label: {
                        Group { if reading != nil, workspace.channelError == nil { ProgressView() } else { Text("Show earlier messages") } }
                            .frame(maxWidth: .infinity, minHeight: 44).contentShape(.rect)
                    }
                    .font(.subheadline.weight(.medium)).foregroundStyle(Color.textSecondary)
                    .buttonStyle(.plain).disabled(!workspace.isConnected)
                }
                if let messages {
                    ForEach(ChannelFeed.rows(messages, readTo: place.root == nil ? readTo : nil)) { row in
                        VStack(alignment: .leading, spacing: 0) {
                            if let day = row.day { FeedDivider(text: Text(verbatim: day), tint: .textMuted) }
                            if row.isFirstNew { FeedDivider(text: Text("New"), tint: .attention) }
                            ChannelMessageView(message: row.message, channel: channel, joined: row.joined, isRoot: row.message.seq == place.root,
                                               news: hasNews(row.message), openReplies: place.root == nil ? { openRoot(row.message.seq) } : nil,
                                               openChanges: { changes = TurnChoice(id: $0, threadID: $1) }, openFile: openFile, openThread: openThread, sendBack: sendBack, act: act)
                        }
                    }
                    if messages.isEmpty { start(channel) }
                } else if let problem = workspace.channelError, workspace.isConnected {
                    ContentUnavailableView {
                        Label("Couldn’t load this channel", systemImage: "number")
                    } description: { Text(verbatim: problem) } actions: { Button("Try again") { workspace.channelsChanged() } }
                } else if workspace.isConnected {
                    ProgressView("Loading channel…").frame(maxWidth: .infinity).padding(.vertical, 60)
                } else {
                    ContentUnavailableView("Not saved on this device", systemImage: "wifi.slash", description: Text("This loads when your computer can be reached."))
                }
                ForEach(asks, id: \.approval.id) { member, approval in
                    Group {
                        if approval.isQuestion { QuestionCard(approval: approval, runIsLive: true, model: workspace.model(for: member.sessionId)) }
                        else { ApprovalCard(approval: approval, runIsLive: true) }
                    }
                    .padding(.top, 14)
                }
            }
            .scrollTargetLayout()
            .padding(.horizontal, WorkspaceLayout.gutter)
            .padding(.vertical, 16)
            .frame(maxWidth: 760)
            .frame(maxWidth: .infinity)
        }
        .scrollPosition($position)
        .defaultScrollAnchor(.bottom, for: .initialOffset)
        .defaultScrollAnchor(nearBottom && !dragging ? .bottom : nil, for: .sizeChanges)
        .onScrollPhaseChange { _, phase in dragging = phase == .tracking || phase == .interacting }
        .onScrollGeometryChange(for: Bool.self) { $0.visibleRect.maxY >= $0.contentSize.height - 60 } action: { _, near in nearBottom = near }
        .onChange(of: End(message: messages?.last?.seq, asks: asks.count), initial: true) { before, now in
            guard nearBottom || before.message == nil else { return }
            position.scrollTo(edge: .bottom)
            // Once more when the rows and cards have measured their text.
            Task {
                try? await Task.sleep(for: .milliseconds(150))
                guard !dragging else { return }
                // Said here too: with large text the first sizes say "not at the end", and nothing corrects them until a scroll.
                nearBottom = true
                position.scrollTo(edge: .bottom)
            }
        }
        // Stay on the message that was at the top; the earlier ones are above it.
        .onChange(of: messages?.first?.seq) { if let reading { position.scrollTo(id: reading, anchor: .top) }; reading = nil }
        .overlay(alignment: .bottom) { JumpToEnd(shown: !nearBottom, waiting: asks.first?.approval, action: jumpToEnd) }
        .scrollDismissesKeyboard(.interactively)
        .scrollEdgeEffectHidden(true, for: .top)
        .background { Color.screen.ignoresSafeArea() }
        .modifier(TextLinks())
        .environment(\.openRef, OpenRef { root in if root != place.root { openRoot(root) } })
        .safeAreaInset(edge: .top, spacing: 0) { CoveredBanner() }
        .safeAreaInset(edge: .bottom, spacing: 0) { foot(summary) }
        .toolbar {
            if place.root == nil {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Channel details", systemImage: "info.circle") { showDetails = true }
                }
            } else {
                ToolbarItem(placement: .subtitle) { Text(verbatim: "#\(channel.name)").font(.caption).foregroundStyle(Color.textMuted) }
            }
        }
        .sheet(isPresented: $showDetails) {
            ChannelDetails(summary: summary, page: page, error: $error, act: act) { showDetails = false; openRoot($0) } openThread: { showDetails = false; openThread($0) }
        }
        .sheet(item: $changes) { DiffView(runID: $0.id, threadID: $0.threadID) }
        .sheet(item: $openedFile) { file in
            NavigationStack {
                FilePreviewView(projectID: file.projectID, path: file.ref.path, threadID: file.threadID, root: file.root, line: file.ref.line)
                    .toolbar { ToolbarItem(placement: .cancellationAction) { Button(role: .close) { openedFile = nil } } }
            }
        }
        // "Deny and reply", or a comment on a change: it is written to the agent in its own conversation.
        .onChange(of: workspace.pendingInsert?.threadID) { _, id in
            if isOnTop, let id, channel.members.contains(where: { $0.sessionId == id }) { changes = nil; openThread(id) }
        }
        .onChange(of: messages == nil, initial: true) { _, missing in if !missing, readTo == nil { readTo = channel.seenTo ?? 0 } }
        // Also when the app comes back or is unlocked with the channel open.
        .task(id: Unread(count: summary.unread, mayTell: workspace.isWatching && workspace.canTalk && scenePhase == .active, shown: showsUnread(summary))) {
            if showsUnread(summary) { await workspace.markChannelSeen(place.channelID) }
        }
    }

    private struct End: Equatable { let message: Int?; let asks: Int }
    private struct Unread: Equatable { let count: Int; let mayTell, shown: Bool }

    /// Whether what is unread is on screen: the end of the feed, or in a thread, nothing but its own replies.
    private func showsUnread(_ summary: ChannelSummary) -> Bool {
        guard isOnTop, nearBottom, let messages else { return false }
        return place.root == nil || messages.count { $0.seq > summary.channel.seenTo ?? 0 && !$0.isMine } >= summary.unread
    }

    private func openRoot(_ root: Int) {
        opened = root
        open(.channel(ChannelPlace(channelID: place.channelID, root: root)))
    }
    private func openThread(_ id: String) { open(.thread(id)) }

    private func hasNews(_ message: ChannelMessage) -> Bool {
        guard let last = message.lastReply, last.from != "you", let readTo else { return false }
        return last.seq > max(readTo, repliesRead[message.seq] ?? 0)
    }
    /// Back from a thread: what it showed has been read.
    private func markRepliesRead() {
        guard let opened else { return }
        repliesRead[opened] = workspace.channelThreads[ChannelPlace(channelID: place.channelID, root: opened)]?.last?.seq
        self.opened = nil
    }

    private func jumpToEnd() {
        nearBottom = true
        withAnimation(reduceMotion ? nil : .snappy) { position.scrollTo(edge: .bottom) }
    }

    /// A file an agent names is in that agent's project.
    private func openFile(_ ref: FileRef, _ member: ChannelMember) {
        guard let projectID = workspace.thread(member.sessionId)?.projectId ?? member.projectId else { return }
        if let found = FileRef.locate(ref.path, ownFolder: workspace.ownFolder(threadID: member.sessionId), project: workspace.project(projectID)?.workingDirectory) {
            openedFile = OpenedFile(projectID: projectID, ref: FileRef(path: found.path, line: ref.line, name: ref.name), root: found.root, threadID: member.sessionId)
        } else {
            error = String(localized: "\(ref.path) is outside this conversation's project, so it can't be opened from your phone.")
        }
    }

    private func start(_ channel: Channel) -> some View {
        VStack(spacing: 10) {
            HStack(spacing: 6) { ForEach(channel.members.prefix(5)) { ChannelFace(name: $0.name, channel: channel, size: 34) } }
            Text(verbatim: "#\(channel.name)").font(.title3.weight(.semibold)).foregroundStyle(Color.textPrimary)
            if let first = channel.members.first {
                Text("Name an agent to give it something to do, such as @\(first.name).").font(.subheadline).foregroundStyle(Color.textSecondary)
            } else {
                Text("Add an agent on your computer to have work done here.").font(.subheadline).foregroundStyle(Color.textSecondary)
            }
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
        .padding(.vertical, 60)
    }

    /// Who is at work, why the channel waits, and the message box.
    private func foot(_ summary: ChannelSummary) -> some View {
        let working = summary.working(in: place.root)
        return VStack(spacing: 8) {
            if let error { ErrorStrip(message: error) { self.error = nil } }
            if summary.channel.endedAt != nil {
                note(Text("This channel is archived. Its agents get no turns from it."))
            } else {
                if let paused = summary.channel.paused {
                    note(Text(verbatim: paused), "Continue") { act(.proceed) }
                } else if !summary.stalled.isEmpty {
                    note(Text("\(summary.stalled.formatted(.list(type: .and))) stopped before finishing."), "Try again") { act(.retry) }
                }
                // It stops the whole channel, so a thread does not offer it.
                if !working.isEmpty, !workspace.isOutOfTouch {
                    let busy = working.contains { summary.states[$0.sessionId] != "needs-you" }
                    note(Text(ChannelWords.working(working, summary.states)).foregroundStyle(busy ? Color.textSecondary : Color.attention),
                         place.root != nil ? nil : working.count > 1 ? "Stop everyone" : "Stop", pulse: busy) { act(.stop) }
                }
                if workspace.mayTalk {
                    ChannelComposer(channel: summary.channel, place: place, thread: place.root == nil ? [] : messages ?? [], beginning: $beginning) {
                        readTo = .max
                        jumpToEnd()
                    } failed: { error = $0 }
                        .id(place)
                } else {
                    note(workspace.mayControl ? Text("Update Capsule on your computer to write here.") : Text("This device can read but not write."))
                }
            }
        }
        .padding(.horizontal, WorkspaceLayout.gutter)
        .padding(.top, 8)
        .padding(.bottom, 8)
        .frame(maxWidth: 760)
        .frame(maxWidth: .infinity)
        .animation(reduceMotion ? nil : .snappy(duration: 0.25), value: working)
        .animation(reduceMotion ? nil : .snappy(duration: 0.25), value: error)
        .background {
            // Full behind the lines above the box, which have no ground of their own.
            VStack(spacing: 0) {
                LinearGradient(colors: [.clear, Color.screen], startPoint: .top, endPoint: .bottom).frame(height: 20)
                Color.screen
            }
                .padding(.top, -20).ignoresSafeArea(edges: .bottom).allowsHitTesting(false)
        }
    }

    private func note(_ text: Text, _ label: LocalizedStringKey? = nil, pulse: Bool = false, action: @escaping () -> Void = {}) -> some View {
        HStack(spacing: 8) {
            if pulse { WorkingPulse() }
            text.fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 8)
            if let label, workspace.mayTalk {
                Button(label, action: action).fontWeight(.semibold).foregroundStyle(Color.textPrimary).buttonStyle(InlineButtonStyle()).disabled(!workspace.canTalk)
            }
        }
        .font(.subheadline)
        .foregroundStyle(Color.textSecondary)
        .padding(.horizontal, 8)
        .frame(minHeight: 28)
    }

    private func act(_ op: ChannelOp) { Task { await apply(op) } }

    @discardableResult private func apply(_ op: ChannelOp) async -> Bool {
        error = nil
        do { try await workspace.change(place.channelID, op); Haptics.selection(); return true }
        catch { self.error = error.localizedDescription; Haptics.warning(); return false }
    }

    private func sendBack(_ message: ChannelMessage, begin: String) {
        Task { if await apply(.task(message.seq, done: false)) { beginning = begin } }
    }
}

/// How messages follow one another: one author's within five minutes read as one block, and each day begins under its name.
nonisolated enum ChannelFeed {
    struct Row: Identifiable, Equatable {
        let message: ChannelMessage
        var joined = false
        var day: String?
        var isFirstNew = false
        var id: Int { message.seq }
    }

    static func rows(_ messages: [ChannelMessage], readTo: Int?) -> [Row] {
        let firstNew = readTo.flatMap { read in read == 0 ? nil : messages.first { $0.seq > read && !$0.isMine }?.seq }
        var before: ChannelMessage?
        return messages.map { message in
            var row = Row(message: message, isFirstNew: message.seq == firstNew)
            let date = Timestamp.date(message.createdAt)
            let last = before.flatMap { Timestamp.date($0.createdAt) }
            if let date, last.map({ !Calendar.current.isDate($0, inSameDayAs: date) }) ?? !Calendar.current.isDateInToday(date) { row.day = label(date) }
            if let before, let date, let last, row.day == nil, !row.isFirstNew {
                row.joined = before.from == message.from && !message.isNotice && before.task == nil && message.task == nil
                    && (before.replies ?? 0) == 0 && date.timeIntervalSince(last) < 5 * 60
            }
            before = message
            return row
        }
    }

    private static func label(_ date: Date) -> String {
        if Calendar.current.isDateInToday(date) { return String(localized: "Today") }
        if Calendar.current.isDateInYesterday(date) { return String(localized: "Yesterday") }
        return date.formatted(.dateTime.weekday(.wide).day().month())
    }
}

private struct FeedDivider: View {
    let text: Text
    let tint: Color
    @Environment(\.displayScale) private var scale

    var body: some View {
        HStack(spacing: 10) {
            Rectangle().fill(Color.hairline).frame(height: 1 / scale)
            text.font(.footnote.weight(.semibold)).foregroundStyle(tint).fixedSize()
            Rectangle().fill(Color.hairline).frame(height: 1 / scale)
        }
        .padding(.top, 18)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

/// Goes to the thread of a message another one points to.
struct OpenRef {
    let go: (Int) -> Void
}
extension EnvironmentValues {
    @Entry var openRef: OpenRef? = nil
}
