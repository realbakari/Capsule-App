import SwiftUI

/*
 * A project from the phone: what's changed in its working tree, its files,
 * and its pull requests. A pairing that may control the computer can commit and
 * push those changes. The rest is reading: the computer refuses file writes and
 * terminals from paired devices, so the inspector never offers them.
 */
struct ProjectInspector: View {
    @Environment(\.dismiss) private var dismiss
    let projectID: String
    let projectName: String
    let threadID: String?
    /// Set when shown as an inspector column, which `dismiss` doesn't close.
    var close: (() -> Void)? = nil
    /// After "Ask about this file", for a list that still has to open the thread.
    var onAsked: (() -> Void)? = nil
    @State private var tab: Tab = .changes

    enum Tab: Hashable { case changes, files, pullRequests }

    var body: some View {
        NavigationStack {
            Group {
                switch tab {
                case .changes: GitChangesView(projectID: projectID, threadID: threadID)
                case .files: FilesRoot(projectID: projectID, threadID: threadID)
                case .pullRequests: PullRequestsView(projectID: projectID, threadID: threadID)
                }
            }
            #if DEBUG
            .onAppear {
                switch UserDefaults.standard.string(forKey: "CapsuleSheet") {
                case "pulls": tab = .pullRequests
                case "files": tab = .files
                default: break
                }
            }
            #endif
            .environment(\.fileAsked, FileAsked { if let close { close() } else { dismiss() }; onAsked?() })
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Color.screen)
            .navigationTitle(projectName)
            .navigationBarTitleDisplayMode(.inline)
            .safeAreaInset(edge: .top, spacing: 0) {
                Picker("Section", selection: $tab) {
                    Text("Changes").tag(Tab.changes)
                    Text("Files").tag(Tab.files)
                    Text("Pull requests").tag(Tab.pullRequests)
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
                .background(Color.screen)
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(role: .close) { if let close { close() } else { dismiss() } }.keyboardShortcut(.cancelAction) }
            }
        }
    }
}

/// Shows a spinner, an error with a retry, or the content. Loads again when pulled, and when the
/// connection comes back; what's already here stays if that fails.
struct Loadable<Value: Sendable, Content: View>: View {
    let load: () async throws -> Value
    @ViewBuilder let content: (Value) -> Content
    @Environment(Workspace.self) private var workspace
    @State private var value: Value?
    @State private var error: String?
    @State private var attempt = 0

