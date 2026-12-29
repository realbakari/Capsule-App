import Foundation
import Network
import PhotosUI
import SwiftUI
import Testing
import UIKit
@testable import Capsule

private func run(_ status: RunStatus, id: String = "r", created: String = "2026-01-01T10:00:00Z", updated: String) -> Run {
    Run(id: id, sessionId: "s", status: status, createdAt: created, updatedAt: updated)
}

/// Dictation that has asked for the microphone and waits. `answer` answers it and sees the start through.
@MainActor func askingDictation(allowed: Bool, keepAwake: @escaping (Bool) -> Void = { _ in }) async -> (dictation: Dictation, answer: () async -> Void) {
    let (asked, askedDone) = AsyncStream.makeStream(of: Void.self)
    let (answer, answerDone) = AsyncStream.makeStream(of: Void.self)
    let dictation = Dictation(askPermission: { askedDone.finish(); for await _ in answer {}; return allowed }, keepAwake: keepAwake)
    let start = Task { await dictation.start() }
    for await _ in asked {}
    return (dictation, { answerDone.finish(); await start.value })
}

@Suite("Computer addresses")
struct HostAddressTests {
    private func host(_ address: String) -> PairedHost {
        PairedHost(id: UUID(), name: "Studio", host: address, port: 51102, fingerprint: nil, usesTLS: true, scopes: ["control"],
                   pairedAt: .now, expiresAt: .now.addingTimeInterval(3600))
    }

    @Test(arguments: ["a:b", "a b", "http://studio.local", "studio.local/path", "me@studio", "a..b", "fe80::1%en0", "[nope]", "", "."])
    func anAddressThatCannotBeOneHasNoURL(_ address: String) {
        #expect(HostAddress.normalized(address) == nil)
        // Stored by an earlier version: read at launch, so it must not trap.
        #expect(host(address).baseURL == nil)
        #expect(host(address).socketURL == nil)
        #expect(host(address).originHeader == nil)
    }

    @Test(arguments: [("192.168.1.20", "192.168.1.20"), (" studio.local ", "studio.local"), ("::1", "[::1]"), ("[fd00::2]", "[fd00::2]")])
    func realAddressesKeepWorking(_ typed: String, _ stored: String) {
        #expect(HostAddress.normalized(typed) == stored)
        #expect(host(typed).socketURL?.absoluteString == "wss://\(stored):51102/rpc")
    }

    @Test func aConnectionToAnInvalidAddressWaitsInsteadOfTrapping() async {
        let connection = Connection(host: host("a:b"), token: "t")
        await connection.start()
        var waited = false
        for await signal in connection.signals {
            if case .state(.waiting) = signal { waited = true; break }
        }
        #expect(waited)
        await connection.stop()
    }

    @Test func scannedCodesWithAnImpossibleHostAreRejected() {
        let fp = String(repeating: "ab", count: 32)
        #expect(throws: PairingLink.ParseError.badHost) { try PairingLink.parse("capsule://pair?host=a:b&port=1&fp=\(fp)&token=t") }
    }
}

