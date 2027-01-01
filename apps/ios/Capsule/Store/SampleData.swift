import Foundation

/*
 * A small, made-up workspace for trying the app without a computer (and for
 * App Review). Everything here is local: nothing is sent anywhere, and the
 * "agent" only ever answers from this file.
 */
nonisolated enum SampleData {
    static let projectID = "sample-project"
    static let weatherThread = "sample-thread-weather"
    static let testsThread = "sample-thread-tests"
    static let docsThread = "sample-thread-docs"
    static let channelID = "sample-channel"
    static let settledThread = "sample-thread-settled"
    static let snoozedThread = "sample-thread-snoozed"
    static let approvalID = "sample-approval"

    private static func ago(_ minutes: Double) -> String {
        Date.now.addingTimeInterval(-minutes * 60).formatted(.iso8601)
    }

    static let skills = [
        SkillInfo(provider: .init(name: "Chrome DevTools"), id: "sample-inspect", name: "Inspect layout", description: "Check the forecast at different screen sizes."),
        SkillInfo(provider: .init(name: "Firebase"), id: "sample-rules", name: "Review access rules", description: "Check who can edit saved locations."),
        SkillInfo(id: "sample-tests", name: "Test dates", description: "Check time zones and daylight saving changes.")
    ]

    #if DEBUG
    static var usage: ProviderUsageSnapshot {
        let now = Date.now.timeIntervalSince1970 * 1000
        return ProviderUsageSnapshot(reports: [.init(sessionId: weatherThread, title: "Show the hourly forecast as a chart", report: .init(
            providerId: "codex", observedAtMs: now - 120_000, tier: "plus",
            window: .init(usedPercent: 42, resetsAtMs: now + 7_200_000, windowDurationMins: 300),
            weekly: .init(usedPercent: 76, resetsAtMs: now + 260_000_000, windowDurationMins: 10_080)))])
    }
    #endif

    static let agents = [AgentInfo(id: "claude", name: "Claude Code"), AgentInfo(id: "codex", name: "Codex")]

    static var projects: [Project] {
        [Project(id: projectID, name: "weather-app", description: "A sample project", workingDirectory: "/Users/sample/Projects/weather-app", iconDataUrl: nil, updatedAt: ago(1))]
    }

    static var threads: [ChatThread] {
        [
            ChatThread(id: weatherThread, projectId: projectID, agentId: "codex", title: "Show the hourly forecast as a chart",
                       state: "active", harnessId: "codex", pinned: true, pinOrder: 0, createdAt: ago(40), updatedAt: ago(3)),
            ChatThread(id: testsThread, projectId: projectID, agentId: "claude", title: "Fix the flaky date tests",
                       state: "active", harnessId: "claude", pinned: false, pinOrder: nil, createdAt: ago(30), updatedAt: ago(1)),
            ChatThread(id: docsThread, projectId: projectID, agentId: "claude", title: "Explain how caching works",
                       state: "active", harnessId: "claude", pinned: false, pinOrder: nil, createdAt: ago(300), updatedAt: ago(240)),
            ChatThread(id: snoozedThread, projectId: projectID, agentId: "codex", title: "Pick colors for the wind map",
                       state: "active", harnessId: "codex", createdAt: ago(1500), updatedAt: ago(1490),
                       snoozedUntil: Date.now.addingTimeInterval(86_400).formatted(.iso8601)),
            ChatThread(id: settledThread, projectId: projectID, agentId: "claude", title: "Rename the settings screen",
                       state: "active", harnessId: "claude", createdAt: ago(2900), updatedAt: ago(2880), settledAt: ago(2870)),
        ]
    }

    static var runs: [Run] {
        [
            Run(id: "sample-run-weather", sessionId: weatherThread, projectId: projectID, agentId: "codex", status: .completed,
                prompt: nil, result: nil, error: nil, checkpointRef: "sample", createdAt: ago(5), updatedAt: ago(3), completedAt: ago(3)),
            Run(id: "sample-run-tests", sessionId: testsThread, projectId: projectID, agentId: "claude", status: .approvalRequired,
                prompt: nil, result: nil, error: nil, checkpointRef: nil, createdAt: ago(2), updatedAt: ago(1), completedAt: nil),
            Run(id: "sample-run-docs", sessionId: docsThread, projectId: projectID, agentId: "claude", status: .completed,
                prompt: nil, result: nil, error: nil, checkpointRef: nil, createdAt: ago(242), updatedAt: ago(240), completedAt: ago(240)),
        ]
    }

    /// Made-up names, so nobody takes them for what an agent really offers.
    static func models(for agentID: String) -> ModelCatalog {
        ModelCatalog(models: [.init(id: "sample-large", name: "Sample Large", detail: "For harder work"),
                              .init(id: "sample-fast", name: "Sample Fast", detail: "Quicker answers"),
                              .init(id: "sample-classic", name: "Sample Classic", isLegacy: true)], currentID: "sample-large")
    }

    static let commands = [
        AgentCommandInfo(name: "compact", description: "Summarize the conversation to free up context"),
        AgentCommandInfo(name: "review", description: "Review the changes on this branch"),
    ]

    static var channel: ChannelSummary {
        ChannelSummary(channel: Channel(id: channelID, name: "release-plan", goal: "Ship the hourly chart this week, with every date test passing",
                                        members: [ChannelMember(sessionId: testsThread, name: "claude", harnessId: "claude", projectId: projectID, role: "Dates and tests"),
                                                  ChannelMember(sessionId: weatherThread, name: "codex", harnessId: "codex", projectId: projectID, role: "Interface")],
                                        pins: [1], seenTo: 6),
                       states: [testsThread: "needs-you", weatherThread: "idle"], unread: 1, asked: 1, answering: [testsThread: 5], stalled: [])
    }

    /// By the number of the message that asked.
    static let taskReports = [1: TaskReport(changes: [.init(member: "codex", sessionId: weatherThread, runId: "sample-run-weather", files: 3, added: 148, removed: 12)],
                                            checks: [.init(command: "npm test -- chart", by: "codex", result: "passed")], readers: ["claude"])]

    static var channelMessages: [ChannelMessage] {
        [
            .sample(1, from: "you", "The hourly chart ships this week. @codex build it, and keep the list for VoiceOver.", task: .init(state: "done", owner: "codex", notChecked: "How it reads on the smallest phone."), minutes: 95),
            .sample(2, from: "codex", "The chart is in, behind the same data as the list. @claude can you check the hours around midnight?", thread: 1, runId: "sample-run-weather", minutes: 71),
            .sample(3, from: "claude", "Midnight is drawn twice when the clocks change. The cause is `DayBoundary`, not the chart.", thread: 1, minutes: 64),
            .sample(4, from: "codex", "Then I'll leave the chart as it is:\n\n```swift\nChart(hours) { hour in\n    LineMark(x: .value(\"Hour\", hour.time), y: .value(\"°C\", hour.temperature))\n}\n```", minutes: 40),
            .sample(5, from: "you", "@claude fix `DayBoundary`, then run the date tests.", task: .init(state: "open", owner: "claude"), minutes: 6),
            .sample(6, from: "claude", "On it. I'll use the calendar's own start of day.", thread: 5, minutes: 5),
            .sample(7, from: "codex", "@you should the chart start at the current hour or at midnight? I'd start at the current hour.", minutes: 3),
        ]
    }

    static var approval: Approval {
        Approval(id: approvalID, runId: "sample-run-tests", agentId: "claude", agentName: "Claude Code", action: "Run a command",
                 target: "~/Projects/weather-app", reason: "To run the test suite and confirm the fix.",
                 status: .pending, details: .object(["kind": .string("execute"), "rawInput": .object(["command": .string("npm test -- dates")])]),
                 createdAt: ago(1), resolvedAt: nil)
    }

    static func messages(for threadID: String) -> [ChatMessage] {
        switch threadID {
        case weatherThread:
            return [
                ChatMessage(id: "sm1", sessionId: threadID, role: .user, content: "Show the hourly forecast as a chart instead of a list.", runId: "sample-run-weather", createdAt: ago(5)),
                ChatMessage(id: "sm2", sessionId: threadID, role: .assistant, content: """
                Done. The hourly forecast is now a line chart.

                - **`HourlyChart.swift`** draws temperature with a shaded range for the low and high.
                - The list stays available behind a **Show as list** toggle, for VoiceOver.

                ```swift
                Chart(hours) { hour in
                    LineMark(x: .value("Hour", hour.time), y: .value("°C", hour.temperature))
                }
                ```

                Tap **Changes** to see the diff.
                """, runId: "sample-run-weather", createdAt: ago(3)),
            ]
        case testsThread:
            return [
                ChatMessage(id: "st1", sessionId: threadID, role: .user, content: "The date tests fail around midnight. Can you fix them?", runId: "sample-run-tests", createdAt: ago(2)),
            ]
        case docsThread:
            return [
                ChatMessage(id: "sd1", sessionId: threadID, role: .user, content: "How does caching work in this app?", runId: "sample-run-docs", createdAt: ago(242)),
                ChatMessage(id: "sd2", sessionId: threadID, role: .assistant, content: """
                Forecasts are cached for **ten minutes** per location.

                | Layer | Lifetime | Where |
                |---|---|---|
                | Memory | 10 min | `ForecastStore` |
                | Disk | 1 day | `Caches/forecasts` |

                A pull to refresh skips the memory cache but keeps the disk copy for offline use.
                """, runId: "sample-run-docs", createdAt: ago(240)),
            ]
        case snoozedThread:
            return [
                ChatMessage(id: "sz1", sessionId: threadID, role: .user, content: "Suggest colors for the wind map.", createdAt: ago(1500)),
                ChatMessage(id: "sz2", sessionId: threadID, role: .assistant, content: "Pale blue for calm air up to deep orange for storms. Both stay readable in dark mode.", createdAt: ago(1490)),
            ]
        case settledThread:
            return [
                ChatMessage(id: "se1", sessionId: threadID, role: .user, content: "Call the settings screen Preferences.", createdAt: ago(2900)),
                ChatMessage(id: "se2", sessionId: threadID, role: .assistant, content: "Renamed. The title and both links to it now say Preferences.", createdAt: ago(2880)),
            ]
        default:
            return []
        }
    }

    static func events(for runID: String) -> [RunEvent] {
        func tool(_ id: String, _ kind: String, _ title: String, _ output: String?, _ status: String = "completed", purpose: String? = nil, change: (added: Int, removed: Int, patch: String)? = nil) -> RunEvent {
            var details: [String: JSONValue] = ["input": .string(title)]
            if let output { details["output"] = .string(output) }
            if let purpose { details["purpose"] = .string(purpose) }
            if let change {
                details["changes"] = .array([.object(["path": .string(title), "added": .number(Double(change.added)), "removed": .number(Double(change.removed)),
                                                      "patch": .array([.string(change.patch)])])])
            }
            return RunEvent(id: id, runId: runID, sessionId: nil, timestamp: id, type: "tool", message: title,
                            data: .object(["toolCallId": .string(id), "kind": .string(kind), "title": .string(title),
                                           "status": .string(status), "details": .object(details)]))
        }
        switch runID {
        case "sample-run-weather":
            return [
                tool("e1", "search", "rg -n \"HourlyList\" Sources", "Sources/Forecast/HourlyList.swift:12: struct HourlyList: View {", purpose: "Find where the hourly list is drawn"),
                tool("e2", "read", "Sources/Forecast/HourlyList.swift", nil),
                tool("e3", "edit", "Sources/Forecast/HourlyChart.swift", nil),
                tool("e4", "execute", "swift test", "Test Suite 'All tests' passed.\n  42 tests, 0 failures", purpose: "Run the tests"),
            ]
        case "sample-run-tests":
            return [
                tool("t1", "read", "Tests/DateTests.swift", nil),
                tool("t2", "edit", "Sources/Dates/DayBoundary.swift", nil, change: (2, 1, """
                @@ -8,4 +8,5 @@
                 func dayBoundary(for date: Date) -> Date {
                -    Calendar.current.startOfDay(for: date)
                +    var calendar = Calendar(identifier: .gregorian)
                +    return calendar.startOfDay(for: date)
                 }
                """)),
            ]
        default:
            return []
        }
    }

    static var diffSummary: TurnDiff {
        TurnDiff(patch: "", files: [
            .init(path: "Sources/Forecast/HourlyChart.swift", added: 38, removed: 0, status: "added"),
            .init(path: "Sources/Forecast/ForecastView.swift", added: 7, removed: 5, status: "modified"),
        ], patchTruncated: false, filesTruncated: false, available: true)
    }

    static func patch(for file: String) -> String {
        if file.hasSuffix("ForecastView.swift") {
            return """
            diff --git a/Sources/Forecast/ForecastView.swift b/Sources/Forecast/ForecastView.swift
            --- a/Sources/Forecast/ForecastView.swift
            +++ b/Sources/Forecast/ForecastView.swift
            @@ -14,3 +14,3 @@ struct ForecastView: View {
                 @State private var showList = false
            -    private let refreshInterval: Duration = .seconds(30)
            +    private let refreshInterval: Duration = .minutes(10)
                 let forecast: Forecast
            @@ -20,8 +20,10 @@ struct ForecastView: View {
                 var body: some View {
                     VStack(alignment: .leading) {
                         CurrentConditions(now: forecast.now)
            -            HourlyList(hours: forecast.hours)
            -                .frame(height: 220)
            +            if showList {
            +                HourlyList(hours: forecast.hours)
            +            } else {
            +                HourlyChart(hours: forecast.hours)
            +            }
                     }
                 }
            """
        }
        return """
        diff --git a/Sources/Forecast/HourlyChart.swift b/Sources/Forecast/HourlyChart.swift
        new file mode 100644
        --- /dev/null
        +++ b/Sources/Forecast/HourlyChart.swift
        @@ -0,0 +1,8 @@
        +import Charts
        +import SwiftUI
        +
        +struct HourlyChart: View {
        +    let hours: [Hour]
        +    var body: some View {
        +        Chart(hours) { LineMark(x: .value("Hour", $0.time), y: .value("°C", $0.temperature)) }
        +    }
        +}
        """
    }

    static let approvedReply = "Fixed. `DayBoundary` now uses the calendar's start of day instead of subtracting 24 hours, so dates near midnight land on the right day. `npm test -- dates` passes: 18 tests, 0 failures."
    static let deniedReply = "Understood, I won't run the tests. The fix is in `DayBoundary.swift`; run `npm test -- dates` when you're ready."
    static let cannedReply = "This is the sample workspace, so no agent is running. Pair Capsule with your computer to send this to a real agent."
}
