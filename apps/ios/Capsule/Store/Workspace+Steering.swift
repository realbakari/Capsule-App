import Foundation

/*
 * A message sent while a turn runs: into that turn, or queued behind it. The
 * computer's setting decides which comes first. Whatever happens the words
 * stay somewhere: the turn, the queue or the message box, and never in two.
 */
extension Workspace {
    enum Delivery: Equatable { case steered, queued, queuedInstead }

    /// Whether this conversation's agent can take a message during its turn.
    func canSteer(threadID: String) -> Bool {
        guard hasPhoneControls, mayControl, let thread = thread(threadID) else { return false }
        return isSample || Self.canSteer(thread)
    }

    /// The computer's own rule: Claude and Codex run directly, or any agent behind a Gateway.
    nonisolated static func canSteer(_ thread: ChatThread) -> Bool {
        guard thread.harnessId != nil, thread.harnessState != "closed", let key = thread.openclawSessionKey, !key.isEmpty else { return false }
        return !thread.isDirect || key.hasPrefix("direct:claude:") || key.hasPrefix("direct:codex:")
    }

    /// Only plain words go into a running turn. Files, skills and commands wait for a turn of their own.
    nonisolated static func isPlain(_ text: String, files: Int, skillID: String?) -> Bool {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return !text.isEmpty && !text.hasPrefix("/") && files == 0 && skillID == nil
    }

    /// Steers when asked to, else queues. A refusal queues it; an answer that never came does
    /// neither, because the agent may have it.
    nonisolated(nonsending) static func deliver(steer: (() async throws -> Void)?, queue: () async throws -> Void) async throws -> Delivery {
        guard let steer else { try await queue(); return .queued }
        do {
            try await steer()
            return .steered
        } catch where (error as? RemoteError)?.mayHaveArrived != true {
            try await queue()
            return .queuedInstead
        }
    }

    func steer(_ text: String, in model: ThreadModel) async throws {
        if isSample {
            model.apply(message: ChatMessage(id: UUID().uuidString, sessionId: model.threadID, role: .user, content: text, kind: "steer",
                                             createdAt: Date.now.formatted(.iso8601)))
            return
        }
        guard canControl else { throw RemoteError.notConnected }
        _ = try await live().call("steerHarness", [.string(model.threadID), .string(text)], timeout: .seconds(45))
    }

    /// Takes a waiting message out of the queue and into the running turn. Out first: a turn that ends meanwhile would send it as well.
    func steerQueued(_ item: QueuedPrompt, in model: ThreadModel) async throws {
        guard let index = model.followUps.queue.firstIndex(where: { $0.id == item.id }) else { throw RemoteError(message: Self.alreadyStarted) }
        try await removeQueued(item.id, in: model)
        do {
            try await steer(item.content, in: model)
        } catch where (error as? RemoteError)?.mayHaveArrived == true {
            model.giveBack(item.content)
            throw error
        } catch {
            do { try await requeue(item, at: index, in: model) } catch {
                // It can be back in line even though its place couldn't be kept.
                if !model.followUps.queue.contains(where: { $0.content == item.content }) { model.giveBack(item.content) }
                throw error
            }
            throw error
        }
    }

    /// The settings that decide what a message does. Read when one can be written, so a change on the computer is followed.
    func loadComposerSettings() async {
        if isSample { defaultAgentID = "claude" }
        guard !isSample, hasPhoneControls, let connection = try? live() else { return }
        nonisolated struct Settings: Decodable, Sendable { var followUpBehavior, defaultAgentId: String? }
        guard let settings = try? await connection.call("getSettings", as: Settings.self) else { return }
        steersByDefault = settings.followUpBehavior != "queue"
        defaultAgentID = settings.defaultAgentId
    }
}