    var body: some View {
        Group {
            if let value {
                content(value)
                    // Its own task: redrawing while it runs must not cancel it.
                    .refreshable { await Task { await run() }.value }
                    .safeAreaInset(edge: .bottom, spacing: 0) {
                        if let error {
                            HStack(spacing: 8) {
                                Text("Couldn't refresh. \(error)").foregroundStyle(Color.textSecondary).lineLimit(3)
                                Spacer(minLength: 0)
                                Button("Try again") { Task { await run() } }
                                    .fontWeight(.medium).foregroundStyle(Color.textPrimary)
                                    .frame(minHeight: 44).contentShape(.rect)
                            }
                            .font(.footnote)
                            .buttonStyle(.plain)
                            .padding(.horizontal, 16)
                            .background(Color.card)
                        }
                    }
            } else if let error {
                ContentUnavailableView {
                    Label("Couldn't load", systemImage: "exclamationmark.triangle")
                } description: {
                    Text(error)
                } actions: {
                    Button("Try again") { Task { await run() } }
                }
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .task(id: workspace.isConnected) {
            // Losing the connection is no reason to ask again.
            if value == nil || workspace.isConnected { await run() }
        }
    }

    private func run() async {
        attempt += 1
        let mine = attempt
        if value == nil { error = nil }
        do {
            let loaded = try await load()
            guard mine == attempt else { return }
            value = loaded
            error = nil
        } catch {
            guard mine == attempt, !Task.isCancelled else { return }
            self.error = error.localizedDescription
        }
    }
}

// MARK: Changes

struct GitChangesView: View {
    @Environment(Workspace.self) private var workspace
    let projectID: String
    let threadID: String?
    /// What a commit or push left behind, until the status is read again.
    @State private var after: GitStatus?
    @State private var message = ""
    @State private var committing = false
    @State private var problem: String?

    var body: some View {
        Loadable(load: {
            let status = try await workspace.gitStatus(projectID: projectID, threadID: threadID)
            after = nil
            return status
        }) { loaded in
            let status = after ?? loaded
            if !status.isRepo {
                ContentUnavailableView("Not a Git repository", systemImage: "point.3.connected.trianglepath.dotted",
                                       description: Text("This project's folder isn't tracked by Git."))
            } else {
                List {
                    Section {
                        BranchSummary(status: status)
                        if workspace.canCommit {
                            GitActions(projectID: projectID, threadID: threadID, status: status, problem: $problem) { problem = nil; committing = true } changed: { after = $0 }
                        }
                    }
                    .listRowBackground(Color.card)
                    if !status.files.isEmpty {
                        let grouping = FolderGrouping(status.files, path: \.path)
                        let paths = grouping.groups.flatMap { $0.files.map(\.path) }
                        ForEach(grouping.groups) { group in
                            Section {
                                ForEach(group.files) { change in
                                    NavigationLink {
                                        WorkingTreePatchView(projectID: projectID, threadID: threadID, paths: paths, start: change.path)
                                    } label: {
                                        ChangedFileRow(path: change.path, status: ChangeStatus(git: change.code), added: change.added, removed: change.removed)
                                    }
                                }
                            } header: {
                                FolderHeader(folder: Self.heading(group.folder, under: grouping.common))
                            }
                            .listRowBackground(Color.card)
                        }
                    }
                }
                .scrollContentBackground(.hidden)
                .sheet(isPresented: $committing) {
                    CommitSheet(projectID: projectID, threadID: threadID, status: status, message: $message) { status, trouble in
                        after = status
                        problem = trouble
                    }
                }
            }
        }
    }

    /// The whole path, so a header stands on its own.
    static func heading(_ folder: String, under common: String) -> String {
        let path = [common, folder].filter { !$0.isEmpty }.joined(separator: "/")
        return path.isEmpty ? String(localized: "Top level") : path
    }
}

/// The branch, what's uncommitted on it, and how it stands against its remote, in words.
struct BranchSummary: View {
    let status: GitStatus

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Image(systemName: "arrow.triangle.branch").font(.body).foregroundStyle(Color.textMuted).accessibilityHidden(true)
                Text(verbatim: status.branch ?? String(localized: "No branch")).font(.title3.weight(.semibold)).foregroundStyle(Color.textPrimary)
                    .lineLimit(2).truncationMode(.middle)
            }
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(Self.changes(status)).foregroundStyle(Color.textPrimary)
                    if status.changed > 0, status.added != nil || status.removed != nil { LineCounts(added: status.added, removed: status.removed) }
                }
                if let remote = Self.remote(status) { Text(remote).foregroundStyle(Color.textMuted) }
            }
            .font(.subheadline)
        }
        .padding(.vertical, 6)
        .accessibilityElement(children: .combine)
    }

    static func changes(_ status: GitStatus) -> String {
        let count = max(status.changed, status.files.count)
        if count == 0 { return status.dirty ? String(localized: "Uncommitted changes") : String(localized: "Nothing uncommitted") }
        return count == 1 ? String(localized: "1 file changed") : String(localized: "\(count) files changed")
    }

    /// Nil when nothing was compared, which isn't the same as being up to date.
    static func remote(_ status: GitStatus) -> String? {
        guard status.ahead != nil || status.behind != nil else { return nil }
        var parts: [String] = []
        if let ahead = status.ahead, ahead > 0 { parts.append(ahead == 1 ? String(localized: "1 commit to push") : String(localized: "\(ahead) commits to push")) }
        if let behind = status.behind, behind > 0 { parts.append(behind == 1 ? String(localized: "1 commit to pull") : String(localized: "\(behind) commits to pull")) }
        return parts.isEmpty ? String(localized: "Up to date with the remote") : parts.joined(separator: " · ")
    }
}

