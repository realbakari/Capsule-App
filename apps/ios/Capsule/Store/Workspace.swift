import Foundation
import Network
import Observation
import SwiftUI

/*
 * Everything the app knows about the paired computer, and the one place
 * that talks to it.
 *
 * Reads come back as a fresh snapshot whenever the connection becomes ready,
 * so nothing missed while offline is stitched together from events. Writes
 * (send, stop, approve) go straight to the computer and are never queued for
 * later: if the connection is down, the user is told and decides again.
 */
@Observable
final class Workspace {
    private(set) var hosts: [PairedHost] = []
    private(set) var activeHostID: UUID?
    private(set) var connectionState: ConnectionState = .idle
    private(set) var grantedScopes: [String] = []

    private(set) var projects: [Project] = []
    private(set) var threads: [ChatThread] = []
    private(set) var latestRuns: [String: Run] = [:]
    private(set) var pendingApprovals: [Approval] = []
    var channels: [ChannelSummary] = []
    /// The feeds and threads opened since the app started, by place.
    var channelPages: [String: ChannelPage] = [:]
    var channelThreads: [ChannelPlace: [ChannelMessage]] = [:]
    /// What is attached to a message not sent yet. Its words are in `Drafts`.
    var channelFiles: [ChannelPlace: [PendingAttachment]] = [:]
    var channelError: String?
    /// What is on screen of them, and how far back.
    @ObservationIgnored var watchedPlaces: [ChannelPlace: Watched] = [:]
    /// The list was read from this computer since it was chosen, so a channel that isn't in it is gone.
    var channelsLoaded = false
    @ObservationIgnored let channelsReading = OneAtATime()
    @ObservationIgnored var sampleMessages: [ChannelMessage] = []
    private(set) var lastSynced: Date?
    private(set) var isSyncing = false
    var syncError: String?
    /// Why a pin, rename or archive didn't happen; shown over the thread list.
    var actionError: String?
    /// The last pin, rename or archive, offered back for a few seconds over the thread list.
    var undo: UndoToast.Action?
    /// The lists were read since this connection came up, so a thread missing from them is gone.
    private(set) var isCaughtUp = false

    /// Threads on screen, one per window, so notifications skip what the user is reading.
    private(set) var visibleThreadIDs: Set<String> = []
    /// False once the app leaves the screen or the phone locks: an open thread isn't being read then.
    private(set) var isForeground = false
    /// Someone can read what's on screen.
    var isWatching: Bool { isForeground && !AppLock.shared.isLocked }
    func isVisible(_ threadID: String?) -> Bool { isWatching && threadID.map(visibleThreadIDs.contains) == true }
    /// Coming back shows the open threads again, so what they did meanwhile is read.
    func setForeground(_ foreground: Bool) {
        if foreground, !isForeground { returned = .now }
        isForeground = foreground
        if foreground { markVisibleViewed() }
    }
    func lockChanged() { if isWatching { markVisibleViewed() } }
    private func markVisibleViewed() {
        // One marked unread by hand stays so until it's opened again.
        for id in visibleThreadIDs where isVisible(id) && !isHeldUnread(id) && latestRuns[id]?.status.isLive == false { markViewed(id) }
    }
    /// How many views show each: turning the phone puts up the new one before the old one goes.
    @ObservationIgnored private var showing: [String: Int] = [:]
    func show(_ threadID: String) { showing[threadID, default: 0] += 1; visibleThreadIDs.insert(threadID) }
    func hide(_ threadID: String) {
        let left = (showing[threadID] ?? 1) - 1
        showing[threadID] = left > 0 ? left : nil
        guard left <= 0 else { return }
        visibleThreadIDs.remove(threadID)
        threadModels[threadID]?.trim()
        recentlyOpen.removeAll { $0 == threadID }
        recentlyOpen.append(threadID)
        // The sample's conversations exist nowhere else.
        guard !isSample else { return }
        // The ones left longest ago go, unless something in them exists only here.
        for old in recentlyOpen.dropLast(Self.keptOpen) where !visibleThreadIDs.contains(old) && threadModels[old]?.isIdle != false {
            threadModels[old] = nil
            recentlyOpen.removeAll { $0 == old }
        }
    }
    /// Conversations left, longest ago first.
    @ObservationIgnored private var recentlyOpen: [String] = []
    /// How many stay in memory, so going back to one is instant.
    nonisolated static let keptOpen = 8
    /// When each conversation was last read here, until the computer has heard. A computer that
    /// can't be told, or an older one, leaves it here for good.
    var lastViewed: [String: String] = [:]
    /// The models each running agent offers, as last reported.
    var modelCatalogs: [String: ModelCatalog] = [:]
    /// The computer's "Follow-ups" setting: whether a message sent during a turn goes into it.
    var steersByDefault = true
    /// The agent new conversations run on when neither the person nor the project names one.
    var defaultAgentID: String?
    /// What the sample project's Git looks like after a commit or a push made in it.
    var sampleGit: GitStatus?
    /// Set when the "while you were away" brief is dismissed; cleared when the app leaves again.
    var briefDismissed = false
    /// When the app last came back on screen; the brief stops there.
    @ObservationIgnored private(set) var returned: Date?

    @ObservationIgnored private var connection: Connection?
    @ObservationIgnored private var listener: Task<Void, Never>?
    @ObservationIgnored private var threadModels: [String: ThreadModel] = [:]
    @ObservationIgnored private var cachedMessages: [String: [ChatMessage]] = [:]
    @ObservationIgnored private let pathMonitor = NWPathMonitor()
    /// The network this device is on, as far as finding a computer goes.
    private struct Network: Equatable { var mobileData = false; var gateways: [NWEndpoint] = [] }
    @ObservationIgnored private var network = Network()
    @ObservationIgnored private let savePacer = Pacer(pause: .seconds(2))
    /// When the lists were last read from this computer, since the app started.
    @ObservationIgnored private var lastRead: Date?
    /// Approvals answered since the lists were first read; one of them in a list read earlier is out of date.
    @ObservationIgnored private var settledApprovals: Set<String> = []
    @ObservationIgnored let notifier = Notifier()
    @ObservationIgnored let liveActivities = LiveActivities()
    @ObservationIgnored let widgetPublisher = WidgetPublisher()
    /// Disconnects some time after the app leaves; cancelled when it comes back.
    @ObservationIgnored var graceTimer: Task<Void, Never>?
    /// The latest step of each live turn, for the Live Activity, whether or not its thread is open.
    @ObservationIgnored var liveSteps: [String: String] = [:]

    init(preview: Bool = false) {
        guard !preview else { return }
        reviewComments = DraftFiles.loadNotes()
        Task.detached(priority: .background) { DraftFiles.prune() }
        hosts = Persistence.loadHosts()
        RetiredPreferences.clear()
        activeHostID = Persistence.activeHostID().flatMap { id in hosts.first { $0.id == id }?.id } ?? hosts.first?.id
        lastViewed = Persistence.lastViewed()
        restoreSnapshot()
        pathMonitor.pathUpdateHandler = { [weak self] path in
            guard path.status == .satisfied else { return }
            let now = Network(mobileData: path.usesInterfaceType(.cellular) && !path.usesInterfaceType(.wifi) && !path.usesInterfaceType(.wiredEthernet), gateways: path.gateways)
            Task { @MainActor in await self?.networkIs(now) }
        }
        pathMonitor.start(queue: .global(qos: .utility))
    }

    // MARK: Derived state

    var activeHost: PairedHost? { hosts.first { $0.id == activeHostID } }
    var isConnected: Bool { if case .ready = connectionState { true } else { false } }
    /// Trying and failing, not just between connections: what was running may have ended since.
    var isOutOfTouch: Bool { !isSample && !isConnected && (lastConnectionProblem != nil || connectionState == .unauthorized) }
    /// This device has no network at all, which is not the computer's doing.
    var isDeviceOffline: Bool {
        if case .waiting(_, let reason) = connectionState { reason == Connection.noNetwork } else { false }
    }
    /// The computer no longer has this thread; false while that isn't known.
    func isMissing(_ threadID: String) -> Bool { (isSample || (isConnected && isCaughtUp)) && thread(threadID) == nil }
    /// Whether this pairing may send, stop and answer, connected or not. The
    /// message box stays usable on it while the connection comes back.
    var mayControl: Bool {
        if isSample { return true }
        if isConnected { return grantedScopes.contains("control") || grantedScopes.contains("write") }
        return activeHost?.canControl == true
    }
    /// Whether a write can go out now.
    var canControl: Bool { isSample || (isConnected && mayControl) }

    // MARK: Sample workspace

    /// A local, made-up workspace for trying the app without a computer.
    private(set) var isSample = false

    func startSample() {
        // Nothing from a paired computer may land among the made-up conversations.
        let old = dropConnection()
        Task { await old?.stop(); await stopWatchers() }
        clearData()
        isSample = true
        projects = SampleData.projects
        threads = SampleData.threads
        latestRuns = Dictionary(uniqueKeysWithValues: SampleData.runs.map { ($0.sessionId, $0) })
        pendingApprovals = [SampleData.approval]
        channels = [SampleData.channel]
        showSampleChannel(SampleData.channelMessages)
        lastSynced = .now
        // Show the brief as if you'd stepped away an hour ago.
        awaySince = Date.now.addingTimeInterval(-3600)
        briefDismissed = false
        publishWidget()
    }

