import Foundation
import Testing
@testable import Capsule

@Suite("Pairing links")
struct PairingLinkTests {
    let fp = String(repeating: "ab", count: 32)

    @Test func pinnedCodeCarriesFingerprintAndName() throws {
        let link = try PairingLink.parse("capsule://pair?host=192.168.1.20&port=51102&fp=\(fp)&token=tok123&name=Studio")
        #expect(link.host == "192.168.1.20")
        #expect(link.port == 51102)
        #expect(link.token == "tok123")
        #expect(link.hostName == "Studio")
        #expect(link.security == .pinned(fingerprint: fp))
        #expect(link.relay == nil)
    }

    @Test func aCodeMayNameTheComputerAtTheRelay() throws {
        let label = String(repeating: "0a", count: 20)
        func relay(_ text: String) throws -> PairedHost.Place? {
            try PairingLink.parse("capsule://pair?host=192.168.1.20&port=51102&fp=\(fp)&token=t&relay=\(text)").relay
        }
        #expect(try relay("\(label).relay.example:443") == PairedHost.Place(host: "\(label).relay.example", port: 443))
        for wrong in ["relay.example:443", "\(label).relay.example", "\(label).relay.example:0", "\(label):443", "\(label).relay.example/x:443", ""] {
            #expect(try relay(wrong) == nil, "\(wrong)")
        }
    }

    @Test func loopbackAddressesAreRecognised() throws {
        for host in ["127.0.0.1", "127.1.2.3", "localhost", "LOCALHOST", "::1", "[::1]"] {
            #expect(PairingLink(host: host, port: 1, token: "t", security: .plaintext).isLoopback, "\(host)")
        }
        for host in ["192.168.1.20", "10.0.0.5", "studio.local", "fe80::1"] {
            #expect(!PairingLink(host: host, port: 1, token: "t", security: .plaintext).isLoopback, "\(host)")
        }
    }

    @Test func formEncodedNameDecodesSpaces() throws {
        let link = try PairingLink.parse("capsule://pair?host=h&port=1&fp=\(fp)&token=t&name=Sam%E2%80%99s+MacBook+Air")
        #expect(link.hostName == "Sam\u{2019}s MacBook Air")
    }

    @Test func fingerprintWithColonsAndCapitalsIsNormalised() throws {
        let colons = stride(from: 0, to: 64, by: 2).map { i in
            String(fp.uppercased()[fp.index(fp.startIndex, offsetBy: i)..<fp.index(fp.startIndex, offsetBy: i + 2)])
        }.joined(separator: ":")
        let link = try PairingLink.parse("capsule://pair?host=h&port=1&fp=\(colons)&token=t")
        #expect(link.security == .pinned(fingerprint: fp))
    }

    @Test func browserLinkIsPlaintext() throws {
        let link = try PairingLink.parse("  http://127.0.0.1:51101/#pair=zh9C7r5kJKkIcaOheXX48keKOv0\n")
        #expect(link.security == .plaintext)
        #expect(link.token == "zh9C7r5kJKkIcaOheXX48keKOv0")
        #expect(link.port == 51101)
    }

    @Test func httpsLinkUsesSystemTrust() throws {
        let link = try PairingLink.parse("https://capsule.example.net/#pair=abc")
        #expect(link.security == .systemTLS)
        #expect(link.port == 443)
    }

    @Test(arguments: [
        ("https://example.com", PairingLink.ParseError.notAPairingLink),
        ("http://127.0.0.1:5/#pair=", .missingToken),
        ("capsule://pair?host=h&port=1&fp=abc&token=t", .badFingerprint),
        ("capsule://pair?host=h&port=99999&fp=\(String(repeating: "a", count: 64))&token=t", .badHost),
        ("capsule://pair?host=h&port=1&fp=\(String(repeating: "a", count: 64))", .missingToken),
        ("capsule://settings", .notAPairingLink),
        ("not a link", .notAPairingLink),
    ])
    func rejectsWhatIsNotAPairing(_ input: String, _ expected: PairingLink.ParseError) {
        #expect(throws: expected) { try PairingLink.parse(input) }
    }
}

@Suite("Wire models")
struct ModelTests {
    @Test func decodesThreadIgnoringUnknownFields() throws {
        let json = #"{"id":"s1","workspaceId":"w","projectId":"p","agentId":"codex","title":"Fix","mode":"code","state":"active","brandNew":{"x":1},"createdAt":"2026-01-01T00:00:00.000Z","updatedAt":"2026-01-02T00:00:00.000Z"}"#
        let thread = try JSONDecoder().decode(ChatThread.self, from: Data(json.utf8))
        #expect(thread.title == "Fix")
        #expect(!thread.isArchived)
    }

    @Test func runChannelDistinguishesRunsFromEvents() throws {
        let event = #"{"id":"e","runId":"r","timestamp":"t","type":"tool","message":"ls","data":{"toolCallId":"c","status":"completed"}}"#
        let run = #"{"id":"r","sessionId":"s","status":"approval_required","createdAt":"a","updatedAt":"b"}"#
        #expect(throws: Never.self) { try JSONDecoder().decode(RunEvent.self, from: Data(event.utf8)) }
        #expect(throws: (any Error).self) { try JSONDecoder().decode(RunEvent.self, from: Data(run.utf8)) }
        let decoded = try JSONDecoder().decode(Run.self, from: Data(run.utf8))
        #expect(decoded.status == .approvalRequired)
        #expect(decoded.status.isLive)
    }

    @Test func timestampsWithAndWithoutFractions() {
        #expect(Timestamp.date("2026-11-14T10:00:00.123Z") != nil)
        #expect(Timestamp.date("2026-11-14T10:00:00Z") != nil)
        #expect(Timestamp.date("yesterday") == nil)
    }
}

@Suite("Transcript")
struct TranscriptTests {
    func event(_ id: String, call: String, status: String?, title: String? = nil, kind: String? = nil) -> RunEvent {
        var data: [String: JSONValue] = ["toolCallId": .string(call)]
        if let status { data["status"] = .string(status) }
        if let title { data["title"] = .string(title) }
        if let kind { data["kind"] = .string(kind) }
        return RunEvent(id: id, runId: "r", sessionId: nil, timestamp: id, type: "tool", message: title ?? "", data: .object(data))
    }

    @Test func toolUpdatesFoldIntoOneStep() {
        let steps = ToolStep.fold([
            event("1", call: "a", status: nil, title: "npm test", kind: "execute"),
            event("2", call: "a", status: "in_progress"),
            event("3", call: "b", status: nil, title: "README.md", kind: "read"),
            event("4", call: "a", status: "failed"),
        ])
        #expect(steps.count == 2)
        #expect(steps[0].title == "npm test")
        #expect(steps[0].kind == "execute")
        #expect(steps[0].state == .failed)
        #expect(steps[1].state == .running)
    }

    @Test func liveReplyAcceptsDeltasAndSnapshots() {
        let model = ThreadModel(threadID: "s")
        func reply(_ text: String) -> RunEvent {
            RunEvent(id: UUID().uuidString, runId: "r", sessionId: "s", timestamp: "t", type: "assistant", message: text, data: nil)
        }
        model.apply(event: reply("Hel"))
        model.apply(event: reply("lo"))
        #expect(model.replies["r"]?.text == "Hello")
        model.apply(event: reply("Hello, world"))
        #expect(model.replies["r"]?.text == "Hello, world")
    }

    @Test(arguments: [("read_file", "read"), ("run_terminal_command", "execute"), ("edit_file", "edit"), ("grep_search", "search"), ("mystery", nil)])
    func toolNamesImplyKinds(_ name: String, _ kind: String?) {
        #expect(ToolStep.inferKind(name) == kind)
    }

