import Foundation
import SwiftUI
import Testing
import UIKit
@testable import Capsule

private let noon = "2026-01-01T12:00:00Z"
private func later(_ seconds: TimeInterval) -> String { Date.now.addingTimeInterval(seconds).formatted(.iso8601) }
private func said(_ text: String, id: String = UUID().uuidString, role: ChatMessage.Role = .user, run: String? = nil, at: String = later(1)) -> ChatMessage {
    ChatMessage(id: id, sessionId: "s", role: role, content: text, runId: run, createdAt: at)
}
private func page(_ messages: [ChatMessage], more: Bool = false) -> MessagePage { MessagePage(messages: messages, hasMore: more) }
private func run(_ id: String, _ status: RunStatus = .completed, created: String = noon) -> Run {
    Run(id: id, sessionId: "s", status: status, createdAt: created, updatedAt: created)
}
private func file(_ name: String = "a.txt", _ text: String = "words") -> PendingAttachment {
    PendingAttachment(name: name, mimeType: "text/plain", data: Data(text.utf8))
}

@Suite("A message nobody confirmed", .serialized)
@MainActor
struct UnconfirmedMessageTests {
    private func model(_ typed: String) -> ThreadModel {
        let model = ThreadModel(threadID: UUID().uuidString)
        model.replaceMessages(page([said("Earlier", at: noon)]))
        model.draft = typed
        return model
    }
    private func forget(_ model: ThreadModel) { model.draft = ""; DraftFiles.remove(model.threadID) }

    @Test func itLeavesTheBoxWhenItTurnsUpInTheConversation() {
        let model = model("Run the tests ")
        defer { forget(model) }
        model.willSend("Run the tests", typed: model.draft, files: [], skillID: nil)
        model.sendFailed(RemoteError.disconnected)
        #expect(model.draft == "Run the tests ")
        #expect(model.sendError != nil)
        model.replaceMessages(page([said("Earlier", at: noon), said("Run the tests")]))
        #expect(model.draft.isEmpty)
        #expect(model.sendError == nil)
        #expect(model.unconfirmed == nil)
    }

    @Test func itLeavesTheBoxWhenItsEventCameBeforeTheBadNews() {
        let model = model("Run the tests")
        defer { forget(model) }
        model.willSend("Run the tests", typed: model.draft, files: [], skillID: nil)
        model.apply(message: said("Run the tests"))
        #expect(model.draft == "Run the tests")
        model.sendFailed(RemoteError.timedOut("sendMessage"))
        #expect(model.draft.isEmpty)
        #expect(model.sendError == nil)
    }

    /// The computer answers once the agent has started; the message is in the conversation long before.
    @Test func theNextMessageNeedNotWaitForTheAgentToStart() async throws {
        let model = model("Run the tests")
        defer { forget(model) }
        let (started, start) = AsyncThrowingStream<Never, any Error>.makeStream()
        model.willSend("Run the tests", typed: model.draft, files: [], skillID: nil)
        let sending = Task {
            try await model.untilArrived { for try await _ in started {} }
            model.didSend()
        }
        await Task.yield()
        #expect(model.isSending)
        model.apply(message: said("Run the tests"))
        try await sending.value
        #expect(!model.isSending)
        #expect(model.draft.isEmpty)
        // The next one is on its way when the first request runs out of time.
        model.draft = "Then lint"
        model.willSend("Then lint", typed: model.draft, files: [], skillID: nil)
        start.finish(throwing: RemoteError.timedOut("sendMessage"))
        for _ in 0..<5 { await Task.yield() }
        #expect(model.isSending)
        #expect(model.unconfirmed?.text == "Then lint")
        #expect(model.draft == "Then lint")
        #expect(model.sendError == nil)
    }

    @Test func aMessageThatNeverArrivedStillFails() async {
        let model = model("Run the tests")
        defer { forget(model) }
        model.willSend("Run the tests", typed: model.draft, files: [], skillID: nil)
        await #expect(throws: RemoteError.self) { try await model.untilArrived { throw RemoteError(message: "Refused.") } }
        #expect(model.draft == "Run the tests")
    }