    #if DEBUG
    /// States for checking screens. In memory: nothing is saved, and nothing is contacted.
    func showFixture(_ name: String) {
        let model = model(for: SampleData.testsThread)
        switch name {
        case "question", "question-photo":
            var question = SampleData.approval
            question.details = .object(["questions": .array([
                .object(["id": .string("zone"), "header": .string("Time zones"), "question": .string("Which time zone should the date tests use?"), "allowOther": .bool(true),
                         "options": .array([.object(["label": .string("UTC"), "description": .string("The same everywhere, on every machine.")]),
                                            .object(["label": .string("The device's own"), "description": .string("Closer to what people see.")])])]),
                .object(["id": .string("scope"), "question": .string("Which suites should change?"), "multiSelect": .bool(true), "allowOther": .bool(true),
                         "options": .array([.object(["label": .string("DateTests")]), .object(["label": .string("ForecastTests")])])]),
            ])])
            pendingApprovals = [question]
            if name == "question-photo" {
                let drawn = UIGraphicsImageRenderer(size: CGSize(width: 640, height: 480)).image { context in
                    UIColor.systemTeal.setFill(); context.fill(CGRect(x: 0, y: 0, width: 640, height: 480))
                }
                var photo = PendingAttachment(name: "Photo.jpg", mimeType: "image/jpeg", data: drawn.jpegData(compressionQuality: 0.8) ?? Data(), preview: drawn)
                photo.uploaded = MessageAttachment(name: photo.name, path: "sample/Photo.jpg")
                model.answersInProgress[question.id] = .init(index: 0, drafts: ["zone": .init(photos: [photo])])
            }
        case "risky":
            var risky = SampleData.approval
            risky.reason = "The cache is stale."
            risky.details = .object(["kind": .string("execute"), "rawInput": .object(["command": .string("sudo rm -rf ~/Library/Caches/weather-app")])])
            pendingApprovals = [risky]
        case "many":
            // Two requests at once, one of them long, beside a failure and a running turn.
            var long = SampleData.approval
            long.details = .object(["kind": .string("execute"), "rawInput": .object(["command": .string(
                (1...16).map { "npm test -- dates --shard=\($0)/16 --reporter=verbose" }.joined(separator: " &&\n"))])])
            var edit = Approval(id: "sample-second", runId: long.runId, agentId: "claude", agentName: "Claude Code", action: "Edit a file",
                                target: "~/Projects/weather-app/Sources/Dates/DayBoundary.swift", reason: "", status: .pending, createdAt: long.createdAt)
            edit.createdAt = Date.now.formatted(.iso8601)
            edit.details = .object(["kind": .string("edit")])
            pendingApprovals = [edit, long]
            latestRuns[SampleData.docsThread]?.status = .failed
            latestRuns[SampleData.docsThread]?.error = "The agent lost its connection to the provider."
            latestRuns[SampleData.weatherThread]?.status = .running
        case "working":
            loadSample(model)
            remember(SampleData.approval, .once)
            pendingApprovals = []
            if var run = latestRuns[model.threadID] {
                run.status = .running
                run.updatedAt = Date.now.formatted(.iso8601)
                latestRuns[model.threadID] = run
                model.apply(run: run)
                model.apply(event: RunEvent(id: "sample-running", runId: run.id, timestamp: "t9", type: "tool", message: "",
                                            data: .object(["toolCallId": .string("sample-running"), "status": .string("in_progress"), "kind": .string("execute"),
                                                           "title": .string("npm test -- dates --reporter=verbose --coverage")])))
            }
        case "goal", "goal-blocked", "goal-met":
            loadSample(model)
            pendingApprovals = []
            let ended = name != "goal"
            if var run = latestRuns[model.threadID] {
                run.status = ended ? .completed : .running
                run.updatedAt = Date.now.formatted(.iso8601)
                run.completedAt = ended ? run.updatedAt : nil
                latestRuns[model.threadID] = run
                model.apply(run: run)
                model.apply(event: RunEvent(id: "sample-goal", runId: run.id, timestamp: run.updatedAt, type: "goal", message: "Checked the goal: not met yet",
                                            data: .object(["reason": .string("Two date tests still fail in Kiritimati.")])))
            }
            if let index = threads.firstIndex(where: { $0.id == model.threadID }) {
                threads[index].goal = ThreadGoal(objective: "Every date test passes in every time zone, including the days the clocks change.",
                                                 status: name == "goal" ? .active : name == "goal-met" ? .complete : .blocked, checks: 1,
                                                 lastCheck: name == "goal" ? "Two date tests still fail in Kiritimati." : name == "goal-met" ? "All 48 tests pass." : "The test server can't be reached from here.")
            }
            model.apply(message: ChatMessage(id: "sample-goal-prompt", sessionId: model.threadID, role: .user,
                                             content: "/goal Every date test passes in every time zone, including the days the clocks change.", createdAt: Date.now.formatted(.iso8601)))
        case "visual":
            pendingApprovals = []
            if var run = latestRuns[model.threadID] { run.status = .completed; run.completedAt = run.updatedAt; latestRuns[model.threadID] = run; model.apply(run: run) }
            model.apply(message: ChatMessage(id: "sample-visual", sessionId: model.threadID, role: .assistant, content: SampleData.visualReply, createdAt: Date.now.formatted(.iso8601)))
        case "held":
            model.apply(followUps: FollowUps(queue: [QueuedPrompt(id: "q1", content: "Then update the changelog.", createdAt: SampleData.approval.createdAt,
                                                                  attachments: [MessageAttachment(name: "notes.md", path: "sample/notes.md", size: 320, mimeType: "text/markdown", thumbnail: nil)]),
                                                     QueuedPrompt(id: "q2", content: "And run the full suite once more.", createdAt: SampleData.approval.createdAt)],
                                             held: "Paused after the turn was stopped."))
            pendingApprovals = []
            if var run = latestRuns[model.threadID] { run.status = .cancelled; run.completedAt = run.updatedAt; latestRuns[model.threadID] = run }
        case "limit", "unanswered", "interrupted":
            // The latest turn stopped on the provider's allowance, or ended without a reply.
            loadSample(model)
            pendingApprovals = []
            if var run = latestRuns[model.threadID] {
                run.status = name == "limit" ? .failed : name == "interrupted" ? .cancelled : .completed
                run.prompt = "The date tests fail around midnight. Can you fix them?"
                if name != "limit" { run.hasResult = false }
                run.error = name == "limit" ? "Usage limit reached. Try again in 2 hours." : name == "interrupted" ? "Interrupted when Capsule last quit" : nil
                run.completedAt = Date.now.formatted(.iso8601); run.updatedAt = run.completedAt ?? run.updatedAt
                latestRuns[model.threadID] = run
                model.apply(run: run)
            }
        case "replies":
            // A picture in the project, text that reads from the right, and a reply cut short.
            let thread = SampleData.docsThread
            loadSample(self.model(for: thread))
            var reply = ChatMessage(id: "replies", sessionId: thread, role: .assistant, content:
                "The chart is ready.\n\n![Hourly forecast](out/hourly.png)\n\nהבדיקות עברו, ואפשר לפרוס את הגרסה.\n\n- הקובץ `Forecast.swift` השתנה\n- נוספה בדיקה אחת",
                                    createdAt: Date.now.formatted(.iso8601))
            reply.contentTruncated = true
            self.model(for: thread).apply(message: reply)
        case "empty", "noprojects":
            threads = []; latestRuns = [:]; pendingApprovals = []
            if name == "noprojects" { projects = [] }
            // The list only calls itself empty while connected.
            connectionState = .ready(scopes: ["control"])
        case "links":
            let thread = SampleData.docsThread
            loadSample(self.model(for: thread))
            self.model(for: thread).apply(message: ChatMessage(id: "links", sessionId: thread, role: .assistant, content:
                "[Preview the page](http://localhost:3000/)\n\n[See the docs](shortcuts://run-shortcut?name=Example)", createdAt: Date.now.formatted(.iso8601)))
        case "computers":
            isSample = false
            func paired(_ name: String, _ address: String, days: Double, scopes: [String] = ["control"]) -> PairedHost {
                PairedHost(id: UUID(), name: name, host: address, port: 51102, fingerprint: "sample", usesTLS: true, scopes: scopes,
                           pairedAt: .now.addingTimeInterval(-20 * 86_400), expiresAt: .now.addingTimeInterval(days * 86_400))
            }
            hosts = [paired("Old laptop", "192.168.1.31", days: -2), paired("Travel laptop", "192.168.1.22", days: 3, scopes: ["read"]),
                     paired("Office", "192.168.1.40", days: -9), paired("Studio", "192.168.1.20", days: 60)]
            activeHostID = hosts[3].id
            Task {
                try? await Task.sleep(for: .seconds(2))
                computerVersion = "0.16.0"
                connectionState = .ready(scopes: ["control"])
            }
        case "untrusted", "network", "offline":
            isSample = false
            hosts = [PairedHost(id: UUID(), name: "Studio", host: "192.168.1.20", port: 51102, fingerprint: "sample", usesTLS: true, scopes: ["control"],
                                pairedAt: .now, expiresAt: .now.addingTimeInterval(86_400))]
            activeHostID = hosts[0].id
            Task {
                // After the app's own attempt, which finds no token and stops.
                try? await Task.sleep(for: .seconds(2))
                lastConnectionProblem = "Your computer didn't answer."
                localNetworkBlocked = name == "network"
                connectionState = name == "untrusted" ? .untrusted
                    : .waiting(retryAt: .now.addingTimeInterval(60), reason: name == "offline" ? Connection.noNetwork : "Your computer didn't answer.")
            }
        default: break
        }
    }
    #endif

    func endSample() {
        guard isSample else { return }
        isSample = false
        clearData()
        restoreSnapshot()
        reconcileActivities()
        publishWidget(now: true)
        connect()
    }

    private func loadSample(_ model: ThreadModel) {
        model.replaceMessages(MessagePage(messages: SampleData.messages(for: model.threadID), hasMore: false))
        let runs = SampleData.runs.filter { $0.sessionId == model.threadID }.map { latestRuns[$0.sessionId]?.id == $0.id ? latestRuns[$0.sessionId]! : $0 }
        model.apply(runs: runs)
        for run in runs { model.setEvents(RunEventPage(events: SampleData.events(for: run.id), hasMore: false), for: run.id) }
    }

    func project(_ id: String) -> Project? { projects.first { $0.id == id } }

    /// The agent's last reply in a run, from the open thread or the saved copy.
    func cachedReply(threadID: String, runID: String) -> String? {
        let live = threadModels[threadID]?.messages ?? []
        let messages = !live.isEmpty ? live : cachedMessages[threadID] ?? (isSample ? SampleData.messages(for: threadID) : [])
        return messages.last { $0.role == .assistant && ($0.runId == runID || $0.runId == nil) }?.content
    }
    func thread(_ id: String) -> ChatThread? { threads.first { $0.id == id } }

    /// The request a conversation has waited on longest.
    func request(from thread: ChatThread) -> Approval? {
        guard let run = latestRuns[thread.id] else { return nil }
        return pendingApprovals.filter { $0.runId == run.id }.min { $0.createdAt < $1.createdAt }
    }

    /// What a row says under its title when the thread wants you.
    func news(of thread: ChatThread) -> ThreadNews? {
        guard let run = latestRuns[thread.id] else { return nil }
        return ThreadNews.of(pendingApprovals.filter { $0.runId == run.id }, failure: status(of: thread) == .failed ? run.error : nil)
    }

