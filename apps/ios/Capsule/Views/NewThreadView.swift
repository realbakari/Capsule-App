import PhotosUI
import SwiftUI

/*
 * Starting a conversation from the phone: where it runs, then what to do. The
 * message box is the conversation's own, in the same place, so the first message
 * is written like every other. The computer names the conversation after it.
 *
 * It uses the project's folder and the supervised permissions the computer
 * gives a paired device.
 */
struct NewThreadView: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(Workspace.self) private var workspace
    @Environment(\.dismiss) private var dismiss
    @State private var project: Project?
    /// Picked here or shared from another app, sent with the first message.
    @State private var files: [PendingAttachment]
    @State private var skill: SkillInfo?
    @State private var planning = false
    @State private var skills: [SkillInfo] = []
    @State private var pickingSkill = false
    /// Set for a share: what to do when it's thrown away instead of started.
    let onDiscard: (() -> Void)?
    /// Set for a share: saves what was typed around it for next time.
    let onKeep: ((String) -> Void)?
    let onCreated: (ChatThread) -> Void
    @State private var message: String
    @State private var working = false
    @State private var error: String?
    @State private var agents: [AgentInfo] = []
    @State private var agentsFailed = false
    @State private var agentID: String?
    /// Set once the conversation exists, before its first message.
    @State private var model: ModelCatalog.Model?
    @State private var pickingModel = false
    /// The conversation has everything now, so nothing here is a draft any more.
    @State private var started = false
    @State private var confirmDiscard = false
    @State private var showPhotos = false
    @State private var showCamera = false
    @State private var showFiles = false
    @State private var picked: [PhotosPickerItem] = []
    @State private var dictation = Dictation()
    /// The message as it was when dictation started; heard words go after it.
    @State private var dictationBase = ""
    @FocusState private var writing: Bool

    private var room: Int { ComposerView.maxFiles - files.count }
    private var filesRefused: Bool { !files.isEmpty && workspace.canControl && !workspace.canAttach }
    private var trimmed: String { message.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var canStart: Bool {
        project != nil && workspace.canControl && !working && !filesRefused && !dictation.isActive
            && !files.blockStarting && (!trimmed.isEmpty || !files.isEmpty)
    }
    private var agent: AgentInfo? { agents.first { $0.id == agentID } }
    /// The agent whose models can be listed; nil when it isn't known which one will run, or it has none.
    private var modelAgent: String? { workspace.agentForModels(chosen: agentID, project: project) }

    init(project: Project?, message: String = "", files: [PendingAttachment] = [], onDiscard: (() -> Void)? = nil, onKeep: ((String) -> Void)? = nil,
         onCreated: @escaping (ChatThread) -> Void) {
        _project = State(initialValue: project)
        _message = State(initialValue: message)
        _files = State(initialValue: files)
        self.onDiscard = onDiscard
        self.onKeep = onKeep
        self.onCreated = onCreated
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    place
                    Text("The agent asks before it acts. Change that on your computer.")
                        .font(.footnote)
                        .foregroundStyle(Color.textMuted)
                        .padding(.horizontal, 16)
                }
                .padding(.horizontal, WorkspaceLayout.gutter)
                .padding(.vertical, 12)
                .frame(maxWidth: 760)
                .frame(maxWidth: .infinity)
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollDismissesKeyboard(.interactively)
            .background(Color.screen)
            .safeAreaInset(edge: .bottom, spacing: 0) { composer }
            .confirmationDialog("Keep what you shared?", isPresented: $confirmDiscard, titleVisibility: .visible) {
                Button("Keep for later") { onKeep?(message); dismiss() }
                Button("Discard", role: .destructive) { onDiscard?(); dismiss() }
            } message: {
                Text("Capsule can offer it again the next time you open the app.")
            }
            .navigationTitle("New conversation")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(role: .close) { if onDiscard == nil { dismiss() } else { confirmDiscard = true } }
                        .disabled(working)
                }
            }
            .tint(Color.textPrimary)
        }
        .onAppear {
            writing = true
            if onDiscard == nil, message.isEmpty, files.isEmpty {
                message = Drafts.load(Drafts.newThread(in: project?.id))
                restoreFiles()
            }
        }
        // Another agent has other models.
        .onChange(of: modelAgent) { model = nil }
        .onChange(of: message) { if onDiscard == nil, !started { Drafts.save(message, for: Drafts.newThread(in: project?.id)) } }
        .onChange(of: files) { keepFiles() }
        .onChange(of: skill) { keepFiles() }
        .onChange(of: project?.id) { old, new in
            guard onDiscard == nil else { return }
            message = Drafts.moveNewThread(message, from: old, to: new)
            // Files go along with the text. With none chosen, the other project's own come back.
            if files.isEmpty { restoreFiles() } else { DraftFiles.remove(Drafts.newThread(in: old)); keepFiles() }
        }
        .task(id: SkillSource(projectID: project?.id, connected: workspace.isConnected)) {
            guard let project else { return }
            let loaded = await workspace.skills(projectID: project.id, threadID: nil)
            guard !Task.isCancelled, let loaded else { return }
            skills = loaded
            // Another project may not have it.
            if let skill, !loaded.contains(where: { $0.id == skill.id }) { self.skill = nil }
        }
        .sheet(isPresented: $pickingSkill) { SkillPicker(skills: skills, selection: $skill) }
        // A share asks first; anything else is kept as a draft.
        .interactiveDismissDisabled(working || onDiscard != nil)
        .task(id: workspace.isConnected) {
            await workspace.loadComposerSettings()
            await loadAgents()
        }
        .onChange(of: dictation.transcript) { _, heard in
            if !heard.isEmpty { message = Dictation.joined(dictationBase, heard) }
        }
        .onChange(of: dictation.state) { _, state in
            if case .failed(let reason) = state { error = reason }
        }
        .onDisappear { if dictation.isActive { Task { await dictation.stop() } } }
        .photosPicker(isPresented: $showPhotos, selection: $picked, maxSelectionCount: max(1, min(4, room)),
                      selectionBehavior: .ordered, matching: .images)
        .onChange(of: picked) { _, items in
            guard !items.isEmpty else { return }
            picked = []
            // Their places are taken at once, in the order picked; Start waits for them.
            let places = PendingAttachment.places(for: items, room: room)
            files += places
            for place in places { Task { await read(place) } }
        }
        .fullScreenCover(isPresented: $showCamera) { CameraPicker { image in add { await PhotoReducer.shared.reduce(image) } }.ignoresSafeArea() }
        .fileImporter(isPresented: $showFiles, allowedContentTypes: PastedFiles.files(pdf: workspace.takesPDF)) { result in
            guard case .success(let url) = result else { return }
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            if SharedInbox.isTooLarge(url) { error = SharedInbox.tooLarge; return }
            guard let data = try? Data(contentsOf: url) else { error = String(localized: "Couldn't read that file."); return }
            add(data, name: url.lastPathComponent)
        }
    }

    // MARK: Where it runs

    private var place: some View {
        VStack(spacing: 0) {
            projectRow
            if !agents.isEmpty {
                Divider().overlay(Color.hairline).padding(.leading, typeSize.isAccessibilitySize ? 16 : 56)
                agentRow
                if let modelAgent, project != nil {
                    Divider().overlay(Color.hairline).padding(.leading, typeSize.isAccessibilitySize ? 16 : 56)
                    modelRow(modelAgent)
                }
            } else if agentsFailed {
                Divider().overlay(Color.hairline).padding(.leading, 16)
                Button { Task { await loadAgents() } } label: {
                    Label("Couldn't load agents. Try again.", systemImage: "arrow.clockwise")
                        .font(.subheadline).foregroundStyle(Color.textSecondary)
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .padding(.horizontal, 16).padding(.vertical, 4)
                        .contentShape(.rect)
                }
                .buttonStyle(.plain)
            }
        }
        .cardSurface()
        .disabled(working)
    }

    private var projectRow: some View {
        let choices = workspace.projects
        let fixed = choices.count == 1 && project != nil
        return Menu {
            ForEach(choices) { item in
                Button { project = item; Haptics.selection() } label: {
                    if item.id == project?.id { Label(item.name, systemImage: "checkmark") } else { Text(item.name) }
                    if let folder = item.workingDirectory { Text(verbatim: Self.short(folder)) }
                }
            }
        } label: {
            PlaceRow(name: project?.name ?? String(localized: "Choose a project"), detail: project?.workingDirectory.map(Self.short), picks: !fixed) {
                if let project { ProjectIcon(name: project.name, dataURL: project.iconDataUrl, size: 28) }
                else { Image(systemName: "folder").font(.title3).foregroundStyle(Color.attention) }
            }
        }
        .buttonStyle(.plain)
        .allowsHitTesting(!fixed)
        .accessibilityLabel(Text("Project"))
        .accessibilityValue(Text(verbatim: project?.name ?? String(localized: "None chosen")))
        .accessibilityRemoveTraits(fixed ? .isButton : [])
    }

    private var agentRow: some View {
        Menu {
            agentChoice(nil, name: String(localized: "Project default"))
            ForEach(agents) { agentChoice($0.id, name: $0.name) }
        } label: {
            PlaceRow(name: agent?.name ?? String(localized: "Project default"), detail: String(localized: "Agent"), picks: true) {
                if let agent, let harness = Harness(agent.id) ?? Harness(name: agent.name) { HarnessMark(harness, size: 22) }
                else { Image(systemName: "terminal").font(.body).foregroundStyle(Color.textMuted) }
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text("Agent"))
        .accessibilityValue(Text(verbatim: agent?.name ?? String(localized: "Project default")))
    }

    private func modelRow(_ agentID: String) -> some View {
        Button { pickingModel = true } label: {
            PlaceRow(name: model?.name ?? String(localized: "Agent default"), detail: String(localized: "Model"), picks: true) {
                Image(systemName: "cpu").font(.body).foregroundStyle(Color.textMuted)
            }
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel(Text("Model"))
        .accessibilityValue(Text(verbatim: model?.name ?? String(localized: "Agent default")))
        .sheet(isPresented: $pickingModel) {
            ModelPicker(agent: agents.first { $0.id == agentID }?.name ?? AgentName.display(agentID), current: model?.id, offersDefault: true,
                        locked: workspace.canControl ? nil : String(localized: "Waiting for your computer.")) {
                guard let project else { return nil }
                return try await workspace.models(projectID: project.id, agentID: agentID)
            } choose: { model = $0 }
        }
    }

    private func agentChoice(_ id: String?, name: String) -> some View {
        Button { agentID = id; Haptics.selection() } label: {
            if id == agentID { Label(name, systemImage: "checkmark") } else { Text(verbatim: name) }
        }
    }

    /// "/Users/me/Projects/app" as "~/Projects/app".
    nonisolated static func short(_ folder: String) -> String {
        folder.replacing(/^\/(Users|home)\/[^\/]+(?=\/|$)/, with: "~")
    }

    // MARK: What to do

    private var composer: some View {
        VStack(spacing: 8) {
            if filesRefused {
                HStack(spacing: 10) {
                    Text("Files can't be sent over this pairing. Pair with a phone code to send them, or start without them.")
                        .font(.footnote).foregroundStyle(Color.textSecondary)
                    Spacer(minLength: 0)
                    Button("Remove files") { files = [] }
                        .font(.footnote.weight(.semibold)).frame(minHeight: 44)
                }
                .padding(.horizontal, 14)
            }
            if let error { ErrorStrip(message: error) { self.error = nil } }
            if !workspace.canControl {
                Label("Waiting for your computer. What you type is kept.", systemImage: "bolt.horizontal")
                    .font(.footnote).foregroundStyle(Color.textMuted)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 14)
            }
            VStack(spacing: 0) {
                if !files.isEmpty { fileStrip }
                // One that can't go holds Start back, so it says why.
                if let failure = files.lazy.compactMap(\.error).first {
                    Text(verbatim: failure)
                        .font(.footnote)
                        .foregroundStyle(Color.failure)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 12)
                        .padding(.top, 6)
                }
                if planning || skill != nil {
                    SelectedOptions(planning: planning, skill: skill, inset: 8) { planning = false } removeSkill: { skill = nil }
                        .disabled(working)
                }
                let prompt = agent.map { String(localized: "What should \($0.name) do?") } ?? String(localized: "What should the agent do?")
                TextField(prompt, text: $message, prompt: Text(prompt).foregroundStyle(Color.textTertiary), axis: .vertical)
                    .font(.body)
                    .lineLimit(typeSize.isAccessibilitySize ? 1...3 : 2...8)
                    .focused($writing)
                    // Each new word rewrites the end of the message, so it isn't typed into meanwhile.
                    .disabled(dictation.isActive || working)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 10)
                    .accessibilityLabel(Text("Message"))
                HStack(spacing: 0) {
                    if !dictation.isActive { addMenu }
                    Spacer(minLength: 0)
                    if dictation.isActive { dictationControls } else { micButton; startButton }
                }
                .dynamicTypeSize(...DynamicTypeSize.xxLarge)
            }
            .padding(5)
            .glassSurface(cornerRadius: 27)
            .onDrop(of: PastedFiles.types, isTargeted: nil) { providers in
                guard workspace.canAttach, !working else { return false }
                add(providers)
                return true
            }
        }
        .padding(.horizontal, WorkspaceLayout.gutter)
        .padding(.bottom, 8)
        .frame(maxWidth: 760)
        .frame(maxWidth: .infinity)
    }

    private var fileStrip: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(Array(files.enumerated()), id: \.element.id) { index, file in
                    let label = file.isImage ? String(localized: "Photo \(index + 1)") : file.name
                    tile(file)
                        .accessibilityElement(children: .contain)
                        .accessibilityLabel(Text(verbatim: label))
                        .overlay(alignment: .topTrailing) {
                            Button { files.removeAll { $0.id == file.id } } label: {
                                Image(systemName: "xmark").font(.caption2.weight(.bold)).foregroundStyle(Color.screen)
                                    .frame(width: 22, height: 22).background(Color.textPrimary, in: .circle)
                                    .frame(width: 44, height: 44, alignment: .topTrailing).contentShape(.rect)
                            }
                            .buttonStyle(.plain)
                            .padding(4)
                            .accessibilityLabel(Text("Remove \(label)"))
                        }
                }
            }
            .padding(.horizontal, 8)
            .padding(.top, 8)
        }
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .disabled(working)
    }

    @ViewBuilder private func tile(_ photo: PendingAttachment) -> some View {
        Group {
            if !photo.isImage {
                VStack(spacing: 4) {
                    Image(systemName: FileKind.of(photo.name).symbol).font(.title3)
                    Text(verbatim: photo.name).font(.caption2).lineLimit(1).truncationMode(.middle)
                }
                .foregroundStyle(Color.textSecondary)
                .padding(6)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Color.subtle)
            } else if let preview = photo.preview {
                Image(uiImage: preview).resizable().scaledToFill()
            } else if photo.reading {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.subtle)
                    .accessibilityLabel(Text("Loading photo"))
            } else {
                Button { Task { await read(photo) } } label: {
                    Image(systemName: "arrow.clockwise").font(.body.weight(.semibold)).foregroundStyle(Color.failure)
                        .frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.failureBackground).contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(Text("Couldn't read that photo. Try again."))
            }
        }
        .frame(width: 64, height: 64)
        .clipShape(.rect(cornerRadius: 12, style: .continuous))
        .overlay {
            if photo.error != nil { RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Color.failure, lineWidth: 1.5) }
        }
    }

    /// Says why instead of dropping what there's no place for.
    private func hasRoom() -> Bool {
        if room <= 0 { error = String(localized: "A message can carry \(ComposerView.maxFiles) files.") }
        return room > 0
    }

    private var addMenu: some View {
        Menu {
            if workspace.canAttach, room <= 0 {
                Text("A message can carry \(ComposerView.maxFiles) files.")
            } else if workspace.canAttach {
                Button("Photo library", systemImage: "photo.on.rectangle") { showPhotos = true }
                if UIImagePickerController.isSourceTypeAvailable(.camera) {
                    Button("Take photo", systemImage: "camera") { showCamera = true }
                }
                Button(workspace.takesPDF ? "File" : "Text file", systemImage: "doc.text") { showFiles = true }
                if UIPasteboard.general.hasImages {
                    Button("Paste image", systemImage: "doc.on.clipboard") { add(UIPasteboard.general.itemProviders) }
                }
            }
            if !skills.isEmpty { Button("Skill", systemImage: "wand.and.stars") { pickingSkill = true } }
            Toggle(isOn: $planning) { Label("Plan first", systemImage: "list.bullet.clipboard") }
        } label: {
            Image(systemName: "plus").font(.title3.weight(.medium)).foregroundStyle(Color.textPrimary)
                .frame(width: 44, height: 44).contentShape(.rect)
        }
        .disabled(working)
        .accessibilityLabel(Text("Add to message"))
    }

    private var micButton: some View {
        Button {
            dictationBase = message
            writing = false
            Task { await dictation.start() }
        } label: {
            Image(systemName: "mic").font(.title3).frame(width: 36, height: 36).foregroundStyle(Color.textPrimary)
        }
        .buttonStyle(ComposerButtonStyle())
        .disabled(working)
        .accessibilityLabel(Text("Dictate"))
        .accessibilityHint(Text("Transcribed on this device. The words go in the message box; nothing is sent."))
    }

    private var startButton: some View {
        Button { Task { await start() } } label: {
            Group {
                if working { ProgressView().tint(Color.primaryText) } else { Image(systemName: "arrow.up").font(.body.weight(.bold)) }
            }
            .frame(width: 36, height: 36)
            .foregroundStyle(canStart ? Color.screen : Color.textMuted)
            .background(canStart ? Color.textPrimary : Color.subtleStrong, in: .circle)
        }
        .buttonStyle(ComposerButtonStyle())
        .hoverEffect(.lift)
        .keyboardShortcut(.return, modifiers: .command)
        .disabled(!canStart)
        .accessibilityLabel(Text("Start conversation"))
        .accessibilityHint(project == nil ? Text("Choose a project first.") : Text(""))
    }

    private var dictationControls: some View {
        DictationControls(dictation: dictation, discard: { message = dictationBase }, done: { writing = true })
    }

    private func keepFiles() {
        guard onDiscard == nil, !started else { return }
        DraftFiles.save(files, skill: skill, unconfirmed: nil, for: Drafts.newThread(in: project?.id))
    }

    private func restoreFiles() {
        let kept = DraftFiles.load(Drafts.newThread(in: project?.id))
        // None of these has been sent anywhere, which is as it should be here.
        files = kept.files.map { file in
            var file = file
            file.uploaded = nil
            file.error = nil
            file.waiting = false
            return file
        }
        skill = kept.draft.skill
    }

    private func add(_ reduce: @escaping () async -> PhotoReducer.Photo?) {
        guard hasRoom() else { return }
        let photo = PendingAttachment(name: "", mimeType: "image/jpeg", data: Data(), preview: nil, reading: true)
        files.append(photo)
        Task {
            let reduced = await reduce()
            change(photo.id) { $0.fill(with: reduced) }
        }
    }

    private func add(_ data: Data, name: String) {
        guard hasRoom() else { return }
        // Which agent takes it is known once the conversation is made; `start` looks again then.
        if let refusal = workspace.refusal(size: data.count, mimeType: PastedFiles.mimeType(name), direct: false) { error = refusal; return }
        files.append(PendingAttachment(name: name, mimeType: PastedFiles.mimeType(name), data: data))
    }

    private func add(_ providers: [NSItemProvider]) {
        for provider in providers {
            Task {
                switch await PastedFiles.read(provider) {
                case .image(let image): add { await PhotoReducer.shared.reduce(image) }
                case .file(let data, let name): add(data, name: name)
                case .tooLarge: error = SharedInbox.tooLarge
                case nil: error = String(localized: "Capsule can take pictures, PDFs and text files here.")
                }
            }
        }
    }

    /// Loads a picked photo into the place it holds.
    private func read(_ place: PendingAttachment) async {
        change(place.id) { $0.reading = true; $0.error = nil }
        let photo = await place.fetched()
        change(place.id) { $0.fill(with: photo) }
    }

    private func change(_ id: UUID, _ change: (inout PendingAttachment) -> Void) {
        if let index = files.firstIndex(where: { $0.id == id }) { change(&files[index]) }
    }

    private func loadAgents() async {
        do {
            let loaded = try await workspace.agents()
            guard !Task.isCancelled else { return }
            agents = loaded
            agentsFailed = false
        } catch {
            // Without a connection there's nothing to try yet; it loads when there is.
            if !Task.isCancelled { agentsFailed = workspace.isConnected }
        }
    }

    private func start() async {
        guard let project, !filesRefused else { return }
        // A shared file came before anything was known about this computer.
        if let refusal = files.lazy.compactMap({ workspace.refusal(size: $0.data.count, mimeType: $0.mimeType, direct: false) }).first {
            error = refusal
            Haptics.warning()
            return
        }
        working = true
        error = nil
        defer { working = false }
        let thread: ChatThread
        do {
            thread = try await workspace.createThread(in: project.id, agentID: agentID)
        } catch {
            // Trying again finds the conversation if the computer did make it.
            self.error = error.localizedDescription
            Haptics.warning()
            return
        }
        started = true
        let model = workspace.model(for: thread.id)
        do {
            // Before the message, which must not go to another model, or as anything but a plan.
            if let chosen = self.model { try await workspace.setModel(chosen.id, threadID: thread.id, agentID: modelAgent) }
            for index in files.indices {
                guard let refusal = workspace.refusal(size: files[index].data.count, mimeType: files[index].mimeType, direct: thread.isDirect) else { continue }
                files[index].error = refusal
                throw RemoteError(message: refusal)
            }
            let detail = planning ? try await workspace.setPlanning(true, threadID: thread.id) : nil
            func upload(_ index: Int) async throws -> MessageAttachment {
                let file = files[index]
                let stored = try await workspace.upload(file.data, name: file.isImage ? "Photo \(index + 1).jpg" : file.name, mimeType: file.mimeType, threadID: thread.id)
                files[index].uploaded = stored
                return stored
            }
            for index in files.indices { _ = try await upload(index) }
            try await Uploads.send(Array(files.indices), stored: files.compactMap(\.uploaded), forget: {
                for index in files.indices { files[index].uploaded = nil }
            }, upload: upload) { stored in
                model.willSend(trimmed, typed: message, files: files, skillID: skill?.id)
                try await workspace.send(trimmed, to: model, skillID: skill?.id, attachments: stored)
            }
            model.didSend()
            if let detail { model.sendError = detail }
            if let skill, !workspace.isSample { RecentSkills.record(skill.id) }
            Haptics.success()
        } catch {
            Haptics.warning()
            // The conversation exists: it opens with everything still to send in its message box, and why.
            model.draft = message
            model.skill = skill
            model.attachments = files.enumerated().map { index, file in
                var file = file
                file.name = file.isImage ? "Photo \(index + 1).jpg" : file.name
                file.waiting = file.uploaded == nil && file.error == nil
                return file
            }
            model.sendFailed(error)
        }
        if onDiscard == nil {
            Drafts.save("", for: Drafts.newThread(in: project.id))
            DraftFiles.remove(Drafts.newThread(in: project.id))
        }
        onCreated(thread)
        dismiss()
    }
}

private struct SkillSource: Equatable { let projectID: String?; let connected: Bool }

/// One line of where a conversation runs: a mark, a name, and what it is.
private struct PlaceRow<Mark: View>: View {
    let name: String
    let detail: String?
    /// Whether tapping it offers a choice.
    let picks: Bool
    @ViewBuilder let mark: Mark
    /// The project's icon grows this much, so both names start on one line at every text size.
    @ScaledMetric(relativeTo: .footnote) private var scale: CGFloat = 1

    var body: some View {
        HStack(spacing: 12) {
            mark.frame(width: 28 * max(1, min(scale, 1.8))).frame(minHeight: 28)
            VStack(alignment: .leading, spacing: 1) {
                Text(verbatim: name).font(.body.weight(.medium)).foregroundStyle(Color.textPrimary).lineLimit(2)
                if let detail { Text(verbatim: detail).font(.footnote).foregroundStyle(Color.textMuted).lineLimit(1).truncationMode(.head) }
            }
            .multilineTextAlignment(.leading)
            Spacer(minLength: 0)
            if picks { Image(systemName: "chevron.up.chevron.down").font(.footnote.weight(.semibold)).foregroundStyle(Color.textMuted) }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .frame(minHeight: 60)
        .contentShape(.rect)
    }
}