    @Test func itLeavesTheBoxWhenItIsWaitingInTheQueue() {
        let model = model("Then deploy")
        defer { forget(model) }
        model.apply(followUps: FollowUps(queue: [QueuedPrompt(id: "old", content: "Then deploy", createdAt: later(0))]))
        model.willSend("Then deploy", typed: model.draft, files: [], skillID: nil)
        model.sendFailed(RemoteError.timedOut("updateFollowUps"))
        #expect(model.draft == "Then deploy")
        model.apply(followUps: FollowUps(queue: [QueuedPrompt(id: "old", content: "Then deploy", createdAt: later(0)), QueuedPrompt(id: "new", content: "Then deploy", createdAt: later(1))]))
        #expect(model.draft.isEmpty)
    }

    @Test func otherMessagesDoNotCountAsIt() {
        let model = model("Go on")
        defer { forget(model) }
        model.willSend("Go on", typed: model.draft, files: [], skillID: nil)
        model.sendFailed(RemoteError.disconnected)
        // The same words from yesterday, from the agent, with files, and other words altogether.
        var withFile = said("Go on")
        withFile.attachments = [MessageAttachment(name: "a", path: "p")]
        model.replaceMessages(page([said("Go on", at: "2026-01-02T12:00:00Z"), said("Go on", role: .assistant), withFile, said("Go on then")]))
        #expect(model.draft == "Go on")
        #expect(model.sendError != nil)
    }

    @Test func aRefusedMessageIsNotWaitedFor() {
        let model = model("Go on")
        defer { forget(model) }
        model.willSend("Go on", typed: model.draft, files: [], skillID: nil)
        model.sendFailed(RemoteError(message: "Refused."))
        model.apply(message: said("Go on"))
        #expect(model.draft == "Go on")
        #expect(model.sendError == "Refused.")
    }

    @Test func whatWasAddedSinceStays() {
        let model = model("Run the tests")
        defer { forget(model) }
        model.willSend("Run the tests", typed: model.draft, files: [], skillID: nil)
        model.sendFailed(RemoteError.disconnected)
        model.draft = "Run the tests and then lint"
        model.apply(message: said("Run the tests"))
        #expect(model.draft == "and then lint")
    }

    @Test func itIsStillKnownAfterTheAppWasClosed() {
        let first = model("Run the tests")
        defer { forget(first) }
        first.willSend("Run the tests", typed: first.draft, files: [], skillID: nil)
        // Closed here: no answer, no failure.
        let second = ThreadModel(threadID: first.threadID)
        #expect(second.draft == "Run the tests")
        #expect(second.sendError == RemoteError.timedOut("sendMessage").message)
        second.replaceMessages(page([said("Run the tests")]))
        #expect(second.draft.isEmpty)
        #expect(ThreadModel(threadID: first.threadID).sendError == nil)
    }
}

