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
    /// Photos picked here or shared from another app, sent with the first message.
    @State private var photos: [PendingAttachment]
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
    /// Made on an earlier try whose message didn't go; trying again sends there instead of making another.
    @State private var created: ChatThread?
    @State private var confirmDiscard = false
    @State private var showPhotos = false
    @State private var showCamera = false
    @State private var picked: [PhotosPickerItem] = []
    @State private var dictation = Dictation()
    /// The message as it was when dictation started; heard words go after it.
    @State private var dictationBase = ""
    @FocusState private var writing: Bool

    static let maxPhotos = 4
    private var photosRefused: Bool { !photos.isEmpty && workspace.canControl && !workspace.canAttach }
    private var trimmed: String { message.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var canStart: Bool {
        project != nil && workspace.canControl && !working && !photosRefused && !dictation.isActive
            && !photos.blockStarting && (!trimmed.isEmpty || !photos.isEmpty)
    }
    private var agent: AgentInfo? { agents.first { $0.id == agentID } }

    init(project: Project?, message: String = "", images: [Data] = [], onDiscard: (() -> Void)? = nil, onKeep: ((String) -> Void)? = nil,
         onCreated: @escaping (ChatThread) -> Void) {
        _project = State(initialValue: project)
        _message = State(initialValue: message)
        _photos = State(initialValue: images.map { data in
            PendingAttachment(name: "", mimeType: "image/jpeg", data: data, preview: UIImage(data: data)?.scaledDown(toLongSide: 240))
        })
        self.onDiscard = onDiscard
        self.onKeep = onKeep
        self.onCreated = onCreated
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    place
                    Text("Supervised permissions. Change them on your computer.")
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
            if onDiscard == nil, message.isEmpty { message = Drafts.load(Drafts.newThread(in: project?.id)) }
        }
        .onChange(of: message) { if onDiscard == nil { Drafts.save(message, for: Drafts.newThread(in: project?.id)) } }
        .onChange(of: project?.id) { old, new in if onDiscard == nil { message = Drafts.moveNewThread(message, from: old, to: new) } }
        // A share asks first; anything else is kept as a draft.
        .interactiveDismissDisabled(working || onDiscard != nil)
        .task(id: workspace.isConnected) { await loadAgents() }
        .onChange(of: dictation.transcript) { _, heard in
            if !heard.isEmpty { message = Dictation.joined(dictationBase, heard) }
        }
        .onChange(of: dictation.state) { _, state in
            if case .failed(let reason) = state { error = reason }
        }
        .onDisappear { if dictation.isActive { Task { await dictation.stop() } } }
        .photosPicker(isPresented: $showPhotos, selection: $picked, maxSelectionCount: max(1, Self.maxPhotos - photos.count),
                      selectionBehavior: .ordered, matching: .images)
        .onChange(of: picked) { _, items in
            guard !items.isEmpty else { return }
            picked = []
            // Their places are taken at once, in the order picked; Start waits for them.
            let places = PendingAttachment.places(for: items, room: Self.maxPhotos - photos.count)
            photos += places
            for place in places { Task { await read(place) } }
        }
        .fullScreenCover(isPresented: $showCamera) { CameraPicker { add($0) }.ignoresSafeArea() }
    }

    // MARK: Where it runs

    private var place: some View {
        VStack(spacing: 0) {
            projectRow
            if !agents.isEmpty {
                Divider().overlay(Color.hairline).padding(.leading, typeSize.isAccessibilitySize ? 16 : 56)
                agentRow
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
        .background(Color.card, in: .rect(cornerRadius: 26, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 26, style: .continuous).strokeBorder(Color.hairline, lineWidth: 0.5))
        // The conversation exists once a first try made it; its place can't change.
        .disabled(created != nil || working)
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
            if photosRefused {
                HStack(spacing: 10) {
                    Text("Photos can't be sent over this pairing. Pair with a phone code to send them, or start without them.")
                        .font(.footnote).foregroundStyle(Color.textSecondary)
                    Spacer(minLength: 0)
                    Button("Remove photos") { photos = [] }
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
                if !photos.isEmpty { photoStrip }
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
                    if !dictation.isActive, workspace.canAttach { addMenu }
                    Spacer(minLength: 0)
                    if dictation.isActive { dictationControls } else { micButton; startButton }
                }
                .dynamicTypeSize(...DynamicTypeSize.xxLarge)
            }
            .padding(5)
            .glassSurface(cornerRadius: 27)
        }
        .padding(.horizontal, WorkspaceLayout.gutter)
        .padding(.bottom, 8)
        .frame(maxWidth: 760)
        .frame(maxWidth: .infinity)
    }

    private var photoStrip: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(Array(photos.enumerated()), id: \.element.id) { index, photo in
                    photoTile(photo)
                        .accessibilityElement(children: .contain)
                        .accessibilityLabel(Text("Photo \(index + 1)"))
                        .overlay(alignment: .topTrailing) {
                            Button { photos.removeAll { $0.id == photo.id } } label: {
                                Image(systemName: "xmark").font(.caption2.weight(.bold)).foregroundStyle(Color.screen)
                                    .frame(width: 22, height: 22).background(Color.textPrimary, in: .circle)
                                    .frame(width: 44, height: 44, alignment: .topTrailing).contentShape(.rect)
                            }
                            .buttonStyle(.plain)
                            .padding(4)
                            .accessibilityLabel(Text("Remove photo \(index + 1)"))
                        }
                }
            }
            .padding(.horizontal, 8)
            .padding(.top, 8)
        }
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .disabled(working)
    }

    @ViewBuilder private func photoTile(_ photo: PendingAttachment) -> some View {
        Group {
            if let preview = photo.preview {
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
    }

    private var addMenu: some View {
        Menu {
            if photos.count >= Self.maxPhotos {
                Text("A new conversation can start with \(Self.maxPhotos) photos.")
            } else {
                Button("Photo library", systemImage: "photo.on.rectangle") { showPhotos = true }
                if UIImagePickerController.isSourceTypeAvailable(.camera) {
                    Button("Take photo", systemImage: "camera") { showCamera = true }
                }
            }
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
        .accessibilityLabel(created == nil ? Text("Start conversation") : Text("Send"))
        .accessibilityHint(project == nil ? Text("Choose a project first.") : Text(""))
    }

    private var dictationControls: some View {
        DictationControls(dictation: dictation, discard: { message = dictationBase }, done: { writing = true })
    }

    private func add(_ image: UIImage) {
        guard photos.count < Self.maxPhotos else { return }
        var photo = PendingAttachment(name: "", mimeType: "image/jpeg", data: Data(), preview: nil)
        photo.fill(with: image)
        photos.append(photo)
    }

    /// Loads a picked photo into the place it holds.
    private func read(_ place: PendingAttachment) async {
        change(place.id) { $0.reading = true; $0.error = nil }
        let data = try? await place.picked?.loadTransferable(type: Data.self)
        change(place.id) { $0.fill(with: data.flatMap(UIImage.init(data:))) }
    }

    private func change(_ id: UUID, _ change: (inout PendingAttachment) -> Void) {
        if let index = photos.firstIndex(where: { $0.id == id }) { change(&photos[index]) }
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
        guard let project, !photosRefused else { return }
        working = true
        error = nil
        defer { working = false }
        do {
            let thread: ChatThread
            if let created { thread = created } else {
                thread = try await workspace.createThread(in: project.id, agentID: agentID)
                created = thread
            }
            let model = workspace.model(for: thread.id)
            do {
                func upload(_ index: Int) async throws -> MessageAttachment {
                    let stored = try await workspace.upload(photos[index].data, name: "Photo \(index + 1).jpg", mimeType: "image/jpeg", threadID: thread.id)
                    photos[index].uploaded = stored
                    return stored
                }
                // One already up from an earlier try stays there.
                for index in photos.indices where photos[index].uploaded == nil { _ = try await upload(index) }
                try await Uploads.send(Array(photos.indices), stored: photos.compactMap(\.uploaded), forget: {
                    for index in photos.indices { photos[index].uploaded = nil }
                }, upload: upload) { files in
                    try await workspace.send(message.trimmingCharacters(in: .whitespacesAndNewlines), to: model, attachments: files)
                }
                Haptics.success()
            } catch {
                Haptics.warning()
                guard photos.isEmpty else {
                    // Photos live only here: stay, so they can be sent again.
                    self.error = String(localized: "The conversation is in your list, but the message didn't go. \(error.localizedDescription)")
                    return
                }
                // The thread exists; open it with the message still to send, and why.
                model.draft = message
                model.sendError = error.localizedDescription
            }
            if onDiscard == nil { Drafts.save("", for: Drafts.newThread(in: project.id)) }
            onCreated(thread)
            dismiss()
        } catch {
            self.error = error.localizedDescription
            Haptics.warning()
        }
    }
}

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
