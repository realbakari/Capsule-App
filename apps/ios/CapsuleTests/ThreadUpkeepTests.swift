import Foundation
import Testing
import UserNotifications
@testable import Capsule

private func message(_ n: Int) -> ChatMessage {
    ChatMessage(id: "m\(n)", sessionId: "s", role: .user, content: "\(n)", createdAt: String(format: "2026-01-01T10:%02d:00Z", n))
}
private func run(_ status: RunStatus, updated: String = "2026-01-01T10:00:00Z") -> Run {
    Run(id: "r", sessionId: "s", status: status, createdAt: "2026-01-01T10:00:00Z", updatedAt: updated)
}
private func step(_ n: Int) -> RunEvent {
    RunEvent(id: "e\(n)", runId: "r", timestamp: String(format: "2026-01-01T10:00:%02dZ", n), type: "tool", message: "\(n)")
}

@Suite("Reloading a conversation")
@MainActor
struct ReloadTests {
    @Test func earlierMessagesStayAfterAReload() {
        let model = ThreadModel(threadID: "s")
        model.replaceMessages(MessagePage(messages: (10...12).map { message($0) }, hasMore: true))
        model.prependOlder(MessagePage(messages: (1...9).map { message($0) }, hasMore: false))
        model.replaceMessages(MessagePage(messages: (11...13).map { message($0) }, hasMore: true))
        #expect(model.messages.map(\.id) == (1...13).map { "m\($0)" })
        #expect(!model.hasOlder)
    }

    @Test func aGapIsNotHidden() {
        let model = ThreadModel(threadID: "s")
        model.replaceMessages(MessagePage(messages: (1...3).map { message($0) }, hasMore: false))
        model.replaceMessages(MessagePage(messages: (20...22).map { message($0) }, hasMore: true))
        #expect(model.messages.map(\.id) == ["m20", "m21", "m22"])
        #expect(model.hasOlder)
    }

    @Test func aTurnThatEndedWhileAwayLoadsItsStepsAgain() {
        let model = ThreadModel(threadID: "s")
        model.apply(run: run(.running))
        model.setEvents(RunEventPage(events: [step(1)], hasMore: false), for: "r")
        model.noteInterruption()
        model.apply(run: run(.completed, updated: "2026-01-01T10:09:00Z"))
        #expect(model.runsToReload == ["r"])
        model.setEvents(RunEventPage(events: [step(1), step(2)], hasMore: false), for: "r")
        #expect(model.runsToReload.isEmpty)
        #expect(model.logs["r"]?.events.map(\.id) == ["e1", "e2"])
    }

    @Test(arguments: [(RunStatus.cancelled, true, true), (.failed, true, true), (.completed, true, false), (.cancelled, false, false)])
    func aTurnStoppedWhileReadingStaysOpen(_ end: RunStatus, _ watching: Bool, _ open: Bool) {
        let model = ThreadModel(threadID: "s")
        model.apply(run: run(.running))
        model.apply(run: run(end, updated: "2026-01-01T10:09:00Z"), watching: watching)
        #expect(model.openFolds.contains("r") == open)
    }

    @Test func aHeldQueueSaysWhy() throws {
        let data = Data(#"{"queue":[{"id":"q","content":"Next","createdAt":"1"}],"held":"Paused after the turn was stopped."}"#.utf8)
        #expect(try JSONDecoder().decode(FollowUps.self, from: data).held == "Paused after the turn was stopped.")
    }
}

@Suite("Links in text")
struct LinkRuleTests {
    @Test(arguments: [("https://example.com/a", LinkRule.open), ("mailto:a@example.com", .open), ("http://localhost:3000/", .onComputer),
                      ("http://127.0.0.1:8080", .onComputer), ("http://[::1]:5173/x", .onComputer), ("http://app.localhost", .onComputer),
                      ("shortcuts://run-shortcut?name=x", .refused), ("sms:123", .refused), ("capsule://pair?host=a", .refused), ("https:///x", .refused)])
    func onlyTheWebAndMailOpen(_ link: String, _ rule: LinkRule) throws {
        let url = try #require(URL(string: link))
        #expect(LinkRule.of(url) == rule)
    }

    @Test func aRelativeLinkIsAFile() throws {
        let link = try #require(URL(string: "src/parse.ts#L12"))
        let ref = try #require(FileRef(relativeLink: link))
        #expect(ref.path == "src/parse.ts" && ref.line == 12)
        let web = try #require(URL(string: "https://example.com/a.ts"))
        #expect(FileRef(relativeLink: web) == nil)
    }