@Suite("Keeping what goes with a message", .serialized)
@MainActor
struct KeptDraftTests {
    private func root() throws -> URL {
        let root = FileManager.default.temporaryDirectory.appending(path: "drafts-\(UUID().uuidString)", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        return root
    }

    @Test func filesAndTheSkillOutlastTheApp() {
        let id = UUID().uuidString
        defer { DraftFiles.remove(id) }
        let first = ThreadModel(threadID: id)
        first.attachments = [file("notes.txt", "one"), file("log.txt", "two")]
        first.skill = SkillInfo(id: "review", name: "Review")
        let second = ThreadModel(threadID: id)
        #expect(second.attachments.map(\.name) == ["notes.txt", "log.txt"])
        #expect(second.attachments.map(\.data) == [Data("one".utf8), Data("two".utf8)])
        #expect(second.skill?.id == "review")
        // It hasn't reached the computer, so it holds the message until it has.
        #expect(second.attachments.blockSending)
        #expect(second.attachments.allSatisfy { $0.waiting && $0.error == nil })
    }

    @Test func nothingIsLeftOnceItGoes() throws {
        let root = try root(), item = file()
        defer { try? FileManager.default.removeItem(at: root) }
        DraftFiles.save([item, file("b.txt")], skill: nil, unconfirmed: nil, for: "../t", in: root)
        let folder = try #require(try FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil).first)
        #expect(folder.deletingLastPathComponent().standardizedFileURL.path == root.standardizedFileURL.path)
        #expect(try FileManager.default.contentsOfDirectory(atPath: folder.path).count == 3)
        DraftFiles.save([item], skill: nil, unconfirmed: nil, for: "../t", in: root)
        #expect(try FileManager.default.contentsOfDirectory(atPath: folder.path).count == 2)
        DraftFiles.save([], skill: nil, unconfirmed: nil, for: "../t", in: root)
        #expect(try FileManager.default.contentsOfDirectory(atPath: root.path).isEmpty)
    }

    @Test func oldOnesAreClearedAway() throws {
        let root = try root()
        defer { try? FileManager.default.removeItem(at: root) }
        DraftFiles.save([file()], skill: nil, unconfirmed: nil, for: "t", in: root)
        DraftFiles.prune(in: root)
        #expect(DraftFiles.load("t", in: root).files.count == 1)
        DraftFiles.prune(in: root, now: .now.addingTimeInterval(DraftFiles.lifetime + 60))
        #expect(DraftFiles.load("t", in: root).files.isEmpty)
    }

    @Test func notesOnADiffOutlastTheApp() throws {
        let root = try root()
        defer { try? FileManager.default.removeItem(at: root) }
        let scope = ReviewScope(threadID: "t", runID: "r")
        let note = ReviewComment(path: "a.swift", lines: 3...5, removed: false, text: "Why?")
        DraftFiles.saveNotes([scope: [note]], in: root)
        #expect(DraftFiles.loadNotes(in: root) == [scope: [note]])
        DraftFiles.saveNotes([:], in: root)
        #expect(DraftFiles.loadNotes(in: root).isEmpty)
    }

    @Test func theSampleLeavesNothingBehind() {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        workspace.model(for: SampleData.testsThread).attachments = [file()]
        #expect(DraftFiles.load(SampleData.testsThread).files.isEmpty)
    }
}

@Suite("Dictating without a hand on the phone")
@MainActor
struct DictationAwakeTests {
    @Test func theScreenStaysOnOnlyWhileListening() async {
        var awake: [Bool] = []
        let (dictation, answer) = await askingDictation(allowed: true) { awake.append($0) }
        #expect(awake == [true])
        dictation.cancel()
        await answer()
        #expect(awake == [true, false])
    }
}

@Suite("Very long conversations")
@MainActor
struct LongConversationTests {
    @Test func theMessagesShowWithoutTheTurns() {
        let model = ThreadModel(threadID: "long")
        Workspace.apply(page([said("Hello")]), .failure(RemoteError(message: "The response is too large.")), to: model)
        #expect(model.messages.count == 1)
        #expect(model.loadError == "The response is too large.")
        Workspace.apply(page([said("Hello")]), .success(RunPage(runs: [], hasMore: false)), to: model)
        #expect(model.loadError == nil)
    }

    @Test func olderTurnsAreReadForOlderMessages() {
        let model = ThreadModel(threadID: "long")
        let cursor = RunPage.Cursor(createdAt: noon, id: "r2")
        model.replaceMessages(page([said("New", run: "r2")], more: true))
        model.apply(newest: RunPage(runs: [run("r2")], hasMore: true, before: cursor))
        #expect(!model.lacksRuns)
        model.prependOlder(page([said("Old", run: "r1", at: "2026-01-01T11:00:00Z")]))
        #expect(model.lacksRuns)
        #expect(model.earlierRuns == cursor)
        // Read again meanwhile: the place reached going back stays.
        model.apply(older: RunPage(runs: [run("r1", created: "2026-01-01T11:00:00Z")], hasMore: false))
        model.apply(newest: RunPage(runs: [run("r2")], hasMore: true, before: cursor))
        #expect(model.earlierRuns == nil)
        #expect(!model.lacksRuns)
    }

    @Test func leavingLetsGoOfTheOldPages() {
        let model = ThreadModel(threadID: "long")
        func time(_ n: Int) -> String { String(format: "2026-01-01T%02d:%02d:00Z", 10 + n / 60, n % 60) }
        model.replaceMessages(page((0..<100).map { said("\($0)", id: "m\($0)", run: "r\($0)", at: time($0)) }))
        model.apply(runs: (0..<100).map { run("r\($0)", created: time($0)) })
        model.openFolds = ["r1", "r99"]
        model.trim()
        #expect(model.messages.first?.id == "m40")
        #expect(model.hasOlder)
        #expect(model.runs.count == 60 && model.logs.count == 60)
        #expect(model.earlierRuns == RunPage.Cursor(createdAt: time(40), id: "r40"))
        #expect(model.openFolds == ["r99"])
    }