    func status(of thread: ChatThread) -> ThreadStatus {
        let run = latestRuns[thread.id]
        if pendingApprovals.contains(where: { approval in latestRuns[thread.id]?.id == approval.runId }) { return .needsApproval }
        if lastViewed[thread.id] == Self.markedUnread, run?.status.isLive != true { return .unread }
        guard let run else { return .idle }
        switch run.status {
        case .approvalRequired: return .needsApproval
        case .queued, .running, .waiting: return .working
        case .unknown: return .idle
        case .cancelled: return .stopped
        case .failed, .blocked, .completed:
            let finished = run.completedAt ?? run.updatedAt
            // A failure you've opened since has been seen; it no longer needs you.
            if let seen = seen(thread), seen >= finished { return .idle }
            if run.status != .completed { return .failed }
            // Work that finished before this device was paired isn't news, unless the computer says it's unread.
            if !(hasPhoneControls && thread.lastViewedAt != nil), let paired = activeHost?.pairedAt, let date = Timestamp.date(finished), date < paired { return .idle }
            return .unread
        }
    }

    /// Oldest first, so a late request goes last and nothing moves under a finger.
    func approvals(for model: ThreadModel) -> [Approval] {
        pendingApprovals.filter { model.runs[$0.runId] != nil || latestRuns[model.threadID]?.id == $0.runId }
            .sorted { $0.createdAt < $1.createdAt }
    }

    // MARK: Pairing

    func pair(with link: PairingLink) async throws {
        let (paired, token) = try await Pairing.exchange(link, label: Pairing.deviceLabel)
        let (host, replaced) = paired.joining(hosts)
        try Keychain.save(token, account: host.id.uuidString)
        for old in replaced { forgetLocally(old) }
        hosts.removeAll { $0.id == host.id }
        hosts.append(host)
        Persistence.saveHosts(hosts)
        await activate(host.id)
        await notifier.requestAuthorizationIfNeeded()
    }

    func activate(_ id: UUID) async {
        guard hosts.contains(where: { $0.id == id }) else { return }
        await disconnect()
        if activeHostID != id || isSample {
            isSample = false
            activeHostID = id
            Persistence.setActiveHostID(id)
            clearData()
            restoreSnapshot()
            publishWidget(now: true)
        }
        connect()
    }

    // MARK: Other computers

    /// Live connections to paired computers other than the active one, at most three.
    private(set) var watchers: [UUID: HostWatcher] = [:]

    func syncWatchers() {
        notifier.hostName = { [weak self] id in id == self?.activeHostID ? nil : self?.hosts.first { $0.id == id }?.name }
        let wanted = isSample ? [] : hosts.filter { $0.id != activeHostID && !$0.isExpired }.prefix(3)
            .filter { Keychain.read(account: $0.id.uuidString) != nil }
        let wantedIDs = Set(wanted.map(\.id))
        for (id, watcher) in watchers where !wantedIDs.contains(id) {
            watchers[id] = nil
            Task { await watcher.stop() }
        }
        for host in wanted where watchers[host.id] == nil {
            guard let token = Keychain.read(account: host.id.uuidString) else { continue }
            let id = host.id
            let watcher = HostWatcher(host: host, token: token, notifier: notifier, mobileData: network.mobileData, lastRuns: Persistence.runsElsewhere(id))
            watcher.onRenewed = { [weak self] expires in self?.updateHost(id) { $0.expiresAt = expires } }
            watcher.onUnreachable = { [weak self] in self?.rediscover(id) }
            watcher.onRelay = { [weak self] place in self?.updateHost(id) { $0.relay = place } }
            watcher.onReached = { [weak self] place, reports in self?.reached(id, at: place, reports: reports) }
            watcher.onChange = { [weak self] watcher, threadID in self?.updateActivity(threadID: threadID, from: watcher) }
            watchers[id] = watcher
            watcher.start()
        }
    }

    func stopWatchers() async {
        rememberElsewhere()
        let all = watchers.values
        watchers = [:]
        for watcher in all { await watcher.stop() }
    }

    /// How the other computers' turns stood, so the next look can tell which ended since.
    func rememberElsewhere() {
        for (id, watcher) in watchers where watcher.lastRead != nil { Persistence.setRunsElsewhere(watcher.latestRuns, for: id) }
    }

    /// Approvals waiting on the other computers, for the computer menu's badge.
    var otherHostsNeedYou: Int { watchers.values.reduce(0) { $0 + $1.needsYou } }

    /// Forgets the pairing on this device. The computer forgets it when it expires or is revoked there.
    func forget(_ host: PairedHost) async {
        if host.id == activeHostID { await disconnect() }
        forgetLocally(host)
        if activeHostID == host.id {
            activeHostID = hosts.first?.id
            Persistence.setActiveHostID(activeHostID)
            clearData()
            restoreSnapshot()
            if activeHostID != nil { connect() }
        }
        syncWatchers()
        liveActivities.end(hostID: host.id)
        publishWidget(now: true)
    }

    private func forgetLocally(_ host: PairedHost) {
        // What was typed and read there, and notifications whose buttons lead nowhere now.
        let known = host.id == activeHostID && !isSample ? threads : Persistence.loadSnapshot(host.id)?.threads ?? []
        for thread in known { Drafts.save("", for: thread.id); DraftFiles.remove(thread.id); lastViewed[thread.id] = nil }
        for project in Set(known.map(\.projectId)) {
            Drafts.save("", for: Drafts.newThread(in: project))
            DraftFiles.remove(Drafts.newThread(in: project))
        }
        for channel in host.id == activeHostID && !isSample ? channels : Persistence.loadSnapshot(host.id)?.channels ?? [] { Drafts.removeAll(startingWith: ChannelPlace(channelID: channel.id).draftKey) }
        let gone = Set(known.map(\.id))
        reviewComments = reviewComments.filter { !gone.contains($0.key.threadID) }
        Persistence.setLastViewed(lastViewed)
        notifier.removeAll(from: host.id)
        Keychain.delete(account: host.id.uuidString)
        Persistence.deleteSnapshot(host.id)
        hosts.removeAll { $0.id == host.id }
        Persistence.saveHosts(hosts)
    }

    // MARK: Connection

    func connect() {
        syncWatchers()
        guard !isSample, connection == nil, let host = activeHost else { return }
        guard !host.isExpired, let token = Keychain.read(account: host.id.uuidString) else {
            connectionState = .unauthorized
            return
        }
        let connection = Connection(host: host, token: token, mobileData: network.mobileData)
        self.connection = connection
        listener = Task { [weak self] in
            for await signal in connection.signals {
                guard let self else { return }
                await self.handle(signal)
            }
        }
        Task { await connection.start() }
    }

    func disconnect() async { await dropConnection()?.stop() }

    /// Lets go of the connection at once, so one made meanwhile is never the one that's stopped.
    private func dropConnection() -> Connection? {
        listener?.cancel()
        listener = nil
        noteInterruption()
        // What's on screen was right until now.
        if isConnected { lastSynced = .now }
        let old = connection
        connection = nil
        if connectionState != .unauthorized { connectionState = .idle }
        isCaughtUp = false
        grantedScopes = []
        return old
    }

    /// Steps of the turns running now may be missed from here until the next load.
    private func noteInterruption() { for model in threadModels.values { model.noteInterruption() } }

    func retryNow() async {
        if connection == nil { connect() } else { await connection?.checkNow() }
    }

    /// Finds out at once whether the open connections still work.
    func checkConnections() async {
        for watcher in watchers.values { Task { await watcher.checkNow() } }
        await connection?.checkNow()
    }

    /// The system reports a path again for small things, such as a weaker signal. Only another network
    /// changes where a computer can be found.
    private func networkIs(_ now: Network) async {
        guard now != network else { return await checkConnections() }
        network = now
        for watcher in watchers.values { Task { await watcher.networkChanged(mobileData: now.mobileData) } }
        await connection?.networkChanged(mobileData: now.mobileData)
    }

    private func handle(_ signal: Signal) async {
        switch signal {
        case .renewed(let expires):
            if let activeHostID { updateHost(activeHostID) { $0.expiresAt = expires } }
        case .unreachable:
            if let activeHostID { rediscover(activeHostID) }
        case .hello(let version, let protocolVersion, let uploads, let takesPosts, let takesChannelFiles):
            computerTakesPosts = takesPosts
            computerTakesChannelFiles = takesChannelFiles
            computerVersion = version
            computerProtocol = protocolVersion
            computerUploads = uploads
        case .reached(let place, let reports):
            if let activeHostID { reached(activeHostID, at: place, reports: reports) }
        case .relay(let place):
            if let activeHostID { updateHost(activeHostID) { $0.relay = place } }
        case .state(let state):
            if isConnected, state != connectionState { lastSynced = .now }
            connectionState = state
            if !isConnected { noteInterruption(); isCaughtUp = false }
            if case .waiting(_, let reason) = state { lastConnectionProblem = reason }
            if state == .untrusted { lastConnectionProblem = String(localized: "Couldn't verify your computer's identity.") }
            if case .ready(let scopes) = state {
                lastConnected = .now
                lastConnectionProblem = nil
                localNetworkBlocked = false
                grantedScopes = scopes
                // Not waited for: events keep coming, and the connection holds only so many.
                Task { await refresh() }
            }
        case .event(let event):
            apply(event)
        }
    }

    /// For the computer detail page.
    private(set) var lastConnected: Date?
    private(set) var lastConnectionProblem: String?

    func savedCopySize(of host: PairedHost) -> Int { Persistence.snapshotSize(host.id) }

    /// Drops the offline copy for a computer; the live data comes back on the next connection.
    func clearSavedCopy(of host: PairedHost) {
        Persistence.deleteSnapshot(host.id)
        if host.id == activeHostID { cachedMessages = [:]; channelPages = [:]; channelsChanged() }
    }

    func providerUsage() async -> ProviderUsageSnapshot? {
        #if DEBUG
        if UserDefaults.standard.string(forKey: "CapsuleFixture") == "computers" { return SampleData.usage }
        #endif
        guard let connection, isConnected else { return nil }
        return try? await connection.call("providerUsage", as: ProviderUsageSnapshot.self)
    }

    /// The computer's Capsule version and protocol, from its last `ready`.
    private(set) var computerVersion: String?
    private(set) var computerProtocol = 0
    /// The kinds of file it takes from a phone; nil from one that doesn't say.
    private var computerUploads: [String]?
    /// It lets a paired device write in a channel.
    private(set) var computerTakesPosts = false
    /// It keeps the files of a message in a channel. An older one would send the words alone.
    private(set) var computerTakesChannelFiles = false
    /// Offered until the computer is known not to take them.
    var takesPDF: Bool { isSample || !isConnected || computerUploads?.contains("application/pdf") == true }
    /// The protocol this app speaks; a computer below it may lack what the app needs.
    nonisolated static let protocolVersion = 1
    var computerNeedsUpdate: Bool { isConnected && computerProtocol < Self.protocolVersion }

