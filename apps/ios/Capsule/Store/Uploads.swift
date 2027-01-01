import SwiftUI

/// Sending files the computer was given earlier. It keeps that list only while it runs, so after a
/// restart it no longer knows them; the phone still has the data and hands it over again.
enum Uploads {
    /// The computer's words for a file it wasn't given.
    nonisolated static let refusal = "Attach local files from the desktop app."

    nonisolated static func wereForgotten(_ error: any Error) -> Bool { (error as? RemoteError)?.message.contains(refusal) == true }

    /// Sends, and if the files were forgotten uploads them once more and sends again. That refusal
    /// comes before anything is recorded, so the message can't arrive twice.
    static func send<File>(_ files: [File], stored: [MessageAttachment], forget: () -> Void,
                           upload: (File) async throws -> MessageAttachment, send: ([MessageAttachment]) async throws -> Void) async throws {
        do {
            try await send(stored)
        } catch where !files.isEmpty && wereForgotten(error) {
            forget()
            var fresh: [MessageAttachment] = []
            for file in files { fresh.append(try await upload(file)) }
            try await send(fresh)
        }
    }
}

extension Workspace {
    /// Sends up one file waiting with an answer or a message in a channel. A photo that has not
    /// arrived from the library is fetched first, so this is also what a tap on a failed one does.
    func sendUp(_ id: UUID, in files: Binding<[PendingAttachment]>, threadID: String) async {
        // Looked up each time: it may have been taken off meanwhile.
        func change(_ change: (inout PendingAttachment) -> Void) {
            if let index = files.wrappedValue.firstIndex(where: { $0.id == id }) { change(&files.wrappedValue[index]) }
        }
        change { $0.error = nil; $0.uploaded = nil }
        if let empty = files.wrappedValue.first(where: { $0.id == id }), empty.data.isEmpty {
            change { $0.reading = true }
            let photo = await empty.fetched()
            change { $0.fill(with: photo) }
        }
        guard let file = files.wrappedValue.first(where: { $0.id == id }), file.error == nil else { return }
        guard file.data.count <= SharedInbox.maxFileSize else { change { $0.error = SharedInbox.tooLarge }; return }
        do {
            let stored = try await upload(file.data, name: file.name, mimeType: file.mimeType, threadID: threadID)
            change { $0.uploaded = stored }
        } catch {
            change { $0.error = error.localizedDescription }
        }
    }
}