    @Test(arguments: [
        ("/bin/zsh -lc \"git status --short\"", "git status --short"),
        ("/bin/bash -lc 'ls -la'", "ls -la"),
        ("npm test", "npm test"),
    ])
    func shellWrapperIsRemoved(_ raw: String, _ expected: String) {
        #expect(ToolStep.unwrapShell(raw) == expected)
    }

    @Test(arguments: [
        (#"/bin/zsh -lc 'd=/tmp/a; export CACHE="$d/cache" PATH="$PWD/bin:$PATH"; pnpm bench'"#, "pnpm bench"),
        // Cut short by a limit, so the closing quote never arrives.
        ("/bin/zsh -lc 'd=/tmp/a; pnpm bench --files 64 --na", "pnpm bench --files 64 --na"),
        ("set -euo pipefail\n\ncd src\nmake all\nmake check", "make all"),
        // This runs something, so it is the command.
        ("dir=$(mktemp -d); ls $dir", "dir=$(mktemp -d); ls $dir"),
        ("cd /tmp/a", "cd /tmp/a"),
    ])
    func commandRowsStartAtWhatTheyDo(_ raw: String, _ expected: String) {
        #expect(ToolStep.commandTitle(raw) == expected)
    }

    @Test func aTitleCutAtItsFirstLineIsReadFromTheWholeCommand() {
        let event = RunEvent(id: "1", runId: "r", sessionId: nil, timestamp: "1", type: "tool", message: "",
                             data: .object(["toolCallId": .string("a"), "kind": .string("execute"), "title": .string("/bin/zsh -lc 'set -e"),
                                            "details": .object(["input": .string("set -e\ncd /tmp/a\nmake check")])]))
        #expect(ToolStep.fold([event]).first?.command == "make check")
    }

    @Test func stepsCarryInputAndOutput() {
        let direct = RunEvent(id: "1", runId: "r", sessionId: nil, timestamp: "1", type: "tool", message: "",
                              data: .object(["toolCallId": .string("a"), "kind": .string("execute"), "title": .string("ls"),
                                             "status": .string("completed"),
                                             "details": .object(["input": .string("ls -la"), "output": .string("a\nb"), "truncated": .bool(true)])]))
        let gateway = RunEvent(id: "2", runId: "r", sessionId: nil, timestamp: "2", type: "tool", message: "",
                               data: .object(["toolCallId": .string("b"), "status": .string("completed"), "title": .string("tool call"),
                                              "data": .object(["text": .string("tool call (completed): ```console\nhello\n```")])]))
        let steps = ToolStep.fold([direct, gateway])
        #expect(steps[0].input == "ls -la")
        #expect(steps[0].output == "a\nb")
        #expect(steps[0].outputTruncated)
        #expect(steps[1].output == "hello")
    }

    @Test func eachTurnHasItsOwnLog() {
        let model = ThreadModel(threadID: "s")
        model.apply(runs: [Run(id: "a", sessionId: "s", status: .completed, createdAt: "1", updatedAt: "1"),
                           Run(id: "b", sessionId: "s", status: .running, createdAt: "2", updatedAt: "2")])
        let before = model.logs["a"]
        model.apply(event: RunEvent(id: "e", runId: "b", sessionId: "s", timestamp: "3", type: "tool", message: "ls", data: nil))
        #expect(model.logs["b"]?.events.count == 1)
        #expect(model.logs["a"]?.events.isEmpty == true)
        #expect(model.logs["a"] === before)
    }

    @Test func workLogFollowsItsPrompt() {
        let user = ChatMessage(id: "m1", sessionId: "s", role: .user, content: "go", runId: "r", createdAt: "1")
        let reply = ChatMessage(id: "m2", sessionId: "s", role: .assistant, content: "done", runId: "r", createdAt: "2")
        let run = Run(id: "r", sessionId: "s", status: .completed, createdAt: "1", updatedAt: "2")
        let items = TranscriptItem.build(messages: [user, reply], runs: ["r": run], streaming: [], hasOlder: true)
        #expect(items.map(\.id).filter { !$0.hasPrefix("d-") } == ["older", "m-m1", "w-r", "m-m2"])
    }
}

@Suite("Rendering")
struct RenderingTests {
    @Test func markdownBlocks() {
        let blocks = MarkdownBlock.parse("""
        # Title
        Some **bold** text
        continues here.

        - one
          - nested
        1. first
        > quoted
        ```swift
        let x = 1

        print(x)
        ```
        ---
        """)
        let kinds = blocks.map(\.kind)
        #expect(kinds[0] == .heading(1, "Title"))
        #expect(kinds[1] == .paragraph("Some **bold** text continues here."))
        #expect(kinds[2] == .listItem(marker: "•", depth: 0, "one"))
        #expect(kinds[3] == .listItem(marker: "•", depth: 1, "nested"))
        #expect(kinds[4] == .listItem(marker: "1.", depth: 0, "first"))
        #expect(kinds[5] == .quote("quoted"))
        #expect(kinds[6] == .code("swift", "let x = 1\n\nprint(x)"))
        #expect(kinds[7] == .rule)
    }

    @Test func tablesNeedAHeaderSeparator() {
        let table = MarkdownBlock.parse("Intro\n| PR | Title |\n|---|:--|\n| #1 | Fix |\n| #2 | Add |\nAfter")
        #expect(table.map(\.kind) == [
            .paragraph("Intro"),
            .table(header: ["PR", "Title"], rows: [["#1", "Fix"], ["#2", "Add"]]),
            .paragraph("After"),
        ])
        let notTable = MarkdownBlock.parse("| just | bars |")
        #expect(notTable.map(\.kind) == [.paragraph("| just | bars |")])
    }

    @Test func hardBreaksSurvive() {
        #expect(MarkdownBlock.parse("one\\\ntwo  \nthree").map(\.kind) == [.paragraph("one\ntwo three")])
    }

    @Test func windowsLineEndingsAreSoftBreaks() {
        #expect(MarkdownBlock.parse("any new\r\npull requests.").map(\.kind) == [.paragraph("any new pull requests.")])
    }

    @Test func imageLinesBecomeImageBlocks() {
        #expect(MarkdownBlock.parse("![chart](https://x.dev/a.png)").map(\.kind) == [.image(alt: "chart", url: "https://x.dev/a.png")])
        #expect(MarkdownBlock.parse("see ![a](b) inline").map(\.kind) == [.paragraph("see ![a](b) inline")])
    }

    @Test func unterminatedFenceStillShowsCode() {
        let blocks = MarkdownBlock.parse("```\nstreaming…")
        #expect(blocks.map(\.kind) == [.code(nil, "streaming…")])
    }

    @Test func wordChangesArePaired() {
        let diff = UnifiedDiff.parse("""
        diff --git a/a.swift b/a.swift
        --- a/a.swift
        +++ b/a.swift
        @@ -1,1 +1,1 @@
        -let timeout = 30
        +let timeout = 45
        """)
        let lines = diff.files[0].lines.filter { $0.kind == .removed || $0.kind == .added }
        #expect(lines[0].changed == [14..<16])
        #expect(lines[1].changed == [14..<16])
    }

    @Test(arguments: [(44, 4, 4, 1), (38, 0, 5, 0), (0, 3, 0, 5), (1, 1, 3, 2), (0, 0, 0, 0)])
    func changeBarShowsBothSides(_ added: Int, _ removed: Int, _ green: Int, _ red: Int) {
        let blocks = ChangeBar.blocks(added: added, removed: removed)
        #expect(blocks.green == green)
        #expect(blocks.red == red)
    }

    @Test func pairingSkipsInsertedLines() {
        let diff = UnifiedDiff.parse("""
        diff --git a/a.swift b/a.swift
        --- a/a.swift
        +++ b/a.swift
        @@ -1,2 +1,4 @@
        -HourlyList(hours: forecast.hours)
        -    .frame(height: 220)
        +if showList {
        +    HourlyList(hours: forecast.hours)
        +} else {
        +    HourlyChart(hours: forecast.hours)
        """)
        let lines = diff.files[0].lines
        // `.frame(height: 220)` has no counterpart, so nothing in it is marked.
        #expect(lines.first { $0.text.contains(".frame") }?.changed.isEmpty == true)
        #expect(lines.first { $0.text == "if showList {" }?.changed.isEmpty == true)
    }

    @Test func unrelatedLinesStayPlain() {
        #expect(UnifiedDiff.wordDiff("import Foundation", "return a + b * c") == nil)
    }

    @Test func unifiedDiffNumbersLines() {
        let diff = UnifiedDiff.parse("""
        diff --git a/src/a.ts b/src/a.ts
        index 1..2 100644
        --- a/src/a.ts
        +++ b/src/a.ts
        @@ -10,3 +10,4 @@ function x()
         keep
        -old
        +new
        +more
        diff --git a/img.png b/img.png
        Binary files a/img.png and b/img.png differ
        """)
        #expect(diff.files.count == 2)
        let file = diff.files[0]
        #expect(file.path == "src/a.ts")
        #expect(file.added == 2)
        #expect(file.removed == 1)
        #expect(file.lines.first { $0.kind == .removed }?.oldNumber == 11)
        #expect(file.lines.last?.newNumber == 12)
        #expect(diff.files[1].isBinary)
    }
}

