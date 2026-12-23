import Foundation
import Testing
import UIKit
@testable import Capsule

private func run(_ status: RunStatus, id: String = "r", created: String = "2026-01-01T10:00:00Z", updated: String) -> Run {
    Run(id: id, sessionId: "s", status: status, createdAt: created, updatedAt: updated)
}

@Suite("Computer addresses")
struct HostAddressTests {
    private func host(_ address: String, port: Int = 51102) -> PairedHost {
        PairedHost(id: UUID(), name: "Studio", host: address, port: port, fingerprint: nil, usesTLS: true, scopes: ["control"],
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
        let (asked, askedDone) = AsyncStream.makeStream(of: Void.self)
        let (answer, answerDone) = AsyncStream.makeStream(of: Void.self)
        let dictation = Dictation(askPermission: {
            askedDone.finish()
            for await _ in answer {}
            return true
        })
        let start = Task { await dictation.start() }
        for await _ in asked {}
        dictation.recogniserFailed()
        #expect(!dictation.isActive)
        // Permission arriving late must not open the microphone again.
        answerDone.finish()
        await start.value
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
        let (asked, askedDone) = AsyncStream.makeStream(of: Void.self)
        let (answer, answerDone) = AsyncStream.makeStream(of: Void.self)
        let dictation = Dictation(askPermission: {
            askedDone.finish()
            for await _ in answer {}
            return false
        })
        let start = Task { await dictation.start() }
        for await _ in asked {}
        #expect(dictation.isActive)
        dictation.cancel()
        answerDone.finish()
        await start.value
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

    @Test func aLaterPartStreamsBelowTheSavedOne() {
        let model = liveModel()
        model.apply(event: chunk("Looking."))
        #expect(ids(model).last == "r-r")
        model.apply(message: message("a1", .assistant, "Looking.", at: "2026-01-01T10:01:00Z"))
        #expect(ids(model).last == "m-a1")
        model.apply(event: chunk("Found it"))
        #expect(ids(model).suffix(2) == ["m-a1", "r-r"])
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
        #expect(ids(model).last == "m-a1")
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

    @Test func reviewNotesStayWithTheirTurn() {
        let workspace = Workspace(preview: true)
        let note = ReviewComment(path: "a.swift", lines: 1...1, removed: false, text: "Why?")
        workspace.reviewComments[ReviewScope(threadID: "t", runID: "one")] = [note]
        #expect(workspace.reviewComments[ReviewScope(threadID: "t", runID: "two")] == nil)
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
        for ground in ["Screen", "Card", "CardAlt", "DiffAdd", "DiffRemove", "Subtle", "CodeBackground"] {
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
    private func link(name: String = "Studio", fingerprint: String = String(repeating: "ab", count: 32)) throws -> PairingLink {
        try PairingLink.parse("capsule://pair?host=192.168.1.20&port=51102&fp=\(fingerprint)&token=\(token)&name=\(name)")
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