    // MARK: Address

    @ObservationIgnored private let rediscovery = Rediscovery()
    /// iOS keeps the app off the local network, found out while looking for a computer.
    private(set) var localNetworkBlocked = false

    /// Looks for the computer on the local network when its address stops answering.
    private func rediscover(_ id: UUID) {
        guard let host = hosts.first(where: { $0.id == id }), let fingerprint = host.fingerprint else { return }
        rediscovery.start(id) { [weak self] in
            let outcome = await Discovery.find(fingerprint: fingerprint)
            guard let self else { return }
            localNetworkBlocked = outcome == .blocked
            // Reached, forgotten or given another address meanwhile: that stands.
            guard case .found(let found) = outcome, !isReached(id), let current = hosts.first(where: { $0.id == id }), current.typed == host.typed else { return }
            // One more place to look, not a replacement: the address used away from home stays.
            let place = PairedHost.Place(host: found.host, port: found.port)
            guard !current.places.contains(place) else { return }
            updateHost(id) { $0.learn([place]) }
            if let host = hosts.first(where: { $0.id == id }) { await relocate(id, to: host.at(place)) }
        }
    }

    private func relocate(_ id: UUID, to host: PairedHost) async {
        if id == activeHostID { await connection?.relocate(to: host) } else { await watchers[id]?.relocate(to: host) }
    }

    /// It answered: that address is tried first from now on, and the others are kept.
    private func reached(_ id: UUID, at place: PairedHost.Place, reports: [PairedHost.Place]) {
        updateHost(id) { $0.reached(at: place, reports: reports) }
    }

    private func isReached(_ id: UUID) -> Bool { id == activeHostID ? isConnected : watchers[id]?.isConnected == true }

    /// Changes where a computer is reached, keeping its pairing. False, and nothing
    /// saved, when the address can't be one.
    @discardableResult
    func updateAddress(of id: UUID, host address: String, port: Int) async -> Bool {
        let pinned = hosts.first { $0.id == id }?.fingerprint != nil
        guard let address = HostAddress.settable(address, pinned: pinned), (1...65535).contains(port) else { return false }
        let place = PairedHost.Place(host: address, port: port)
        updateHost(id) { host in
            let before = host.typed
            host.typed = pinned ? place : nil
            host.reached(at: place)
            // The one it corrects is not worth trying again.
            host.known?.removeAll { $0 == before }
        }
        guard let host = hosts.first(where: { $0.id == id }) else { return false }
        await relocate(id, to: host)
        return true
    }

    private func updateHost(_ id: UUID, _ change: (inout PairedHost) -> Void) {
        guard let index = hosts.firstIndex(where: { $0.id == id }) else { return }
        var host = hosts[index]
        change(&host)
        guard host != hosts[index] else { return }
        hosts[index] = host
        Persistence.saveHosts(hosts)
    }

    /// The computer a notification about this workspace belongs to.
    var notificationHost: UUID? { isSample ? nil : activeHostID }

    func apply(_ event: ServerEvent) {
        switch event {
        case .run(let run):
            let previous = latestRuns[run.sessionId]
            if previous?.id != run.id || previous?.status != run.status, channels.contains(where: { $0.channel.members.contains { $0.sessionId == run.sessionId } }) { channelsChanged() }
            if run.supersedes(previous) { latestRuns[run.sessionId] = run }
            threadModels[run.sessionId]?.apply(run: run, watching: isVisible(run.sessionId))
            if previous?.status.isLive == true, !run.status.isLive {
                settled(run)
                // Watching it finish is reading it.
                if isVisible(run.sessionId) { markViewed(run.sessionId) }
            }
            touchThread(run.sessionId, at: run.updatedAt)
        case .runEvent(let event):
            if let sessionID = event.sessionId { threadModels[sessionID]?.apply(event: event) }
            else { threadModels.values.first { $0.runs[event.runId] != nil }?.apply(event: event) }
        case .message(let message):
            threadModels[message.sessionId]?.apply(message: message)
            var cached = cachedMessages[message.sessionId] ?? []
            cached.removeAll { $0.id == message.id }
            cached.append(message)
            cachedMessages[message.sessionId] = Array(cached.suffix(60))
            touchThread(message.sessionId, at: message.createdAt)
        case .approval(let approval):
            pendingApprovals.removeAll { $0.id == approval.id }
            if approval.status != .pending { settledApprovals.insert(approval.id); notifier.approvalSettled(approval.id); closed(approval) }
            if approval.status == .pending {
                pendingApprovals.append(approval)
                requested(approval)
            }
        case .followUps(let sessionID, let value):
            threadModels[sessionID]?.apply(followUps: value)
            return
        case .messagesRemoved(let sessionID, let ids):
            threadModels[sessionID]?.remove(messages: ids)
            cachedMessages[sessionID]?.removeAll { ids.contains($0.id) }
        case .state(let command):
            if command == "teams-updated" { channelsChanged() }
            if ServerEvent.changesLists(command) { threadsReading.ask { [weak self] in await self?.refreshThreads() } }
        }
        supervise(event)
        // Streamed words and steps aren't in the saved copy or on the widget.
        if case .runEvent = event { return }
        // Now, not with the save: another agent may keep writing for minutes.
        publishWidget()
        scheduleSave()
    }

    /// A turn ended: a notification, or the words for VoiceOver when it's on screen.
    private func settled(_ run: Run) {
        let visible = isVisible(run.sessionId)
        notifier.runSettled(run, thread: thread(run.sessionId), visible: visible, hostID: notificationHost)
        if visible { Self.announce(Self.settledPhrase(run.status), urgent: run.status != .completed) }
    }

    /// An agent waits for an answer.
    private func requested(_ approval: Approval) {
        let sessionID = sessionID(forRun: approval.runId), visible = isVisible(sessionID)
        notifier.approvalRequested(approval, thread: sessionID.flatMap(thread), visible: visible, hostID: notificationHost)
        if visible {
            Self.announce(approval.isQuestion ? String(localized: "The agent has a question: \(approval.headline)")
                                              : String(localized: "Approval needed: \(approval.action)"), urgent: true)
        }
    }

    /// Tells VoiceOver what changed in the thread on screen.
    static func announce(_ text: String, urgent: Bool) {
        var message = AttributedString(text)
        message.accessibilitySpeechAnnouncementPriority = urgent ? .high : .default
        AccessibilityNotification.Announcement(message).post()
    }

    static func settledPhrase(_ status: RunStatus) -> String {
        switch status {
        case .completed: String(localized: "Turn finished")
        case .failed, .blocked: String(localized: "Turn failed")
        case .cancelled: String(localized: "Turn stopped")
        default: ""
        }
    }

    func sessionID(forRun runID: String) -> String? {
        latestRuns.values.first { $0.id == runID }?.sessionId
            ?? threadModels.values.first { $0.runs[runID] != nil }?.threadID
    }

    private func touchThread(_ id: String, at time: String) {
        guard let index = threads.firstIndex(where: { $0.id == id }), threads[index].updatedAt < time else { return }
        threads[index].updatedAt = time
    }

    // MARK: Reading

    func refresh() async {
        if isSample { return }
        guard let connection, isConnected else { return }
        isSyncing = true
        defer { isSyncing = false }
        channelsChanged()
        let asked = Asked(runs: latestRuns, approvals: pendingApprovals)
        do {
            async let projects = connection.call("listProjects", as: [Project].self)
            async let threads = connection.call("listSessions", as: [ChatThread].self)
            async let runs = connection.call("listLatestRuns", as: [Run].self)
            async let approvals = connection.call("listApprovals", [.string("pending")], as: [Approval].self)
            let (p, t, r, a) = try await (projects, threads, runs, approvals)
            guard connection === self.connection else { return }
            take(Lists(projects: p, threads: t, runs: r, approvals: a), asked: asked)
        } catch {
            if connection === self.connection { syncError = error.localizedDescription }
        }
    }

    /// The lists were read again. What an event changed since they were asked for stays.
    func take(_ lists: Lists, asked: Asked) {
        projects = lists.projects
        let readBefore = Dictionary(threads.map { ($0.id, $0.lastViewedAt ?? "") }, uniquingKeysWith: { first, _ in first })
        threads = lists.threads
        let before = latestRuns, alreadyPending = Set(pendingApprovals.map(\.id))
        latestRuns = CatchUp.runs(lists.runs, asked: asked.runs, now: latestRuns)
        pendingApprovals = CatchUp.approvals(lists.approvals, asked: asked.approvals, now: pendingApprovals, settled: settledApprovals)
        // With nothing known from before, none of it is news.
        if !before.isEmpty { alert(since: before, alreadyPending: alreadyPending) }
        lastRead = .now
        lastSynced = .now
        syncError = nil
        isCaughtUp = true
        // A conversation loads whenever it opens, so only what's on screen is read again now.
        for (id, model) in threadModels {
            if Self.reloads(id, visible: visibleThreadIDs) { Task { await load(model) } }
            else if let run = latestRuns[id] { model.apply(run: run) }
        }
        shareReading(since: readBefore)
        markVisibleViewed()
        if let notificationHost {
            notifier.removeSettledApprovals(from: notificationHost, before: asked.at) { [weak self] in
                self.map { Set($0.pendingApprovals.map(\.id)) }
            }
        }
        // Turns may have ended, or asked something, while nothing was listening.
        reconcileActivities()
        scheduleSave()
    }

    /// Tells of what began or ended while nothing was listening, as its own event would have.
    private func alert(since before: [String: Run], alreadyPending: Set<String>) {
        // Coming back to the app after a while, "while you were away" tells of the turns.
        let turnsAreNews = !isForeground || lastRead.map { $0 > returned ?? .distantPast } == true
        for (threadID, run) in latestRuns where turnsAreNews && Self.endedMeanwhile(run, before: before[threadID], known: true) { settled(run) }
        for approval in pendingApprovals where !alreadyPending.contains(approval.id) { requested(approval) }
    }

    /// Whether a conversation opened earlier is read again with the lists. All of them at once would
    /// be more calls than the computer takes from one device.
    nonisolated static func reloads(_ threadID: String, visible: Set<String>) -> Bool { visible.contains(threadID) }