    @Test func onlyTheLastFewStayInMemoryAndNeverOneWithSomethingToLose() {
        let workspace = Workspace(preview: true)
        let first = workspace.model(for: "t0"), waiting = workspace.model(for: "t1")
        waiting.sendError = "It may have arrived."
        for n in 0..<12 { _ = workspace.model(for: "t\(n)"); workspace.show("t\(n)"); workspace.hide("t\(n)") }
        #expect(workspace.model(for: "t0") !== first)
        #expect(workspace.model(for: "t1") === waiting)
    }

    @Test func aTurnListedWithoutItsWordsKeepsThem() {
        let model = ThreadModel(threadID: "s")
        var full = run("r")
        full.prompt = "Fix it"; full.skillId = "review"
        model.apply(run: full)
        var listed = run("r")
        listed.prompt = ""
        model.apply(run: listed)
        #expect(model.runs["r"]?.prompt == "Fix it")
        #expect(model.runs["r"]?.skillId == "review")
    }

    @Test func aTurnsSkillIsRead() throws {
        let json = #"{"id":"r","sessionId":"s","skillId":"review","status":"failed","hasResult":false,"createdAt":"x","updatedAt":"x"}"#
        let run = try JSONDecoder().decode(Run.self, from: Data(json.utf8))
        #expect(run.skillId == "review")
        #expect(run.hasResult == false)
    }

    @Test func onlyTheRestOfAMessageCompletesIt() {
        let cut = said("The first part")
        #expect(Workspace.whole(of: cut, from: "The first part and the rest") == "The first part and the rest")
        #expect(Workspace.whole(of: cut, from: "Another message altogether") == nil)
        #expect(Workspace.whole(of: cut, from: "The first part") == nil)
        #expect(Workspace.whole(of: cut, from: nil) == nil)
    }
}

@Suite("Changing a queued message", .serialized)
@MainActor
struct QueuedEditTests {
    @Test func theWaitingMessageChangesAndTheBoxComesBack() async throws {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        let model = workspace.model(for: SampleData.testsThread)
        for text in ["one", "two"] { try await workspace.queue(text, in: model) }
        model.draft = "half a thought"
        defer { model.draft = "" }
        let item = model.followUps.queue[0]
        model.beginEditing(item)
        #expect(model.draft == "one")
        // The app could be closed now: what was being written is what's kept.
        #expect(Drafts.load(SampleData.testsThread) == "half a thought")
        try await workspace.replaceQueued(item, with: "uno", in: model)
        model.endEditing()
        #expect(model.followUps.queue.map(\.content) == ["uno", "two"])
        #expect(model.draft == "half a thought")
    }

    @Test func oneThatAlreadyWentSaysSoAndKeepsTheWords() async throws {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        let model = workspace.model(for: SampleData.testsThread)
        try await workspace.queue("one", in: model)
        let item = model.followUps.queue[0]
        model.beginEditing(item)
        defer { model.draft = "" }
        model.apply(followUps: FollowUps(queue: []))
        await #expect { try await workspace.replaceQueued(item, with: "uno", in: model) } throws: { $0.localizedDescription == Workspace.alreadyStarted }
        model.endEditing(keeping: "uno")
        #expect(model.draft == "uno")
        #expect(model.editing == nil)
    }

    @Test func aMessageThatArrivedMeanwhileDoesNotComeBackWithTheBox() {
        let model = ThreadModel(threadID: UUID().uuidString)
        defer { model.draft = ""; DraftFiles.remove(model.threadID) }
        model.draft = "Run the tests"
        model.willSend("Run the tests", typed: model.draft, files: [], skillID: nil)
        model.sendFailed(RemoteError.disconnected)
        model.beginEditing(QueuedPrompt(id: "q", content: "one", createdAt: noon))
        model.apply(message: said("Run the tests"))
        #expect(model.draft == "one")
        model.endEditing()
        #expect(model.draft.isEmpty)
        #expect(Drafts.load(model.threadID).isEmpty)
    }