/// One uncommitted file's patch, with the rest of the list a step away.
struct WorkingTreePatchView: View {
    @Environment(Workspace.self) private var workspace
    let projectID: String
    let threadID: String?
    /// In the order the list shows them.
    let paths: [String]
    @State private var path: String

    init(projectID: String, threadID: String?, paths: [String], start: String) {
        self.projectID = projectID
        self.threadID = threadID
        self.paths = paths
        _path = State(initialValue: start)
    }

    var body: some View {
        Loadable(load: { [path] in
            let patch = try await workspace.gitDiff(projectID: projectID, path: path, threadID: threadID)
            return await Task.detached { UnifiedDiff.parse(patch).files.first }.value
        }) { file in
            if let file, !file.lines.isEmpty {
                PatchLines(file: file)
            } else {
                ContentUnavailableView("No line changes", systemImage: "doc.text",
                                       description: Text("This file is binary or empty, or only its mode or name changed."))
            }
        }
        // Another file loads afresh, from its first line.
        .id(path)
        .background(Color.screen)
        .navigationTitle((path as NSString).lastPathComponent)
        .navigationSubtitle((path as NSString).deletingLastPathComponent)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if paths.count > 1 {
                ToolbarItemGroup(placement: .primaryAction) { FileSteps(paths: paths, current: $path) }
            }
        }
    }
}

// MARK: Files

/// The project's top folder, with a search across the whole tree.
struct FilesRoot: View {
    @Environment(Workspace.self) private var workspace
    let projectID: String
    let threadID: String?
    @State private var query = ""
    @State private var answer: (query: String, hits: [FileEntry], error: String?, capped: Bool)?
    @State private var retry = 0

    private struct Request: Equatable { let query: String; let retry: Int }
    private var trimmed: String { query.trimmingCharacters(in: .whitespaces) }

    var body: some View {
        // Until this very query has an answer it's still being searched, typing pause included.
        let searching = answer?.query != trimmed
        let hits = answer?.hits ?? []
        Group {
            if trimmed.count >= 2 {
                if !searching, let error = answer?.error {
                    LoadFailure(title: "Couldn't search files", error: error) { answer = nil; retry += 1 }
                } else if hits.isEmpty && !searching {
                    ContentUnavailableView.search(text: query)
                } else {
                    List {
                        ForEach(hits) { entry in
                        NavigationLink {
                            FilePreviewView(projectID: projectID, path: entry.path, threadID: threadID, root: workspace.ownFolder(threadID: threadID), line: entry.line)
                        } label: {
                            HStack(spacing: 12) {
                                FileGlyph(path: entry.name, size: 28)
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(entry.name).font(.body).typesettingLanguage(.explicit(Locale.Language(identifier: "zxx")))
                                    let folder = (entry.path as NSString).deletingLastPathComponent
                                    if !folder.isEmpty { Text(folder).font(.subheadline).foregroundStyle(Color.textMuted).lineLimit(1).truncationMode(.head) }
                                }
                                if let line = entry.line {
                                    Spacer(minLength: 0)
                                    Text("Line \(line)").font(.subheadline).monospacedDigit().foregroundStyle(Color.textMuted).fixedSize()
                                }
                            }
                        }
                        .listRowBackground(Color.card)
                        }
                        // The computer stops at 80.
                        if answer?.capped == true {
                            Text("Showing the first matches. Type more to narrow them.")
                                .font(.footnote).foregroundStyle(Color.textMuted).listRowBackground(Color.clear)
                        }
                    }
                    .scrollContentBackground(.hidden)
                    .overlay { if searching && hits.isEmpty { ProgressView() } }
                }
            } else {
                FolderView(projectID: projectID, folder: nil, threadID: threadID)
            }
        }
        .searchable(text: $query, prompt: Text("Find a file"))
        .task(id: Request(query: trimmed, retry: retry)) {
            let asked = trimmed
            guard asked.count >= 2 else { answer = nil; return }
            try? await Task.sleep(for: .milliseconds(250))
            guard !Task.isCancelled else { return }
            do {
                let found = try await workspace.searchFiles(projectID: projectID, query: asked, root: workspace.ownFolder(threadID: threadID))
                guard !Task.isCancelled else { return }
                answer = (asked, found.filter { !$0.isDirectory }, nil, found.count >= 80)
            } catch {
                guard !Task.isCancelled else { return }
                answer = (asked, [], error.localizedDescription, false)
            }
        }
    }
}

