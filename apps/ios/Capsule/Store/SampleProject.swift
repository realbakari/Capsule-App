import Foundation

/// The made-up project behind the sample workspace: its files, changes and one pull request.
nonisolated enum SampleProject {
    private static let sources: [(path: String, text: String)] = [
        ("README.md", """
        # weather-app

        Shows the forecast for the places you save.

        | Folder | What's in it |
        |---|---|
        | `Sources/Forecast` | The forecast screens |
        | `Sources/Dates` | Day boundaries and time zones |

        A day starts at local midnight. [How that is worked out](Sources/Dates/DayBoundary.swift)

        Run `swift test` before you open a pull request.
        """),
        ("Sources/Dates/DayBoundary.swift", """
        import Foundation

        struct DayBoundary {
            var calendar = Calendar.current

            func start(of date: Date) -> Date { calendar.startOfDay(for: date) }
        }
        """),
        ("Sources/Forecast/ForecastView.swift", """
        import SwiftUI

        struct ForecastView: View {
            @State private var showList = false
            private let refreshInterval: Duration = .seconds(600)
            let forecast: Forecast

            var body: some View {
                if showList { HourlyList(hours: forecast.hours) } else { HourlyChart(hours: forecast.hours) }
            }
        }
        """),
        ("Sources/Forecast/HourlyChart.swift", """
        import Charts
        import SwiftUI

        struct HourlyChart: View {
            let hours: [Hour]

            var body: some View {
                Chart(hours) { hour in
                    LineMark(x: .value("Hour", hour.time), y: .value("°C", hour.temperature))
                }
            }
        }
        """),
        ("Tests/DateTests.swift", """
        import Testing

        @Test func midnightStartsANewDay() {
            #expect(DayBoundary().start(of: .now) <= .now)
        }
        """),
    ]

    /// What a folder holds directly; the top one when `folder` is nil.
    static func files(in folder: String?) -> [FileEntry] {
        let prefix = folder.map { $0 + "/" } ?? ""
        var seen: [FileEntry] = []
        for source in sources where source.path.hasPrefix(prefix) {
            let rest = source.path.dropFirst(prefix.count).split(separator: "/")
            guard let name = rest.first.map(String.init), !seen.contains(where: { $0.name == name }) else { continue }
            seen.append(FileEntry(name: name, path: prefix + name, type: rest.count > 1 ? "directory" : "file"))
        }
        return seen
    }

    static func search(_ query: String) -> [FileEntry] {
        let place = query.wholeMatch(of: #/(.+?):(\d+)(?::\d+)?/#)
        let name = place.map { String($0.1) } ?? query
        return sources.filter { $0.path.localizedStandardContains(name) }
            .map { FileEntry(name: ($0.path as NSString).lastPathComponent, path: $0.path, type: "file", line: place.flatMap { Int($0.2) }) }
    }

    static func preview(_ path: String) -> FilePreview {
        let text = sources.first { $0.path == path }?.text
        return FilePreview(path: path, kind: text == nil ? "binary" : "text", contents: text, truncated: false, size: Double(text?.utf8.count ?? 0),
                           detail: text == nil ? String(localized: "This file isn't part of the sample.") : nil)
    }

    static var status: GitStatus {
        let files = SampleData.diffSummary.files.map { GitChange(path: $0.path, code: $0.status == "added" ? "A" : "M", added: $0.added, removed: $0.removed) }
        return GitStatus(available: true, isRepo: true, branch: "hourly-chart", dirty: true, changed: files.count, summary: "", files: files,
                         branches: ["main", "hourly-chart"], ahead: 1, behind: 0, added: 45, removed: 5,
                         upstream: "origin/hourly-chart", pushRemote: "origin", defaultBranch: "main")
    }

    static let pullRequests = PullRequestList(items: [
        GitPullRequest(number: 12, url: "https://example.com/weather-app/pull/12", title: "Show the hourly forecast as a chart", isDraft: false, state: "OPEN",
                       checks: "failure", author: "sam", headRefName: "hourly-chart"),
        GitPullRequest(number: 11, url: "https://example.com/weather-app/pull/11", title: "Start each day at local midnight", isDraft: false, state: "OPEN",
                       reviewDecision: "APPROVED", checks: "success", author: "alex", headRefName: "local-midnight"),
        GitPullRequest(number: 9, url: "https://example.com/weather-app/pull/9", title: "Try a wind map", isDraft: true, state: "OPEN",
                       checks: "none", author: "sam", headRefName: "wind-map"),
    ])

    static var pullRequest: PullRequestDetail {
        PullRequestDetail(number: 12, url: "https://example.com/weather-app/pull/12", title: "Show the hourly forecast as a chart", isDraft: false, state: "OPEN",
                          reviewDecision: "CHANGES_REQUESTED", author: "sam", headRefName: "hourly-chart", baseRefName: "main",
                          body: "Draws the next 24 hours as a line. The list stays behind **Show as list**.", additions: 45, deletions: 5, changedFiles: 2,
                          reviewers: ["alex"],
                          checkRuns: [.init(name: "Lint", state: "success"), .init(name: "Unit tests", workflow: "CI", state: "failure"),
                                      .init(name: "Screenshots", workflow: "CI", state: "pending"), .init(name: "Release notes", state: "skipped")],
                          files: SampleData.diffSummary.files.map { .init(path: $0.path, additions: $0.added ?? 0, deletions: $0.removed ?? 0) },
                          activity: [.init(id: "r1", kind: "review", author: "alex", body: "Can the chart keep the low and high?", state: "CHANGES_REQUESTED")],
                          diff: SampleData.diffSummary.files.map { SampleData.patch(for: $0.path) }.joined(separator: "\n"), mergeState: "BLOCKED")
    }
}
