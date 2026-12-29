import Foundation

/*
 * Things shared into Capsule from other apps, waiting for the app to open.
 *
 * The share extension writes each share to the App Group container: a
 * small JSON note plus any photos, already reduced to JPEG, and text files. The app picks
 * the oldest up when it becomes active and offers it as a new thread. A
 * share left for a week is dropped.
 */
nonisolated struct SharedItem: Codable, Identifiable, Sendable, Equatable {
    var id: String
    var text: String
    var url: String?
    /// File names of photos in this share's folder.
    var images: [String]
    /// Text files in this share's folder. Missing from a share saved by an earlier version.
    var files: [File]? = nil
    var createdAt: Date

    struct File: Codable, Sendable, Equatable {
        /// What it was called where it came from.
        var name: String
        var stored: String
    }

    /// What goes in the new thread's message box.
    var message: String {
        [text.trimmingCharacters(in: .whitespacesAndNewlines), url ?? ""]
            .filter { !$0.isEmpty }
            .joined(separator: "\n\n")
    }
}

nonisolated enum SharedInbox {
    static let maxImages = 4
    static let maxFiles = 4
    /// The computer takes nothing larger from a phone.
    static let maxFileSize = 3 * 1024 * 1024
    static var tooLarge: String { String(localized: "That file is over 3 MB.") }

    /// Asked before reading a file: loading a very large one, only to refuse it, can use up the memory iOS allows.
    static func isTooLarge(_ url: URL) -> Bool {
        ((try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0) > maxFileSize
    }

    /// A PDF may have a little before its header, as some scanners write it.
    static func isPDF(_ data: Data) -> Bool { data.prefix(1024).range(of: Data("%PDF-".utf8)) != nil }
    private static let expiry: TimeInterval = 7 * 24 * 3600

    static var root: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: SharedStore.group)?
            .appending(path: "Inbox", directoryHint: .isDirectory)
    }

    static func folder(_ id: String) -> URL? { root?.appending(path: id, directoryHint: .isDirectory) }

    /// Writes a share; called from the extension.
    static func save(text: String, url: String?, images: [Data], files: [(name: String, data: Data)] = [], in root: URL? = root) throws -> SharedItem {
        guard let root else { throw CocoaError(.fileNoSuchFile) }
        let id = UUID().uuidString
        let folder = root.appending(path: id, directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true,
                                                attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        var names: [String] = []
        for (index, data) in images.prefix(maxImages).enumerated() {
            let name = "photo-\(index + 1).jpg"
            try data.write(to: folder.appending(path: name), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            names.append(name)
        }
        var kept: [SharedItem.File] = []
        for (index, file) in files.prefix(maxFiles).enumerated() {
            let stored = "file-\(index + 1)"
            try file.data.write(to: folder.appending(path: stored), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            kept.append(SharedItem.File(name: (file.name as NSString).lastPathComponent, stored: stored))
        }
        let item = SharedItem(id: id, text: String(text.prefix(20_000)), url: url, images: names, files: kept.isEmpty ? nil : kept, createdAt: .now)
        try JSONEncoder().encode(item).write(to: folder.appending(path: "item.json"), options: .atomic)
        return item
    }

    /// The oldest waiting share, dropping any that have expired.
    static func next(in root: URL? = root, skipping postponed: Set<String> = []) -> SharedItem? {
        guard let root, let folders = try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil) else { return nil }
        let items = folders.compactMap { folder -> SharedItem? in
            guard let data = try? Data(contentsOf: folder.appending(path: "item.json")),
                  let item = try? JSONDecoder().decode(SharedItem.self, from: data) else {
                // The note is written last: a new folder without one is a share still being saved.
                let made = try? folder.resourceValues(forKeys: [.creationDateKey]).creationDate
                if (made ?? .distantPast).timeIntervalSinceNow < -3600 { try? FileManager.default.removeItem(at: folder) }
                return nil
            }
            if item.createdAt.timeIntervalSinceNow < -expiry { try? FileManager.default.removeItem(at: folder); return nil }
            return postponed.contains(item.id) ? nil : item
        }
        return items.min { $0.createdAt < $1.createdAt }
    }

    static func imageData(_ item: SharedItem) -> [Data] {
        guard let folder = folder(item.id) else { return [] }
        return item.images.compactMap { try? Data(contentsOf: folder.appending(path: $0)) }
    }

    static func fileData(_ item: SharedItem, in root: URL? = root) -> [(name: String, data: Data)] {
        guard let folder = root?.appending(path: item.id, directoryHint: .isDirectory) else { return [] }
        return (item.files ?? []).compactMap { file in
            (try? Data(contentsOf: folder.appending(path: (file.stored as NSString).lastPathComponent))).map { (file.name, $0) }
        }
    }

    /// Keeps a share as it was edited, its photos untouched.
    static func rewrite(_ item: SharedItem, message: String, in root: URL? = root) {
        guard let file = root?.appending(path: item.id, directoryHint: .isDirectory).appending(path: "item.json") else { return }
        var kept = item
        kept.text = message
        kept.url = nil
        try? JSONEncoder().encode(kept).write(to: file, options: .atomic)
    }

    static func remove(_ id: String) {
        guard let folder = folder(id) else { return }
        try? FileManager.default.removeItem(at: folder)
    }
}