    /// Refresh, asked for by hand: reconnects first when there's no connection to ask over.
    func refreshNow() async {
        guard !isSample, !isConnected else { await refresh(); return }
        await retryNow()
        for _ in 0..<20 where !isConnected { try? await Task.sleep(for: .milliseconds(250)) }
    }

    @ObservationIgnored private let threadsReading = OneAtATime()
    private func refreshThreads() async {
        guard let connection, isConnected else { return }
        do {
            let updated = try await connection.call("listSessions", as: [ChatThread].self)
            guard connection === self.connection else { return }
            threads = updated
            let known = Set(projects.map(\.id))
            if updated.contains(where: { !known.contains($0.projectId) }) {
                let folders = try await connection.call("listProjects", as: [Project].self)
                guard connection === self.connection else { return }
                projects = folders
            }
            scheduleSave()
        } catch {
            if connection === self.connection { syncError = error.localizedDescription }
        }
    }

    func model(for threadID: String) -> ThreadModel {
        if let model = threadModels[threadID] { return model }
        let model = ThreadModel(threadID: threadID, keeps: !isSample)
        if let cached = cachedMessages[threadID] { model.restore(cached: cached) }
        threadModels[threadID] = model
        return model
    }

    func load(_ model: ThreadModel) async {
        if isSample { loadSample(model); return }
        guard let connection, isConnected else { return }
        model.isLoading = true
        defer { model.isLoading = false }
        do {
            let limit = JSONValue.object(["limit": .number(60)]), held = Set(model.messages.map(\.id))
            async let page = connection.call("listMessagePage", [.string(model.threadID), limit], as: MessagePage.self)
            async let runs = Self.runs(of: model.threadID, before: nil, over: connection)
            async let queued = try? connection.call("getFollowUps", [.string(model.threadID)], as: FollowUps.self)
            let (p, r, q) = try await (page, runs, queued)
            guard connection === self.connection else { return }
            if let q { model.apply(followUps: q) }
            Self.apply(p, r, to: model, held: held)
            cachedMessages[model.threadID] = Array(p.messages.suffix(60))
            await loadOlderRuns(model, over: connection)
            for id in model.runsToReload { await loadEvents(for: id, in: model) }
            scheduleSave()
        } catch {
            model.loadError = error.localizedDescription
        }
    }

    /// The turns a page at a time: a long conversation has more than fit in one answer.
    nonisolated private static func runs(of threadID: String, before: RunPage.Cursor?, over connection: Connection) async -> Result<RunPage, RemoteError> {
        var query: [String: JSONValue] = ["sessionId": .string(threadID), "limit": .number(100)]
        if let before { query["before"] = .object(["createdAt": .string(before.createdAt), "id": .string(before.id)]) }
        do {
            return .success(try await connection.call("listRunPage", [.object(query)], as: RunPage.self))
        } catch {
            return .failure(error as? RemoteError ?? RemoteError(message: error.localizedDescription))
        }
    }

    /// The messages show even when the turns behind them couldn't be read; the reason goes with a way to try again.
    static func apply(_ page: MessagePage, _ runs: Result<RunPage, RemoteError>, to model: ThreadModel, held: Set<String> = []) {
        model.replaceMessages(page, held: held)
        switch runs {
        case .success(let runs): model.apply(newest: runs); model.loadError = nil
        case .failure(let error): model.loadError = error.message
        }
    }

    /// The turns of messages from further back. A turn deleted on the computer is never found, so it doesn't look for long.
    private func loadOlderRuns(_ model: ThreadModel, over connection: Connection) async {
        var cursor = model.missingRuns()
        for _ in 0..<3 {
            guard let before = cursor, case .success(let page) = await Self.runs(of: model.threadID, before: before, over: connection) else { return }
            model.apply(older: page)
            guard page.hasMore else { return }
            cursor = model.missingRuns(before: page.before)
        }
    }

    /// What comes next after a message that was jumped to.
    func loadBetween(_ model: ThreadModel) async {
        guard let connection, isConnected, !model.isLoadingGap, let gap = model.gap else { return }
        model.isLoadingGap = true
        defer { model.isLoadingGap = false }
        let options = JSONValue.object(["limit": .number(120), "around": .string(gap)])
        let page = try? await connection.call("listMessagePage", [.string(model.threadID), options], as: MessagePage.self)
        guard connection === self.connection else { return }
        model.gapFailed = !(page.map(model.fillGap) ?? false)
        await loadOlderRuns(model, over: connection)
    }

    func loadOlder(_ model: ThreadModel) async {
        guard let connection, isConnected, model.hasOlder, !model.isLoadingOlder,
              let first = model.messages.first else { return }
        model.isLoadingOlder = true
        defer { model.isLoadingOlder = false }
        let options = JSONValue.object([
            "limit": .number(60),
            "before": .object(["createdAt": .string(first.createdAt), "id": .string(first.id)]),
        ])
        do {
            model.prependOlder(try await connection.call("listMessagePage", [.string(model.threadID), options], as: MessagePage.self))
            await loadOlderRuns(model, over: connection)
            model.olderError = nil
        } catch {
            model.olderError = error.localizedDescription
        }
    }

    func loadEvents(for runID: String, in model: ThreadModel) async {
        guard let connection, isConnected else {
            if !isSample, model.logs[runID]?.loaded == false { model.logs[runID]?.fail(RemoteError.notConnected.message) }
            return
        }
        do {
            model.setEvents(try await connection.call("listRunEventPage", [.string(runID)], as: RunEventPage.self), for: runID)
        } catch {
            model.logs[runID]?.fail(error.localizedDescription)
        }
    }

    /// The page of steps before the oldest one shown; the computer keeps the newest 200 per page.
    func loadEarlierEvents(for runID: String, in model: ThreadModel) async {
        guard let connection, isConnected, let log = model.logs[runID], let cursor = log.earlier, !log.isLoadingEarlier else { return }
        log.isLoadingEarlier = true
        defer { log.isLoadingEarlier = false }
        do {
            let page = try await connection.call("listRunEventPage", [.string(runID), .object(["timestamp": .string(cursor.timestamp), "id": .string(cursor.id)])],
                                                 as: RunEventPage.self)
            log.prepend(page)
        } catch {
            log.fail(error.localizedDescription)
        }
    }

    /// The files a turn changed, without any patch text: quick even for a big change.
    func turnDiffSummary(runID: String) async throws -> TurnDiff {
        if isSample { return SampleData.diffSummary }
        return try await live().call("turnDiff", [.string(runID), .object(["summaryOnly": .bool(true)])], as: TurnDiff.self)
    }

    /// One file's patch from a turn, optionally comparing lines with whitespace ignored.
    func turnDiff(runID: String, file: String, ignoreWhitespace: Bool = false) async throws -> TurnDiff {
        if isSample { return TurnDiff(patch: SampleData.patch(for: file), files: [], patchTruncated: false, filesTruncated: false, available: true) }
        var options: [String: JSONValue] = ["relative": .string(file)]
        if ignoreWhitespace { options["ignoreWhitespace"] = .bool(true) }
        return try await live().call("turnDiff", [.string(runID), .object(options)], as: TurnDiff.self, timeout: .seconds(45))
    }

    // MARK: Project inspection

    func live() throws -> Connection {
        guard let connection, isConnected else { throw RemoteError.notConnected }
        return connection
    }

    /// Files whose names match, anywhere in the project (the computer searches).
    func searchFiles(projectID: String, query: String, root: String? = nil) async throws -> [FileEntry] {
        if isSample { return SampleProject.search(query) }
        return try await live().call("searchFiles", [.string(projectID), .string(query)] + Self.optionalArgument(root), as: [FileEntry].self)
    }

    /// The thread's own folder, when it works in a worktree. The computer checks it belongs to the project.
    func ownFolder(threadID: String?) -> String? {
        guard let thread = threadID.flatMap(thread), let folder = thread.workingDirectory, !folder.isEmpty,
              folder != project(thread.projectId)?.workingDirectory else { return nil }
        return folder
    }

    nonisolated static func optionalArgument(_ value: String?) -> [JSONValue] { value.map { [.string($0)] } ?? [] }

    /// Text to drop into a thread's message box, from elsewhere in the app ("Ask about this file").
    var pendingInsert: (threadID: String, text: String)?

    /// Notes left on diff lines, per turn, until they go to the message box. Another turn's
    /// diff has other lines under the same numbers.
    var reviewComments: [ReviewScope: [ReviewComment]] = [:] {
        didSet {
            guard !isSample, reviewComments != oldValue else { return }
            let made = Set(SampleData.threads.map(\.id))
            DraftFiles.saveNotes(reviewComments.filter { !made.contains($0.key.threadID) })
        }
    }

    func listFiles(projectID: String, folder: String?, root: String? = nil) async throws -> [FileEntry] {
        if isSample { return SampleProject.files(in: folder) }
        return try await live().call("listFiles", [.string(projectID), .string(folder ?? ".")] + Self.optionalArgument(root), as: [FileEntry].self)
    }

    func previewFile(projectID: String, path: String, root: String? = nil) async throws -> FilePreview {
        if isSample { return SampleProject.preview(path) }
        return try await live().call("previewFile", [.string(projectID), .string(path)] + Self.optionalArgument(root), as: FilePreview.self)
    }

    func gitStatus(projectID: String, threadID: String?) async throws -> GitStatus {
        if isSample { return sampleGit ?? SampleProject.status }
        return try await live().call("gitStatus", [.string(projectID)] + Self.optionalArgument(threadID), as: GitStatus.self)
    }

    func gitDiff(projectID: String, path: String, threadID: String?) async throws -> String {
        if isSample { return SampleData.patch(for: path) }
        return try await live().call("gitDiff", [.string(projectID), .string(path)] + Self.optionalArgument(threadID), as: String.self, timeout: .seconds(45))
    }

    func pullRequests(projectID: String, threadID: String?) async throws -> PullRequestList {
        if isSample { return SampleProject.pullRequests }
        return try await live().call("listPullRequests", [.string(projectID)] + Self.optionalArgument(threadID), as: PullRequestList.self, timeout: .seconds(45))
    }

    func pullRequest(projectID: String, number: Int, threadID: String?) async throws -> PullRequestDetail {
        if isSample { return SampleProject.pullRequest }
        return try await live().call("getPullRequest", [.string(projectID), .number(Double(number))] + Self.optionalArgument(threadID),
                              as: PullRequestDetail.self, timeout: .seconds(45))
    }

    func agents() async throws -> [AgentInfo] {
        if isSample { return SampleData.agents }
        return try await live().call("listAgents", as: [AgentInfo].self).filter { $0.kind != "system" }
    }