    @Test(arguments: [("setup.md", "docs/guide/setup.md", nil), ("./a%20b.md#install", "docs/guide/a b.md", nil),
                      ("../../src/app.ts#L42", "src/app.ts", 42), ("../../src/app.ts:7", "src/app.ts", 7), ("../../LICENSE", "LICENSE", nil),
                      ("/assets/logo.png", "/assets/logo.png", nil), ("../../../other/a.md", "../other/a.md", nil)] as [(String, String, Int?)])
    func aLinkInADocumentStartsBesideIt(_ link: String, _ path: String, _ line: Int?) throws {
        let url = try #require(URL(string: link))
        let ref = try #require(FileRef(relativeLink: url, in: "docs/guide/start.md"))
        #expect(ref.path == path && ref.line == line)
    }

    @Test(arguments: ["#install", "images/", "https://example.com/a.md", "mailto:a@example.com"])
    func anythingElseInADocumentIsNoFile(_ link: String) throws {
        let url = try #require(URL(string: link))
        #expect(FileRef(relativeLink: url, in: "README.md") == nil)
    }

    @Test func aWorktreeComesBeforeTheProject() {
        let own = FileRef.locate("/work/fix/src/a.ts", ownFolder: "/work/fix", project: "/code/app")
        #expect(own?.path == "src/a.ts" && own?.root == "/work/fix")
        let main = FileRef.locate("/code/app/src/a.ts", ownFolder: "/work/fix", project: "/code/app")
        #expect(main?.path == "src/a.ts" && main?.root == nil)
        #expect(FileRef.locate("/etc/hosts", ownFolder: "/work/fix", project: "/code/app") == nil)
    }
}

@Suite("Keeping what was typed", .serialized)
@MainActor
struct KeepingTests {
    @Test func aNewThreadsTextFollowsTheProject() {
        let a = UUID().uuidString, b = UUID().uuidString
        defer { for id in [a, b] { Drafts.save("", for: Drafts.newThread(in: id)) } }
        Drafts.save("Fix it", for: Drafts.newThread(in: a))
        #expect(Drafts.moveNewThread("Fix it", from: a, to: b) == "Fix it")
        #expect(Drafts.load(Drafts.newThread(in: a)).isEmpty)
        #expect(Drafts.moveNewThread("", from: a, to: b) == "Fix it")
    }

    @Test func changingProjectKeepsBothDrafts() {
        let a = UUID().uuidString, b = UUID().uuidString
        defer { for id in [a, b] { Drafts.save("", for: Drafts.newThread(in: id)) } }
        Drafts.save("Saved earlier", for: Drafts.newThread(in: b))
        #expect(Drafts.moveNewThread("Just typed", from: a, to: b) == "Just typed\n\nSaved earlier")
        #expect(Drafts.load(Drafts.newThread(in: b)) == "Just typed\n\nSaved earlier")
    }

    @Test func aShareKeepsItsEdits() throws {
        let root = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: root) }
        let item = SharedItem(id: "one", text: "Look", url: "https://example.com", images: ["photo-1.jpg"], createdAt: .now)
        try FileManager.default.createDirectory(at: root.appending(path: "one"), withIntermediateDirectories: true)
        SharedInbox.rewrite(item, message: "Look at this first", in: root)
        let kept = try #require(SharedInbox.next(in: root))
        #expect(kept.message == "Look at this first")
        #expect(kept.images == ["photo-1.jpg"])
    }

    @Test func aTappedChoiceWinsAndTheTextStays() {
        let question = AgentQuestion(id: "a", question: "One?", options: [.init(label: "X")])
        var draft = QuestionCard.Draft(picked: ["X"], other: "typed")
        draft.otherSetAside = true
        #expect(QuestionCard.answers([question], ["a": draft]) == ["a": ["X"]])
        #expect(draft.other == "typed")
    }
}

@Suite("Which computer", .serialized)
@MainActor
struct NotificationHostTests {
    @Test func theComputerInViewIsRecordedButNotNamed() throws {
        let notifier = Notifier()
        // Making one takes over as the delegate; hand that back to the app's own.
        defer { UNUserNotificationCenter.current().delegate = appDelegate }
        let active = UUID(), other = UUID()
        var sent: [UNNotificationRequest] = []
        notifier.deliver = { sent.append($0) }
        notifier.hostName = { $0 == active ? nil : "Laptop" }
        for host in [active, other] {
            notifier.runSettled(run(.failed), thread: nil, visible: false, hostID: host)
            notifier.flushTurns()
        }
        #expect(sent.map { $0.content.userInfo[Notifier.hostKey] as? String } == [active.uuidString, other.uuidString])
        #expect(sent.map(\.content.subtitle) == ["", "Laptop"])
    }