@Suite("Connection")
struct ConnectionTests {
    @Test func backoffGrowsAndCaps() {
        #expect((1.2...1.8).contains(Connection.backoff(failures: 0)))
        #expect(Connection.backoff(failures: 10) <= 36)
        #expect(Connection.backoff(failures: 10) >= 24)
    }
}

@Suite("Dates")
struct DateTests {
    @Test func dayKeysFollowTheLocalCalendar() {
        let now = Date.now
        let iso = now.formatted(.iso8601)
        let c = Calendar.current.dateComponents([.year, .month, .day], from: now)
        #expect(iso.dayKey == String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!))
        #expect(DateKey.date(iso.dayKey!).map { Calendar.current.isDateInToday($0) } == true)
        #expect("nonsense".dayKey == nil)
    }

    @Test func todaysConversationStartsWithThePrompt() {
        let now = Date.now.ISO8601Format()
        let prompt = ChatMessage(id: "a", sessionId: "s", role: .user, content: "Start", createdAt: now)
        let reply = ChatMessage(id: "b", sessionId: "s", role: .assistant, content: "Done", createdAt: now)
        let items = TranscriptItem.build(messages: [prompt, reply], runs: [:], streaming: [], hasOlder: false)
        #expect(items.map(\.id) == ["m-a", "m-b"])
    }

    @Test func daySeparatorsAppearWhenTheDayChanges() {
        let a = ChatMessage(id: "a", sessionId: "s", role: .user, content: "x", createdAt: "2026-01-01T10:00:00Z")
        let b = ChatMessage(id: "b", sessionId: "s", role: .assistant, content: "y", createdAt: "2026-01-01T10:05:00Z")
        let c = ChatMessage(id: "c", sessionId: "s", role: .user, content: "z", createdAt: "2026-01-05T10:00:00Z")
        let ids = TranscriptItem.build(messages: [a, b, c], runs: [:], streaming: [], hasOlder: false).map(\.id)
        #expect(ids.filter { $0.hasPrefix("d-") }.count == 2)
        #expect(ids.firstIndex(of: "m-c")! > ids.lastIndex { $0.hasPrefix("d-") }!)
    }
}

@Suite("Sample workspace")
@MainActor
struct SampleWorkspaceTests {
    @Test func threadActionsAndTheirUndo() async throws {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        let thread = try #require(workspace.thread(SampleData.docsThread))
        try await workspace.setArchived(thread, true)
        #expect(workspace.thread(SampleData.docsThread)?.isArchived == true)
        // Undo replays the reverse with the thread as it was before.
        try await workspace.setArchived(thread, thread.isArchived)
        #expect(workspace.thread(SampleData.docsThread)?.isArchived == false)
        try await workspace.rename(thread, to: "Caching, explained")
        #expect(workspace.thread(SampleData.docsThread)?.title == "Caching, explained")
        try await workspace.setPinned(thread, true)
        #expect(workspace.thread(SampleData.docsThread)?.pinned == true)
    }

    @Test func anAnswerIsRememberedInItsConversation() async throws {
        for decision in [Workspace.Decision.once, .deny] {
            let workspace = Workspace(preview: true)
            workspace.startSample()
            let model = workspace.model(for: SampleData.testsThread)
            #expect(model.answered.isEmpty)
            try await workspace.resolve(approvalID: SampleData.approvalID, decision)
            let answered = try #require(model.answered[SampleData.approval.runId])
            #expect(answered.request == "Run npm test -- dates in weather-app")
            #expect(answered.allowed == (decision == .once))
            #expect(answered.outcome == (decision == .once ? "Allowed once" : "Denied"))
        }
    }

    @Test func anUnsentAnswerLeavesNoTrace() async {
        let workspace = Workspace(preview: true)
        let model = workspace.model(for: SampleData.testsThread)
        await #expect(throws: (any Error).self) { try await workspace.resolve(approvalID: SampleData.approvalID, .once) }
        #expect(model.answered.isEmpty)
    }

    @Test func approvingSettlesTheSampleRun() async throws {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        #expect(!workspace.isConnected)
        #expect(workspace.canControl)
        #expect(workspace.pendingApprovals.count == 1)
        try await workspace.resolve(approvalID: SampleData.approvalID, .once)
        #expect(workspace.pendingApprovals.isEmpty)
        #expect(workspace.latestRuns[SampleData.testsThread]?.status == .completed)
    }

    @Test func searchFindsSampleMessages() async throws {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        let hits = try await workspace.searchMessages("ten minutes")
        #expect(hits.map(\.sessionId) == [SampleData.docsThread])
    }
}

@Suite("Supervision")
@MainActor
struct SupervisionTests {
    @Test func lockScreenShowsTheCommandNotTheFolder() {
        #expect(Workspace.approvalDetail(SampleData.approval) == "npm test -- dates")
    }

    @Test func shellWrapperIsDroppedFromTheRequest() {
        var approval = SampleData.approval
        approval.details = .object(["rawInput": .object(["command": .string("/bin/zsh -lc \"git push\"")])])
        #expect(Workspace.approvalDetail(approval) == "git push")
    }

    @Test func requestWithoutACommandFallsBackToItsTarget() {
        var approval = SampleData.approval
        approval.details = nil
        #expect(Workspace.approvalDetail(approval) == "~/Projects/weather-app")
    }
}

@Suite("Syntax colour")
struct SyntaxTests {
    private func kinds(_ code: String, _ language: String) -> [(SyntaxHighlighter.Kind, String)] {
        let lang = try! #require(SyntaxHighlighter.language(language))
        let utf16 = Array(code.utf16)
        return SyntaxHighlighter.spans(code, lang).map { ($0.kind, String(decoding: utf16[$0.range], as: UTF16.self)) }
    }

    @Test func swiftKeywordsStringsAndComments() {
        let result = kinds("let name = \"a // b\" // note", "swift")
        #expect(result.map(\.0) == [.keyword, .string, .comment])
        #expect(result[1].1 == "\"a // b\"")
        #expect(result[2].1 == "// note")
    }

    @Test func escapedQuoteStaysInTheString() {
        #expect(kinds(#"x = "say \"hi\"" + 1"#, "js").map(\.1) == [#""say \"hi\"""#, "1"])
    }