struct FolderView: View {
    @Environment(Workspace.self) private var workspace
    let projectID: String
    let folder: String?
    var threadID: String? = nil

    var body: some View {
        Loadable(load: { try await workspace.listFiles(projectID: projectID, folder: folder, root: workspace.ownFolder(threadID: threadID)) }) { entries in
            let sorted = entries.sorted { ($0.isDirectory ? 0 : 1, $0.name.lowercased()) < ($1.isDirectory ? 0 : 1, $1.name.lowercased()) }
            if sorted.isEmpty {
                ContentUnavailableView("Empty folder", systemImage: "folder")
            } else {
                List(sorted) { entry in
                    NavigationLink {
                        if entry.isDirectory {
                            FolderView(projectID: projectID, folder: entry.path, threadID: threadID)
                        } else {
                            FilePreviewView(projectID: projectID, path: entry.path, threadID: threadID, root: workspace.ownFolder(threadID: threadID))
                        }
                    } label: {
                        HStack(spacing: 12) {
                            if entry.isDirectory {
                                IconTile(symbol: "folder.fill", tint: .textSecondary, size: 28)
                            } else {
                                FileGlyph(path: entry.name, size: 28)
                            }
                            Text(entry.name).font(.body).typesettingLanguage(.explicit(Locale.Language(identifier: "zxx")))
                        }
                    }
                    .listRowBackground(Color.card)
                }
                .scrollContentBackground(.hidden)
            }
        }
        .modifier(FolderTitle(folder: folder))
    }
}

struct FilePreviewView: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(Workspace.self) private var workspace
    @Environment(\.fileAsked) private var fileAsked
    let projectID: String
    let path: String
    var threadID: String? = nil
    /// The thread's own folder, when the file is read from there.
    var root: String? = nil
    /// The line a reply pointed at; the code view opens there.
    var line: Int? = nil
    /// Formatted unless asked otherwise; a line only exists in the source, so a link to one opens that.
    @State private var renderedChoice: Bool?
    /// A file this one links to.
    @State private var linked: OpenedFile?
    @State private var outside: String?
    private var rendered: Bool { renderedChoice ?? (line == nil) }

    private var isMarkdown: Bool { ["md", "mdx", "markdown"].contains((path as NSString).pathExtension.lowercased()) }

    var body: some View {
        Loadable(load: { try await workspace.previewFile(projectID: projectID, path: path, root: root) }) { preview in
            switch preview.kind {
            case "image":
                if let image = ProjectIconCache.image(for: preview.dataUrl) {
                    ZoomingImage(image: image, name: (path as NSString).lastPathComponent, animated: !reduceMotion)
                        .ignoresSafeArea(edges: .bottom)
                } else {
                    ContentUnavailableView("Can't show this image", systemImage: "photo")
                }
            case "text":
                if isMarkdown && rendered {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 16) {
                            MarkdownView(text: preview.contents ?? "")
                            if preview.truncated {
                                Text("The rest of this file is on your computer.").font(.footnote).foregroundStyle(Color.textMuted)
                            }
                        }
                            .padding(16)
                            .frame(maxWidth: 760, alignment: .leading)
                            .frame(maxWidth: .infinity)
                    }
                } else {
                    CodeFileView(text: preview.contents ?? "", truncated: preview.truncated, path: path, target: line)
                }
            default:
                ContentUnavailableView("Binary file", systemImage: "doc",
                                       description: Text(preview.detail ?? String(localized: "Open it on your computer.")))
            }
        }
        .modifier(TextLinks(openFile: openLinked, document: path))
        .navigationDestination(item: $linked) { file in
            FilePreviewView(projectID: file.projectID, path: file.ref.path, threadID: threadID, root: file.root, line: file.ref.line)
        }
        .alert("Outside this project", isPresented: Binding(get: { outside != nil }, set: { if !$0 { outside = nil } })) {
            Button("OK", role: .cancel) { outside = nil }
        } message: {
            Text("\(outside ?? "") is outside this project, so it can't be opened from your phone.")
        }
        .background(Color.screen)
        .navigationTitle((path as NSString).lastPathComponent)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    if isMarkdown {
                        Button(rendered ? "Show source" : "Show formatted", systemImage: rendered ? "chevron.left.forwardslash.chevron.right" : "doc.richtext") { renderedChoice = !rendered }
                    }
                    if let threadID, workspace.canControl {
                        Button("Ask about this file", systemImage: "text.bubble") {
                            workspace.pendingInsert = (threadID, "`\(path)` ")
                            Haptics.success()
                            // The message box is behind this.
                            fileAsked?()
                        }
                    }
                    Button("Copy path", systemImage: "link") { UIPasteboard.general.string = path; Haptics.tap() }
                } label: {
                    Label("File", systemImage: "ellipsis")
                }
            }
        }
    }
}