    @ObservationIgnored private var commandCache: [String: (list: [AgentCommandInfo], at: Date)] = [:]

    /// A thread can use a different worktree even within the same project.
    /// Nil when they couldn't be loaded, which isn't the same as having none.
    func skills(projectID: String, threadID: String?) async -> [SkillInfo]? {
        if isSample { return SampleData.skills }
        guard let connection, isConnected else { return nil }
        guard let all = try? await connection.call("listSkills", [.string(projectID)] + Self.optionalArgument(threadID), as: [SkillInfo].self) else { return nil }
        let list = all
            .filter { $0.status == nil || $0.status == "installed" }
            .sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
        guard connection === self.connection, !Task.isCancelled else { return nil }
        return list
    }

    /// Commands the thread's agent says it accepts ("/review", "/compact"…), as
    /// last reported to the computer. Sample threads have a few made-up ones.
    func agentCommands(threadID: String) async -> [AgentCommandInfo] {
        if isSample { return SampleData.commands }
        // Asking for status reaches the agent, so keep the answer a few minutes.
        if let cached = commandCache[threadID], cached.at.timeIntervalSinceNow > -300 { return cached.list }
        guard let connection, isConnected else { return [] }
        guard let status = try? await connection.call("harnessStatus", [.string(threadID)], as: HarnessStatusInfo.self) else { return [] }
        let list = (status.parsed?.commands ?? []).sorted { $0.name < $1.name }
        // The same answer names the models, so the current one shows without asking again.
        if connection === self.connection { modelCatalogs[threadID] = status.parsed?.catalog(settableOnly: thread(threadID)?.isDirect == true) }
        commandCache[threadID] = (list, .now)
        return list
    }

    /// A sent image, as the computer's preview of it.
    func picture(_ source: PictureSource, index: Int) async throws -> String? {
        switch source {
        case .message(let id): try await live().call("messageImage", [.string(id), .number(Double(index))], as: String?.self)
        case .channel(let id, let seq): try await live().call("channelPicture", [.string(id), .number(Double(seq)), .number(Double(index))], as: String?.self)
        }
    }

    /// A message to scroll to when its thread next opens (from search).
    var pendingJump: (threadID: String, messageID: String)?

    /// Message contents across every thread, searched on the computer.
    func searchMessages(_ query: String) async throws -> [SearchResults.MessageHit] {
        if isSample {
            return SampleData.threads.flatMap { thread in
                SampleData.messages(for: thread.id).filter { $0.content.localizedStandardContains(query) }.map {
                    SearchResults.MessageHit(id: $0.id, sessionId: thread.id, projectId: thread.projectId, sessionTitle: thread.title,
                                             role: $0.role.rawValue, excerpt: String($0.content.prefix(160)))
                }
            }
        }
        return try await live().call("search", [.string(query)], as: SearchResults.self).messages
    }

    /// Loads the page around a message, which may leave a gap before what's already here. A computer
    /// that can't find it that way is asked for older pages until the message is present (at most ten).
    func reveal(_ messageID: String, in model: ThreadModel) async -> Bool {
        if let connection, isConnected, !model.messages.contains(where: { $0.id == messageID }) {
            let options = JSONValue.object(["limit": .number(60), "around": .string(messageID)])
            if let page = try? await connection.call("listMessagePage", [.string(model.threadID), options], as: MessagePage.self),
               connection === self.connection, model.show(around: messageID, page) {
                await loadOlderRuns(model, over: connection)
                return true
            }
        }
        for _ in 0..<10 {
            if model.messages.contains(where: { $0.id == messageID }) { return true }
            guard model.hasOlder else { return false }
            await loadOlder(model)
        }
        return model.messages.contains { $0.id == messageID }
    }

    /// `capsule://thread?id=…&fp=…`: opens this thread on any device paired with this computer.
    func threadLink(_ threadID: String) -> URL? {
        ThreadLink.url(threadID: threadID, fingerprint: activeHost?.fingerprint.map { String($0.prefix(16)) })
    }

    enum LinkedThread: Equatable { case thread(String), notPaired, notALink }

    /// Opens a thread link: switches to the computer it belongs to, if paired.
    func open(threadLink url: URL) async -> LinkedThread {
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        guard let id = items.first(where: { $0.name == "id" })?.value, !id.isEmpty else { return .notALink }
        let hostID = items.first { $0.name == "host" }?.value, prefix = items.first { $0.name == "fp" }?.value
        guard hostID != nil || prefix != nil else { return .thread(id) }
        // A thread id means nothing on another computer: one that isn't paired here opens nothing.
        guard let host = hosts.first(where: { host in
            if let hostID { return host.id.uuidString == hostID }
            return prefix.map { !$0.isEmpty && host.fingerprint?.hasPrefix($0) == true } == true
        }) else { return .notPaired }
        if host.id != activeHostID || isSample { await activate(host.id) }
        return .thread(id)
    }

    nonisolated static let markedUnread = "unread"

    // MARK: Thread actions (reversible; deleting stays on the computer)

    func rename(_ thread: ChatThread, to title: String) async throws {
        try await updateThread("renameSession", [.string(thread.id), .string(title)])
    }

    /// Not while an agent is working or waiting for an answer: archiving hides the thread
    /// and stops nothing.
    func mayArchive(_ thread: ChatThread) -> Bool {
        thread.isArchived || ![.working, .needsApproval].contains(status(of: thread))
    }

    func setArchived(_ thread: ChatThread, _ archived: Bool) async throws {
        try await updateThread(archived ? "archiveSession" : "restoreSession", [.string(thread.id)])
    }

    func setPinned(_ thread: ChatThread, _ pinned: Bool) async throws {
        try await updateThread("pinSession", [.string(thread.id), .bool(pinned)])
    }

    /// Changes one conversation on the computer and keeps the record it answers with.
    func updateThread(_ channel: String, _ args: [JSONValue], timeout: Duration = .seconds(30)) async throws {
        if isSample, case .string(let id)? = args.first, let index = threads.firstIndex(where: { $0.id == id }) {
            switch (channel, args.dropFirst().first) {
            case ("renameSession", .string(let title)?): threads[index].title = title
            case ("archiveSession", _): threads[index].state = "archived"
            case ("restoreSession", _): threads[index].state = "active"
            case ("pinSession", .bool(let pinned)?): threads[index].pinned = pinned
            case ("setSessionModel", .string(let model)?): threads[index].modelOverride = model
            case ("triageSession", let action?): threads[index].triage(action, now: .now)
            default: break
            }
            return
        }
        guard let connection, canControl else { throw RemoteError.notConnected }
        let data = try await connection.call(channel, args, timeout: timeout)
        guard connection === self.connection else { return }
        if let updated = try? JSONDecoder().decode(ChatThread.self, from: data),
           let index = threads.firstIndex(where: { $0.id == updated.id }) {
            threads[index] = updated
        } else {
            await refreshThreads()
        }
        scheduleSave()
    }

    // MARK: Control

    private nonisolated struct SendResult: Decodable, Sendable { let run: Run; let userMessage: ChatMessage }

    /// Sends a photo or text file to the computer for this thread; attach the result to a message.
    func upload(_ data: Data, name: String, mimeType: String, threadID: String) async throws -> MessageAttachment {
        if isSample {
            return MessageAttachment(name: name, path: "sample/\(name)", size: Double(data.count), mimeType: mimeType, thumbnail: nil)
        }
        guard let connection, canControl else { throw RemoteError.notConnected }
        let stored = try await connection.call("uploadAttachment", [.string(threadID), .string(name), .string(mimeType), .string(data.base64EncodedString())],
                                               as: MessageAttachment.self, timeout: .seconds(60))
        if let path = stored.path { uploadedPaths.insert(path) }
        return stored
    }

    func send(_ text: String, to model: ThreadModel, skillID: String? = nil,
              attachments: [MessageAttachment] = []) async throws {
        if isSample {
            let now = Date.now.formatted(.iso8601)
            model.apply(message: ChatMessage(id: UUID().uuidString, sessionId: model.threadID, role: .user, content: text,
                                             attachments: attachments.isEmpty ? nil : attachments, createdAt: now))
            try? await Task.sleep(for: .milliseconds(600))
            model.apply(message: ChatMessage(id: UUID().uuidString, sessionId: model.threadID, role: .assistant, content: SampleData.cannedReply,
                                             createdAt: Date.now.formatted(.iso8601)))
            return
        }
        guard let connection, canControl else { throw RemoteError.notConnected }
        var fields: [String: JSONValue] = ["sessionId": .string(model.threadID), "content": .string(text)]
        if let skillID { fields["skillId"] = .string(skillID) }
        if !attachments.isEmpty {
            fields["attachments"] = .array(attachments.compactMap { $0.path.map { .object(["path": .string($0)]) } })
        }
        let input = JSONValue.object(fields)
        try await model.untilArrived {
            let result = try await connection.call("sendMessage", [input], as: SendResult.self)
            model.apply(message: result.userMessage)
            model.apply(run: result.run)
            // A quick turn can end before this answer arrives.
            if connection === self.connection, result.run.supersedes(self.latestRuns[model.threadID]) { self.latestRuns[model.threadID] = result.run }
        }
    }

    /// Changes a message still waiting. The computer refuses if it has gone by then, and nothing is changed.
    func replaceQueued(_ item: QueuedPrompt, with text: String, in model: ThreadModel) async throws {
        if isSample {
            guard model.followUps.queue.contains(where: { $0.id == item.id }) else { throw RemoteError(message: Self.alreadyStarted) }
            model.apply(followUps: FollowUps(queue: model.followUps.queue.map { waiting in
                var changed = waiting
                if waiting.id == item.id { changed.content = text }
                return changed
            }, blocked: nil))
            return
        }
        guard model.followUps.queue.contains(where: { $0.id == item.id }) else { throw RemoteError(message: Self.alreadyStarted) }
        guard case .object(var request) = Self.queueRequest(text, skillID: item.skillId, attachments: item.attachments ?? []) else { return }
        request["type"] = .string("replace")
        request["id"] = .string(item.id)
        do {
            try await changeFollowUps(model, .object(request))
        } catch where error.localizedDescription.contains("already been sent") || (!model.followUps.queue.contains { $0.id == item.id } && (error as? RemoteError)?.mayHaveArrived != true) {
            throw RemoteError(message: Self.alreadyStarted)
        }
    }