    @Test func hashInsideAWordIsNotAComment() {
        #expect(kinds("echo a#b # done", "sh").map(\.1) == ["echo", "# done"])
    }

    @Test func aRustLifetimeIsNotAString() {
        #expect(kinds("fn first<'a>(x: &'a str) -> &'static str {", "rs").map(\.1) == ["fn"])
        #expect(kinds(#"let c = 'x'; let n = '\n'; let s = "hi";"#, "rust").filter { $0.0 == .string }.map(\.1) == ["'x'", #"'\n'"#, #""hi""#])
        #expect(kinds("x = 'a' + 'a b'", "py").map(\.1) == ["'a'", "'a b'"])
    }

    @Test func sqlKeywordsAreColouredInEitherCase() {
        let query = "select a from t right outer join u on x group by a having b"
        let words = ["select", "from", "right", "outer", "join", "on", "group", "by", "having"]
        #expect(kinds(query, "sql").map(\.1) == words)
        #expect(kinds(query.uppercased(), "sql").map(\.1) == words.map { $0.uppercased() })
        #expect(kinds("LET x", "swift").isEmpty)
    }

    @Test func unknownLanguageStaysPlain() {
        #expect(SyntaxHighlighter.language("brainfuck") == nil)
        #expect(SyntaxHighlighter.language(nil) == nil)
    }
}

@Suite("Ask about lines")
struct AskAboutLinesTests {
    @Test func quotesTheRangeAsADiff() throws {
        let patch = """
        diff --git a/Forecast.swift b/Forecast.swift
        --- a/Forecast.swift
        +++ b/Forecast.swift
        @@ -10,3 +10,3 @@
         let a = 1
        -let b = 2
        +let b = 3
        """
        let file = try #require(UnifiedDiff.parse(patch).files.first)
        let text = PatchLines.quote(file, 1...3)
        #expect(text.hasPrefix("`Forecast.swift` lines 10–11:"))
        #expect(text.contains("```diff\n let a = 1\n-let b = 2\n+let b = 3\n```"))
    }
}

@Suite("Sharing into Capsule")
struct ShareTests {
    @Test func messageJoinsTextAndLink() {
        let item = SharedItem(id: "x", text: "  Look at this ", url: "https://example.com", images: [], createdAt: .now)
        #expect(item.message == "Look at this\n\nhttps://example.com")
        let linkOnly = SharedItem(id: "y", text: "", url: "https://example.com", images: [], createdAt: .now)
        #expect(linkOnly.message == "https://example.com")
    }

    @Test @MainActor func sampleThreadsOfferAgentCommands() async {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        let commands = await workspace.agentCommands(threadID: SampleData.testsThread)
        #expect(commands.map(\.name) == ["compact", "review"])
    }
}

@Suite("While you were away")
@MainActor
struct BriefTests {
    @Test func headlineSkipsOpenersAndMarkdown() {
        #expect(Brief.headline("Done. The hourly forecast is now a **line chart**. Tap Changes.") == "The hourly forecast is now a line chart.")
        #expect(Brief.headline("## Summary\nFixed the `DayBoundary` check.") == "Fixed the DayBoundary check.")
        #expect(Brief.headline("```swift\nlet a = 1\n```") == nil)
    }

    @Test func sampleBriefLeavesOutWhatWaitsOnYou() throws {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        let brief = try #require(workspace.brief())
        // It leads the list right below the card; saying it twice helps nobody.
        #expect(!workspace.pendingApprovals.isEmpty)
        #expect(!brief.items.contains { $0.threadID == SampleData.testsThread })
        #expect(brief.items.contains { $0.threadID == SampleData.weatherThread && $0.outcome == .finished })
        workspace.dismissBrief()
        #expect(workspace.brief() == nil)
    }

    @Test func leavesOutWhatFinishedWhileYouWereHere() async throws {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        workspace.setForeground(true)
        workspace.show(SampleData.testsThread)
        try await Task.sleep(for: .seconds(1.1))
        try await workspace.resolve(approvalID: SampleData.approval.id, .once)
        let brief = try #require(workspace.brief())
        #expect(!brief.items.contains { $0.threadID == SampleData.testsThread })
        #expect(brief.items.contains { $0.threadID == SampleData.weatherThread })
        let thread = try #require(workspace.threads.first { $0.id == SampleData.testsThread })
        #expect(workspace.status(of: thread) != .unread)

        // A glance at another app must not turn it into news.
        workspace.setForeground(false)
        workspace.noteAway()
        workspace.setForeground(true)
        #expect(workspace.brief()?.items.contains { $0.threadID == SampleData.testsThread } == false)
    }
}

@Suite("Harness marks")
struct HarnessTests {
    @Test func variantsWearTheirProductsMark() {
        #expect(Harness("claude-code")?.markKey == "claude")
        #expect(Harness("gemini-flash")?.markKey == "gemini")
        #expect(Harness("antigravity")?.markKey == "antigravity")
        #expect(Harness("grok-build")?.markKey == "grok")
        #expect(Harness(name: "Claude Code")?.markKey == "claude")
        #expect(Harness(nil) == nil)
    }

    @Test func agentsWithoutAMarkGetAMonogram() {
        let aider = Harness("aider")
        #expect(aider?.markKey == nil)
        #expect(aider?.initials == "AI")
        #expect(Harness(name: "Open Interpreter")?.initials == "OI")
    }

    @Test func namesAreSpelledAsTheComputerSpellsThem() {
        #expect(Harness("kilocode")?.name == "Kilo Code")
        #expect(Harness("opencode")?.name == "OpenCode")
        #expect(Harness("gemini-flash")?.name == "Gemini Flash")
        #expect(Harness("trae")?.name == "Trae")
        #expect(Harness("aider")?.name == "Aider")
    }

    @Test func aMarkWithoutABrandColourTakesTheTextColour() {
        #expect(Harness("claude")?.accent != nil)
        #expect(Harness("codex")?.accent == nil)
    }
}

@Suite("Settled turns")
struct SettledTurnTests {
    func message(_ id: String, _ role: ChatMessage.Role, _ content: String = "x", at: String) -> ChatMessage {
        ChatMessage(id: id, sessionId: "s", role: role, content: content, runId: "r", createdAt: at)
    }

    @Test func interimMessagesFoldAndTheAnswerStaysOpen() {
        let run = Run(id: "r", sessionId: "s", status: .completed, createdAt: "2026-01-01T10:00:00Z", updatedAt: "2026-01-01T10:03:00Z",
                      completedAt: "2026-01-01T10:03:00Z")
        let messages = [message("p", .user, at: "2026-01-01T10:00:00Z"), message("a1", .assistant, at: "2026-01-01T10:01:00Z"),
                        message("a2", .assistant, at: "2026-01-01T10:02:59Z")]
        let items = TranscriptItem.build(messages: messages, runs: ["r": run], streaming: [], hasOlder: false)
        #expect(items.map(\.id).filter { !$0.hasPrefix("d-") } == ["m-p", "w-r", "m-a2"])
        #expect(TranscriptItem.fold(holding: "a1", in: items) == "r")
        #expect(TranscriptItem.fold(holding: "a2", in: items) == nil)
    }

    @Test func anAnswerThatOnlyASignOffFollowsStaysOpen() {
        let run = Run(id: "r", sessionId: "s", status: .completed, createdAt: "2026-01-01T10:00:00Z", updatedAt: "2026-01-01T10:03:00Z")
        let messages = [message("p", .user, at: "2026-01-01T10:00:00Z"), message("a1", .assistant, at: "2026-01-01T10:01:00Z"),
                        message("a2", .assistant, String(repeating: "Why it fails. ", count: 60), at: "2026-01-01T10:02:00Z"),
                        message("a3", .assistant, "Done.", at: "2026-01-01T10:02:59Z")]
        let items = TranscriptItem.build(messages: messages, runs: ["r": run], streaming: [], hasOlder: false)
        #expect(items.map(\.id).filter { !$0.hasPrefix("d-") } == ["m-p", "w-r", "m-a2", "m-a3"])
        #expect(TranscriptItem.fold(holding: "a1", in: items) == "r")
    }