private extension FilePreviewView {
    /// A relative path stays in the folder this file was read from. One with a leading slash is a full
    /// path when it leads into the project, and starts at the project's own folder otherwise.
    func openLinked(_ ref: FileRef) {
        let full = ref.path.hasPrefix("/") || ref.path.hasPrefix("~")
        let found = full ? FileRef.locate(ref.path, ownFolder: root, project: workspace.project(projectID)?.workingDirectory) : nil
        let path = found?.path ?? (ref.path.hasPrefix("/") ? String(ref.path.dropFirst()) : ref.path)
        guard !path.hasPrefix("../"), !path.hasPrefix("~") else { outside = ref.path; return }
        linked = OpenedFile(projectID: projectID, ref: FileRef(path: path, line: ref.line, name: ref.name), root: found.map(\.root) ?? root)
    }
}

/// A source file with line numbers; long lines scroll rather than wrap.
private struct CodeFileView: View {
    let text: String
    let truncated: Bool
    var path = ""
    /// One-based; highlighted and scrolled to.
    var target: Int? = nil
    @State private var viewport: CGFloat = 0

    var body: some View {
        let lines = text.components(separatedBy: "\n")
        ScrollViewReader { reader in
            ScrollView([.vertical, .horizontal]) {
            LazyVStack(alignment: .leading, spacing: 0) {
                ForEach(Array(lines.enumerated()), id: \.offset) { index, line in
                    HStack(alignment: .top, spacing: 0) {
                        Text("\(index + 1)")
                            .frame(minWidth: 40, alignment: .trailing)
                            .foregroundStyle(Color.textTertiary)
                            .padding(.trailing, 12)
                            .accessibilityHidden(true)
                        Text(line.isEmpty ? AttributedString(" ") : Highlighted.code(line, language: SyntaxHighlighter.language(forPath: path), key: path))
                            .monospaced()
                            .foregroundStyle(Color.textPrimary)
                            .fixedSize(horizontal: true, vertical: false)
                    }
                    .font(.footnote.monospaced())
                    .padding(.vertical, 1)
                    // The mark crosses the whole row, however short its line is.
                    .frame(minWidth: max(0, viewport - 24), alignment: .leading)
                    .background(target == index + 1 ? Color.attention.opacity(0.14) : Color.clear)
                    .id(index + 1)
                }
                if truncated {
                    Text("The rest of this file is on your computer.")
                        .font(.footnote)
                        .foregroundStyle(Color.textMuted)
                        .padding(.top, 12)
                }
            }
            .padding(12)
            .frame(minWidth: viewport, alignment: .leading)
            .textSelection(.enabled)
        }
        .defaultScrollAnchor(.topLeading)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { viewport = $0 }
        .task {
            // Only a line the preview holds: a truncated file may stop before it.
            guard let target, target <= lines.count else { return }
            try? await Task.sleep(for: .milliseconds(100))
            reader.scrollTo(target, anchor: UnitPoint(x: 0, y: 0.3))
        }
        }
    }
}

