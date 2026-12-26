import CryptoKit
import Foundation
import UIKit

/*
 * What goes with a thread's typed text and must outlast the app: its files,
 * its skill, the notes left on a diff, and a message the computer never
 * confirmed. iOS ends an app in the background without a word, and all of
 * these take longer to redo than the text does.
 *
 * One folder per thread, protected like the offline copy and left out of
 * backups. It goes when the message does, when the computer is forgotten, or
 * after thirty days untouched.
 */
nonisolated struct KeptDraft: Codable, Sendable {
    struct File: Codable, Sendable {
        var id: UUID
        var name: String
        var mimeType: String
        var uploaded: MessageAttachment?
    }
    var files: [File] = []
    var skill: SkillInfo?
    var unconfirmed: Unconfirmed?
    var isEmpty: Bool { files.isEmpty && skill == nil && unconfirmed == nil }
}

/// A message that went out and got no answer. It may have arrived, so it's never sent again by
/// itself; when it turns up in the conversation, what's left of it in the box goes.
nonisolated struct Unconfirmed: Codable, Equatable, Sendable {
    /// As the computer would keep it, and as it stands in the box.
    var text: String
    var typed: String
    var files: [UUID] = []
    var skillID: String?
    var sentAt: Date
    /// The newest message here when it went, by the computer's clock.
    var after: String?
    /// Queued already, so not this one.
    var queued: Set<String> = []

    /// Phone and computer clocks differ a little.
    private static let slack: TimeInterval = 120

    func matches(_ message: ChatMessage) -> Bool {
        message.role == .user && message.createdAt > after ?? "" && isRecent(message.createdAt)
            && (message.contentTruncated == true ? text.hasPrefix(message.content) : says(message.content))
            && (message.attachments?.count ?? 0) == files.count
    }

    func matches(_ waiting: QueuedPrompt) -> Bool {
        !queued.contains(waiting.id) && isRecent(waiting.createdAt) && says(waiting.content) && (waiting.attachments?.count ?? 0) == files.count
    }

    private func says(_ content: String) -> Bool { content.trimmingCharacters(in: .whitespacesAndNewlines) == text }
    private func isRecent(_ time: String) -> Bool { Timestamp.date(time).map { $0 > sentAt.addingTimeInterval(-Self.slack) } ?? false }
}

nonisolated enum DraftFiles {
    static let lifetime: TimeInterval = 30 * 24 * 3600

    static var root: URL? {
        guard var folder = try? FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            .appending(path: "drafts", directoryHint: .isDirectory) else { return nil }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? folder.setResourceValues(values)
        return folder
    }

    /// A thread's id comes from the computer, so it never names a file as it is.
    private static func folder(_ key: String, in root: URL?) -> URL? {
        let name = SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
        return root?.appending(path: name, directoryHint: .isDirectory)
    }

    @MainActor static func load(_ key: String, in root: URL? = root) -> (draft: KeptDraft, files: [PendingAttachment]) {
        guard let folder = folder(key, in: root), let data = try? Data(contentsOf: folder.appending(path: "draft.json")),
              let kept = try? JSONDecoder().decode(KeptDraft.self, from: data) else { return (KeptDraft(), []) }
        let files = kept.files.compactMap { file -> PendingAttachment? in
            guard let data = try? Data(contentsOf: folder.appending(path: file.id.uuidString)), !data.isEmpty else { return nil }
            let preview = file.mimeType.hasPrefix("image/") ? UIImage(data: data)?.scaledDown(toLongSide: 240) : nil
            return PendingAttachment(id: file.id, name: file.name, mimeType: file.mimeType, data: data, preview: preview, uploaded: file.uploaded,
                                     error: file.uploaded == nil ? String(localized: "Not sent to your computer yet.") : nil)
        }
        return (kept, files)
    }

    /// Writes only what changed: a file's data once, when it first has any.
    static func save(_ files: [PendingAttachment], skill: SkillInfo?, unconfirmed: Unconfirmed?, for key: String, in root: URL? = root) {
        guard let folder = folder(key, in: root) else { return }
        let whole = files.filter { !$0.data.isEmpty }
        let kept = KeptDraft(files: whole.map { KeptDraft.File(id: $0.id, name: $0.name, mimeType: $0.mimeType, uploaded: $0.uploaded) },
                             skill: skill, unconfirmed: unconfirmed)
        let manager = FileManager.default
        guard !kept.isEmpty else { try? manager.removeItem(at: folder); return }
        try? manager.createDirectory(at: folder, withIntermediateDirectories: true)
        let wanted = Set(whole.map(\.id.uuidString)).union(["draft.json"])
        for name in (try? manager.contentsOfDirectory(atPath: folder.path)) ?? [] where !wanted.contains(name) {
            try? manager.removeItem(at: folder.appending(path: name))
        }
        for file in whole {
            let url = folder.appending(path: file.id.uuidString)
            if !manager.fileExists(atPath: url.path) { write(file.data, to: url) }
        }
        if let data = try? JSONEncoder().encode(kept) { write(data, to: folder.appending(path: "draft.json")) }
    }

    static func remove(_ key: String, in root: URL? = root) {
        if let folder = folder(key, in: root) { try? FileManager.default.removeItem(at: folder) }
    }

    /// Conversations deleted on the computer leave theirs behind.
    static func prune(in root: URL? = root, now: Date = .now) {
        guard let root, let folders = try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil) else { return }
        for folder in folders where folder.hasDirectoryPath {
            let changed = try? folder.appending(path: "draft.json").resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
            if now.timeIntervalSince(changed ?? .distantPast) > lifetime { try? FileManager.default.removeItem(at: folder) }
        }
    }

    // MARK: Notes on a diff

    private struct Notes: Codable { var threadID: String; var runID: String; var comments: [ReviewComment] }

    static func loadNotes(in root: URL? = root) -> [ReviewScope: [ReviewComment]] {
        guard let url = root?.appending(path: "notes.json"), let data = try? Data(contentsOf: url),
              let notes = try? JSONDecoder().decode([Notes].self, from: data) else { return [:] }
        return Dictionary(notes.map { (ReviewScope(threadID: $0.threadID, runID: $0.runID), $0.comments) }, uniquingKeysWith: { $1 })
    }

    static func saveNotes(_ notes: [ReviewScope: [ReviewComment]], in root: URL? = root) {
        guard let url = root?.appending(path: "notes.json") else { return }
        guard !notes.isEmpty else { try? FileManager.default.removeItem(at: url); return }
        let list = notes.map { Notes(threadID: $0.key.threadID, runID: $0.key.runID, comments: $0.value) }
        if let data = try? JSONEncoder().encode(list) { write(data, to: url) }
    }

    private static func write(_ data: Data, to url: URL) {
        try? data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
}
