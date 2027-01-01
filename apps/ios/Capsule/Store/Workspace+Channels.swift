import Foundation

/*
 * Channels: the list, and whatever is on screen of them. The computer says only
 * that something changed, so both are read again; what is not on screen waits
 * until it is opened. A message is sent once and never again by itself.
 */
extension Workspace {
    /// Whether this device may write in a channel. An older computer lets a paired device only read.
    var mayTalk: Bool { mayControl && (isSample || !isConnected || computerTakesPosts) }
    var canTalk: Bool { canControl && mayTalk }

    func channel(_ id: String) -> ChannelSummary? { channels.first { $0.id == id } }

    /// The latest spoken in first. Archived ones only when asked for.
    func channels(archived: Bool) -> [ChannelSummary] {
        channels.filter { archived || $0.channel.endedAt == nil }.sorted { ($0.last?.at ?? "") > ($1.last?.at ?? "") }
    }

    /// Requests of the agents working in a channel, or in one of its threads, oldest first.
    func approvals(in place: ChannelPlace) -> [(member: ChannelMember, approval: Approval)] {
        guard let summary = channel(place.channelID) else { return [] }
        let asking = summary.channel.members.filter { place.root == nil || summary.answering[$0.sessionId] == place.root }
        return pendingApprovals.compactMap { approval in
            asking.first { $0.sessionId == sessionID(forRun: approval.runId) }.map { ($0, approval) }
        }.sorted { $0.1.createdAt < $1.1.createdAt }
    }

    // MARK: Reading

    /// How many views show a place, and how far back its feed goes. Turning the phone puts up the new view before the old one goes.
    struct Watched { var views = 0, limit = ChannelPage.size }

    /// Keeps a place read while it is on screen.
    func watch(_ place: ChannelPlace) {
        watchedPlaces[place, default: Watched()].views += 1
        channelsChanged()
    }
    func unwatch(_ place: ChannelPlace) {
        watchedPlaces[place]?.views -= 1
        if watchedPlaces[place]?.views == 0 { watchedPlaces[place] = nil }
    }
    func readEarlier(_ place: ChannelPlace) {
        watchedPlaces[place]?.limit = (channelPages[place.channelID]?.posts.count ?? 0) + ChannelPage.size
        channelsChanged()
    }

    func channelsChanged() {
        guard !isSample else { return }
        channelsReading.ask { [weak self] in await self?.readChannels() }
    }

    private func readChannels() async {
        guard let connection = try? live() else { return }
        do {
            let list = try await connection.call("listChannels", as: [ChannelSummary].self)
            guard connection === (try? live()) else { return }
            channels = list
            channelsLoaded = true
            for (place, watched) in watchedPlaces where list.contains(where: { $0.id == place.channelID }) {
                if let root = place.root {
                    let thread = try await connection.call("readChannelThread", [.string(place.channelID), .number(Double(root))], as: [ChannelMessage].self)
                    guard connection === (try? live()) else { return }
                    channelThreads[place] = thread
                } else {
                    let page = try await connection.call("readChannel", [.string(place.channelID), .number(Double(min(watched.limit, ChannelPage.most)))], as: ChannelPage.self)
                    guard connection === (try? live()) else { return }
                    channelPages[place.channelID] = page
                }
            }
            channelError = nil
        } catch {
            // One without channels refuses the first call: then there are none to show.
            if connection === (try? live()) { channelError = error.localizedDescription }
        }
    }

    /// What came of a finished task. Nothing from a computer that does not say.
    func taskReport(_ channelID: String, _ seq: Int) async -> TaskReport? {
        isSample ? SampleData.taskReports[seq] : try? await live().call("readTaskReport", [.string(channelID), .number(Double(seq))], as: TaskReport.self)
    }

    // MARK: Writing

    var canAttachInChannels: Bool { canTalk && canAttach && (isSample || computerTakesChannelFiles) }

    func change(_ channelID: String, _ op: ChannelOp) async throws {
        if isSample { try await changeSample(op); return }
        guard canTalk else { throw RemoteError.notConnected }
        let summary = try await live().call("updateChannel", [.string(channelID), op.value], as: ChannelSummary.self)
        if let index = channels.firstIndex(where: { $0.id == channelID }) { channels[index] = summary }
        channelsChanged()
    }

