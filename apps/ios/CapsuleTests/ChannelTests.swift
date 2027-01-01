import Foundation
import Testing
@testable import Capsule

private let channel = Channel(id: "c", name: "launch", members: [ChannelMember(sessionId: "s1", name: "claude", harnessId: "claude"),
                                                                 ChannelMember(sessionId: "s2", name: "codex", harnessId: "codex"),
                                                                 ChannelMember(sessionId: "s3", name: "codex-2", harnessId: "codex")])

@Suite("Channels")
@MainActor
struct ChannelTests {
    /// The records as `listChannels` and `readChannel` send them, with fields the app does not know.
    @Test func readsWhatTheComputerSends() throws {
        let summary = try JSONDecoder().decode(ChannelSummary.self, from: Data(#"{"channel":{"id":"c","projectId":"","name":"launch","goal":"Ship","members":[{"sessionId":"s1","name":"claude","harnessId":"claude","projectId":"p","readTo":4,"given":[[1,4]]}],"wakes":0,"createdAt":"2026-01-01T10:00:00.000Z","followUps":"steer"},"states":{"s1":"working"},"unread":2,"asked":1,"answering":{"s1":3},"stalled":[],"last":{"from":"claude","text":"Done","at":"2026-01-01T10:00:00.000Z"}}"#.utf8))
        #expect(summary.working().map(\.name) == ["claude"])
        #expect(summary.working(in: 3).count == 1)
        #expect(summary.working(in: 2).isEmpty)
        let page = try JSONDecoder().decode(ChannelPage.self, from: Data(#"{"posts":[{"seq":3,"teamId":"c","from":"you","text":"Hi","mentions":[],"createdAt":"2026-01-01T10:00:00.000Z","task":{"state":"open","owner":"claude","notChecked":"The print view"},"refs":[{"seq":1,"root":1,"from":"you","text":"A"}],"replies":1,"lastReply":{"seq":4,"at":"2026-01-01T10:00:00.000Z","from":"claude","text":"Done","runId":"r"}}],"more":false,"tasks":[],"pinned":[]}"#.utf8))
        #expect(page.posts.first?.task?.isDone == false)
        #expect(page.posts.first?.lastReply?.seq == 4)
        #expect(page.posts.first?.task?.notChecked == "The print view")
    }

    @Test func aMessageWithoutWordsIsNamedAfterItsFiles() throws {
        let sent = try JSONDecoder().decode(ChannelMessage.self, from: Data(#"{"seq":3,"teamId":"c","from":"you","text":"","files":[{"name":"page.png","path":"/p/page.png","size":9,"mimeType":"image/png"},{"name":"copy.md","path":"/p/copy.md"}],"mentions":[],"createdAt":"2026-01-01T10:00:00.000Z"}"#.utf8))
        #expect(sent.words == "page.png, copy.md")
        #expect(sent.files?.map(\.isImage) == [true, false])
        #expect(ChannelMessage.sample(1, from: "you", "Look").words == "Look")
    }

    @Test func readsWhatCameOfATask() throws {
        let report = try JSONDecoder().decode(TaskReport.self, from: Data(#"{"changes":[{"member":"codex","sessionId":"s2","projectId":"p","runId":"r","turns":2,"files":3,"uncommitted":3,"lost":true}],"checks":[{"command":"npm test","by":"codex","result":"passed","stale":true},{"command":"npm run lint","by":"capsule","result":"passed"}],"readers":["claude"]}"#.utf8))
        #expect(report.changes.first?.lost == true)
        #expect(report.checks.map(\.stands) == [false, true])
        #expect(report.openChecks.map(\.command) == ["npm test"])
        let task = ChannelMessage.Task(state: "done", owner: "codex")
        #expect(task.opening(missing: report.missing) == "@codex Run `npm test` again. Files have changed since.")
        #expect(task.opening(missing: "") == "@codex ")
        let failing = TaskReport(changes: [], checks: [.init(command: "npm test", by: "codex", result: "passed", stale: true), .init(command: "npm run lint", by: "codex", result: "failed")], readers: [])
        #expect(failing.missing == "`npm run lint` failed.")
        #expect(failing.openChecks.map(\.result) == ["failed", "passed"])
    }

    @Test func saysWhoAMessageStarts() {
        func to(_ text: String, _ thread: [ChannelMessage] = []) -> [String] { ChannelNaming.recipients(of: text, in: channel, thread: thread) }
        #expect(to("@Codex-2 and @claude, please") == ["codex-2", "claude"])
        #expect(to("@all begin") == ["claude", "codex", "codex-2"])
        #expect(to("me@claude.dev and @claude/sdk") == [])
        #expect(to("请@claude看看") == ["claude"])
        #expect(to("`@codex` said so, and so does https://example.test/?u=@codex") == [])
        #expect(to("```\n@codex\n```\n> @codex\n@claude, read it") == ["claude"])
        #expect(to("```\nnever closed\n@claude") == ["claude"])
        #expect(to("@codex/@claude look") == ["codex", "claude"])
        #expect(to("[@codex](https://example.test) and [help](https://example.test)@claude") == ["claude"])
        #expect(to("~~~\n@codex\n~~~\n``a ` @codex ` b`` for @claude") == ["claude"])
        #expect(to("go on", [.sample(1, from: "you", "@codex do it"), .sample(2, from: "capsule", "Stopped")]) == ["codex"])
        #expect(to("go on", [.sample(1, from: "you", "@codex do it"), .sample(2, from: "claude", "I did")]) == ["claude"])
    }

    @Test func completesANameWhereItIsTyped() {
        #expect(ChannelNaming.query(in: "Ask @co") == "co")
        #expect(ChannelNaming.query(in: "a@co") == nil)
        #expect(ChannelNaming.query(in: "@codex go") == nil)
        #expect(ChannelNaming.complete("Ask @co", with: "codex") == "Ask @codex ")
        #expect(ChannelNaming.complete("Ask", with: "codex") == "Ask @codex ")
        #expect(ChannelNaming.complete("", with: "codex") == "@codex ")
    }

    @Test func offersTheAgentsAndEveryoneWhileANameIsTyped() {
        func offered(_ text: String, _ members: [ChannelMember] = channel.members) -> [String] { ChannelNaming.choices(for: text, members: members) }
        #expect(offered("@") == ["claude", "codex", "codex-2", "all"])
        #expect(offered("Ask @CO") == ["codex", "codex-2"])
        #expect(offered("@al") == ["all"])
        #expect(offered("@", [channel.members[0]]) == ["claude"])
        #expect(offered("@codex go").isEmpty)
    }

    @Test func previewsAMessageAsPlainText() {
        #expect(ChannelNaming.preview("## Fixed\n\n**`DayBoundary`** now\n```swift\nlet a = 1\n```") == "Fixed DayBoundary now let a = 1")
        // The computer sends how a long message begins, which can end inside code.
        #expect(ChannelNaming.preview("Uses `Calendar.curr…") == "Uses Calendar.curr…")
    }

    @Test func marksNamesAndNumbersButNotInCode() {
        var message = ChannelMessage.sample(9, from: "claude", "@codex see #5, not `@codex #5` or #6.\n```\n@codex #5\n```\n**@claude** [#5](https://example.com)")
        message.refs = [.init(seq: 5, root: 3)]
        #expect(ChannelNaming.marked(message, members: channel.members)
            == "**@codex** see [#5](capsule-message://3), not `@codex #5` or #6.\n```\n@codex #5\n```\n**@claude** [#5](https://example.com)")
    }

    /// Asterisks added inside bold, or after a letter, would be shown as they are.
    @Test func leavesBoldTextAlone() {
        func marked(_ text: String) -> String { ChannelNaming.marked(.sample(1, from: "claude", text), members: channel.members) }
        #expect(marked("**Review (@codex):** ask @claude") == "**Review (@codex):** ask **@claude**")
        #expect(marked("请@claude看") == "请@claude看")
        #expect(marked("**Done**\n(@codex)") == "**Done**\n(**@codex**)")
    }

    /// Turning the phone shows the new screen before the old one goes: it must still be read after.
    @Test func aChannelStaysWatchedWhenItsScreenIsReplaced() {
        let workspace = Workspace(preview: true), place = ChannelPlace(channelID: "c")
        workspace.watch(place); workspace.watch(place); workspace.unwatch(place)
        #expect(workspace.watchedPlaces[place]?.views == 1)
        workspace.unwatch(place)
        #expect(workspace.watchedPlaces.isEmpty)
    }

    @Test func groupsAnAuthorsMessagesAndMarksWhatIsNew() {
        let messages: [ChannelMessage] = [.sample(1, from: "claude", "A", minutes: 9), .sample(2, from: "claude", "B", minutes: 8), .sample(3, from: "claude", "C", minutes: 1), .sample(4, from: "claude", "D")]
        #expect(ChannelFeed.rows(messages, readTo: nil).map(\.joined) == [false, true, false, true])
        let new = ChannelFeed.rows(messages, readTo: 3)
        #expect(new.map(\.isFirstNew) == [false, false, false, true])
        #expect(new.last?.joined == false)
    }

    @Test func sendsWhatTheComputerAccepts() throws {
        #expect(ChannelOp.post("Hi", replyTo: 3, task: true).value == .object(["type": .string("post"), "text": .string("Hi"), "replyTo": .number(3), "task": .bool(true)]))
        // Only what the computer knows a file by: it keeps the rest itself.
        let files = [MessageAttachment(name: "a.jpg", path: "/p/a.jpg", size: 9, mimeType: "image/jpeg", thumbnail: "data:")]
        #expect(ChannelOp.post("", replyTo: nil, task: false, files: files).value
            == .object(["type": .string("post"), "text": .string(""), "files": .array([.object(["name": .string("a.jpg"), "path": .string("/p/a.jpg")])])]))
        #expect(ChannelOp.proceed.value == .object(["type": .string("continue")]))
        // A number has no decimals on the wire, or the computer would not take it for a message.
        #expect(String(decoding: try JSONEncoder().encode(ChannelOp.pin(2, true).value), as: UTF8.self).contains("\"seq\":2"))
    }

    @Test func aSampleChannelAnswersToWhatIsDone() async throws {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        let id = SampleData.channelID, feed = ChannelPlace(channelID: id)
        #expect(workspace.approvals(in: feed).map(\.member.name) == ["claude"])
        #expect(workspace.approvals(in: ChannelPlace(channelID: id, root: 1)).isEmpty)
        try await workspace.change(id, .post("@codex go on", replyTo: 1, task: false))
        #expect(workspace.channelThreads[ChannelPlace(channelID: id, root: 1)]?.contains { $0.text == "@codex go on" } == true)
        try await workspace.change(id, .task(5, done: true))
        #expect(workspace.channelPages[id]?.tasks.contains { $0.task?.isDone == false } == false)
        try await workspace.resolve(SampleData.approval, .once)
        #expect(workspace.channel(id)?.working().isEmpty == true)
    }

    @Test func stoppingTheSampleChannelTakesItsRequestAway() async throws {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        let id = SampleData.channelID
        try await workspace.change(id, .stop)
        #expect(workspace.approvals(in: ChannelPlace(channelID: id)).isEmpty)
        #expect(workspace.channel(id)?.working().isEmpty == true)
        #expect(workspace.channel(id)?.channel.paused != nil)
        try await workspace.change(id, .proceed)
        #expect(workspace.channel(id)?.channel.paused == nil)
    }

    /// A pairing that only reads, and a computer that lets a phone only read, are offered no way to write.
    @Test func onlyADeviceThatMayWriteIsOfferedTo() async {
        let workspace = Workspace(preview: true)
        #expect(!workspace.mayTalk)
        await #expect(throws: RemoteError.self) { try await workspace.change("c", .stop) }
    }
}