    /// Files added on the computer can't be named from here, and it keeps nothing of a message it can't take whole.
    func mayEdit(_ item: QueuedPrompt) -> Bool {
        isSample || (item.attachments ?? []).allSatisfy { $0.path.map(uploadedPaths.contains) == true }
    }
    @ObservationIgnored private var uploadedPaths: Set<String> = []

    nonisolated static let alreadyStarted = String(localized: "That message has already gone to the agent. Your changes are in the message box.")

    /// Queues a message behind the running turn. Sent once; never replayed.
    func queue(_ text: String, in model: ThreadModel, skillID: String? = nil, attachments: [MessageAttachment] = []) async throws {
        if isSample {
            let waiting = QueuedPrompt(id: UUID().uuidString, content: text, createdAt: Date.now.formatted(.iso8601),
                                       attachments: attachments.isEmpty ? nil : attachments, skillId: skillID)
            model.apply(followUps: FollowUps(queue: model.followUps.queue + [waiting], blocked: nil))
            return
        }
        try await changeFollowUps(model, Self.queueRequest(text, skillID: skillID, attachments: attachments))
    }

    nonisolated static func queueRequest(_ text: String, skillID: String?, attachments: [MessageAttachment]) -> JSONValue {
        var prompt: [String: JSONValue] = ["content": .string(text)]
        if let skillID { prompt["skillId"] = .string(skillID) }
        if !attachments.isEmpty {
            prompt["attachments"] = .array(attachments.compactMap { file in
                file.path.map { .object(["path": .string($0), "name": .string(file.name), "size": .number(file.size ?? 0)]) }
            })
        }
        return .object(["type": .string("add"), "prompt": .object(prompt)])
    }

    func removeQueued(_ id: String, in model: ThreadModel) async throws {
        if isSample {
            model.apply(followUps: FollowUps(queue: model.followUps.queue.filter { $0.id != id }, blocked: nil))
            return
        }
        try await changeFollowUps(model, .object(["type": .string("remove"), "id": .string(id)]))
    }

    func moveQueued(_ id: String, up: Bool, in model: ThreadModel) async throws {
        if isSample {
            var queue = model.followUps.queue
            guard let from = queue.firstIndex(where: { $0.id == id }), queue.indices.contains(from + (up ? -1 : 1)) else { return }
            queue.swapAt(from, from + (up ? -1 : 1))
            model.apply(followUps: FollowUps(queue: queue, blocked: nil))
            return
        }
        try await changeFollowUps(model, .object(["type": .string("move"), "id": .string(id), "direction": .string(up ? "up" : "down")]))
    }

    /// Puts a removed message back where it was. It goes in at the end, as any queued message does, then moves up.
    func requeue(_ item: QueuedPrompt, at index: Int, in model: ThreadModel) async throws {
        try await queue(item.content, in: model, skillID: item.skillId, attachments: item.attachments ?? [])
        guard let added = model.followUps.queue.last?.id else { return }
        while let at = model.followUps.queue.firstIndex(where: { $0.id == added }), at > index {
            try await moveQueued(added, up: true, in: model)
            // Someone else changed the queue meanwhile; it's back, which is what matters.
            if model.followUps.queue.firstIndex(where: { $0.id == added }) == at { return }
        }
    }

    /// Lets go of a queue the computer holds after a stopped or failed turn.
    func releaseQueue(in model: ThreadModel) async throws {
        try await changeFollowUps(model, .object(["type": .string("release")]))
    }

    /// A made-up turn ended: its queued messages go, as the computer would send them.
    private func sendSampleQueue(_ threadID: String) {
        guard let model = threadModels[threadID], !model.followUps.queue.isEmpty else { return }
        let waiting = model.followUps.queue
        model.apply(followUps: FollowUps(queue: [], blocked: nil))
        Task { for item in waiting { try? await send(item.content, to: model) } }
    }

    private func changeFollowUps(_ model: ThreadModel, _ op: JSONValue) async throws {
        guard let connection, canControl else { throw RemoteError.notConnected }
        let result = try await connection.call("updateFollowUps", [.string(model.threadID), op], as: FollowUps.self)
        model.apply(followUps: result)
    }

    /// Whether this thread's agent keeps a goal the computer can follow.
    func canSetGoal(threadID: String) -> Bool {
        guard let thread = thread(threadID), mayControl else { return false }
        return isSample || (computerProtocol >= 2 && thread.isDirect && ["claude", "codex"].contains(thread.harnessId ?? ""))
    }

    /// Forgets the thread's goal. The computer stops a turn working toward it first.
    func clearGoal(in model: ThreadModel) async throws {
        if isSample {
            if let live = model.liveRun { try await stop(live) }
            if let index = threads.firstIndex(where: { $0.id == model.threadID }) { threads[index].goal = nil }
            return
        }
        guard let connection, canControl else { throw RemoteError.notConnected }
        _ = try await connection.call("clearSessionGoal", [.string(model.threadID)], as: JSONValue?.self)
    }

    func stop(_ run: Run) async throws {
        try await stop(run, channel: "stopRun")
    }

    /// For an agent that ignores Stop: ends that turn's agent on the computer.
    func forceStop(_ run: Run) async throws {
        try await stop(run, channel: "forceStopRun")
    }

    private func stop(_ run: Run, channel: String) async throws {
        if isSample {
            var stopped = run
            stopped.status = .cancelled
            stopped.completedAt = Date.now.formatted(.iso8601)
            threadModels[run.sessionId]?.apply(run: stopped, watching: isVisible(run.sessionId))
            latestRuns[run.sessionId] = stopped
            pendingApprovals.removeAll { $0.runId == run.id }
            supervise(.run(stopped))
            sendSampleQueue(run.sessionId)
            return
        }
        guard let connection, canControl else { throw RemoteError.notConnected }
        let stopped = try await connection.call(channel, [.string(run.id)], as: Run.self)
        guard connection === self.connection else { return }
        threadModels[run.sessionId]?.apply(run: stopped, watching: isVisible(run.sessionId))
        if stopped.supersedes(latestRuns[run.sessionId]) { latestRuns[run.sessionId] = stopped }
    }

    /// Sends a failed turn's message again, with its files. The computer takes back only files a
    /// phone sent it; if any can't go, nothing is sent, so the agent never gets half a message.
    func retry(_ run: Run, in model: ThreadModel) async throws {
        let original = model.messages.last { $0.role == .user && $0.runId == run.id }
        let files = original?.attachments ?? []
        guard files.allSatisfy({ $0.path != nil }) else {
            throw RemoteError(message: String(localized: "The files sent with this message are on your computer. Try it again there."))
        }
        // A long message is cut short for the phone, in the page and in the list of turns; the turn itself has all of it.
        let content = if let original, original.contentTruncated != true { original.content } else { try await wholeRun(run).prompt ?? "" }
        let text = content.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty || !files.isEmpty else { return }
        do {
            try await send(text, to: model, skillID: run.skillId, attachments: files)
        } catch where Uploads.wereForgotten(error) {
            throw RemoteError(message: String(localized: "The files sent with this message are on your computer. Try it again there."))
        }
    }

    private func wholeRun(_ run: Run) async throws -> Run {
        if isSample { return run }
        return try await live().call("getRun", [.string(run.id)], as: Run.self)
    }

    /// Reads a message the computer had cut short. A reply is in its turn too, which is far less to read than the conversation.
    func loadWhole(_ message: ChatMessage, in model: ThreadModel) async throws {
        let connection = try live()
        if let runID = message.runId, let run = try? await connection.call("getRun", [.string(runID)], as: Run.self),
           let text = Self.whole(of: message, from: message.role == .user ? run.prompt : run.result) {
            model.show(whole: text, of: message.id)
            return
        }
        let all = try await connection.call("listMessages", [.string(message.sessionId)], as: [ChatMessage].self, timeout: .seconds(60))
        guard let found = all.first(where: { $0.id == message.id }) else {
            throw RemoteError(message: String(localized: "The message is no longer on your computer."))
        }
        model.show(whole: found.content, of: message.id)
    }

    /// A turn can hold other words than this message: only text that goes on from the part here is the rest of it.
    nonisolated static func whole(of message: ChatMessage, from text: String?) -> String? {
        guard let text, text.count > message.content.count, text.hasPrefix(message.content) else { return nil }
        return text
    }

    /// Plan or Act for the thread's next message; the thread keeps it.
    func setPlanning(_ planning: Bool, threadID: String) async throws -> String? {
        guard let index = threads.firstIndex(where: { $0.id == threadID }) else { return nil }
        if isSample { threads[index].turnMode = planning ? "plan" : "act"; return nil }
        guard let connection, canControl else { throw RemoteError.notConnected }
        nonisolated struct Result: Decodable, Sendable { let session: ChatThread; let detail: String? }
        let result = try await connection.call("setSessionTurnMode", [.string(threadID), .string(planning ? "plan" : "act")], as: Result.self)
        if let current = threads.firstIndex(where: { $0.id == result.session.id }) { threads[current] = result.session }
        scheduleSave()
        return result.detail
    }

    /// Allow once, allow for the rest of this agent session, or deny.
    nonisolated enum Decision: String, Sendable {
        case once = "approved_once"
        case thread = "approved_session"
        case deny = "denied"
    }

    /// "Allow for this conversation", where the computer would accept it: a pinned phone,
    /// on a request that takes it.
    func offersAllowForThread(_ approval: Approval) -> Bool {
        guard mayControl, isSample || activeHost?.fingerprint != nil else { return false }
        return approval.canApproveThread(direct: sessionID(forRun: approval.runId).flatMap(thread)?.isDirect == true)
    }

    /// Uploads need the pinned phone channel (the desktop refuses them elsewhere). With no connection
    /// a file waits in the draft and goes up once there is one.
    var canAttach: Bool { isSample || (mayControl && activeHost?.fingerprint != nil) }

    /// Why a file can't go to the computer, before any of it does. An agent that Capsule runs itself takes
    /// less than the computer does, and a picture is made to fit on the way.
    func refusal(size: Int, mimeType: String, direct: Bool) -> String? {
        if size > SharedInbox.maxFileSize { return SharedInbox.tooLarge }
        if direct, size > 2 * 1024 * 1024, !mimeType.hasPrefix("image/") {
            return String(localized: "That file is over 2 MB, the most this agent takes. Put it in the project folder and name it in your message.")
        }
        if mimeType == "application/pdf", !takesPDF { return String(localized: "Update Capsule on your computer to send it PDFs.") }
        return nil
    }

    func resolve(_ approval: Approval, _ decision: Decision) async throws {
        try await resolve(approvalID: approval.id, decision)
    }