    @Test func liveWorkIsToldAfterWhatTheAgentHasSaid() {
        let run = Run(id: "r", sessionId: "s", status: .running, createdAt: "2026-01-01T10:00:00Z", updatedAt: "2026-01-01T10:00:00Z")
        let messages = [message("p", .user, at: "2026-01-01T10:00:00Z"), message("a1", .assistant, at: "2026-01-01T10:01:00Z")]
        let items = TranscriptItem.build(messages: messages, runs: ["r": run], streaming: [], hasOlder: false)
        #expect(items.map(\.id).filter { !$0.hasPrefix("d-") } == ["m-p", "m-a1", "w-r"])
        let writing = TranscriptItem.build(messages: messages, runs: ["r": run], streaming: ["r"], hasOlder: false)
        #expect(writing.map(\.id).filter { !$0.hasPrefix("d-") } == ["m-p", "m-a1", "r-r", "w-r"])
    }

    @Test func foldStillPrecedesTheAnswerWhenThePromptIsOnAnEarlierPage() {
        let run = Run(id: "r", sessionId: "s", status: .completed, createdAt: "1", updatedAt: "3")
        let messages = [message("a1", .assistant, at: "2026-01-01T10:01:00Z"), message("a2", .assistant, at: "2026-01-01T10:02:00Z")]
        let ids = TranscriptItem.build(messages: messages, runs: ["r": run], streaming: [], hasOlder: true).map(\.id).filter { !$0.hasPrefix("d-") }
        #expect(ids == ["older", "w-r", "m-a2"])
    }

    @Test func compactTurnsAreOneDivider() {
        let run = Run(id: "r", sessionId: "s", status: .completed, createdAt: "1", updatedAt: "2")
        let messages = [message("p", .user, "/compact", at: "2026-01-01T10:00:00Z"), message("a", .assistant, "Summary…", at: "2026-01-01T10:00:05Z")]
        let items = TranscriptItem.build(messages: messages, runs: ["r": run], streaming: [], hasOlder: false)
        #expect(items.map(\.id).filter { !$0.hasPrefix("d-") } == ["c-r"])
        #expect(CompactionDivider.label(run) == "Context compacted")
        #expect(CompactionDivider.label(nil) == "Compacting context")
        #expect(!TranscriptItem.isCompaction(message("q", .user, "/compactor", at: "1")))
    }

    @Test(arguments: [(42.0, "42s"), (180, "3m"), (185, "3m 5s"), (3600, "1h"), (3720, "1h 2m")])
    func durationsDropZeroUnits(_ seconds: Double, _ expected: String) {
        #expect(TurnLabel.duration(seconds) == expected)
    }

    @Test func foldLabelsSayWhoEndedTheTurn() {
        var run = Run(id: "r", sessionId: "s", status: .completed, createdAt: "2026-01-01T10:00:00Z", updatedAt: "x",
                      completedAt: "2026-01-01T10:02:00Z")
        #expect(TurnLabel.fold(run, answerAt: nil) == "Worked for 2m")
        run.status = .cancelled
        #expect(TurnLabel.fold(run, answerAt: nil) == "You stopped after 2m")
        run.error = "Interrupted: the computer restarted"
        #expect(TurnLabel.fold(run, answerAt: nil) == "Interrupted after 2m")
        run.completedAt = nil
        #expect(TurnLabel.fold(run, answerAt: "2026-01-01T10:00:30Z") == "Interrupted after 30s")
    }

