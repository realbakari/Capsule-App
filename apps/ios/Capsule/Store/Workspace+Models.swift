import Foundation

/*
 * Which model an agent uses. The computer keeps the choice; the list comes
 * from the agent itself, so it is asked for only when someone wants to see it.
 */
extension Workspace {
    /// Choosing a model, steering, commits and triage came with the computer's third protocol.
    var hasPhoneControls: Bool { isSample || computerProtocol >= 3 }

    /// Agents that run as a command-line tool; Capsule's own have no model to choose.
    nonisolated static let agentsWithModels: Set<String> = [
        "claude", "codex", "antigravity", "grok", "muse", "copilot", "cursor", "droid", "gemini-flash", "gemini", "opencode", "openclaw", "qwen",
        "kimi", "kilocode", "kiro", "iflow", "mux", "qoder", "trae", "fast-agent",
    ]

    func canChooseModel(_ thread: ChatThread) -> Bool {
        hasPhoneControls && mayControl && (thread.harnessId != nil || Self.agentsWithModels.contains(thread.agentId ?? ""))
    }

    /// The agent a new conversation would run on, when a model can be chosen for it.
    func agentForModels(chosen: String?, project: Project?) -> String? {
        guard hasPhoneControls, mayControl, let id = chosen ?? project?.defaultAgentId ?? defaultAgentID, Self.agentsWithModels.contains(id) else { return nil }
        return id
    }

    /// What the conversation runs on, in words, when that is known.
    func modelName(of thread: ChatThread) -> String? {
        let catalog = modelCatalogs[thread.id]
        let id = thread.isLive ? catalog?.currentID ?? thread.modelOverride : thread.modelOverride ?? catalog?.currentID
        return id.map { catalog?.name(of: $0) ?? $0 }
    }

    /// The models a conversation can use: from its agent when that runs, else from the installed one.
    func models(for thread: ChatThread) async throws -> ModelCatalog? {
        guard !isSample, thread.isLive else {
            return try await models(projectID: thread.projectId, agentID: thread.harnessId ?? thread.agentId ?? "", threadID: thread.id)
        }
        let status = try await live().call("harnessStatus", [.string(thread.id)], as: HarnessStatusInfo.self, timeout: .seconds(45))
        let catalog = status.parsed?.catalog(settableOnly: thread.isDirect)
        modelCatalogs[thread.id] = catalog
        return catalog
    }

    /// Starts the installed agent for a moment to ask what it offers.
    func models(projectID: String, agentID: String, threadID: String? = nil) async throws -> ModelCatalog? {
        let catalog: ModelCatalog?
        if isSample {
            catalog = SampleData.models(for: agentID)
        } else {
            let arguments: [JSONValue] = [.string(projectID), .string(agentID), .null, threadID.map(JSONValue.string) ?? .null]
            do {
                catalog = try await live().call("discoverHarness", arguments, as: AgentReport?.self, timeout: .seconds(90))?.catalog()
            } catch where error.localizedDescription.hasPrefix("Model discovery is available for local") {
                // An agent reached through a Gateway names its models only while it runs.
                return nil
            }
        }
        if let threadID { modelCatalogs[threadID] = catalog }
        return catalog
    }

    /// The model for the conversation's next turn. The computer refuses while one is running.
    /// Before the agent has started, `agentID` says whose model it is: without it the computer
    /// drops a model that belongs to another agent than the one the conversation was made for.
    func setModel(_ id: String, threadID: String, agentID: String? = nil) async throws {
        try await updateThread("setSessionModel", Self.modelArguments(id, threadID: threadID, agentID: agentID), timeout: .seconds(60))
        modelCatalogs[threadID]?.currentID = id
    }

    nonisolated static func modelArguments(_ id: String, threadID: String, agentID: String?) -> [JSONValue] {
        [.string(threadID), .string(id)] + optionalArgument(agentID)
    }
}