    /// Photos in an answer came with the computer's second protocol. An older one would drop them without a word.
    var canAttachToAnswers: Bool { isSample || (canControl && canAttach && computerProtocol >= 2) }

    /// Answers an agent's question: question id to the chosen labels and any typed answer.
    func answer(_ approval: Approval, _ answers: [String: [String]], files: [String: [MessageAttachment]] = [:], threadID: String? = nil) async throws {
        if isSample { pendingApprovals.removeAll { $0.id == approval.id }; forgetAnswer(approval.id); return }
        guard let connection, canControl else { throw RemoteError.notConnected }
        let payload = JSONValue.object(answers.mapValues { .array($0.map(JSONValue.string)) })
        var arguments: [JSONValue] = [.string(approval.id), payload]
        if !files.isEmpty, let threadID {
            let named = files.mapValues { JSONValue.array($0.map { .object(["name": .string($0.name), "path": .string($0.path ?? "")]) }) }
            arguments.append(.object(["sessionId": .string(threadID), "files": .object(named)]))
        }
        answering.insert(approval.id)
        defer { answering.remove(approval.id) }
        do { _ = try await connection.call("answerAgentQuestion", arguments) } catch {
            // It closed while the answer was on its way. Refused, so what was written goes back.
            answering.remove(approval.id)
            if settledApprovals.contains(approval.id), (error as? RemoteError)?.mayHaveArrived != true { closed(approval) }
            throw error
        }
        if connection === self.connection { answered(approval.id) }
    }

    /// Questions being answered from here. The news that one closed can arrive before the answer's own reply.
    @ObservationIgnored private var answering: Set<String> = []

    private func forgetAnswer(_ approvalID: String) { for model in threadModels.values { model.answersInProgress[approvalID] = nil } }

    /// A question that nobody answered from here has closed: what was written for it goes to the message box.
    func closed(_ approval: Approval) {
        guard !answering.contains(approval.id) else { return }
        for model in threadModels.values { model.keepAnswer(to: approval) }
    }

    /// The computer took an answer. The turn carries on until its next event says otherwise.
    private func answered(_ approvalID: String) {
        let runID = pendingApprovals.first { $0.id == approvalID }?.runId
        settledApprovals.insert(approvalID)
        pendingApprovals.removeAll { $0.id == approvalID }
        forgetAnswer(approvalID)
        guard let runID, let threadID = sessionID(forRun: runID) else { return }
        if var run = latestRuns[threadID], run.id == runID, run.status == .approvalRequired, !pendingApprovals.contains(where: { $0.runId == runID }) {
            run.status = .running
            latestRuns[threadID] = run
        }
        updateActivity(threadID: threadID)
        scheduleSave()
    }

    /// Kept once the computer has taken the answer, never before.
    private func remember(_ approval: Approval?, _ decision: Decision) {
        guard let approval, !approval.isQuestion, let threadID = sessionID(forRun: approval.runId) else { return }
        let project = thread(threadID).flatMap { self.project($0.projectId) }
        model(for: threadID).answered[approval.runId] = AnsweredRequest(request: RequestSummary(approval, project: project).text, decision: decision)
    }

    func resolve(approvalID: String, _ decision: Decision) async throws {
        let approval = pendingApprovals.first { $0.id == approvalID }
        if isSample {
            remember(approval, decision)
            pendingApprovals.removeAll { $0.id == approvalID }
            if var run = latestRuns[SampleData.testsThread] {
                run.status = decision == .deny ? .cancelled : .completed
                run.completedAt = Date.now.formatted(.iso8601)
                run.updatedAt = run.completedAt!
                latestRuns[SampleData.testsThread] = run
                if isVisible(SampleData.testsThread) { markViewed(SampleData.testsThread) }
                threadModels[SampleData.testsThread]?.apply(run: run)
                supervise(.run(run))
                threadModels[SampleData.testsThread]?.apply(message: ChatMessage(
                    id: UUID().uuidString, sessionId: SampleData.testsThread, role: .assistant,
                    content: decision == .deny ? SampleData.deniedReply : SampleData.approvedReply,
                    runId: run.id, createdAt: run.updatedAt))
                sendSampleQueue(SampleData.testsThread)
                endSampleWork(saying: decision == .deny ? SampleData.deniedReply : SampleData.approvedReply)
            }
            return
        }
        guard let connection, canControl else { throw RemoteError.notConnected }
        _ = try await connection.call("resolveApproval", [.string(approvalID), .string(decision.rawValue)])
        if connection === self.connection { remember(approval, decision); answered(approvalID) }
    }

    /// From a notification action: connect if needed, decide once, never retry.
    func resolveFromNotification(approvalID: String, _ decision: Decision, hostID: UUID? = nil) async -> Bool {
        // A real request answered from outside the app ends the sample; its own is answered in it.
        if isSample, approvalID != SampleData.approvalID { endSample() }
        defer { if !isForeground { Task { await enterBackground() } } }
        if let hostID, hostID != activeHostID {
            syncWatchers()
            guard let watcher = watchers[hostID] else { return false }
            for _ in 0..<40 where !watcher.isConnected { try? await Task.sleep(for: .milliseconds(250)) }
            return await watcher.resolve(approvalID: approvalID, decision)
        }
        if !isSample {
            await retryNow()
            for _ in 0..<40 where !isConnected {
                try? await Task.sleep(for: .milliseconds(250))
            }
        }
        do {
            try await resolve(approvalID: approvalID, decision)
            return true
        } catch {
            return false
        }
    }

    func createThread(in projectID: String, agentID: String? = nil) async throws -> ChatThread {
        if isSample {
            let now = Date.now.formatted(.iso8601)
            let thread = ChatThread(id: UUID().uuidString, projectId: projectID, agentId: agentID ?? "claude",
                                    title: String(localized: "New conversation"),
                                    createdAt: now, updatedAt: now)
            threads.insert(thread, at: 0)
            return thread
        }
        guard let connection, canControl else { throw RemoteError.notConnected }
        if let lost = lostCreation, lost.projectID == projectID, lost.agentID == agentID {
            // The computer never answered for the last one. If it made it, that's the one to use.
            let threads = try await connection.call("listSessions", as: [ChatThread].self)
            for thread in Self.leftover(lost, in: threads, runs: latestRuns) {
                let page = try await connection.call("listMessagePage", [.string(thread.id), .object(["limit": .number(1)])], as: MessagePage.self)
                guard page.messages.isEmpty else { continue }
                lostCreation = nil
                return adopt(thread, from: connection)
            }
        }
        var input: [String: JSONValue] = ["projectId": .string(projectID)]
        if let agentID { input["agentId"] = .string(agentID) }
        let attempt = LostCreation(projectID: projectID, agentID: agentID, known: Set(threads.map(\.id)), at: .now)
        do {
            let thread = try await connection.call("createSession", [.object(input)], as: ChatThread.self)
            lostCreation = nil
            return adopt(thread, from: connection)
        } catch {
            if (error as? RemoteError)?.mayHaveArrived == true { lostCreation = attempt }
            throw error
        }
    }

    private func adopt(_ thread: ChatThread, from connection: Connection) -> ChatThread {
        if connection === self.connection, !threads.contains(where: { $0.id == thread.id }) { threads.insert(thread, at: 0) }
        return thread
    }

    /// A new conversation asked for and never confirmed.
    nonisolated struct LostCreation: Sendable {
        var projectID: String
        var agentID: String?
        /// There before it was asked for.
        var known: Set<String>
        var at: Date
    }
    @ObservationIgnored private var lostCreation: LostCreation?

    /// What could be the conversation nobody confirmed: new since, in the same place, and never used.
    nonisolated static func leftover(_ lost: LostCreation, in threads: [ChatThread], runs: [String: Run]) -> [ChatThread] {
        threads.filter { thread in
            !lost.known.contains(thread.id) && thread.projectId == lost.projectID && !thread.isArchived && runs[thread.id] == nil
                && (lost.agentID == nil || thread.agentId == lost.agentID)
                // Phone and computer clocks differ a little.
                && Timestamp.date(thread.createdAt).map { $0 > lost.at.addingTimeInterval(-120) } == true
        }
    }

    // MARK: Offline copy

    private func clearData() {
        savePacer.cancel()
        lastRead = nil; settledApprovals = []; lostCreation = nil; recentlyOpen = []
        pendingJump = nil
        projects = []; threads = []; latestRuns = [:]; pendingApprovals = []
        channels = []; channelPages = [:]; channelThreads = [:]; channelFiles = [:]; channelError = nil; channelsLoaded = false; sampleMessages = []
        threadModels = [:]; cachedMessages = [:]; lastSynced = nil; grantedScopes = []
        syncError = nil; actionError = nil; undo = nil; liveSteps = [:]
        modelCatalogs = [:]; steersByDefault = true; defaultAgentID = nil; sampleGit = nil
        lastConnected = nil; lastConnectionProblem = nil; computerVersion = nil; computerProtocol = 0
    }

    private func restoreSnapshot() {
        guard let id = activeHostID, let snapshot = Persistence.loadSnapshot(id) else { return }
        projects = snapshot.projects
        threads = snapshot.threads
        latestRuns = snapshot.latestRuns
        pendingApprovals = snapshot.pendingApprovals
        cachedMessages = snapshot.messages
        channels = snapshot.channels ?? []
        channelPages = snapshot.channelPages ?? [:]
        lastSynced = snapshot.savedAt
    }

    private func scheduleSave() {
        guard !isSample, let id = activeHostID else { return }
        savePacer.request { [weak self] in
            guard let self, id == activeHostID else { return }
            await saveCopy()
            publishWidget()
        }
    }

    /// Writes the offline copy now. Leaving the app is the last chance to: iOS can end it without a word.
    func saveCopy() async {
        guard !isSample, let id = activeHostID, let savedAt = lastSynced else { return }
        // Keep the most recently active threads' recent messages, not every thread ever opened.
        let recent = Set(threads.sorted { $0.updatedAt > $1.updatedAt }.prefix(30).map(\.id))
        let snapshot = Snapshot(projects: projects, threads: threads, latestRuns: latestRuns, pendingApprovals: pendingApprovals,
                                messages: cachedMessages.filter { recent.contains($0.key) }, savedAt: savedAt, channels: channels,
                                channelPages: channelPages.filter { page in channels.contains { $0.id == page.key } })
        await Task.detached { Persistence.saveSnapshot(snapshot, for: id) }.value
    }
}

nonisolated enum ThreadStatus: Equatable {
    case idle, working, needsApproval, failed, stopped, unread
}