    @Test func filesAddedOnTheComputerCannotBeEditedHere() {
        let workspace = Workspace(preview: true)
        #expect(workspace.mayEdit(QueuedPrompt(id: "1", content: "a", createdAt: noon)))
        #expect(!workspace.mayEdit(QueuedPrompt(id: "1", content: "a", createdAt: noon, attachments: [MessageAttachment(name: "a", path: "/p")])))
    }
}

@Suite("Turns without an answer")
struct TurnEndingTests {
    private func ended(_ status: RunStatus, error: String? = nil, hasResult: Bool? = nil) -> Run {
        var run = run("r", status)
        run.error = error
        run.hasResult = hasResult
        return run
    }

    @Test func eachEndingIsNamed() {
        #expect(TurnEnding.of(ended(.completed, hasResult: false), answered: false) == .noReply)
        #expect(TurnEnding.of(ended(.completed, hasResult: true), answered: false) == nil)
        #expect(TurnEnding.of(ended(.completed), answered: true) == nil)
        #expect(TurnEnding.of(ended(.failed), answered: true) == .stoppedEarly)
        #expect(TurnEnding.of(ended(.failed, error: "No credit"), answered: false) == .failed("No credit"))
        #expect(TurnEnding.of(ended(.cancelled, error: "Interrupted when Capsule last quit"), answered: false) == .interrupted)
        #expect(TurnEnding.of(ended(.cancelled), answered: false) == nil)
        #expect(TurnEnding.of(ended(.running), answered: false) == nil)
    }