    @Test func workTimelineMergesStepsNotesThoughtsAndMessages() {
        func event(_ id: String, _ type: String, _ message: String, data: JSONValue? = nil) -> RunEvent {
            RunEvent(id: id, runId: "r", sessionId: "s", timestamp: "2026-01-01T10:00:0\(id)Z", type: type, message: message, data: data)
        }
        let events = [
            event("1", "thinking", "Look at "), event("2", "thinking", "the tests"),
            event("3", "tool", "npm test", data: .object(["toolCallId": .string("a"), "title": .string("npm test"), "kind": .string("execute"),
                                                          "status": .string("completed"), "details": .object(["exitCode": .number(1)])])),
            event("4", "question.answered", "Answered a question"),
            event("5", "mystery.future", "ignored"),
            event("7", "compaction", "Context compacted"),
        ]
        let interim = ChatMessage(id: "m", sessionId: "s", role: .assistant, content: "Halfway", runId: "r", createdAt: "2026-01-01T10:00:06Z")
        let ids = WorkEntry.timeline(events: events, interim: [interim]).map(\.id)
        #expect(ids == ["t-1", "s-a", "n-4", "m-m", "n-7"])
        if case .thought(_, let text, _)? = WorkEntry.timeline(events: events).first { #expect(text == "Look at the tests") }
        #expect(ToolStep.fold(events).first?.exitCode == 1)
    }

    @Test func whatYouAllowedIsToldOnItsStep() throws {
        func event(_ id: String, _ type: String, _ message: String = "", _ data: [String: JSONValue]) -> RunEvent {
            RunEvent(id: id, runId: "r", sessionId: "s", timestamp: id, type: type, message: message, data: .object(data))
        }
        let allowed = event("2", "approval.resolved", "Allowed: Bash", ["decision": .string("approved_once"), "toolCallId": .string("a")])
        let events = [
            event("1", "tool", "", ["toolCallId": .string("a"), "title": .string("Bash"), "details": .object(["input": .string("npm test")])]),
            allowed,
            event("3", "tool", "", ["toolCallId": .string("b"), "title": .string("Read"), "details": .object(["locations": .array([.string("/app/src/router.ts")]), "pictures": .array([.object(["id": .string("a.png")])])])]),
            event("4", "tool", "", ["toolCallId": .string("c"), "title": .string("WebSearch"), "status": .string("completed"), "details": .object(["input": .string("swift testing")])]),
            event("5", "approval.resolved", "Denied: Bash", ["decision": .string("denied"), "target": .string("git push")]),
        ]
        let entries = WorkEntry.timeline(events: events)
        #expect(entries.map(\.id) == ["s-a", "s-b", "s-c", "n-5"])
        if case .note(_, _, let text, _)? = entries.last { #expect(text == "Denied: Bash git push") }
        let steps = ToolStep.fold(events)
        #expect(steps.map(\.allowed) == [true, false, false])
        #expect(steps.map(\.hasPictures) == [false, true, false])
        #expect(steps.map(\.sentence) == ["Running npm test", "Reading router.ts", "Searched swift testing"])
        // An agent that reports no steps has only the request to show.
        #expect(WorkEntry.timeline(events: [allowed]).map(\.id) == ["n-2"])
    }

    @Test func aStepSaysWhatItWasForAndWhatItChanged() throws {
        func tool(_ call: String, _ title: String, _ kind: String, _ details: [String: JSONValue]) -> RunEvent {
            RunEvent(id: call, runId: "r", sessionId: "s", timestamp: call, type: "tool", message: title,
                     data: .object(["toolCallId": .string(call), "title": .string(title), "kind": .string(kind), "status": .string("completed"), "details": .object(details)]))
        }
        func change(_ path: String, _ patch: String) -> JSONValue {
            .object(["path": .string(path), "added": .number(2), "removed": .number(1), "patch": .array([.string(patch)])])
        }
        let patch = "@@ -4,2 +4,3 @@\n const c = 1;\n-return floor(c);\n+// rounds\n+return round(c);"
        let steps = ToolStep.fold([
            tool("1", "Bash", "execute", ["input": .string("npm test"), "purpose": .string("Run the converter tests")]),
            tool("2", "Edit", "edit", ["locations": .array([.string("/w/convert.js")]), "changes": .array([change("/w/convert.js", patch)])]),
            tool("3", "Edit", "edit", ["changes": .array([change("/w/a.js", patch), change("/w/b.js", patch)])]),
        ])
        #expect(steps.map(\.sentence) == ["Run the converter tests", "Edited convert.js", "Edited 2 files"])
        #expect(steps.map(\.added) == [0, 2, 4])
        #expect(steps.map(\.removed) == [0, 1, 2])
        let lines = try #require(steps[1].changes.first).lines
        #expect(lines.map(\.kind) == [.hunk, .context, .removed, .added, .added])
        #expect(lines.last?.newNumber == 6)
    }

    @Test func longOutputKeepsItsHeadAndTail() throws {
        #expect(ToolStep.keptOutput(head: "a\nb", tail: "y\nz", omitted: 120) == "a\nb\n… 120 lines not kept …\ny\nz")
        #expect(ToolStep.keptOutput(head: "a", tail: "z", omitted: 1) == "a\n… 1 line not kept …\nz")
        #expect(ToolStep.keptOutput(head: "all of it", tail: nil, omitted: nil) == "all of it")
        #expect(ToolStep.keptOutput(head: "all of it", tail: "", omitted: 0) == "all of it")
        let event = RunEvent(id: "1", runId: "r", sessionId: nil, timestamp: "1", type: "tool", message: "",
                             data: .object(["toolCallId": .string("a"), "status": .string("failed"),
                                            "details": .object(["output": .string("head"), "outputTail": .string("Error: boom"),
                                                                "omittedLines": .number(300), "exitCode": .number(2)])]))
        let step = try #require(ToolStep.fold([event]).first)
        #expect(step.isOutputSplit)
        #expect(step.exitCode == 2)
        #expect(ToolStep.keptOutput(head: step.output!, tail: step.outputTail, omitted: step.omittedLines).hasSuffix("Error: boom"))
    }

    @Test func thinkingSegmentsArePartsOfOneThought() {
        func thinking(_ id: String, _ text: String, segment: Bool) -> RunEvent {
            RunEvent(id: id, runId: "r", sessionId: "s", timestamp: id, type: "thinking", message: text,
                     data: segment ? .object(["streamKind": .string("thinking"), "segment": .bool(true)]) : nil)
        }
        let entries = WorkEntry.timeline(events: [thinking("1", "Read the ", segment: false), thinking("2", "parser first.", segment: false),
                                                  thinking("3", "Now edit it.", segment: true)])
        guard case .thought(_, let text, _)? = entries.first else { Issue.record("no thought"); return }
        #expect(text == "Read the parser first.\n\nNow edit it.")
        #expect(entries.count == 1)
    }

    @Test func olderStepsArePagedBackByCursor() {
        let log = RunLog(runID: "r")
        let newest = RunEvent(id: "b", runId: "r", sessionId: nil, timestamp: "2", type: "tool", message: "", data: nil)
        log.replace(with: [newest])
        log.setEarlier(RunEventPage(events: [newest], hasMore: true, before: .init(timestamp: "2", id: "b")))
        #expect(log.hasEarlier)
        log.prepend(RunEventPage(events: [RunEvent(id: "a", runId: "r", sessionId: nil, timestamp: "1", type: "tool", message: "", data: nil)], hasMore: false))
        #expect(log.events.map(\.id) == ["a", "b"])
        #expect(!log.hasEarlier)
    }
}

@Suite("Questions and approvals")
struct QuestionTests {
    func approval(_ details: JSONValue?) -> Approval {
        Approval(id: "a", runId: "r", agentName: "Claude", action: "Run a command", target: "~/app", reason: "Run a command",
                 status: .pending, details: details, createdAt: "1")
    }

    @Test func questionsDecodeFromDetails() throws {
        let data = Data(#"{"canApproveOnce":true,"questions":[{"id":"q0","header":"DB","question":"Which database?","options":[{"label":"Postgres","description":"Recommended"},{"label":"SQLite"}],"multiSelect":false,"allowOther":true,"secret":false}]}"#.utf8)
        let a = approval(try JSONDecoder().decode(JSONValue.self, from: data))
        #expect(a.isQuestion)
        #expect(a.headline == "Which database?")
        #expect(a.questions.first?.options.map(\.label) == ["Postgres", "SQLite"])
        #expect(a.questions.first?.options.first?.description == "Recommended")
    }

    @Test func approvalShowsTheActualPreviewAndAsksOnce() {
        var request = approval(.object(["preview": .string("touch example.txt\nCreate the file?"), "title": .string("Shell")]))
        request.action = "Allow this command?"
        request.reason = "The agent is waiting for your approval."
        #expect(request.subject == "touch example.txt\nCreate the file?")
        #expect(RequestSummary(request).verb == request.action)
        #expect(RequestSummary(request).body == request.subject)
        #expect(ApprovalCard.reason(request) == nil)
        request.details = .object(["preview": .string(" "), "rawInput": .object(["command": .string("pwd")])])
        #expect(request.subject == "pwd")
    }

    /// An older Capsule says nothing about the whole conversation, and its Gateway conversations still take that answer.
    @Test @MainActor func allowingTheConversationFollowsTheComputer() {
        let workspace = Workspace(preview: true)
        workspace.startSample()
        #expect(workspace.offersAllowForThread(approval(nil)))
        #expect(workspace.offersAllowForThread(approval(.object(["canApproveSession": .bool(true)]))))
        #expect(!workspace.offersAllowForThread(approval(.object(["canApproveSession": .bool(false)]))))
        #expect(approval(nil).canApproveThread(direct: false))
        #expect(approval(.object(["canApproveSession": .bool(true)])).canApproveThread(direct: true))
        #expect(!approval(nil).canApproveThread(direct: true))
    }

    @Test func approveOnceFollowsTheAgent() {
        #expect(approval(nil).canApproveOnce)
        #expect(!approval(.object(["canApproveOnce": .bool(false)])).canApproveOnce)
        #expect(!approval(nil).isQuestion)
    }

    @Test func aThreadKnowsItIsDirectAndPlanning() throws {
        let data = Data(#"{"id":"t","projectId":"p","title":"x","openclawSessionKey":"direct:abc","turnMode":"plan","mode":"code","createdAt":"1","updatedAt":"1"}"#.utf8)
        let thread = try JSONDecoder().decode(ChatThread.self, from: data)
        #expect(thread.isDirect)
        #expect(thread.isPlanning)
    }

    @Test func cardWordsTheRequestOnce() {
        #expect(RequestSummary(approval(nil)).text == approval(nil).action)
        #expect(ApprovalCard.reason(approval(nil)) == nil)
        #expect(ApprovalWording.verbPhrase("NPM install") == "NPM install")
    }

    @Test func answersFollowTheChoiceRules() {
        let single = AgentQuestion(id: "a", question: "One?", options: [.init(label: "X"), .init(label: "Y")])
        let multi = AgentQuestion(id: "b", question: "Many?", options: [.init(label: "X"), .init(label: "Y")], multiSelect: true)
        let answers = QuestionCard.answers([single, multi], [
            "a": .init(picked: ["X"], other: "  typed "),
            "b": .init(picked: ["X", "Y"], other: "Z"),
        ])
        #expect(answers["a"] == ["typed"])
        #expect(answers["b"] == ["X", "Y", "Z"])
    }

    @Test func aPhotoAnswersOnItsOwnOnceTheComputerHasIt() {
        let look = AgentQuestion(id: "look", question: "What does it look like?", options: [])
        var photo = PendingAttachment(name: "Photo.jpg", mimeType: "image/jpeg", data: Data([1]))
        var draft = QuestionCard.Draft(photos: [photo])
        #expect(draft.isAnswered)
        #expect(draft.photos.blockSending)
        #expect(QuestionCard.files([look], ["look": draft]).isEmpty)
        photo.uploaded = MessageAttachment(name: "Photo.jpg", path: "/kept/photo.jpg")
        draft.photos = [photo]
        #expect(!draft.photos.blockSending)
        #expect(QuestionCard.files([look], ["look": draft])["look"]?.map(\.path) == ["/kept/photo.jpg"])
        #expect(QuestionCard.answers([look], ["look": draft]) == ["look": []])
    }
}

@Suite("Goals")
struct GoalTests {
    @Test func aGoalFromTheComputerReadsAsItStands() throws {
        let json = #"{"id":"t","projectId":"p","title":"T","createdAt":"1","updatedAt":"2","goal":{"objective":"Tests pass","status":"usage-limited","checks":2,"setAt":"1","updatedAt":"2"}}"#
        let goal = try #require(try JSONDecoder().decode(ChatThread.self, from: Data(json.utf8)).shownGoal)
        #expect(goal.status == .usageLimited)
        #expect(goal.canResume(working: false))
        #expect(!goal.canResume(working: true))
        // A status from a newer Capsule must not lose the whole conversation.
        let newer = try JSONDecoder().decode(ChatThread.self, from: Data(json.replacingOccurrences(of: "usage-limited", with: "dreaming").utf8))
        #expect(newer.goal?.status == .unknown)
        let cleared = try JSONDecoder().decode(ChatThread.self, from: Data(json.replacingOccurrences(of: #""checks":2"#, with: #""forget":true"#).utf8))
        #expect(cleared.shownGoal == nil)
    }

    @Test func anInterruptedGoalDoesNotClaimToBeWorking() {
        let goal = ThreadGoal(objective: "Tests pass", status: .active)
        #expect(goal.label(working: true) != goal.label(working: false))
        #expect(goal.label(working: false) == ThreadGoal(objective: "", status: .paused).label(working: false))
        #expect(goal.canResume(working: false))
        #expect(!ThreadGoal(objective: "", status: .complete).canResume(working: false))
    }

    @Test func messagesAboutTheGoalAreShownAsThat() {
        #expect(ThreadGoal.prompt("/goal the tests pass") == .set("the tests pass"))
        #expect(ThreadGoal.prompt("/goal resume") == .resumed)
        #expect(ThreadGoal.prompt("/goals are nice") == nil)
        #expect(ThreadGoal.prompt("the /goal is near") == nil)
        #expect(ThreadGoal.prompt("/goal") == nil)
    }
}

/// The same cases as the computer's own, so both read a failure alike.
@Suite("Usage limits")
struct UsageLimitTests {
    /// Monday 12 October 2026, 10:00, on this device's clock.
    private let now = UsageLimitTests.at(2026, 10, 12, 10)

    private static func at(_ year: Int, _ month: Int, _ day: Int, _ hour: Int, _ minute: Int = 0, zone: TimeZone = .current) -> Date {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        return calendar.date(from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute))!
    }

    private func resets(_ text: String, now: Date? = nil) -> Date? {
        UsageLimit.detect("Usage limit reached. \(text)", now: now ?? self.now).resetsAt
    }

    @Test func aResetOnAnotherDayKeepsItsDate() {
        // What the computer adds when it knows the time and the agent's words don't say it.
        let winter = Self.at(2026, 12, 27, 10)
        #expect(resets("Resets on Dec 31, 2026 at 3:00 PM.", now: winter) == Self.at(2026, 12, 31, 15))
        #expect(resets("Resets Jan 2 at 9am.", now: winter) == Self.at(2027, 1, 2, 9))
        #expect(resets("Resets Oct 16, 3:30 p.m.") == Self.at(2026, 10, 16, 15, 30))
        #expect(resets("Available again at 15:00 on 16 October.") == Self.at(2026, 10, 16, 15))
        #expect(resets("Resets Thursday at 9am.") == Self.at(2026, 10, 15, 9))
        #expect(resets("Resets Monday at 9am.") == Self.at(2026, 10, 19, 9))
        #expect(resets("Resets today at 3pm.") == Self.at(2026, 10, 12, 15))
        #expect(resets("Resets tomorrow at 3pm.") == Self.at(2026, 10, 13, 15))
    }

    @Test func aClockTimeAloneIsTheNextOne() {
        #expect(resets("Resets at 3pm.") == Self.at(2026, 10, 12, 15))
        #expect(resets("Resets at 9:30am.") == Self.at(2026, 10, 13, 9, 30))
        #expect(resets("Try again in 3 days, 2 hours and 5 minutes.") == now.addingTimeInterval(((3 * 24 + 2) * 60 + 5) * 60))
    }

    @Test func aNamedTimeZoneIsKept() throws {
        let now = Self.at(2026, 10, 12, 10, zone: .gmt)
        #expect(resets("Resets 3pm (America/New_York).", now: now) == Self.at(2026, 10, 12, 19, zone: .gmt))
        #expect(resets("Resets Oct 16 at 9am (Asia/Tokyo).", now: now) == Self.at(2026, 10, 16, 0, zone: .gmt))
        #expect(resets("Resets Oct 16 at 15:00 UTC.", now: now) == Self.at(2026, 10, 16, 15, zone: .gmt))
        #expect(resets("Resets at 23:30 UTC.", now: now) == Self.at(2026, 10, 12, 23, 30, zone: .gmt))
    }

    @Test(arguments: ["Resets 3pm PST.", "Resets at 3pm Pacific time.", "Resets at 3pm UTC+2.", "Resets 3pm (Mars/Olympus).", "Resets 1/9 at 3pm.",
                      "Resets 2026-10-16 at 15:00.", "Resets next Monday at 9am.", "Resets at 9am UTC on Friday.", "Resets on the 16th at 3pm.",
                      "Resets Oct 1 at 3pm.", "Resets Oct 1, 2026 at 3pm.", "Resets Feb 30 at 3pm.", "Resets Feb 30, 2027 at 3pm.", "Resets today at 9am.",
                      "Resets Oct 16.", "Resets at 3.", "Resets at 15pm.", "The request failed at 09:15.", "Used in this chat 4 times today.",
                      "Session limit resets at 3pm, weekly limit resets at 5pm."])
    func noTimeRatherThanAWrongOne(_ text: String) {
        #expect(UsageLimit.detect("Usage limit reached. \(text)", now: now) == UsageLimit.Result(limited: true))
    }

    @Test func aLimitYouHitIsAUsageLimit() {
        for text in ["You've hit your limit", "You've reached your weekly limit", "5-hour limit reached", "Daily token limit exceeded"] {
            #expect(UsageLimit.detect(text, now: now).limited, "\(text)")
        }
        let said = "You've hit your limit. Resets on Oct 15, 2026 at 3:40 PM."
        #expect(UsageLimit.detect(said, now: now) == UsageLimit.Result(limited: true, resetsAt: Self.at(2026, 10, 15, 15, 40)))
    }

    @Test func aLimitOfTheWorkItselfIsNot() {
        for text in ["Context limit reached", "Context window limit exceeded", "Command time limit exceeded", "Memory limit exceeded",
                     "The turn hit your context limit", "File size limit reached", "Disk quota exceeded"] {
            #expect(!UsageLimit.detect(text, now: now).limited, "\(text)")
        }
    }

    @Test func aResetAWeekAwayNamesItsDate() {
        #expect(UsageLimit.formatReset(Self.at(2026, 10, 19, 9), now: now).contains("19"))
        #expect(!UsageLimit.formatReset(Self.at(2026, 10, 15, 9), now: now).contains("15"))
    }
}

@Suite("Notices")
struct NoticeTests {
    func run(_ status: RunStatus, error: String? = nil) -> Run {
        Run(id: "r", sessionId: "s", status: status, error: error, createdAt: "1", updatedAt: "2")
    }

    @Test func yourOwnStopIsNotNews() {
        #expect(Notice.run(run(.cancelled), threadTitle: "Fix login") == nil)
    }

    @Test func failuresLeadWithTheThreadAndTheFirstLine() throws {
        let notice = try #require(Notice.run(run(.failed, error: "\nBuild failed: missing module\nstack…"), threadTitle: "Fix login"))
        #expect(notice.threadTitle == "Fix login")
        #expect(notice.body == "Failed: Build failed: missing module")
    }

    @Test func usageLimitsSayWhenTheyLift() throws {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let notice = try #require(Notice.run(run(.failed, error: "Usage limit reached. Try again in 2 hours."), threadTitle: "T", now: now))
        #expect(notice.kind == .usageLimit)
        #expect(UsageLimit.detect("Usage limit reached. Try again in 2 hours.", now: now).resetsAt == now.addingTimeInterval(7200))
        #expect(!UsageLimit.detect("Disk quota exceeded").limited)
    }

    @Test func questionsAreTheirOwnKind() {
        let approval = Approval(id: "a", runId: "r", action: "Ask", target: "", reason: "", status: .pending,
                                details: .object(["questions": .array([.object(["id": .string("q0"), "question": .string("Which one?")])])]),
                                createdAt: "1")
        let notice = Notice.approval(approval, threadID: "s", threadTitle: "T")
        #expect(notice.kind == .question)
        #expect(notice.body == "Has a question: Which one?")
    }

    @Test func burstsBecomeOneNotificationOpeningTheMostUrgent() throws {
        let finished = Notice(kind: .finished, threadID: "a", threadTitle: "A")
        let failed = Notice(kind: .failed, threadID: "b", threadTitle: "B")
        let summary = try #require(Notice.coalesce([finished, failed]))
        #expect(summary.title == "1 conversation needs you")
        #expect(summary.threadID == "b")
        #expect(Notice.coalesce([finished])?.title == "A")
        #expect(Notice.coalesce([finished, Notice(kind: .finished, threadID: "c", threadTitle: "C")])?.title == "2 conversations finished")
    }
}

@Suite("Small rules")
struct SmallRuleTests {
    @Test(arguments: [
        ("src/app.ts", "src/app.ts", nil as Int?), ("Package.swift:12", "Package.swift", 12), ("README.md", "README.md", nil),
        ("docs/v1.2.3.md", "docs/v1.2.3.md", nil), ("web/next.config.mjs:3", "web/next.config.mjs", 3), ("app/[id].tsx", "app/[id].tsx", nil),
        ("app/[[...slug]]/page.tsx", "app/[[...slug]]/page.tsx", nil), ("notes/plan-1.2-final.md", "notes/plan-1.2-final.md", nil), ("/usr/bin/python3.12", "/usr/bin/python3.12", nil),
    ])
    func filesInCodeSpans(_ value: String, _ path: String, _ line: Int?) throws {
        let ref = try #require(FileRef.read(value))
        #expect(ref.path == path)
        #expect(ref.line == line)
        #expect(FileRef(url: try #require(ref.url)) == ref)
    }

    @Test(arguments: ["fix/login", "Node.js", "v1.2.3", "github.com/a/b.c", "tmp/", "npm run build", "https://x.dev/a.ts",
        "./src/**/*.ts", "src/{a,b}.ts", "src/file?.ts", "*.tsx", "anthropic/claude-3.5-sonnet", "openai/gpt-4.1", "bin/python3.12", "python3.12:4"])
    func notFiles(_ value: String) {
        #expect(FileRef.read(value) == nil)
    }

    @Test func longPromptsFoldOnlyWhenItHidesAsMuchAsItShows() {
        #expect(!LongPrompt.folds(lines: 9))
        #expect(!LongPrompt.folds(lines: 15))
        #expect(LongPrompt.folds(lines: 16))
    }

    @Test func usageWindowsAreNamedByLength() {
        #expect(UsageWording.windowLabel(minutes: 300) == "5-hour window")
        #expect(UsageWording.windowLabel(minutes: 10080) == "Weekly window")
        #expect(UsageWording.windowLabel(minutes: 90) == "90-minute window")
        let now = Date.now
        #expect(UsageWording.isStale(observedAt: now.addingTimeInterval(-600), now: now))
        #expect(!UsageWording.isStale(observedAt: now.addingTimeInterval(-60), now: now))
    }
}

@Suite("Project paths and turn end times")
struct ProjectPathAndTurnEndTests {
    @Test func absolutePathsOpenOnlyInsideTheProject() {
        #expect(FileRef.inProject("src/app.ts", root: "/Users/me/proj") == "src/app.ts")
        #expect(FileRef.inProject("/Users/me/proj/src/app.ts", root: "/Users/me/proj") == "src/app.ts")
        #expect(FileRef.inProject("/Users/me/proj/src/app.ts", root: "/Users/me/proj/") == "src/app.ts")
        #expect(FileRef.inProject("/var/folders/T/review.md", root: "/Users/me/proj") == nil)
        #expect(FileRef.inProject("/Users/me/project-two/a.ts", root: "/Users/me/proj") == nil)
        #expect(FileRef.inProject("/Users/me/proj/a.ts", root: nil) == nil)
    }

    @Test func turnEndShowsTheDayWhenNotToday() {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let today = now.addingTimeInterval(-3600)
        let yesterday = calendar.date(byAdding: .day, value: -1, to: now)!
        let older = calendar.date(byAdding: .day, value: -30, to: now)!
        #expect(TurnLabel.stamp(today, now: now, calendar: calendar).contains(":"))
        #expect(TurnLabel.stamp(yesterday, now: now, calendar: calendar) == "Yesterday")
        #expect(!TurnLabel.stamp(older, now: now, calendar: calendar).contains(":"))
    }
}

@Suite("Tool step names")
struct ToolStepNameTests {
    @Test func aStepTitledByItsToolIsNamedByItsCommand() {
        var step = ToolStep(id: "1", title: "Bash", kind: "execute", state: .done, startedAt: "2026-11-17T00:00:00Z")
        step.input = "git status --short\ngit log --oneline"
        #expect(step.command == "git status --short")
        #expect(step.sentence == "Ran git status --short")
    }

    /// The title is a name for programs, so the computer says in words what the step does.
    @Test func aStepIsShownByThePlainNameTheComputerSends() {
        func update(_ id: String, _ status: String, _ name: String) -> RunEvent {
            RunEvent(id: id, runId: "r", sessionId: nil, timestamp: id, type: "tool", message: "mcp__capsule-browser__browser_view",
                     data: .object(["toolCallId": .string("a"), "title": .string("mcp__capsule-browser__browser_view"), "status": .string(status), "plainName": .string(name)]))
        }
        let step = ToolStep.fold([update("1", "in_progress", "Changing the page"), update("2", "completed", "Changed the page")]).first
        #expect(step?.sentence == "Changed the page")
        #expect(step?.command == "Changed the page")
        #expect(step?.kind == nil)
    }

    @Test func aRealTitleIsKept() {
        var step = ToolStep(id: "2", title: "npm test", kind: "execute", state: .done, startedAt: "2026-11-17T00:00:00Z")
        step.input = "something else"
        #expect(step.command == "npm test")
    }
}
