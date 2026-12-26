import SwiftUI

/// What the phone reads of a pull request. Merging and reviewing stay on the computer.
nonisolated struct PullRequestDetail: Decodable, Sendable {
    nonisolated struct Label: Decodable, Sendable, Hashable { var name: String; var color: String? }
    nonisolated struct Check: Decodable, Sendable, Hashable { var name: String; var workflow: String?; var state: String; var url: String? }
    nonisolated struct File: Decodable, Sendable, Hashable { var path: String; var additions: Int; var deletions: Int }
    nonisolated struct Activity: Decodable, Sendable, Hashable, Identifiable {
        var id: String; var kind: String; var author: String?; var body: String; var createdAt: String?; var state: String?
    }

    var number: Int
    var url: String
    var title: String
    var isDraft: Bool
    var state: String
    var reviewDecision: String?
    var author: String?
    var headRefName: String?
    var baseRefName: String?
    var body: String
    var additions: Int
    var deletions: Int
    var changedFiles: Int
    var labels: [Label]?
    var reviewers: [String]?
    var checkRuns: [Check]?
    var files: [File]?
    var activity: [Activity]?
    var diff: String?
    /// Why there's no diff, in the computer's words.
    var diffUnavailable: String?
    var mergeState: String?

    /// What a reader needs first: is it passing, who is it waiting on, can it merge.
    var checksSummary: String? {
        let counted = (checkRuns ?? []).filter { !["skipped", "neutral"].contains($0.state) }
        guard !counted.isEmpty else { return nil }
        let failing = counted.count { $0.state == "failure" }, passed = counted.count { $0.state == "success" }
        if failing > 0 {
            return failing == 1 ? String(localized: "1 check failing, \(passed) of \(counted.count) passed")
                                : String(localized: "\(failing) checks failing, \(passed) of \(counted.count) passed")
        }
        return passed == counted.count ? String(localized: "All checks passed") : String(localized: "\(passed) of \(counted.count) checks passed")
    }

    var reviewSummary: String? {
        guard state.uppercased() == "OPEN" else { return nil }
        switch reviewDecision {
        case "APPROVED": return String(localized: "Approved")
        case "CHANGES_REQUESTED": return String(localized: "Changes requested")
        default:
            if let reviewers, !reviewers.isEmpty { return String(localized: "Waiting on \(reviewers.formatted(.list(type: .and)))") }
            return reviewDecision == "REVIEW_REQUIRED" ? String(localized: "Needs a review") : nil
        }
    }

    var hasConflicts: Bool { state.uppercased() == "OPEN" && mergeState == "DIRTY" }

    /// Words, and verdicts given without any.
    var conversation: [Activity] {
        (activity ?? []).filter {
            !$0.body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                || ($0.kind == "review" && ["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].contains($0.state))
        }
    }

    static func word(forCheck state: String) -> String {
        switch state {
        case "success": String(localized: "Passed")
        case "failure": String(localized: "Failed")
        case "pending": String(localized: "Running")
        case "cancelled": String(localized: "Cancelled")
        case "skipped", "neutral": String(localized: "Skipped")
        default: state.capitalized
        }
    }
}

struct PullRequestDetailView: View {
    @Environment(Workspace.self) private var workspace
    let projectID: String
    let threadID: String?
    let number: Int

    var body: some View {
        Loadable(load: { try await workspace.pullRequest(projectID: projectID, number: number, threadID: threadID) }) { pr in
            List {
                header(pr)
                if !pr.body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    Section(titled: "Description") {
                        MarkdownView(text: pr.body)
                    }
                }
                checks(pr)
                files(pr)
                activity(pr)
            }
            .listStyle(.insetGrouped)
            .scrollContentBackground(.hidden)
            .background(Color.screen)
        }
        .modifier(TextLinks())
        .navigationTitle(Text(verbatim: "#\(number)"))
        .navigationBarTitleDisplayMode(.inline)
    }

    @ViewBuilder private func header(_ pr: PullRequestDetail) -> some View {
        Section {
            VStack(alignment: .leading, spacing: 8) {
                Text(pr.title).font(.title3.weight(.semibold)).foregroundStyle(Color.textPrimary)
                HStack(spacing: 6) {
                    stateBadge(pr)
                    if let author = pr.author { Text(author).foregroundStyle(Color.textSecondary) }
                }
                .font(.footnote)
                VStack(alignment: .leading, spacing: 4) {
                    if let checks = pr.checksSummary {
                        let worst = Self.worst(pr.checkRuns ?? [])
                        summaryLine(checks, Self.symbol(worst), Self.rank(worst) == 0 ? .failure : .textSecondary)
                    }
                    if let review = pr.reviewSummary {
                        summaryLine(review, "person.crop.circle", pr.reviewDecision == "CHANGES_REQUESTED" ? .attention : .textSecondary)
                    }
                    if pr.hasConflicts {
                        summaryLine(String(localized: "Conflicts with \(pr.baseRefName ?? "main")"), "exclamationmark.triangle.fill", .attention)
                    }
                }
                if let head = pr.headRefName {
                    Text(verbatim: "\(pr.baseRefName ?? "main") ← \(head)")
                        .font(.caption.monospaced()).foregroundStyle(Color.textMuted).lineLimit(1).truncationMode(.middle)
                }
                HStack(spacing: 10) {
                    Text(verbatim: "+\(pr.additions)").foregroundStyle(Color.success)
                    Text(verbatim: "−\(pr.deletions)").foregroundStyle(Color.failure)
                    Text("\(pr.changedFiles) changed files").foregroundStyle(Color.textMuted)
                }
                .font(.caption.monospacedDigit())
                if let labels = pr.labels, !labels.isEmpty {
                    ScrollView(.horizontal) {
                        HStack(spacing: 6) {
                            ForEach(labels, id: \.self) { label in
                                Text(label.name).font(.caption2.weight(.medium))
                                    .padding(.horizontal, 8).padding(.vertical, 3)
                                    .background(Self.color(label.color).opacity(0.18), in: .capsule)
                                    .overlay(Capsule().strokeBorder(Self.color(label.color).opacity(0.5), lineWidth: 0.5))
                            }
                        }
                    }
                    .scrollIndicators(.hidden)
                }
            }
            .padding(.vertical, 4)
            if let url = URL(string: pr.url) {
                Link(destination: url) { Label("Open on the web", systemImage: "safari") }
            }
        }
        .listRowBackground(Color.card)
    }

    private func summaryLine(_ text: String, _ symbol: String, _ tint: Color) -> some View {
        Label { Text(text).foregroundStyle(Color.textPrimary) } icon: { Image(systemName: symbol).foregroundStyle(tint) }
            .font(.subheadline)
    }

    private func stateBadge(_ pr: PullRequestDetail) -> some View {
        let (text, tint): (LocalizedStringResource, Color) = switch (pr.state.uppercased(), pr.isDraft) {
        case ("MERGED", _): ("Merged", .textPrimary)
        case ("CLOSED", _): ("Closed", .failure)
        case (_, true): ("Draft", .textMuted)
        default: ("Open", .success)
        }
        return Text(text).font(.caption.weight(.semibold)).foregroundStyle(tint)
            .padding(.horizontal, 8).padding(.vertical, 2)
            .background(tint.opacity(0.12), in: .capsule)
    }

    @ViewBuilder private func checks(_ pr: PullRequestDetail) -> some View {
        if let runs = pr.checkRuns, !runs.isEmpty {
            Section(titled: "Checks") {
                // Failures first: that's what you opened this for.
                ForEach(runs.sorted { Self.rank($0.state) < Self.rank($1.state) }, id: \.self) { check in
                    let row = HStack(spacing: 10) {
                        Image(systemName: Self.symbol(check.state)).foregroundStyle(Self.tint(check.state))
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(check.name).font(.subheadline).foregroundStyle(Color.textPrimary).lineLimit(1)
                            if let workflow = check.workflow { Text(workflow).font(.caption).foregroundStyle(Color.textMuted).lineLimit(1) }
                        }
                        Spacer(minLength: 4)
                        Text(PullRequestDetail.word(forCheck: check.state)).font(.footnote).foregroundStyle(Color.textMuted)
                    }
                    .accessibilityElement(children: .combine)
                    if let url = check.url.flatMap(URL.init(string:)), LinkRule.of(url) == .open {
                        Link(destination: url) { row }.accessibilityHint(Text("Opens its page on the web."))
                    } else {
                        row
                    }
                }
            }
            .listRowBackground(Color.card)
        }
    }

    @ViewBuilder private func files(_ pr: PullRequestDetail) -> some View {
        if let files = pr.files, !files.isEmpty {
            let patches = UnifiedDiff.parse(pr.diff ?? "").files
            Section(titled: "Files") {
                ForEach(files, id: \.self) { file in
                    let patch = patches.first { $0.path == file.path }
                    NavigationLink {
                        if let patch, !patch.lines.isEmpty {
                            PatchLines(file: patch)
                                .background(Color.screen)
                                .navigationTitle((file.path as NSString).lastPathComponent)
                                .navigationSubtitle((file.path as NSString).deletingLastPathComponent)
                                .navigationBarTitleDisplayMode(.inline)
                        } else {
                            ContentUnavailableView("No patch here", systemImage: "doc", description: Text(pr.diffUnavailable ?? Self.missingPatch(patch, diff: pr.diff)))
                        }
                    } label: {
                        ChangedFileRow(path: file.path, status: patch.map { $0.status ?? .modified }, added: file.additions, removed: file.deletions,
                                       detail: (file.path as NSString).deletingLastPathComponent)
                    }
                }
            }
            .listRowBackground(Color.card)
        }
    }

    @ViewBuilder private func activity(_ pr: PullRequestDetail) -> some View {
        let items = pr.conversation
        if !items.isEmpty {
            Section(titled: "Conversation") {
                ForEach(items) { item in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack(spacing: 6) {
                            Text(item.author ?? String(localized: "Someone")).font(.footnote.weight(.semibold))
                            if item.kind == "review", let state = item.state {
                                Text(state.replacingOccurrences(of: "_", with: " ").capitalized).font(.caption).foregroundStyle(Color.textMuted)
                            }
                            Spacer()
                            if let date = item.createdAt.flatMap(Timestamp.date) {
                                Text(date, format: .relative(presentation: .named)).font(.caption).foregroundStyle(Color.textTertiary)
                            }
                        }
                        if !item.body.isEmpty { MarkdownView(text: item.body).font(.subheadline) }
                    }
                    .padding(.vertical, 4)
                }
            }
            .listRowBackground(Color.card)
        }
    }

    /// Why a file has no lines to show.
    static func missingPatch(_ patch: UnifiedDiff.FilePatch?, diff: String?) -> String {
        if patch?.isBinary == true { return String(localized: "Binary changes can't be shown as text.") }
        if patch != nil { return String(localized: "Only the file's mode or name changed.") }
        if diff?.isEmpty != false { return String(localized: "Your computer couldn't load this pull request's changes. Open it on the web to see them.") }
        return String(localized: "This file's change was left out because the pull request is large. Open it on the web to see it.")
    }

    static func rank(_ state: String) -> Int {
        switch state { case "failure", "cancelled": 0; case "pending": 1; default: 2 }
    }

    /// The state that speaks for them all. A cancelled check didn't pass.
    static func worst(_ checks: [PullRequestDetail.Check]) -> String {
        ["failure", "cancelled", "pending"].first { state in checks.contains { $0.state == state } } ?? "success"
    }

    static func symbol(_ state: String) -> String {
        switch state {
        case "success": "checkmark.circle.fill"
        case "failure", "cancelled": "xmark.circle.fill"
        case "pending": "clock"
        default: "minus.circle"
        }
    }

    static func tint(_ state: String) -> Color {
        switch state {
        case "success": .success
        case "failure", "cancelled": .failure
        case "pending": .attention
        default: .textMuted
        }
    }

    /// A label's six-digit hex colour.
    static func color(_ hex: String?) -> Color {
        guard let hex, hex.count == 6, let value = UInt32(hex, radix: 16) else { return .textMuted }
        return Color(red: Double((value >> 16) & 0xFF) / 255, green: Double((value >> 8) & 0xFF) / 255, blue: Double(value & 0xFF) / 255)
    }
}