    /// The channel is on screen, so what is in it has been read.
    func markChannelSeen(_ id: String) async {
        guard isWatching, canTalk, channel(id)?.unread ?? 0 > 0 else { return }
        // Nothing to say if it fails: the count stays, and is sent with the next message or look.
        try? await change(id, .seen)
    }

    // MARK: Sample

    func showSampleChannel(_ messages: [ChannelMessage]) {
        guard let index = channels.firstIndex(where: { $0.id == SampleData.channelID }) else { return }
        let page = ChannelPage(messages, pins: channels[index].channel.pins ?? [])
        channelPages[SampleData.channelID] = page
        for post in page.posts {
            channelThreads[ChannelPlace(channelID: SampleData.channelID, root: post.seq)] = messages.filter { $0.seq == post.seq || $0.thread == post.seq }
        }
        channels[index].last = messages.last.map { .init(from: $0.from, text: $0.words, at: $0.createdAt) }
        sampleMessages = messages
    }

    /// Its agent's request was answered: the work it waited for ends in the channel too.
    func endSampleWork(saying text: String) {
        guard let index = channels.firstIndex(where: { $0.id == SampleData.channelID }) else { return }
        let root = channels[index].answering[SampleData.testsThread]
        channels[index].answering = [:]
        channels[index].states = [:]
        showSampleChannel(sampleMessages + [.sample(sampleMessages.count + 1, from: "claude", text, thread: root)])
    }

    private func changeSample(_ op: ChannelOp) async throws {
        guard let index = channels.firstIndex(where: { $0.id == SampleData.channelID }) else { return }
        var messages = sampleMessages
        switch op {
        case .post(let text, let root, let task, let files):
            let seq = messages.count + 1
            var message = ChannelMessage.sample(seq, from: "you", text, thread: root)
            if !files.isEmpty { message.files = files }
            if task { message.task = .init(state: "open", owner: ChannelNaming.recipients(of: text, in: channels[index].channel, thread: []).first) }
            messages += [message, .sample(seq + 1, from: "capsule", SampleData.cannedReply, thread: root ?? seq)]
        case .task(let seq, let done):
            for at in messages.indices where messages[at].seq == seq { messages[at].task = .init(state: done ? "done" : "open", owner: messages[at].task?.owner) }
        case .pin(let seq, let on): channels[index].channel.pins = (channels[index].channel.pins ?? []).filter { $0 != seq } + (on ? [seq] : [])
        case .seen: channels[index].unread = 0; channels[index].asked = 0
        case .stop:
            // With its turn goes the request that turn waited for.
            for member in channels[index].channel.members { if let run = latestRuns[member.sessionId], run.status.isLive { try await stop(run) } }
            channels[index].answering = [:]
            channels[index].states = [:]
            channels[index].channel.paused = String(localized: "You stopped the agents.")
        case .proceed, .retry: channels[index].channel.paused = nil
        }
        showSampleChannel(messages)
    }
}

extension ChannelPage {
    /// How many messages come at a time, as on the computer.
    nonisolated static let size = 60
    /// As far back as the computer goes (`CHANNEL_PAGE_MAX`).
    nonisolated static let most = 1200

    /// The page the computer would make of these.
    nonisolated init(_ messages: [ChannelMessage], pins: [Int]) {
        posts = messages.filter { $0.thread == nil }.map { post in
            var post = post
            let below = messages.filter { $0.thread == post.seq }
            post.replies = below.count
            post.lastReply = below.last.map { .init(seq: $0.seq, at: $0.createdAt, from: $0.from, text: $0.words) }
            return post
        }
        more = false
        tasks = messages.filter { $0.task?.isDone == false } + messages.filter { $0.task?.isDone == true }.reversed()
        pinned = pins.reversed().compactMap { seq in messages.first { $0.seq == seq } }
    }
}

extension ChannelMessage {
    nonisolated static func sample(_ seq: Int, from: String, _ text: String, thread: Int? = nil, task: Task? = nil, runId: String? = nil, minutes: Double = 0) -> ChannelMessage {
        ChannelMessage(seq: seq, thread: thread, task: task, runId: runId, from: from, text: text,
                       createdAt: Date.now.addingTimeInterval(-minutes * 60).formatted(.iso8601))
    }
}