/// A computer on this device that accepts the phone and never answers a request.
private nonisolated final class SilentComputer: Sendable {
    let port: Int
    /// The requests that reached it.
    let requests: AsyncStream<Void>
    private let listener: NWListener

    init() async throws {
        let parameters = NWParameters.tcp
        parameters.requiredInterfaceType = .loopback
        parameters.defaultProtocolStack.applicationProtocols.insert(NWProtocolWebSocket.Options(), at: 0)
        let listener = try NWListener(using: parameters)
        let (requests, arrived) = AsyncStream.makeStream(of: Void.self)
        let (states, changed) = AsyncStream.makeStream(of: NWListener.State.self)
        listener.stateUpdateHandler = { changed.yield($0) }
        listener.newConnectionHandler = { phone in
            phone.start(queue: .global())
            phone.receiveMessage { _, _, _, _ in
                let text = NWConnection.ContentContext(identifier: "ready", metadata: [NWProtocolWebSocket.Metadata(opcode: .text)])
                phone.send(content: Data(#"{"type":"ready","scopes":["control"]}"#.utf8), contentContext: text, completion: .contentProcessed { _ in })
                phone.receiveMessage { data, _, _, _ in if data != nil { arrived.yield() } }
            }
        }
        listener.start(queue: .global())
        for await state in states {
            if case .ready = state { break }
            if case .failed(let error) = state { throw error }
        }
        (self.listener, self.requests, port) = (listener, requests, Int(listener.port!.rawValue))
    }

    func stop() { listener.cancel() }
}

@Suite("Changing address", .timeLimit(.minutes(1)))
struct RelocationTests {
    @Test func whatWasAskedAtTheOldAddressFailsAtOnce() async throws {
        let computer = try await SilentComputer()
        defer { computer.stop() }
        let host = PairedHost(id: UUID(), name: "Studio", host: "127.0.0.1", port: computer.port, usesTLS: false, scopes: ["control"],
                              pairedAt: .now, expiresAt: .now.addingTimeInterval(3600))
        let connection = Connection(host: host, token: "t")
        await connection.start()
        for await signal in connection.signals { if case .state(.ready) = signal { break } }
        let asked = Task { try await connection.call("listProjects") }
        for await _ in computer.requests { break }
        let started = ContinuousClock.now
        await connection.relocate(to: host)
        await #expect(throws: RemoteError.self) { try await asked.value }
        // Not after the thirty seconds an unanswered request is given.
        #expect(ContinuousClock.now - started < .seconds(5))
        var again = false
        for await signal in connection.signals { if case .state(.ready) = signal { again = true; break } }
        #expect(again)
        await connection.stop()
    }
}

@Suite("Sending", .serialized)
@MainActor
struct SendingTests {
    @Test func whatIsTypedWhileSendingStays() {
        #expect(Drafts.remaining("Fix it", afterSending: "Fix it") == "")
        #expect(Drafts.remaining("Fix it and run the tests", afterSending: "Fix it") == "and run the tests")
        #expect(Drafts.remaining("Please fix it", afterSending: "Fix it") == "Please fix it")
    }

    @Test func eachThreadKeepsItsOwnDraft() {
        let a = UUID().uuidString, b = UUID().uuidString
        defer { Drafts.save("", for: a); Drafts.save("", for: b) }
        let first = ThreadModel(threadID: a), second = ThreadModel(threadID: b)
        first.draft = "for A"
        #expect(second.draft.isEmpty)
        second.draft = "for B"
        #expect(ThreadModel(threadID: a).draft == "for A")
        #expect(ThreadModel(threadID: b).draft == "for B")
    }

    @Test func aFailedOrUnfinishedUploadHoldsTheMessage() {
        var item = PendingAttachment(name: "a.txt", mimeType: "text/plain", data: Data(), preview: nil)
        #expect([item].blockSending)
        item.error = "Lost the connection"
        #expect([item].blockSending)
        item.error = nil
        item.uploaded = MessageAttachment(name: "a.txt", path: "x/a.txt", size: 1, mimeType: "text/plain", thumbnail: nil)
        #expect(![item].blockSending)
    }

    @Test func aQueuedMessageKeepsItsSkill() {
        let request = Workspace.queueRequest("Go", skillID: "review", attachments: [])
        #expect(request["prompt"]?["skillId"]?.string == "review")
        #expect(Workspace.queueRequest("Go", skillID: nil, attachments: [])["prompt"]?["skillId"] == nil)
    }

    @Test func aTimedOutMessageSaysItMayHaveArrived() {
        #expect(RemoteError.timedOut("sendMessage").message.contains("may have arrived"))
        #expect(RemoteError.timedOut("updateFollowUps").message.contains("check the conversation before sending it again"))
        #expect(RemoteError.timedOut("resolveApproval").message.contains("may have gone through"))
        #expect(RemoteError.timedOut("listRuns").message.hasSuffix("Try again."))
    }

    @Test func dictationThatFailsLetsGoAndSaysSo() async {
        let (dictation, answer) = await askingDictation(allowed: true)
        dictation.recogniserFailed()
        #expect(!dictation.isActive)
        // Permission arriving late must not open the microphone again.
        await answer()
        if case .failed = dictation.state {} else { Issue.record("\(dictation.state)") }
    }

    @Test func heardWordsGoAfterTheMessage() {
        #expect(Dictation.joined("", "hello") == "hello")
        #expect(Dictation.joined("Fix", "the tests") == "Fix the tests")
        #expect(Dictation.joined("Fix\n", "the tests") == "Fix\nthe tests")
        #expect(Dictation.joined("Fix", "") == "Fix")
    }

    @Test func photosWaitWithTheThread() {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        workspace.model(for: SampleData.testsThread).attachments = [PendingAttachment(name: "a.jpg", mimeType: "image/jpeg", data: Data(), preview: nil)]
        #expect(workspace.model(for: SampleData.testsThread).attachments.count == 1)
        #expect(workspace.model(for: SampleData.weatherThread).attachments.isEmpty)
    }

    @Test func dictationCancelledWhileAskingForTheMicrophoneStaysOff() async {
        let (dictation, answer) = await askingDictation(allowed: false)
        #expect(dictation.isActive)
        dictation.cancel()
        await answer()
        #expect(dictation.state == .idle)
    }
}

@Suite("Streaming replies")
@MainActor
struct StreamingReplyTests {
    private func chunk(_ text: String) -> RunEvent {
        RunEvent(id: UUID().uuidString, runId: "r", sessionId: "s", timestamp: "t", type: "assistant", message: text, data: nil)
    }
    private func message(_ id: String, _ role: ChatMessage.Role, _ text: String, at: String) -> ChatMessage {
        ChatMessage(id: id, sessionId: "s", role: role, content: text, runId: "r", createdAt: at)
    }
    private func liveModel() -> ThreadModel {
        let model = ThreadModel(threadID: "s")
        model.apply(run: run(.running, updated: "2026-01-01T10:00:00Z"))
        model.apply(message: message("p", .user, "Go", at: "2026-01-01T10:00:00Z"))
        return model
    }
    private func ids(_ model: ThreadModel) -> [String] {
        TranscriptItem.build(messages: model.messages, runs: model.runs, streaming: Set(model.replies.keys), hasOlder: false)
            .map(\.id).filter { !$0.hasPrefix("d-") }
    }

    /// What the agent has said, without the row that tells its work.
    private func said(_ model: ThreadModel) -> [String] { ids(model).filter { !$0.hasPrefix("w-") } }

    @Test func aLaterPartStreamsBelowTheSavedOne() {
        let model = liveModel()
        model.apply(event: chunk("Looking."))
        #expect(said(model).last == "r-r")
        model.apply(message: message("a1", .assistant, "Looking.", at: "2026-01-01T10:01:00Z"))
        #expect(said(model).last == "m-a1")
        model.apply(event: chunk("Found it"))
        #expect(said(model).suffix(2) == ["m-a1", "r-r"])
        #expect(ids(model).last == "w-r")
        #expect(model.replies["r"]?.text == "Found it")
    }

    @Test func aSnapshotOfTheWholeReplyShowsOnlyTheNewPart() {
        let model = liveModel()
        model.apply(message: message("a1", .assistant, "Looking.", at: "2026-01-01T10:01:00Z"))
        model.apply(event: chunk("Looking."))
        #expect(model.replies["r"] == nil)
        model.apply(event: chunk("Looking.\nFound it"))
        #expect(model.replies["r"]?.text == "Found it")
    }

    @Test func aReplyFoundSavedOnReloadIsNotShownTwice() {
        let model = liveModel()
        model.apply(event: chunk("Look"))
        model.replaceMessages(MessagePage(messages: [message("p", .user, "Go", at: "2026-01-01T10:00:00Z"),
                                                     message("a1", .assistant, "Looking.", at: "2026-01-01T10:01:00Z")], hasMore: false))
        #expect(said(model).last == "m-a1")
    }

    @Test func aFinishedTurnIsNotReopenedByALateAnswer() {
        let model = liveModel()
        model.apply(run: run(.completed, updated: "2026-01-01T10:05:00Z"))
        model.apply(run: run(.running, updated: "2026-01-01T10:00:01Z"))
        #expect(model.runs["r"]?.status == .completed)
        #expect(run(.running, id: "r2", created: "2026-01-01T11:00:00Z", updated: "2026-01-01T11:00:00Z").supersedes(model.runs["r"]))
    }
}

@Suite("Shares waiting")
struct SharedInboxTests {
    private func inbox() throws -> URL {
        let root = FileManager.default.temporaryDirectory.appending(path: "inbox-\(UUID().uuidString)", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        return root
    }
    private func add(_ id: String, to root: URL, age: TimeInterval) throws {
        let folder = root.appending(path: id, directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let item = SharedItem(id: id, text: id, url: nil, images: [], createdAt: .now.addingTimeInterval(-age))
        try JSONEncoder().encode(item).write(to: folder.appending(path: "item.json"))
    }

    @Test func oneKeptForLaterIsSkippedButNotLost() throws {
        let root = try inbox()
        defer { try? FileManager.default.removeItem(at: root) }
        try add("old", to: root, age: 60)
        try add("new", to: root, age: 5)
        #expect(SharedInbox.next(in: root)?.id == "old")
        #expect(SharedInbox.next(in: root, skipping: ["old"])?.id == "new")
        #expect(SharedInbox.next(in: root, skipping: ["old", "new"]) == nil)
        #expect(SharedInbox.next(in: root)?.id == "old")
    }

    @Test func aShareStillBeingSavedIsLeftAlone() throws {
        let root = try inbox()
        defer { try? FileManager.default.removeItem(at: root) }
        let folder = root.appending(path: "saving", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        #expect(SharedInbox.next(in: root) == nil)
        #expect(FileManager.default.fileExists(atPath: folder.path))
    }
}

@Suite("Supervising from outside the app")
@MainActor
struct OutsideTests {
    @Test func anUnconfirmedAnswerCanBeGivenAgain() {
        var claims = AnswerClaims()
        let first = claims.claim("a"), repeated = claims.claim("a")
        claims.release("a")
        let afterFailure = claims.claim("a")
        #expect(first)
        #expect(!repeated)
        #expect(afterFailure)
    }

    @Test func aTurnThatEndedEndsItsActivity() {
        let state = Workspace.activityState(run: run(.completed, updated: "2026-01-01T10:05:00Z"), approval: nil, step: "Running tests")
        #expect(state.phase == .finished)
        #expect(state.finishedAt != nil)
        #expect(state.step == nil)
        let waiting = Workspace.activityState(run: run(.running, updated: "2026-01-01T10:05:00Z"), approval: SampleData.approval, step: nil)
        #expect(waiting.phase == .approval)
        #expect(waiting.approvalID == SampleData.approvalID)
    }

    @Test func anActivityGoesStaleOnItsOwn() {
        let now = Date(timeIntervalSince1970: 1_000)
        let state = Workspace.activityState(run: run(.running, updated: "2026-01-01T10:05:00Z"), approval: nil, step: nil)
        let live = LiveActivities.content(state, now: now), ending = LiveActivities.content(state, freshFor: LiveActivities.endingFreshness, now: now)
        #expect(live.staleDate == now.addingTimeInterval(15 * 60))
        #expect(ending.staleDate == now.addingTimeInterval(60))
        #expect(live.state.updatedAt == now)
    }

    @Test func activitiesFromAnEarlierVersionStillDecode() throws {
        let old = #"{"threadID":"t","threadTitle":"T","projectName":"P"}"#
        #expect(try JSONDecoder().decode(CapsuleActivityAttributes.self, from: Data(old.utf8)).hostID == nil)
    }

    @Test func anApprovalIsAnnouncedOnce() throws {
        let name = "announced-\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: name))
        defer { defaults.removePersistentDomain(forName: name) }
        #expect(AnnouncedApprovals.insert("a", defaults: defaults))
        #expect(!AnnouncedApprovals.insert("a", defaults: defaults))
        #expect(AnnouncedApprovals.insert("b", defaults: defaults))
    }

    @Test func anOpenThreadIsNotBeingReadOnceThePhoneLocks() {
        let workspace = Workspace(preview: true)
        workspace.show("t")
        workspace.setForeground(true)
        #expect(workspace.isVisible("t"))
        workspace.setForeground(false)
        #expect(!workspace.isVisible("t"))
        #expect(!workspace.isVisible(nil))
    }

    @Test func leavingTheSampleTakesEverythingWithIt() async throws {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        workspace.actionError = "x"
        let model = workspace.model(for: SampleData.testsThread)
        await workspace.load(model)
        try await workspace.queue("Then this", in: model)
        #expect(model.followUps.queue.map(\.content) == ["Then this"])
        workspace.endSample()
        #expect(workspace.threads.isEmpty)
        #expect(workspace.pendingApprovals.isEmpty)
        #expect(workspace.actionError == nil)
        #expect(!workspace.canControl)
    }
}

@Suite("Saying what's known")
@MainActor
struct WordingTests {
    private func status(dirty: Bool = false, ahead: Int? = nil, behind: Int? = nil) -> GitStatus {
        GitStatus(available: true, isRepo: true, branch: "main", dirty: dirty, changed: 0, summary: "", files: [], branches: [], ahead: ahead, behind: behind)
    }

    @Test func upToDateNeedsSomethingToCompareWith() {
        // Nothing was compared: say nothing rather than "up to date".
        #expect(BranchSummary.remote(status()) == nil)
        #expect(BranchSummary.remote(status(ahead: 0, behind: 0)) == "Up to date with the remote")
        #expect(BranchSummary.remote(status(ahead: 2, behind: 1)) == "2 commits to push · 1 commit to pull")
        #expect(BranchSummary.changes(status(dirty: true)) == "Uncommitted changes")
        #expect(BranchSummary.changes(status()) == "Nothing uncommitted")
        #expect(BranchSummary.changes(SampleProject.status) == "2 files changed")
    }

    @Test func aMissingPatchSaysWhy() {
        let binary = UnifiedDiff.FilePatch(path: "a.png", lines: [], added: 0, removed: 0, isBinary: true)
        #expect(PullRequestDetailView.missingPatch(binary, diff: "x").contains("Binary"))
        #expect(PullRequestDetailView.missingPatch(nil, diff: nil).contains("couldn't load"))
        #expect(PullRequestDetailView.missingPatch(nil, diff: "x").contains("large"))
    }
}

@Suite("Contrast")
@MainActor
struct ContrastTests {
    private func rgba(_ name: String, _ style: UIUserInterfaceStyle) throws -> [Double] {
        let color = try #require(UIColor(named: name)).resolvedColor(with: UITraitCollection(userInterfaceStyle: style))
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        color.getRed(&r, green: &g, blue: &b, alpha: &a)
        return [r, g, b, a].map(Double.init)
    }
    private func luminance(_ c: [Double]) -> Double {
        let l = c.prefix(3).map { $0 <= 0.04045 ? $0 / 12.92 : pow(($0 + 0.055) / 1.055, 2.4) }
        return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]
    }

    @Test(arguments: ["TextTertiary", "TextMuted", "Success", "Failure", "SyntaxComment"], [UIUserInterfaceStyle.light, .dark])
    func smallTextReachesAA(_ name: String, _ style: UIUserInterfaceStyle) throws {
        let text = try rgba(name, style), screen = try rgba("Screen", style)
        for ground in ["Screen", "Card", "DiffAdd", "DiffRemove", "Subtle", "CodeBackground"] {
            let top = try rgba(ground, style)
            let under = (0..<3).map { top[$0] * top[3] + screen[$0] * (1 - top[3]) }
            let (a, b) = (luminance(text), luminance(under))
            let ratio = (max(a, b) + 0.05) / (min(a, b) + 0.05)
            #expect(ratio >= 4.5, "\(name) on \(ground): \(ratio)")
        }
    }
}

@Suite("Links from outside")
@MainActor
struct PairingProposalTests {
    private let token = "one-time-secret"
    private func link(name: String = "Studio") throws -> PairingLink {
        let fingerprint = String(repeating: "ab", count: 32)
        return try PairingLink.parse("capsule://pair?host=192.168.1.20&port=51102&fp=\(fingerprint)&token=\(token)&name=\(name)")
    }
    private func paired(_ name: String, fingerprint: String) -> PairedHost {
        PairedHost(id: UUID(), name: name, host: "192.168.1.9", port: 1, fingerprint: fingerprint, usesTLS: true, scopes: ["control"],
                   pairedAt: .now, expiresAt: .now.addingTimeInterval(3600))
    }

    @Test func itNamesTheComputerAndNeverTheToken() throws {
        let laptop = paired("Laptop", fingerprint: "other")
        let proposal = PairingProposal(link: try link(), hosts: [laptop], active: laptop)
        #expect(proposal.name == "Studio")
        #expect(proposal.address == "192.168.1.20:51102")
        #expect(proposal.replacesOnScreen == "Laptop")
        #expect(!proposal.isRenewal)
        #expect(![proposal.name, proposal.address, proposal.replacesOnScreen ?? ""].contains { $0.contains(token) })
    }

    @Test func theSameComputerIsARenewal() throws {
        let known = paired("Studio", fingerprint: String(repeating: "ab", count: 32))
        let proposal = PairingProposal(link: try link(), hosts: [known], active: known)
        #expect(proposal.isRenewal)
        #expect(proposal.replacesOnScreen == nil)
    }

    @Test func aNameCannotBreakTheLayout() throws {
        let proposal = PairingProposal(link: try link(name: "A%0AB" + String(repeating: "x", count: 200)), hosts: [], active: nil)
        #expect(proposal.name.count == 60)
        #expect(!proposal.name.contains("\n"))
    }
}

@Suite("Answering without a window", .serialized)
@MainActor
struct BackgroundAnswerTests {
    @Test func theAppInstallsItsHandlersAsItStarts() {
        // The test host is the app itself.
        #expect(ApprovalHandling.answer != nil)
    }

    @Test func bothWaysOfAnsweringWorkWithNoViewOnScreen() async {
        let appsOwn = ApprovalHandling.answer
        defer { ApprovalHandling.answer = appsOwn }
        for useActivity in [true, false] {
            let workspace = Workspace(preview: true)
            workspace.setForeground(true)
            workspace.startSample()
            workspace.installHandlers()
            #expect(!workspace.pendingApprovals.isEmpty)
            let done = useActivity ? await ApprovalHandling.answer?(SampleData.approvalID, nil, true)
                                   : await workspace.notifier.onApprovalAction?(SampleData.approvalID, .deny, nil)
            #expect(done == true)
            #expect(workspace.pendingApprovals.isEmpty)
        }
    }
}

@Suite("Connection trouble")
@MainActor
struct ConnectionTroubleTests {
    @Test func anotherCertificateIsRememberedOnce() {
        let trust = PinnedTrust(fingerprint: "abc")
        #expect(trust.accepts("abc"))
        #expect(!trust.takeRefusal())
        #expect(!trust.accepts("def"))
        #expect(trust.takeRefusal())
        #expect(!trust.takeRefusal())
    }

    @Test func onlyAMissingNetworkIsCalledThat() {
        #expect(Connection.describe(URLError(.notConnectedToInternet), closeCode: .invalid) == "No network connection.")
        #expect(Connection.describe(URLError(.networkConnectionLost), closeCode: .invalid) == "Connection lost.")
        #expect(Connection.describe(URLError(.cancelled), closeCode: .invalid) == "Connection lost.")
    }

    @Test func aRefusedLocalNetworkIsRecognised() {
        #expect(Discovery.isBlocked(by: .dns(-65570)))
        #expect(!Discovery.isBlocked(by: .dns(-65537)))
        #expect(!Discovery.isBlocked(by: .posix(.ECONNREFUSED)))
    }

    @Test func aSearchNeverHoldsUpItsCaller() async {
        let rediscovery = Rediscovery(), first = UUID(), second = UUID()
        let (gate, open) = AsyncStream.makeStream(of: Void.self)
        let (finished, finish) = AsyncStream.makeStream(of: Void.self)
        #expect(rediscovery.start(first) { for await _ in gate {}; finish.finish() })
        // Still searching: not again for the same one, but another computer needn't wait.
        #expect(!rediscovery.start(first, now: .now.addingTimeInterval(60)) {})
        #expect(rediscovery.start(second) {})
        open.finish()
        for await _ in finished {}
        #expect(!rediscovery.start(first) {})
    }
}

@Suite("Newer computers")
struct NewerComputerTests {
    @Test func oneUnknownStatusDoesNotLoseTheList() throws {
        let runs = #"[{"id":"a","sessionId":"s","status":"running","createdAt":"1","updatedAt":"1"},{"id":"b","sessionId":"t","status":"hibernating","createdAt":"1","updatedAt":"1"}]"#
        let decoded = try JSONDecoder().decode([Run].self, from: Data(runs.utf8))
        #expect(decoded.map(\.status) == [.running, .unknown])
        #expect(!decoded[1].status.isLive)
        let messages = #"[{"id":"m","sessionId":"s","role":"tool","content":"x","createdAt":"1"}]"#
        #expect(try JSONDecoder().decode([ChatMessage].self, from: Data(messages.utf8)).first?.role == .unknown)
        let approvals = #"[{"id":"p","runId":"a","action":"x","target":"","reason":"","status":"escalated","createdAt":"1"}]"#
        #expect(try JSONDecoder().decode([Approval].self, from: Data(approvals.utf8)).first?.status == .unknown)
    }
}

@Suite("Notifications with nothing left to say")
struct SettledNotificationTests {
    private let host = UUID(), other = UUID(), asked = Date(timeIntervalSince1970: 1_000)

    private func note(_ id: String, thread: String = "t", host: UUID? = nil, at seconds: TimeInterval = 900) -> Notifier.Shown {
        Notifier.Shown(id: id, date: Date(timeIntervalSince1970: seconds), hostID: (host ?? self.host).uuidString, threadID: thread)
    }

    @Test func onlyApprovalsThatNoLongerWaitGo() {
        let shown = [note("approval-a"), note("approval-b"), note("run-r")]
        #expect(Notifier.settledApprovals(shown, hostID: host, before: asked, pending: ["b"]) == ["approval-a"])
    }

    @Test func anotherComputersApprovalsStay() {
        #expect(Notifier.settledApprovals([note("approval-a", host: other)], hostID: host, before: asked, pending: []).isEmpty)
    }

    @Test func oneThatArrivedWhileReadingStays() {
        #expect(Notifier.settledApprovals([note("approval-new", at: 1_001)], hostID: host, before: asked, pending: []).isEmpty)
    }

    @Test func anUnconfirmedAnswerIsStillNews() {
        #expect(Notifier.settledApprovals([note("approval-failed-a")], hostID: host, before: asked, pending: []).isEmpty)
    }

    @Test func openingAConversationClearsItsFinishedTurnsOnly() {
        let shown = [note("run-1"), note("run-2", thread: "u"), note("run-3", host: other), note("runs-x"), note("approval-a")]
        #expect(Notifier.finished(shown, threadID: "t", hostID: host) == ["run-1"])
    }
}

@Suite("Keeping up")
@MainActor
struct KeepingUpTests {
    @Test func onlyConversationsOnScreenLoadAgain() {
        let opened = (1...40).map { "t\($0)" }
        #expect(opened.filter { Workspace.reloads($0, visible: ["t3", "elsewhere"]) } == ["t3"])
    }

    @Test func aConversationIsMissingOnlyWhenThatIsKnown() {
        let workspace = Workspace(preview: true)
        // Not connected: the lists say nothing about it.
        #expect(!workspace.isMissing("gone"))
        workspace.startSample()
        #expect(workspace.isMissing("gone"))
        #expect(!workspace.isMissing(SampleData.testsThread))
    }

    @Test func aMessageTakenOffTheQueueGoesBackToItsPlace() async throws {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        let model = workspace.model(for: SampleData.testsThread)
        for text in ["one", "two", "three"] { try await workspace.queue(text, in: model) }
        let first = try #require(model.followUps.queue.first)
        try await workspace.removeQueued(first.id, in: model)
        #expect(model.followUps.queue.map(\.content) == ["two", "three"])
        try await workspace.requeue(first, at: 0, in: model)
        #expect(model.followUps.queue.map(\.content) == ["one", "two", "three"])
    }

    @Test func aQueuedMessageNamesItsFiles() throws {
        func queued(_ json: String) throws -> QueuedPrompt { try JSONDecoder().decode(QueuedPrompt.self, from: Data(json.utf8)) }
        #expect(try queued(#"{"id":"1","content":"a","createdAt":"x"}"#).attachmentLabel == nil)
        #expect(try queued(#"{"id":"1","content":"a","createdAt":"x","attachments":[]}"#).attachmentLabel == nil)
        #expect(try queued(#"{"id":"1","content":"","createdAt":"x","skillId":"s","attachments":[{"name":"a.png","path":"/p","size":3}]}"#).attachmentLabel == "a.png")
        #expect(try queued(#"{"id":"1","content":"a","createdAt":"x","attachments":[{"name":"a"},{"name":"b"}]}"#).attachmentLabel == "2 files")
    }
}

@Suite("Picked photos")
@MainActor
struct PickedPhotoTests {
    private func picked(_ count: Int) -> [PhotosPickerItem] { (0..<count).map { PhotosPickerItem(itemIdentifier: "\($0)") } }
    private func image(_ side: CGFloat) -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: side, height: side)).image { $0.fill(CGRect(x: 0, y: 0, width: side, height: side)) }
    }

    @Test func eachHoldsItsPlaceWhateverOrderTheyArriveIn() {
        var photos = PendingAttachment.places(for: picked(3), room: 8)
        let order = photos.map(\.id)
        #expect(photos.map { $0.picked?.itemIdentifier } == ["0", "1", "2"])
        #expect(photos.blockSending && photos.blockStarting)
        for index in [2, 0, 1] { photos[index].fill(with: .init(jpeg: Data([1]), preview: image(CGFloat(10 + index)))) }
        #expect(photos.map(\.id) == order)
        #expect(photos.map { $0.preview?.size.width } == [10, 11, 12])
        #expect(!photos.blockStarting)
    }

    @Test func oneThatCannotBeReadSaysSoAndHoldsTheMessage() {
        var photos = PendingAttachment.places(for: picked(1), room: 8)
        photos[0].fill(with: nil)
        #expect(photos[0].error != nil && !photos[0].reading)
        #expect(photos.blockSending && photos.blockStarting)
    }

    @Test func noMoreThanThereIsRoomFor() {
        #expect(PendingAttachment.places(for: picked(4), room: 2).count == 2)
        #expect(PendingAttachment.places(for: picked(4), room: -1).isEmpty)
    }
}

@Suite("Usage limits in a conversation")
@MainActor
struct UsageLimitTitleTests {
    private let said = Date(timeIntervalSince1970: 1_767_261_600)

    @Test func itSaysWhenTheLimitLifts() throws {
        let limit = UsageLimit.detect("Usage limit reached. Try again in 2 hours.", now: said)
        let title = try #require(RunProblem.limitTitle(limit, now: said))
        #expect(title.contains(UsageLimit.formatReset(said.addingTimeInterval(7_200), now: said)))
    }

    @Test func aResetAlreadyPastIsNotPromised() {
        let limit = UsageLimit.detect("Usage limit reached. Try again in 2 hours.", now: said)
        #expect(RunProblem.limitTitle(limit, now: said.addingTimeInterval(7_201)) == "Usage limit reached.")
        #expect(RunProblem.limitTitle(UsageLimit.detect("Rate limit exceeded", now: said), now: said) == "Usage limit reached.")
    }

    @Test func otherFailuresAreLeftAlone() {
        #expect(RunProblem.limitTitle(UsageLimit.detect("Disk quota exceeded", now: said), now: said) == nil)
        #expect(RunProblem.limitTitle(UsageLimit.detect("The agent lost its connection.", now: said), now: said) == nil)
    }
}

@Suite("Stepping through files")
struct FileStepTests {
    @Test func itStopsAtEitherEnd() {
        let paths = ["a", "b", "c"]
        #expect(FileSteps.path(1, from: "a", in: paths) == "b")
        #expect(FileSteps.path(-1, from: "a", in: paths) == nil)
        #expect(FileSteps.path(1, from: "c", in: paths) == nil)
        #expect(FileSteps.path(1, from: "gone", in: paths) == nil)
    }
}

@Suite("Markdown as it streams")
@MainActor
struct StreamedMarkdownTests {
    static let reply = """
    # Title

    First paragraph
    runs on.

    - one
    - two
      more

    ```swift
    let a = 1

    let b = 2
    ```
    After.

    <!-- hidden

    still hidden --> shown

    | A | B |
    |---|---|
    | 1 | 2 |

    > quote

    > again
    ---
    Ünïcode 👩‍👩‍👧 end\
    of it
    """

    @Test(arguments: [1, 3, 17], ["\n", "\r\n"])
    func everyStepReadsAsTheWholeTextWould(_ step: Int, _ newline: String) {
        let scalars = Array(Self.reply.replacingOccurrences(of: "\n", with: newline).unicodeScalars)
        var streamed = StreamedMarkdown()
        for end in stride(from: step, through: scalars.count + step - 1, by: step) {
            var text = ""
            text.unicodeScalars.append(contentsOf: scalars.prefix(end))
            #expect(streamed.update(text) == MarkdownBlock.parse(text))
        }
    }

    @Test func aRewrittenReplyStartsOver() {
        var streamed = StreamedMarkdown()
        _ = streamed.update("One\n\nTwo\n\nThree")
        #expect(streamed.update("Other\n\nText") == MarkdownBlock.parse("Other\n\nText"))
    }

    @Test func wordsArrivingFastAreDrawnTogether() async throws {
        let reply = LiveReply()
        reply.append("One")
        #expect(reply.shown == "One")
        reply.append(" two"); reply.append(" three")
        #expect(reply.text == "One two three")
        #expect(reply.shown == "One")
        for _ in 0..<100 where reply.shown != reply.text { try await Task.sleep(for: .milliseconds(20)) }
        #expect(reply.shown == "One two three")
        #expect(reply.blocks == MarkdownBlock.parse("One two three"))
    }
}