    private let appDelegate = UNUserNotificationCenter.current().delegate
}

@Suite("Conversations that need you")
@MainActor
struct ArchivingTests {
    @Test func aThreadWaitingForYouCannotBeArchived() throws {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        let waiting = try #require(workspace.thread(SampleData.testsThread)), done = try #require(workspace.thread(SampleData.weatherThread))
        #expect(!workspace.mayArchive(waiting))
        #expect(workspace.mayArchive(done))
    }
}

@Suite("Pull request summary")
struct PullRequestSummaryTests {
    private func detail(_ extra: String) throws -> PullRequestDetail {
        try JSONDecoder().decode(PullRequestDetail.self, from: Data(#"{"number":1,"url":"https://example.com","title":"t","isDraft":false,"state":"OPEN","body":"","additions":1,"deletions":0,"changedFiles":1,\#(extra)}"#.utf8))
    }

    @Test func itLeadsWithWhatIsWrong() throws {
        let pr = try detail(#""checkRuns":[{"name":"a","state":"failure"},{"name":"b","state":"success"},{"name":"c","state":"skipped"}],"reviewers":["Sam"],"baseRefName":"main","mergeState":"DIRTY""#)
        #expect(pr.checksSummary == "1 check failing, 1 of 2 passed")
        #expect(pr.reviewSummary == "Waiting on Sam")
        #expect(pr.hasConflicts)
    }

    @Test func aCancelledCheckIsNotShownAsPassed() {
        func worst(_ states: String...) -> String { PullRequestDetailView.worst(states.map { .init(name: $0, state: $0) }) }
        #expect(worst("success", "cancelled", "success") == "cancelled")
        #expect(worst("pending", "cancelled", "failure") == "failure")
        #expect(worst("success", "pending") == "pending")
        #expect(worst("success", "skipped") == "success")
    }

    @Test func aListRowSaysTheWorstThingFirst() {
        func row(_ checks: String?, review: String? = nil, draft: Bool = false, merge: String? = nil) -> String? {
            PullRequestRow.standing(GitPullRequest(number: 1, url: "", title: "t", isDraft: draft, state: "OPEN", mergeState: merge, reviewDecision: review, checks: checks))?.text
        }
        #expect(row("failure", review: "APPROVED", draft: true) == "Checks failing")
        #expect(row("success", review: "CHANGES_REQUESTED") == "Changes requested")
        #expect(row("success", draft: true) == "Draft")
        #expect(row("pending", review: "APPROVED") == "Checks running")
        #expect(row("success", review: "APPROVED") == "Approved")
        #expect(row("success") == "Checks passed")
        #expect(row("success", merge: "CLEAN") == "Checks passed")
        #expect(row("success", merge: "BLOCKED") == "Merge blocked")
        #expect(row("none") == nil)
    }

    @Test func aFolderHeadingStandsOnItsOwn() {
        #expect(GitChangesView.heading("Dates", under: "Sources") == "Sources/Dates")
        #expect(GitChangesView.heading("", under: "Sources") == "Sources")
        #expect(GitChangesView.heading("", under: "") == "Top level")
    }

    @Test func aWordlessApprovalIsShown() throws {
        let pr = try detail(#""reviewDecision":"APPROVED","activity":[{"id":"1","kind":"review","body":"","state":"APPROVED"},{"id":"2","kind":"review","body":"","state":"COMMENTED"}]"#)
        #expect(pr.reviewSummary == "Approved")
        #expect(pr.conversation.map(\.id) == ["1"])
        #expect(pr.checksSummary == nil)
    }
}

@Suite("Markdown details")
struct MarkdownDetailTests {
    private func kinds(_ text: String) -> [MarkdownBlock.Kind] { MarkdownBlock.parse(text).map(\.kind) }

    @Test func aLongerFenceHoldsAShorterOne() {
        #expect(kinds("````md\n```swift\nlet x = 1\n```\n````") == [.code("md", "```swift\nlet x = 1\n```")])
        #expect(kinds("```\n```swift\n```") == [.code(nil, "```swift")])
    }

    @Test func codeKeepsItsTabsAndLosesTheListsIndent() {
        #expect(kinds("```make\nall:\n\tswift build\n```") == [.code("make", "all:\n\tswift build")])
        #expect(kinds("1. Run\n   ```sh\n   swift test\n     --quiet\n   ```") == [.listItem(marker: "1.", depth: 0, "Run"), .code("sh", "swift test\n  --quiet")])
    }

    @Test func aWrappedItemStaysWhole() {
        #expect(kinds("- one that\n  goes on\n- two\n\nAfter") == [.listItem(marker: "•", depth: 0, "one that goes on"), .listItem(marker: "•", depth: 0, "two"), .paragraph("After")])
    }

    @Test func quotesKeepTheirParagraphs() {
        #expect(kinds("> a\n> b\n>\n> c") == [.quote("a b\n\nc")])
    }

    @Test func tablesTakeBarsInCodeAndNoOuterBars() {
        #expect(kinds("| A | B |\n|---|---|\n| `x | y` | p \\| q |") == [.table(header: ["A", "B"], rows: [["`x | y`", "p | q"]])])
        #expect(kinds("A | B\n--- | ---\n1 | 2") == [.table(header: ["A", "B"], rows: [["1", "2"]])])
        #expect(kinds("either a | b\nor c") == [.paragraph("either a | b or c")])
    }

    @Test func pullRequestMarkupIsNotShown() {
        #expect(kinds("<!-- fill this in\nplease -->\nHello\n\n<details>\n<summary>Logs</summary>\n\nAll good\n</details>") == [.paragraph("Hello"), .paragraph("**Logs**"), .paragraph("All good")])
        #expect(kinds("```html\n<!-- kept -->\n```") == [.code("html", "<!-- kept -->")])
    }
}

@Suite("Quoting a change")
struct QuoteTests {
    @Test func oneFilesNumbersAndASafeFence() throws {
        let patch = "diff --git a/a.md b/a.md\n--- a/a.md\n+++ b/a.md\n@@ -40,2 +10,2 @@\n-old\n+```\n same\n"
        let file = try #require(UnifiedDiff.parse(patch).files.first)
        let quote = PatchLines.quote(file, 0...(file.lines.count - 1))
        #expect(quote.hasPrefix("`a.md` lines 10–11:\n````diff\n"))
        #expect(quote.hasSuffix("\n````\n"))
    }

    @Test func oneLineIsSingular() {
        #expect(LineCounts.spoken(added: 1, removed: 3) == "1 line added, 3 lines removed")
    }
}

@Suite("Sample project")
@MainActor
struct SampleProjectTests {
    @Test func everyTabHasSomethingToShow() async throws {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        let id = SampleData.projectID
        #expect(try await workspace.gitStatus(projectID: id, threadID: nil).files.count == 2)
        #expect(try await workspace.listFiles(projectID: id, folder: nil).map(\.name) == ["README.md", "Sources", "Tests"])
        #expect(try await workspace.listFiles(projectID: id, folder: "Sources").allSatisfy(\.isDirectory))
        #expect(try await workspace.previewFile(projectID: id, path: "README.md").contents?.contains("weather-app") == true)
        #expect(try await workspace.searchFiles(projectID: id, query: "chart").map(\.name) == ["HourlyChart.swift"])
        #expect(try await workspace.searchFiles(projectID: id, query: "HourlyChart.swift:12:3").map(\.line) == [12])
        #expect(try await workspace.pullRequest(projectID: id, number: 12, threadID: nil).checksSummary == "1 check failing, 1 of 3 passed")
    }
}

@Suite("Turns that ended meanwhile")
@MainActor
struct EndedMeanwhileTests {
    @Test func aTurnThatCameAndWentIsNews() {
        let old = run(.completed)
        var new = old
        new.updatedAt = "2026-01-01T11:00:00Z"
        #expect(!Workspace.endedMeanwhile(new, before: old, known: true))
        let later = Run(id: "later", sessionId: "s", status: .completed, createdAt: "2026-01-01T11:00:00Z", updatedAt: "2026-01-01T11:05:00Z")
        #expect(Workspace.endedMeanwhile(later, before: old, known: true))
        #expect(Workspace.endedMeanwhile(old, before: run(.running), known: true))
        #expect(!Workspace.endedMeanwhile(later, before: nil, known: false))
    }

    @Test func aStepWithoutAnEndingIsNotRunningForever() {
        let step = ToolStep(id: "1", title: "x", kind: nil, state: .running)
        #expect(step.settled(true).state == .running)
        #expect(step.settled(false).state == .unfinished)
    }

    @Test func retryRefusesRatherThanDropFiles() async {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        let model = ThreadModel(threadID: "s")
        var sent = message(1)
        sent.runId = "r"
        sent.attachments = [MessageAttachment(name: "a.jpg", path: nil)]
        model.apply(message: sent)
        await #expect(throws: RemoteError.self) { try await workspace.retry(run(.failed), in: model) }
        #expect(model.messages.count == 1)
    }
}

@Suite("Computers and their conversations")
@MainActor
struct ComputerIdentityTests {
    private func host(_ name: String, _ address: String, _ fingerprint: String?) -> PairedHost {
        PairedHost(id: UUID(), name: name, host: address, port: 51102, fingerprint: fingerprint, usesTLS: true, scopes: ["control"],
                   pairedAt: .now, expiresAt: .now.addingTimeInterval(3600))
    }

    @Test(arguments: [("192.168.1.20", true, true), ("studio.local", true, false), ("fd00::2", true, false), ("10.1", true, false), ("studio.local", false, true)])
    func aPinnedComputerTakesOnlyIPv4(_ address: String, _ pinned: Bool, _ accepted: Bool) {
        #expect((HostAddress.settable(address, pinned: pinned) != nil) == accepted)
    }

    @Test func pairingTheSameComputerAgainKeepsItsID() {
        let old = host("Studio", "192.168.1.20", "aa"), other = host("Laptop", "192.168.1.30", "bb")
        let again = host("Studio", "192.168.1.30", "aa").joining([old, other])
        #expect(again.host.id == old.id)
        #expect(again.host.host == "192.168.1.30")
        #expect(again.replaced == [other])
        let new = host("Mini", "192.168.1.40", "cc")
        #expect(new.joining([old, other]).host.id == new.id)
        #expect(new.joining([old, other]).replaced.isEmpty)
    }

    @Test func theProposalNamesTheComputerItReplaces() throws {
        let link = try PairingLink.parse("capsule://pair?host=192.168.1.20&port=51102&fp=\(String(repeating: "ab", count: 32))&token=t&name=Mini")
        let old = host("Studio", "192.168.1.20", "aa")
        let proposal = PairingProposal(link: link, hosts: [old], active: old)
        #expect(proposal.replaces == "Studio")
        #expect(proposal.replacesOnScreen == nil)
        #expect(!proposal.isRenewal)
    }

    @Test func aThreadOnAnUnknownComputerOpensNothing() async throws {
        let workspace = Workspace(preview: true)
        let unknown = try #require(ThreadLink.url(threadID: "t", hostID: UUID().uuidString))
        #expect(await workspace.open(threadLink: unknown) == .notPaired)
        let plain = try #require(ThreadLink.url(threadID: "t", hostID: nil))
        #expect(await workspace.open(threadLink: plain) == .thread("t"))
        let empty = try #require(URL(string: "capsule://thread"))
        #expect(await workspace.open(threadLink: empty) == .notALink)
    }

    @Test func anActivityIsOnlyAsNewAsWhatWasHeard() {
        let now = Date.now, synced = now.addingTimeInterval(-3600)
        #expect(LiveActivities.heard(current: true, last: synced, shown: nil, now: now) == now)
        #expect(LiveActivities.heard(current: false, last: synced, shown: now, now: now) == synced)
        #expect(LiveActivities.heard(current: false, last: nil, shown: synced, now: now) == synced)
        #expect(LiveActivities.heard(current: false, last: nil, shown: nil, now: now) < now)
    }
}

@Suite("Files the computer forgot")
@MainActor
struct ForgottenUploadTests {
    private let old = MessageAttachment(name: "a.jpg", path: "old"), fresh = MessageAttachment(name: "a.jpg", path: "new")

    @Test func theyGoUpOnceMore() async throws {
        var sent: [String?] = [], uploads = 0, forgotten = false
        try await Uploads.send([1], stored: [old], forget: { forgotten = true }, upload: { _ in uploads += 1; return fresh }) { files in
            sent.append(files.first?.path)
            if files.first?.path == "old" { throw RemoteError(message: Uploads.refusal) }
        }
        #expect(sent == ["old", "new"])
        #expect(uploads == 1 && forgotten)
    }

    @Test func onlyOnceAndOnlyForThatRefusal() async {
        var tries = 0
        await #expect(throws: RemoteError.self) {
            try await Uploads.send([1], stored: [old], forget: {}, upload: { _ in fresh }) { _ in tries += 1; throw RemoteError(message: Uploads.refusal) }
        }
        #expect(tries == 2)
        await #expect(throws: RemoteError.self) {
            try await Uploads.send([1], stored: [old], forget: {}, upload: { _ in fresh }) { _ in tries += 1; throw RemoteError.disconnected }
        }
        #expect(tries == 3)
    }
}
