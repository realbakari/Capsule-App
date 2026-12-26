import Foundation

/*
 * Committing what an agent changed, and pushing it. The computer does both in
 * the conversation's own folder; the phone names files the computer listed and
 * says so when a push goes to the default branch.
 */
extension Workspace {
    var canCommit: Bool { hasPhoneControls && mayControl }

    /// Commit hooks and a slow remote can take minutes; the computer gives up after ten.
    private static var patience: Duration { .seconds(630) }

    func commit(_ paths: [String], message: String, projectID: String, threadID: String?) async throws -> GitStatus {
        if isSample {
            try? await Task.sleep(for: .milliseconds(500))
            let after = (sampleGit ?? SampleProject.status).committing(paths)
            sampleGit = after
            return after
        }
        guard canControl else { throw RemoteError.notConnected }
        return try await live().call("gitCommit", [.string(projectID), .string(message), threadID.map(JSONValue.string) ?? .null,
                                                   .object(["paths": .array(paths.map(JSONValue.string))])], as: GitStatus.self, timeout: Self.patience)
    }

    /// `toDefaultBranch` only after the person said yes to that branch by name.
    func push(projectID: String, threadID: String?, toDefaultBranch: Bool) async throws -> GitStatus {
        if isSample {
            try? await Task.sleep(for: .milliseconds(500))
            var after = sampleGit ?? SampleProject.status
            after.ahead = 0
            sampleGit = after
            return after
        }
        guard canControl else { throw RemoteError.notConnected }
        return try await live().call("gitPush", [.string(projectID), threadID.map(JSONValue.string) ?? .null, .bool(toDefaultBranch)],
                                     as: GitStatus.self, timeout: Self.patience)
    }
}

nonisolated extension GitStatus {
    /// A commit made now could be pushed somewhere.
    var hasRemote: Bool { branch != nil && pushRemote != nil }
    /// There is something to push: commits, or a branch the remote has never seen.
    var canPush: Bool { hasRemote && operation == nil && ((ahead ?? 0) > 0 || upstream == nil) }
    var isOnDefaultBranch: Bool { branch != nil && branch == defaultBranch }

    /// The sample's status once these files are committed.
    func committing(_ paths: [String]) -> GitStatus {
        var after = self
        after.files.removeAll { paths.contains($0.path) }
        after.changed = after.files.count
        after.dirty = !after.files.isEmpty
        after.added = after.files.compactMap(\.added).reduce(0, +)
        after.removed = after.files.compactMap(\.removed).reduce(0, +)
        after.ahead = (ahead ?? 0) + 1
        return after
    }
}