    @Test func theConversationShowsIt() {
        let asked = said("Do it", id: "m", run: "r")
        let items = TranscriptItem.build(messages: [asked], runs: ["r": ended(.completed, hasResult: false)], streaming: [], hasOlder: false)
        #expect(items.contains(.runProblem(runID: "r")))
        // Its words are still arriving.
        let streaming = TranscriptItem.build(messages: [asked], runs: ["r": ended(.completed)], streaming: ["r"], hasOlder: false)
        #expect(!streaming.contains(.runProblem(runID: "r")))
    }
}

@Suite("Files in a message")
@MainActor
struct FilesInMessagesTests {
    @Test(arguments: [("look at @src", "src"), ("@a", "a"), ("(@src/App.sw", "src/App.sw"), ("two\n@x", "x"), ("\u{201C}@Read", "Read"), ("\u{2018}@Read", "Read")])
    func aNameAfterAnAtIsLookedFor(_ text: String, _ query: String) { #expect(FileMention.query(in: text) == query) }

    @Test(arguments: ["me@example.com", "look at @src then", "@", "nothing here"])
    func otherTextIsLeftAlone(_ text: String) { #expect(FileMention.query(in: text) == nil) }

    @Test func theNameBecomesThePath() {
        #expect(FileMention.complete("look at @App", with: "src/App.swift") == "look at @src/App.swift ")
        #expect(FileMention.complete("(@App", with: "src/App.swift") == "(@src/App.swift ")
        #expect(FileMention.complete("no name", with: "src/App.swift") == "no name")
    }

    @Test(arguments: [("out/chart.png", "out/chart.png"), ("./out/chart.png", "out/chart.png"), ("/Users/me/app/a%20b.JPG", "/Users/me/app/a b.JPG"), ("file:///Users/me/a.png", "/Users/me/a.png")])
    func aPictureInTheProjectIsAFile(_ source: String, _ path: String) { #expect(FileRef(image: source)?.path == path) }

    @Test(arguments: ["https://example.com/a.png", "http://example.com/a.png", "//example.com/a.png", "data:image/png;base64,AAAA", "notes.txt", ""])
    func anythingElseIsNot(_ source: String) { #expect(FileRef(image: source) == nil) }

    @Test func aPastedPictureAndTextFileAreRead() async throws {
        let picture = UIGraphicsImageRenderer(size: CGSize(width: 4, height: 4)).image { UIColor.red.setFill(); $0.fill(CGRect(x: 0, y: 0, width: 4, height: 4)) }
        if case .image? = await PastedFiles.read(NSItemProvider(object: picture)) {} else { Issue.record("No picture") }
        let url = FileManager.default.temporaryDirectory.appending(path: "notes-\(UUID().uuidString).md")
        try Data("# Notes".utf8).write(to: url)
        defer { try? FileManager.default.removeItem(at: url) }
        let provider = try #require(NSItemProvider(contentsOf: url))
        guard case .file(let data, let name)? = await PastedFiles.read(provider) else { Issue.record("No text"); return }
        #expect(data == Data("# Notes".utf8))
        #expect(name.hasSuffix(".md"))
        #expect(PastedFiles.mimeType(name) == "text/markdown")
        #expect(PastedFiles.mimeType("server.log") == "text/plain")
        let plan = url.deletingPathExtension().appendingPathExtension("pdf")
        try Data("%PDF-1.7 plan".utf8).write(to: plan)
        defer { try? FileManager.default.removeItem(at: plan) }
        guard case .file(_, let planName)? = await PastedFiles.read(try #require(NSItemProvider(contentsOf: plan))) else { Issue.record("No PDF"); return }
        #expect(planName.hasSuffix(".pdf"))
    }

    /// A file of several hundred megabytes is refused by its size, not after loading it all.
    @Test func aFileTooLargeToSendIsNotRead() async throws {
        let fits = FileManager.default.temporaryDirectory.appending(path: "fits-\(UUID().uuidString).txt")
        let url = FileManager.default.temporaryDirectory.appending(path: "export-\(UUID().uuidString).txt")
        defer { for file in [fits, url] { try? FileManager.default.removeItem(at: file) } }
        try Data(count: SharedInbox.maxFileSize).write(to: fits)
        #expect(!SharedInbox.isTooLarge(fits))
        try Data(count: SharedInbox.maxFileSize + 1).write(to: url)
        #expect(SharedInbox.isTooLarge(url))
        if case .tooLarge? = await PastedFiles.read(try #require(NSItemProvider(contentsOf: url))) {} else { Issue.record("Read a file over the limit") }
    }

    @Test func aSharedTextFileWaitsWithItsShare() throws {
        let root = FileManager.default.temporaryDirectory.appending(path: "inbox-\(UUID().uuidString)", directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: root) }
        let saved = try SharedInbox.save(text: "", url: nil, images: [], files: [("../server.log", Data("line".utf8))], in: root)
        let next = try #require(SharedInbox.next(in: root))
        #expect(next.id == saved.id)
        let files = SharedInbox.fileData(next, in: root)
        #expect(files.map(\.name) == ["server.log"])
        #expect(files.map(\.data) == [Data("line".utf8)])
        // One saved by an earlier version has no list of files.
        let old = #"{"id":"a","text":"t","images":[],"createdAt":0}"#
        #expect(try JSONDecoder().decode(SharedItem.self, from: Data(old.utf8)).files == nil)
    }
}

@Suite("A new conversation nobody confirmed")
struct LostCreationTests {
    private func thread(_ id: String, project: String = "p", agent: String? = "claude", at: String = later(1), state: String? = nil) -> ChatThread {
        ChatThread(id: id, projectId: project, agentId: agent, title: "", state: state, createdAt: at, updatedAt: at)
    }

    @Test func onlyAnUnusedNewOneInTheSamePlaceIsTakenUp() {
        let lost = Workspace.LostCreation(projectID: "p", agentID: "claude", known: ["before"], at: .now)
        let threads = [thread("made"), thread("before"), thread("elsewhere", project: "q"), thread("other", agent: "codex"),
                       thread("old", at: noon), thread("used"), thread("put-away", state: "archived")]
        #expect(Workspace.leftover(lost, in: threads, runs: ["used": run("r")]).map(\.id) == ["made"])
    }
}

@Suite("Questions and reading direction")
@MainActor
struct QuestionAndDirectionTests {
    @Test func aRepeatedQuestionIdDoesNotStopTheApp() {
        let questions = [AgentQuestion(id: "q", question: "First?"), AgentQuestion(id: "q", question: "Second?")]
        #expect(QuestionCard.answers(questions, ["q": QuestionCard.Draft(other: "Yes")]) == ["q": ["Yes"]])
    }

    @Test func textReadsFromItsOwnFirstLetter() {
        #expect(ReadingDirection.of("שלום world") == .rightToLeft)
        #expect(ReadingDirection.of("1. مرحبا") == .rightToLeft)
        #expect(ReadingDirection.of("`npm test` עובר") == .rightToLeft)
        #expect(ReadingDirection.of("Hello שלום") == .leftToRight)
        #expect(ReadingDirection.of("123 …") == nil)
    }
}
