import Foundation

/// The models an agent says it can use, and the one it is on.
nonisolated struct ModelCatalog: Hashable, Sendable {
    nonisolated struct Model: Identifiable, Hashable, Sendable {
        let id: String
        var name: String
        var detail: String? = nil
        /// Superseded, so it waits under "Older models".
        var isLegacy = false
    }
    var models: [Model]
    var currentID: String?

    func name(of id: String) -> String { models.first { $0.id == id }?.name ?? id }

    /// Those to list: every word typed is in the name or the id. The older ones come apart, except the one in use.
    func matching(_ query: String, current: String?) -> (models: [Model], older: [Model]) {
        let words = query.split(whereSeparator: \.isWhitespace)
        let found = models.filter { model in words.allSatisfy { "\(model.name) \(model.id)".localizedStandardContains($0) } }
        let older = found.filter { $0.isLegacy && $0.id != current }
        return (found.filter { !older.contains($0) }, older)
    }
}

/// What a running agent, or one started briefly to be asked, reports about itself. Read piece
/// by piece: a part this app can't read must not take the rest with it.
nonisolated struct AgentReport: Decodable, Sendable {
    nonisolated struct Option: Decodable, Sendable {
        nonisolated struct Choice: Decodable, Sendable { var value: String; var name: String?; var description: String? }
        var id: String
        var type: String?
        var category: String?
        var currentValue: String?
        var choices: [Choice]?
        var isModel: Bool { type != "boolean" && (category == "model" || id == "model") && choices?.isEmpty == false }
    }
    nonisolated struct Models: Decodable, Sendable {
        nonisolated struct Model: Decodable, Sendable { var modelId: String; var name: String?; var isLegacy: Bool? }
        var currentModelId: String?
        var availableModels: [Model]?
    }
    private nonisolated struct Reported: Decodable, Sendable { var configOptions: [Option]? }
    private enum Key: String, CodingKey { case availableCommands, models, reported }

    var commands: [AgentCommandInfo]
    var models: Models?
    var options: [Option]

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: Key.self)
        commands = (try? values.decodeIfPresent([AgentCommandInfo].self, forKey: .availableCommands)) ?? []
        models = try? values.decodeIfPresent(Models.self, forKey: .models)
        options = (try? values.decodeIfPresent(Reported.self, forKey: .reported))?.configOptions ?? []
    }

    /// The agent's own model setting names what it accepts, so it comes before the plain list.
    /// Nil when there is nothing to choose from. `settableOnly`: the setting is the only way to change it.
    func catalog(settableOnly: Bool = false) -> ModelCatalog? {
        let listed = models?.availableModels ?? []
        if let option = options.first(where: \.isModel) {
            let known = Dictionary(listed.map { ($0.modelId, $0) }, uniquingKeysWith: { first, _ in first })
            return ModelCatalog(models: (option.choices ?? []).map { choice in
                ModelCatalog.Model(id: choice.value, name: choice.name ?? known[choice.value]?.name ?? choice.value, detail: choice.description,
                                   isLegacy: known[choice.value]?.isLegacy == true)
            }, currentID: option.currentValue ?? models?.currentModelId)
        }
        guard !settableOnly, !listed.isEmpty else { return nil }
        return ModelCatalog(models: listed.map { .init(id: $0.modelId, name: $0.name ?? $0.modelId, isLegacy: $0.isLegacy == true) },
                            currentID: models?.currentModelId)
    }
}

/// The part of `harnessStatus` the phone reads.
nonisolated struct HarnessStatusInfo: Decodable, Sendable { var parsed: AgentReport? }