// MARK: Pull requests

struct PullRequestsView: View {
    @Environment(Workspace.self) private var workspace
    let projectID: String
    let threadID: String?

    var body: some View {
        Loadable(load: { try await workspace.pullRequests(projectID: projectID, threadID: threadID) }) { list in
            if let error = list.error, (list.items ?? []).isEmpty {
                ContentUnavailableView("Pull requests unavailable", systemImage: "arrow.triangle.pull", description: Text(error))
            } else if (list.items ?? []).isEmpty {
                ContentUnavailableView("No open pull requests", systemImage: "arrow.triangle.pull")
            } else {
                List {
                    // The last list that loaded, and why it isn't newer.
                    if let error = list.error {
                        Text("Couldn't refresh. \(error)").font(.footnote).foregroundStyle(Color.textSecondary).listRowBackground(Color.card)
                    }
                    ForEach(list.items ?? []) { pr in
                        NavigationLink {
                            PullRequestDetailView(projectID: projectID, threadID: threadID, number: pr.number)
                        } label: {
                            PullRequestRow(pr: pr)
                        }
                        .listRowBackground(Color.card)
                    }
                }
                .scrollContentBackground(.hidden)
            }
        }
    }
}

struct PullRequestRow: View {
    let pr: GitPullRequest
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let large = typeSize.isAccessibilitySize
        VStack(alignment: .leading, spacing: 4) {
            Text(pr.title).font(.body.weight(.medium)).foregroundStyle(Color.textPrimary).lineLimit(large ? 4 : 2)
            if let standing = Self.standing(pr) {
                // Not a Label: a list spaces those for a column of icons.
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Image(systemName: standing.symbol).imageScale(.small).accessibilityHidden(true)
                    Text(standing.text)
                }
                .font(.subheadline)
                .foregroundStyle(standing.color)
            }
            Text(verbatim: ["#\(pr.number)", pr.author, pr.headRefName].compactMap(\.self).joined(separator: " · "))
                .font(.footnote).foregroundStyle(Color.textMuted).lineLimit(large ? 3 : 1).truncationMode(.middle)
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }

    /// The one thing to know, worst first.
    static func standing(_ pr: GitPullRequest) -> (text: String, symbol: String, color: Color)? {
        if pr.checks == "failure" { return (String(localized: "Checks failing"), "xmark.circle.fill", .failure) }
        if pr.reviewDecision == "CHANGES_REQUESTED" { return (String(localized: "Changes requested"), "arrow.uturn.backward.circle.fill", .attention) }
        if pr.isDraft { return (String(localized: "Draft"), "circle.dashed", .textMuted) }
        if pr.checks == "pending" { return (String(localized: "Checks running"), "clock", .textSecondary) }
        if pr.reviewDecision == "APPROVED" { return (String(localized: "Approved"), "checkmark.circle.fill", .success) }
        // Checks that have not started are not in the list, so all of it can pass while GitHub still waits.
        if pr.checks == "success", pr.mergeState == "BLOCKED" { return (String(localized: "Merge blocked"), "clock", .textSecondary) }
        if pr.checks == "success" { return (String(localized: "Checks passed"), "checkmark.circle.fill", .success) }
        return nil
    }
}

/// Closes whatever covers the message box once a file was added to it.
struct FileAsked {
    let action: () -> Void
    func callAsFunction() { action() }
}

extension EnvironmentValues {
    @Entry var fileAsked: FileAsked? = nil
}

/// Subfolders take their own name as the title; the root keeps the project's.
private struct FolderTitle: ViewModifier {
    let folder: String?
    func body(content: Content) -> some View {
        if let folder {
            content.navigationTitle((folder as NSString).lastPathComponent)
        } else {
            content
        }
    }
}
