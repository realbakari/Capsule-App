import Foundation
import Testing
@testable import Capsule

private func thread(_ key: String? = "direct:claude:1", harness: String? = "claude", state: String? = "running") -> ChatThread {
    ChatThread(id: "t", projectId: "p", agentId: harness, title: "T", harnessId: harness, harnessState: state, openclawSessionKey: key,
               createdAt: "2026-01-01T10:00:00.000Z", updatedAt: "2026-01-01T10:00:00.000Z")
}
private let refused = RemoteError(message: "No"), silent = RemoteError(message: "Timed out", mayHaveArrived: true)

@Suite("Choosing a model")
@MainActor
struct ModelChoiceTests {
    private func report(_ json: String) throws -> AgentReport { try JSONDecoder().decode(AgentReport.self, from: Data(json.utf8)) }

    @Test func theAgentsOwnSettingComesFirst() throws {
        let report = try report(#"{"models":{"currentModelId":"old","availableModels":[{"modelId":"a","name":"Model A"},{"modelId":"b","name":"B","isLegacy":true}]},"reported":{"configOptions":[{"id":"mode","type":"select","name":"Mode","choices":[{"value":"x","name":"X"}]},{"id":"m","type":"select","category":"model","name":"Model","currentValue":"b","choices":[{"value":"a"},{"value":"b","name":"Bee","description":"Older"}]}]}}"#)
        let catalog = try #require(report.catalog(settableOnly: true))
        #expect(catalog.currentID == "b")
        #expect(catalog.models.map(\.name) == ["Model A", "Bee"])
        #expect(catalog.models.map(\.isLegacy) == [false, true])
    }

    @Test func aListThatCannotBeSetIsNoChoiceForADirectAgent() throws {
        let report = try report(#"{"models":{"availableModels":[{"modelId":"a","name":"A"}]}}"#)
        #expect(report.catalog(settableOnly: true) == nil)
        #expect(report.catalog()?.models.map(\.id) == ["a"])
        #expect(try self.report("{}").catalog() == nil)
    }

    /// A part this app can't read leaves the rest.
    @Test func anOddPartDoesNotHideTheCommands() throws {
        let report = try report(#"{"availableCommands":[{"name":"review","description":"Look"}],"models":"none","reported":7}"#)
        #expect(report.commands.map(\.name) == ["review"])
        #expect(report.catalog() == nil)
    }

    @Test func olderModelsStandApartUnlessInUse() {
        let catalog = ModelCatalog(models: [.init(id: "n1", name: "New One"), .init(id: "o1", name: "Old One", isLegacy: true)])
        #expect(catalog.matching("", current: nil).models.map(\.id) == ["n1"])
        #expect(catalog.matching("", current: nil).older.map(\.id) == ["o1"])
        #expect(catalog.matching("", current: "o1").models.map(\.id) == ["n1", "o1"])
        #expect(catalog.matching("one old", current: nil).older.map(\.id) == ["o1"])
        #expect(catalog.matching("two", current: nil).models.isEmpty)
    }

    @Test func theChoiceIsKeptWithTheConversation() async throws {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        let before = try #require(workspace.thread(SampleData.docsThread))
        #expect(try await workspace.models(for: before)?.currentID == "sample-large")
        try await workspace.setModel("sample-fast", threadID: before.id)
        let after = try #require(workspace.thread(before.id))
        #expect(after.modelOverride == "sample-fast")
        #expect(workspace.modelName(of: after) == "Sample Fast")
    }

    /// Without the agent, a computer drops the model of a conversation made for another one.
    @Test func theAgentGoesAlongBeforeItHasStarted() {
        #expect(Workspace.modelArguments("m", threadID: "t", agentID: "codex") == [.string("t"), .string("m"), .string("codex")])
        #expect(Workspace.modelArguments("m", threadID: "t", agentID: nil) == [.string("t"), .string("m")])
    }

    @Test func onlyWhereTheComputerCanDoIt() {
        let workspace = Workspace(preview: true)
        #expect(!workspace.hasPhoneControls)
        #expect(!workspace.canChooseModel(thread()))
        #expect(!workspace.canCommit)
        #expect(!workspace.canTriage)
        workspace.startSample()
        #expect(workspace.canChooseModel(thread()))
        #expect(!workspace.canChooseModel(thread(nil, harness: nil)))
        #expect(workspace.agentForModels(chosen: nil, project: SampleData.projects[0]) == nil)
        #expect(workspace.agentForModels(chosen: "codex", project: nil) == "codex")
        // The computer's own default stands in when the project names none.
        workspace.defaultAgentID = "claude"
        #expect(workspace.agentForModels(chosen: nil, project: SampleData.projects[0]) == "claude")
    }
}

@Suite("Sending into a running turn")
@MainActor
struct SteeringTests {
    @Test(arguments: [("direct:claude:1", "running", true), ("direct:codex:1", "waiting", true), ("direct:gemini:1", "running", false),
                      ("direct:acp:1", "running", false), ("agent:main:acp:1", "running", true), ("direct:claude:1", "closed", false)])
    func whichAgentsTakeOne(_ key: String, _ state: String, _ can: Bool) {
        #expect(Workspace.canSteer(thread(key, state: state)) == can)
    }

    @Test func notBeforeTheAgentHasStarted() { #expect(!Workspace.canSteer(thread(nil))) }

    @Test(arguments: [("Use the new name", 0, nil as String?, true), ("/compact", 0, nil, false), ("  /review now", 0, nil, false),
                      ("Look at this", 1, nil, false), ("Look at this", 0, "s", false), ("  ", 0, nil, false)])
    func onlyPlainWords(_ text: String, _ files: Int, _ skill: String?, _ plain: Bool) {
        #expect(Workspace.isPlain(text, files: files, skillID: skill) == plain)
    }

    @Test func aRefusalQueuesItOnce() async throws {
        var steered = 0, queued = 0
        let went = try await Workspace.deliver(steer: { steered += 1; throw refused }) { queued += 1 }
        #expect(went == .queuedInstead && steered == 1 && queued == 1)
        #expect(try await Workspace.deliver(steer: { steered += 1 }) { queued += 1 } == .steered)
        #expect(queued == 1)
        #expect(try await Workspace.deliver(steer: nil) { queued += 1 } == .queued)
    }

    /// The agent may have it, so it isn't sent a second way.
    @Test func anAnswerThatNeverCameQueuesNothing() async {
        var queued = 0
        await #expect(throws: RemoteError.self) { try await Workspace.deliver(steer: { throw silent }) { queued += 1 } }
        #expect(queued == 0)
    }

    @Test func aWaitingMessageMovesIntoTheTurn() async throws {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        let model = workspace.model(for: SampleData.testsThread)
        for text in ["one", "two"] { try await workspace.queue(text, in: model) }
        try await workspace.steerQueued(model.followUps.queue[0], in: model)
        #expect(model.followUps.queue.map(\.content) == ["two"])
        #expect(model.messages.filter { $0.kind == "steer" }.map(\.content) == ["one"])
    }

    @Test func wordsGivenBackGoAfterWhatIsBeingWritten() {
        let model = ThreadModel(threadID: UUID().uuidString)
        defer { model.draft = "" }
        model.draft = "half a thought"
        model.giveBack("one")
        #expect(model.draft == "half a thought\n\none")
        model.beginEditing(QueuedPrompt(id: "q", content: "queued", createdAt: "1"))
        model.giveBack("two")
        #expect(model.draft == "queued")
        model.endEditing()
        #expect(model.draft == "half a thought\n\none\n\ntwo")
    }
}

@Suite("Committing from the phone")
@MainActor
struct CommitTests {
    private func status(branch: String? = "fix", ahead: Int? = nil, upstream: String? = nil, remote: String? = "origin") -> GitStatus {
        GitStatus(available: true, isRepo: true, branch: branch, dirty: false, changed: 0, summary: "", files: [], branches: [], ahead: ahead,
                  upstream: upstream, pushRemote: remote, defaultBranch: "main")
    }

    @Test func whenThereIsSomethingToPush() {
        #expect(status(ahead: 2, upstream: "origin/fix").canPush)
        #expect(!status(ahead: 0, upstream: "origin/fix").canPush)
        #expect(status().canPush)
        #expect(!status(remote: nil).canPush)
        #expect(!status(branch: nil, ahead: 1).canPush)
        var merging = status(ahead: 1, upstream: "origin/fix")
        merging.operation = GitOperation(kind: "merge")
        #expect(!merging.canPush)
    }

    @Test func theDefaultBranchIsToldApart() {
        #expect(status(branch: "main").isOnDefaultBranch)
        #expect(!status(branch: "fix").isOnDefaultBranch)
        #expect(!status(branch: nil).isOnDefaultBranch)
    }

    @Test func theComputersStatusIsRead() throws {
        let json = #"{"available":true,"isRepo":true,"branch":"main","dirty":true,"changed":1,"summary":"","files":[{"path":"a","code":" M"}],"branches":["main"],"upstream":"origin/main","pushRemote":"origin","defaultBranch":"main","operation":{"kind":"rebase","step":1}}"#
        let status = try JSONDecoder().decode(GitStatus.self, from: Data(json.utf8))
        #expect(status.isOnDefaultBranch && status.operation?.kind == "rebase")
    }

    @Test func onlyTheChosenFilesGo() async throws {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        let paths = SampleProject.status.files.map(\.path)
        let after = try await workspace.commit([paths[0]], message: "Add the chart", projectID: SampleData.projectID, threadID: nil)
        #expect(after.files.map(\.path) == Array(paths.dropFirst()))
        #expect(after.ahead == 2)
        #expect(try await workspace.push(projectID: SampleData.projectID, threadID: nil, toDefaultBranch: false).canPush == false)
        #expect(try await workspace.gitStatus(projectID: SampleData.projectID, threadID: nil).ahead == 0)
        // Starting the sample again starts over.
        workspace.startSample()
        #expect(try await workspace.gitStatus(projectID: SampleData.projectID, threadID: nil).files.count == paths.count)
    }
}

@Suite("Settled, snoozed and read")
@MainActor
struct TriageTests {
    private let finished = "2026-01-01T10:00:00.000Z", unread = "2026-01-01T09:59:59.999Z", earlier = "2026-01-01T08:00:00.000Z", later = "2026-01-01T11:00:00.000Z"

    @Test func snoozedComesBackByItself() throws {
        let now = Date.now
        var it = thread()
        it.settledAt = earlier
        #expect(it.shelf(at: now) == .settled)
        it.snoozedUntil = now.addingTimeInterval(60).formatted(.iso8601)
        #expect(it.shelf(at: now) == .snoozed)
        it.settledAt = nil
        #expect(it.shelf(at: now.addingTimeInterval(120)) == .active)
    }

    @Test func settleSnoozeAndBack() async throws {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        func it() throws -> ChatThread { try #require(workspace.thread(SampleData.docsThread)) }
        try await workspace.triage(try it(), .settle)
        #expect(workspace.shelf(of: try it()) == .settled)
        try await workspace.triage(try it(), .snooze(until: .now.addingTimeInterval(3600)))
        #expect(workspace.shelf(of: try it()) == .snoozed)
        #expect(try it().settledAt == nil)
        try await workspace.triage(try it(), .wake)
        #expect(workspace.shelf(of: try it()) == .active)
    }

    @Test func oneThatWaitsForYouIsNeverPutAway() throws {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        var it = try #require(workspace.thread(SampleData.testsThread))
        #expect(!workspace.maySettle(it))
        it.settledAt = finished
        #expect(workspace.shelf(of: it) == .active)
    }

    @Test func whatTheComputerIsTold() {
        #expect(ThreadTriage.viewed(at: "x").json == .object(["kind": .string("viewed"), "at": .string("x")]))
        #expect(ThreadTriage.snooze(until: Date(timeIntervalSince1970: 0)).json == .object(["kind": .string("snooze"), "until": .string("1970-01-01T00:00:00Z")]))
    }

    @Test func aMarkHereGoesOutOnlyWhenItIsNews() {
        // Read here while away.
        #expect(ReadMark.next(finished, before: earlier, now: earlier, finished: finished) == .tell)
        // Read there too, later or at the same moment.
        #expect(ReadMark.next(finished, before: earlier, now: later, finished: finished) == .drop)
        #expect(ReadMark.next(finished, before: earlier, now: finished, finished: finished) == .drop)
        // Marked unread there since; before that, reading it here was the later act.
        #expect(ReadMark.next(finished, before: later, now: unread, finished: finished) == .drop)
        #expect(ReadMark.next(finished, before: unread, now: unread, finished: finished) == .tell)
    }

    @Test func anUnreadMarkGivesWayToLaterReading() {
        let mark = Workspace.markedUnread
        #expect(ReadMark.next(mark, before: finished, now: finished, finished: finished) == .tell)
        #expect(ReadMark.next(mark, before: finished, now: later, finished: finished) == .drop)
        #expect(ReadMark.next(mark, before: earlier, now: earlier, finished: finished) == .drop)
    }

    @Test func theComputersReadingCounts() throws {
        let workspace = Workspace(preview: true)
        var it = thread(nil)
        it.lastViewedAt = earlier
        workspace.take(Lists(threads: [it], runs: [Run(id: "r", sessionId: "t", status: .completed, createdAt: earlier, updatedAt: finished, completedAt: finished)]), asked: Asked())
        #expect(workspace.status(of: it) == .unread)
        it.lastViewedAt = finished
        #expect(workspace.status(of: it) == .idle)
        it.lastViewedAt = unread
        #expect(workspace.status(of: it) == .unread)
        #expect(ReadMark.isUnread(unread, finished: finished))
        #expect(!ReadMark.isUnread(earlier, finished: finished))
    }

    @Test func timesPeopleThinkIn() throws {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = try #require(TimeZone(identifier: "UTC"))
        func at(_ text: String) throws -> Date { try #require(Timestamp.date(text)) }
        // A Thursday morning.
        let morning = SnoozePreset.all(from: try at("2026-01-01T10:20:00Z"), calendar: calendar)
        #expect(morning.map(\.id) == [.laterToday, .thisEvening, .tomorrow, .nextWeek])
        #expect(morning.map(\.date) == [try at("2026-01-01T14:00:00Z"), try at("2026-01-01T18:00:00Z"), try at("2026-01-02T09:00:00Z"), try at("2026-01-05T09:00:00Z")])
        // Late on a Monday nothing is left of today, and next week is a week away.
        let night = SnoozePreset.all(from: try at("2026-01-05T22:30:00Z"), calendar: calendar)
        #expect(night.map(\.id) == [.tomorrow, .nextWeek])
        #expect(night.last?.date == (try at("2026-01-12T09:00:00Z")))
    }
}
