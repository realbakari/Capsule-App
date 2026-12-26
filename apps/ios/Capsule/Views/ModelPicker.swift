import SwiftUI

/// The model of a conversation that exists: the choice goes to the computer at once, for the next message.
struct ThreadModelPicker: View {
    @Environment(Workspace.self) private var workspace
    let threadID: String

    var body: some View {
        if let thread = workspace.thread(threadID) {
            ModelPicker(agent: AgentName.display(thread.harnessId ?? thread.agentId), current: current(thread), offersDefault: false, locked: locked) {
                try await workspace.models(for: thread)
            } choose: { model in
                guard let model else { return }
                try await workspace.setModel(model.id, threadID: threadID, agentID: thread.isLive ? nil : thread.harnessId ?? thread.agentId)
            }
        }
    }

    private func current(_ thread: ChatThread) -> String? {
        let reported = workspace.modelCatalogs[threadID]?.currentID
        return thread.isLive ? reported ?? thread.modelOverride : thread.modelOverride ?? reported
    }

    /// Why nothing can be chosen just now, though the list can be read.
    private var locked: String? {
        if !workspace.canControl { return String(localized: "Waiting for your computer.") }
        if workspace.latestRuns[threadID]?.status.isLive == true { return String(localized: "The model can change once this turn finishes.") }
        return nil
    }
}

/*
 * Choosing a model. The list is the agent's own, read when this opens: that
 * can mean starting the agent for a moment, so it says what it's waiting for,
 * and a failure can be tried again.
 */
struct ModelPicker: View {
    @Environment(\.dismiss) private var dismiss
    let agent: String?
    let current: String?
    /// A conversation that hasn't started can leave the choice to the agent.
    let offersDefault: Bool
    let locked: String?
    let load: () async throws -> ModelCatalog?
    let choose: (ModelCatalog.Model?) async throws -> Void

    private enum Stage { case loading, failed(String), ready(ModelCatalog?) }
    @State private var stage = Stage.loading
    @State private var attempt = 0
    @State private var query = ""
    @State private var showOlder = false
    /// The one being set, by id; the default has none, so it's marked by an empty one.
    @State private var setting: String?
    @State private var problem: String?

    private var name: String { agent ?? String(localized: "the agent") }

    var body: some View {
        NavigationStack {
            Group {
                switch stage {
                case .loading:
                    VStack(spacing: 12) {
                        ProgressView()
                        Text("Asking \(name) for its models…").font(.subheadline).foregroundStyle(Color.textMuted).multilineTextAlignment(.center)
                    }
                    .padding(32)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .accessibilityElement(children: .combine)
                case .failed(let reason):
                    ContentUnavailableView {
                        Label("Couldn't load models", systemImage: "exclamationmark.triangle")
                    } description: {
                        Text(reason)
                    } actions: {
                        Button("Try again") { stage = .loading; attempt += 1 }.buttonStyle(.bordered)
                    }
                case .ready(let catalog):
                    if let catalog, !catalog.models.isEmpty { list(catalog) } else {
                        ContentUnavailableView("No models to choose", systemImage: "cpu",
                                               description: Text("\(name) doesn't offer a choice right now. Some agents only do once a conversation has started."))
                    }
                }
            }
            .background(Color.screen)
            .navigationTitle("Model")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(role: .close) { dismiss() } } }
        }
        .tint(Color.textPrimary)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .task(id: attempt) {
            do {
                let catalog = try await load()
                if !Task.isCancelled { stage = .ready(catalog) }
            } catch {
                if !Task.isCancelled { stage = .failed(error.localizedDescription) }
            }
        }
    }

    private func list(_ catalog: ModelCatalog) -> some View {
        let found = catalog.matching(query, current: current)
        let searching = !query.trimmingCharacters(in: .whitespaces).isEmpty
        return CapsuleList {
            if let note = problem ?? locked {
                Label { Text(note) } icon: { Image(systemName: problem == nil ? "hourglass" : "exclamationmark.circle.fill") }
                    .font(.subheadline)
                    .foregroundStyle(problem == nil ? Color.textSecondary : Color.failure)
            }
            Section {
                if offersDefault, !searching {
                    row(nil, title: String(localized: "Agent default"), detail: String(localized: "Whatever \(name) is set to"))
                }
                ForEach(found.models) { row($0, title: $0.name, detail: $0.detail) }
                if searching { ForEach(found.older) { row($0, title: $0.name, detail: $0.detail) } }
            } footer: {
                if searching, found.models.isEmpty, found.older.isEmpty {
                    Text("No model matches.").foregroundStyle(Color.textMuted)
                } else if !offersDefault {
                    Text("Used from your next message.").foregroundStyle(Color.textMuted)
                }
            }
            if !searching, !found.older.isEmpty {
                Section {
                    DisclosureGroup("Older models", isExpanded: $showOlder) {
                        ForEach(found.older) { row($0, title: $0.name, detail: $0.detail) }
                    }
                }
            }
        }
        .modifier(SearchWhenLong(query: $query, count: catalog.models.count))
    }

    private func row(_ model: ModelCatalog.Model?, title: String, detail: String?) -> some View {
        let chosen = model?.id == current
        return Button { Task { await pick(model) } } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 1) {
                    Text(verbatim: title).font(.body).foregroundStyle(Color.textPrimary)
                    if let detail, !detail.isEmpty { Text(verbatim: detail).font(.footnote).foregroundStyle(Color.textMuted) }
                }
                .multilineTextAlignment(.leading)
                Spacer(minLength: 8)
                if setting == model?.id ?? "" { ProgressView() }
                else if chosen { Image(systemName: "checkmark").font(.body.weight(.semibold)).foregroundStyle(Color.textPrimary).accessibilityHidden(true) }
            }
            .frame(minHeight: 32)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .disabled(locked != nil || setting != nil)
        .opacity(locked == nil ? 1 : 0.55)
        .accessibilityAddTraits(chosen ? .isSelected : [])
    }

    private func pick(_ model: ModelCatalog.Model?) async {
        guard setting == nil else { return }
        guard model?.id != current else { dismiss(); return }
        setting = model?.id ?? ""
        problem = nil
        defer { setting = nil }
        do {
            try await choose(model)
            Haptics.selection()
            dismiss()
        } catch {
            problem = error.localizedDescription
            Haptics.warning()
        }
    }
}

/// A handful of models needs no search field.
private struct SearchWhenLong: ViewModifier {
    @Binding var query: String
    let count: Int

    func body(content: Content) -> some View {
        if count > 8 {
            content.searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: Text("Search models"))
        } else {
            content
        }
    }
}
