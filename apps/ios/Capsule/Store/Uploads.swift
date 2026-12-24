import Foundation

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
