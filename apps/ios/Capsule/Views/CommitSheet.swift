import SwiftUI

/*
 * Committing from the phone: which files, and what the commit says. Every file
 * is in unless it's taken out. Nothing is lost when it fails: the message and
 * the choice stay, with the reason above the buttons.
 */
struct CommitSheet: View {
    @Environment(Workspace.self) private var workspace
    @Environment(\.dismiss) private var dismiss
    @Environment(\.dynamicTypeSize) private var typeSize
    let projectID: String
    let threadID: String?
    let status: GitStatus
    /// Kept by the screen behind, so closing this doesn't throw it away.
    @Binding var message: String
    /// The status afterwards, and what went wrong with a push that came after a commit that worked.
    let done: (GitStatus, String?) -> Void

    @State private var left: Set<String> = []
    @State private var working: Work?
    @State private var problem: String?
    @State private var confirmDefault = false
    @FocusState private var writing: Bool

    private enum Work: Equatable { case committing, pushing }

    private var chosen: [String] { status.files.map(\.path).filter { !left.contains($0) } }
    private var trimmed: String { message.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var ready: Bool { workspace.canControl && working == nil && !trimmed.isEmpty && !chosen.isEmpty }

    var body: some View {
        NavigationStack {
            CapsuleForm {
                Section {
                    TextField("What changed?", text: $message, prompt: Text("What changed?").foregroundStyle(Color.textTertiary), axis: .vertical)
                        .lineLimit(typeSize.isAccessibilitySize ? 2...4 : 3...8)
                        .focused($writing)
                        .disabled(working != nil)
                        .accessibilityLabel(Text("Commit message"))
                } footer: {
                    if threadID.flatMap({ workspace.latestRuns[$0] })?.status.isLive == true {
                        Text("The agent is still working, so these files may change again.").foregroundStyle(Color.textMuted)
                    }
                }
                Section {
                    ForEach(status.files) { file in row(file) }
                } header: {
                    HStack(alignment: .firstTextBaseline) {
                        Text("\(chosen.count) of \(status.files.count) files").foregroundStyle(Color.textMuted)
                        Spacer()
                        Button(left.isEmpty ? "Leave out all" : "Choose all") {
                            left = left.isEmpty ? Set(status.files.map(\.path)) : []
                            Haptics.selection()
                        }
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(Color.textPrimary)
                        .disabled(working != nil)
                    }
                    .textCase(nil)
                }
            }
            .scrollDismissesKeyboard(.interactively)
            .safeAreaInset(edge: .bottom, spacing: 0) { buttons }
            .navigationTitle("Commit")
            .navigationSubtitle(status.branch ?? "")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(role: .close) { dismiss() }.disabled(working != nil) } }
            .modifier(DefaultBranchQuestion(isPresented: $confirmDefault, branch: status.branch ?? "", action: "Commit and push") {
                Task { await commit(pushing: true) }
            })
        }
        .tint(Color.textPrimary)
        .interactiveDismissDisabled(working != nil)
    }

    private func row(_ file: GitChange) -> some View {
        let isIn = !left.contains(file.path)
        return Button {
            if isIn { left.insert(file.path) } else { left.remove(file.path) }
            Haptics.selection()
        } label: {
            HStack(spacing: 12) {
                Image(systemName: isIn ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(isIn ? Color.textPrimary : Color.textTertiary)
                    .accessibilityHidden(true)
                ChangedFileRow(path: file.path, status: ChangeStatus(git: file.code), added: file.added, removed: file.removed,
                               detail: (file.path as NSString).deletingLastPathComponent)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .disabled(working != nil)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(isIn ? .isSelected : [])
    }

    private var buttons: some View {
        VStack(spacing: 4) {
            if let problem { ErrorStrip(message: problem) { self.problem = nil }.padding(.bottom, 4) }
            if status.hasRemote {
                WideButton(working == .pushing ? "Pushing…" : working == .committing ? "Committing…" : "Commit and push", working: working != nil) {
                    writing = false
                    if status.isOnDefaultBranch { confirmDefault = true } else { Task { await commit(pushing: true) } }
                }
                .disabled(!ready)
                Button { Task { await commit(pushing: false) } } label: {
                    Text("Commit").font(.body.weight(.semibold)).frame(maxWidth: .infinity, minHeight: 44).contentShape(.rect)
                }
                .buttonStyle(.plain)
                .foregroundStyle(ready ? Color.textPrimary : Color.textTertiary)
                .disabled(!ready)
            } else {
                WideButton(working == nil ? "Commit" : "Committing…", working: working != nil) { Task { await commit(pushing: false) } }
                    .disabled(!ready)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(Color.screen)
    }

    private func commit(pushing: Bool) async {
        // A second tap can land before the button has gone quiet.
        guard ready else { return }
        writing = false
        problem = nil
        working = .committing
        defer { working = nil }
        let committed: GitStatus
        do {
            committed = try await workspace.commit(chosen, message: trimmed, projectID: projectID, threadID: threadID)
        } catch {
            problem = error.localizedDescription
            Haptics.warning()
            return
        }
        message = ""
        guard pushing else { finish(committed, nil); return }
        working = .pushing
        do {
            finish(try await workspace.push(projectID: projectID, threadID: threadID, toDefaultBranch: status.isOnDefaultBranch), nil)
        } catch {
            // The commit stands. The screen behind says so, and has a button to push again.
            finish(committed, String(localized: "Committed, but not pushed. \(error.localizedDescription)"))
        }
    }

    private func finish(_ status: GitStatus, _ trouble: String?) {
        if trouble == nil { Haptics.success() } else { Haptics.warning() }
        done(status, trouble)
        dismiss()
    }
}

/// Pushing to the branch everyone shares is asked about by name, every time.
struct DefaultBranchQuestion: ViewModifier {
    @Binding var isPresented: Bool
    let branch: String
    let action: LocalizedStringKey
    let confirmed: () -> Void

    func body(content: Content) -> some View {
        content.alert("Push to \(branch)?", isPresented: $isPresented) {
            Button(action, action: confirmed)
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("\(branch) is this project's default branch, so everyone who works from it gets these commits.")
        }
    }
}

/// Committing and pushing, under the branch they're about. Only on a pairing that may do both.
struct GitActions: View {
    @Environment(Workspace.self) private var workspace
    let projectID: String
    let threadID: String?
    let status: GitStatus
    /// Why the last commit or push didn't all go through.
    @Binding var problem: String?
    let commit: () -> Void
    /// The status after a push, to show at once.
    let changed: (GitStatus) -> Void
    @State private var pushing = false
    @State private var confirmDefault = false
    @ScaledMetric(relativeTo: .body) private var iconWidth = 24

    var body: some View {
        if let operation = status.operation, !status.files.isEmpty {
            Text("A \(operation.kind) is in progress. Finish it on your computer before you commit.")
                .font(.subheadline).foregroundStyle(Color.textMuted)
        } else if !status.files.isEmpty {
            row("Commit…", symbol: "checkmark.circle", busy: false, action: commit)
                .disabled(!workspace.canControl || pushing)
        }
        if status.canPush {
            row(pushing ? "Pushing…" : status.upstream == nil ? "Publish branch" : "Push", symbol: "arrow.up.circle", busy: pushing) {
                if status.isOnDefaultBranch { confirmDefault = true } else { Task { await push() } }
            }
            .disabled(!workspace.canControl || pushing)
            .modifier(DefaultBranchQuestion(isPresented: $confirmDefault, branch: status.branch ?? "", action: "Push") { Task { await push() } })
        }
        if let problem {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Image(systemName: "exclamationmark.circle.fill").foregroundStyle(Color.failure).accessibilityHidden(true)
                Text(problem).font(.subheadline).foregroundStyle(Color.textPrimary)
            }
            .accessibilityElement(children: .combine)
        }
    }

    private func row(_ title: LocalizedStringKey, symbol: String, busy: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                if busy { ProgressView().frame(width: iconWidth) } else { Image(systemName: symbol).font(.body).foregroundStyle(Color.textMuted).frame(width: iconWidth) }
                Text(title).foregroundStyle(Color.textPrimary)
                Spacer(minLength: 0)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
    }

    private func push() async {
        guard !pushing else { return }
        pushing = true
        problem = nil
        defer { pushing = false }
        do {
            changed(try await workspace.push(projectID: projectID, threadID: threadID, toDefaultBranch: status.isOnDefaultBranch))
            Haptics.success()
        } catch {
            problem = error.localizedDescription
            Haptics.warning()
            // It can have gone through all the same; the status tells.
            if let now = try? await workspace.gitStatus(projectID: projectID, threadID: threadID) { changed(now) }
        }
    }
}
