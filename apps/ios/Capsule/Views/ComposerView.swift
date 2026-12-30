import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

/*
 * The message box, floating over the transcript. With a control pairing it
 * sends; while a turn runs, Stop stands beside Send — the computer runs one
 * turn per thread, so the send button adds to that turn or queues behind it,
 * as the computer's setting says. The box stays editable while the
 * connection comes back; only Send waits for it, and nothing typed is sent
 * on its own once it returns. Without control it says so plainly instead of
 * offering a box that would fail. Drafts are kept per thread.
 */
struct ComposerView: View {
    @Environment(Workspace.self) private var workspace
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Bindable var model: ThreadModel
    let onSent: () -> Void
    @State private var stopping = false
    @State private var stopAsked: (runID: String, at: Date)?
    @State private var confirmForceStop = false
    @State private var changingPlan = false
    /// When Send and Stop last traded places.
    @State private var controlsChanged = Date.distantPast
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var pickingSkill = false
    @State private var pickingModel = false
    @State private var skills: [SkillInfo] = []
    @State private var skillsFailed = false
    @State private var removed: UndoToast.Action?
    @State private var photoItems: [PhotosPickerItem] = []
    @State private var showPhotos = false
    @State private var showCamera = false
    @State private var showFiles = false
    @State private var dictation = Dictation()
    /// The draft as it was when dictation started; heard words go after it.
    @State private var dictationBase = ""
    @State private var commands: [AgentCommandInfo] = []
    /// Project files matching the name after "@".
    @State private var files: [FileEntry] = []
    /// Something is being dragged over the box.
    @State private var dropping = false
    @FocusState private var focused: Bool

    private var text: String {
        get { model.draft }
        nonmutating set { model.draft = newValue }
    }
    private var error: String? {
        get { model.sendError }
        nonmutating set { model.sendError = newValue }
    }

    /// Kept with the thread, like the text: leaving it and coming back finds them again.
    private var attachments: [PendingAttachment] {
        get { model.attachments }
        nonmutating set { model.attachments = newValue }
    }
    private var skill: SkillInfo? {
        get { model.skill }
        nonmutating set { model.skill = newValue }
    }

    /// The agent this thread talks to; its mark sits in the composer.
    private var harness: Harness? {
        workspace.thread(model.threadID).flatMap { Harness($0.harnessId ?? $0.agentId) }
    }

    private var planning: Bool { workspace.thread(model.threadID)?.isPlanning == true }

    /// Text after a leading "/", which searches skills instead of being sent.
    private var skillQuery: String? {
        guard model.editing == nil, text.hasPrefix("/"), !text.contains(" "), !text.contains("\n") else { return nil }
        return String(text.dropFirst())
    }

    private func matchingSkills(_ query: String) -> [SkillInfo] {
        Array(SkillSearch.rank(skills, query: query, recent: RecentSkills.load()).prefix(6))
    }

    /// The agent's own commands that start with what follows "/".
    private func matchingCommands(_ query: String) -> [AgentCommandInfo] {
        let q = query.lowercased()
        return Array(commands.filter { q.isEmpty || $0.name.lowercased().hasPrefix(q) }.prefix(6))
    }
    private var trimmed: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var fileQuery: String? { dictation.isActive ? nil : FileMention.query(in: text) }

    var body: some View {
        VStack(spacing: 8) {
            if let error {
                ErrorStrip(message: error) { self.error = nil }
            }
            UndoToast(action: $removed, failed: { error = $0.localizedDescription })
            if workspace.mayControl {
                VStack(spacing: 0) {
                    if let goal = workspace.thread(model.threadID)?.shownGoal {
                        GoalStrip(goal: goal, model: model, error: $model.sendError)
                    }
                    if let live = model.liveRun, stopAsked?.runID == live.id { ignoredStopStrip(live) }
                    if !model.followUps.queue.isEmpty {
                        QueueStrip(model: model, error: $model.sendError, removed: offerBack) { item in
                            model.beginEditing(item)
                            focused = true
                        }
                    }
                    if fileQuery != nil, !files.isEmpty {
                        FileSuggestions(files: files) { file in
                            text = FileMention.complete(text, with: file.path)
                            files = []
                            focused = true
                            Haptics.selection()
                        }
                    }
                    if let query = skillQuery, !matchingSkills(query).isEmpty || !matchingCommands(query).isEmpty {
                        SkillSuggestions(skills: matchingSkills(query), commands: matchingCommands(query)) { picked in
                            skill = picked
                            if !workspace.isSample { RecentSkills.record(picked.id) }
                            text = ""
                            Haptics.selection()
                        } pickCommand: { command in
                            // The command goes in the message itself; the agent runs it when it's sent.
                            text = "/\(command.name) "
                            focused = true
                            Haptics.selection()
                        }
                    }
                    if model.editing != nil {
                        // The message keeps its own files and skill, so the box's wait out of the way.
                        editingChip
                    } else {
                        if !attachments.isEmpty {
                            PendingStrip(items: $model.attachments) { item in Task { await retry(item) } }
                        }
                        if planning || skill != nil {
                            SelectedOptions(planning: planning, skill: skill, inset: 12, planLocked: changingPlan) {
                                Task { await togglePlan() }
                            } removeSkill: { skill = nil }
                        }
                    }
                    field
                }
                .glassSurface(cornerRadius: 27)
                .overlay {
                    if dropping { RoundedRectangle(cornerRadius: 27, style: .continuous).strokeBorder(Color.textSecondary, lineWidth: 2) }
                }
                .onDrop(of: PastedFiles.types, isTargeted: $dropping) { providers in
                    guard workspace.canAttach, model.editing == nil else { return false }
                    add(providers)
                    return true
                }
                .sheet(isPresented: $pickingSkill) { SkillPicker(skills: skills, selection: $model.skill) }
                .sheet(isPresented: $pickingModel) { ThreadModelPicker(threadID: model.threadID) }
            } else {
                readOnly
            }
        }
        .padding(.horizontal, WorkspaceLayout.gutter)
        .padding(.bottom, 8)
        .frame(maxWidth: 760)
        .frame(maxWidth: .infinity)
        .animation(reduceMotion ? nil : .snappy(duration: 0.25), value: model.liveRun?.id)
        .animation(reduceMotion ? nil : .snappy(duration: 0.25), value: model.followUps.queue.count)
        .animation(reduceMotion ? nil : .snappy(duration: 0.25), value: error)
        // Also on arrival: the insert may have been made before this box existed.
        .onChange(of: workspace.pendingInsert?.text, initial: true) { _, _ in
            // "Ask about this file" from the project view: add to the draft, never send.
            guard let insert = workspace.pendingInsert, insert.threadID == model.threadID else { return }
            workspace.pendingInsert = nil
            // An empty insert only focuses the box (after "Deny and reply").
            if !insert.text.isEmpty {
                if dictation.isActive {
                    dictationBase = Dictation.joined(dictationBase, insert.text)
                    text = Dictation.joined(dictationBase, dictation.transcript)
                    return
                }
                text = Dictation.joined(text, insert.text)
            }
            focused = true
        }
        .photosPicker(isPresented: $showPhotos, selection: $photoItems, maxSelectionCount: max(1, min(4, room)),
                      selectionBehavior: .ordered, matching: .images)
        .onChange(of: ready.map(\.id), initial: true) { _, waiting in if !waiting.isEmpty { uploadWaiting() } }
        .onChange(of: ControlsShown(runID: model.liveRun?.id, content: hasContent)) { _, _ in controlsChanged = .now }
        .onChange(of: photoItems) { _, items in
            guard !items.isEmpty else { return }
            photoItems = []
            // Their places are taken at once, in the order picked: a photo can take a while to
            // arrive from iCloud, and the message must not leave without it.
            let places = PendingAttachment.places(for: items, room: room)
            attachments += places
            for place in places { Task { await read(place) } }
        }
        .fullScreenCover(isPresented: $showCamera) {
            CameraPicker { image in Task { await attachPhoto { await PhotoReducer.shared.reduce(image) } } }.ignoresSafeArea()
        }
        .fileImporter(isPresented: $showFiles, allowedContentTypes: PastedFiles.files(pdf: workspace.takesPDF),
                      allowsMultipleSelection: false) { result in
            guard case .success(let urls) = result, let url = urls.first else { return }
            Task { await attachFile(url) }
        }
        .task(id: fileQuery) {
            guard let query = fileQuery, let thread = workspace.thread(model.threadID) else { files = []; return }
            // While the name is still being typed, only the last of it is looked for.
            try? await Task.sleep(for: .milliseconds(200))
            guard !Task.isCancelled else { return }
            let found = try? await workspace.searchFiles(projectID: thread.projectId, query: query, root: workspace.ownFolder(threadID: thread.id))
            guard !Task.isCancelled else { return }
            // One found by a line would lose it here, so the text stays as it was typed.
            files = Array((found ?? []).filter { !$0.isDirectory && $0.line == nil }.prefix(6))
        }
        .task(id: workspace.isConnected) {
            guard workspace.canControl else { return }
            await workspace.loadComposerSettings()
            await loadSkills()
            commands = await workspace.agentCommands(threadID: model.threadID)
            if workspace.canSetGoal(threadID: model.threadID), !commands.contains(where: { $0.name == "goal" }) {
                commands.insert(AgentCommandInfo(name: "goal", description: String(localized: "Keep working until something is true")), at: 0)
            }
        }
        .onChange(of: dictation.transcript) { _, heard in
            guard !heard.isEmpty else { return }
            text = Dictation.joined(dictationBase, heard)
        }
        .onChange(of: dictation.state) { _, state in
            if case .failed(let message) = state { error = message }
        }
        .onDisappear { if dictation.isActive { Task { await dictation.stop() } } }
    }

    private var field: some View {
        // Let the field use a full line when the surrounding controls would crowd it.
        let stacked = typeSize.isAccessibilitySize || dictation.isActive || text.contains("\n") || (queues && hasContent)
        let layout = stacked ? AnyLayout(VStackLayout(spacing: 0)) : AnyLayout(HStackLayout(alignment: .bottom, spacing: 0))
        return layout {
            if !stacked, model.editing == nil { addMenu }
            let placeholder = steers ? String(localized: "Add to this turn") : queues ? String(localized: "Add a follow-up") : harness.map { String(localized: "Reply to \($0.name)") } ?? String(localized: "Reply")
            TextField(placeholder, text: $model.draft, prompt: Text(placeholder).foregroundStyle(Color.textTertiary), axis: .vertical)
                .font(.body)
                .lineLimit(typeSize.isAccessibilitySize ? 1...3 : 1...8)
                .focused($focused)
                // Each new word rewrites the end of the message, so it isn't typed into meanwhile.
                .disabled(dictation.isActive)
                .padding(.horizontal, stacked ? 12 : 5)
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .accessibilityLabel(Text("Message"))
            HStack(spacing: 0) {
                if stacked {
                    if !dictation.isActive, model.editing == nil { addMenu }
                    Spacer(minLength: 0)
                }
                if dictation.isActive { dictationControls } else { actions }
            }
            .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        }
        .padding(5)
    }

    private var addMenu: some View {
        Menu {
            if workspace.canAttach, room <= 0 {
                Text("A message can carry \(Self.maxFiles) files.")
            } else if workspace.canAttach {
                Button("Photo library", systemImage: "photo.on.rectangle") { showPhotos = true }
                if UIImagePickerController.isSourceTypeAvailable(.camera) {
                    Button("Take photo", systemImage: "camera") { showCamera = true }
                }
                Button(workspace.takesPDF ? "File" : "Text file", systemImage: "doc.text") { showFiles = true }
                // Asking what kind of thing is there doesn't read it; iOS asks before that.
                if UIPasteboard.general.hasImages {
                    Button("Paste image", systemImage: "doc.on.clipboard") { add(UIPasteboard.general.itemProviders) }
                }
            }
            if !skills.isEmpty {
                Button("Skill", systemImage: "wand.and.stars") { pickingSkill = true }
            } else if skillsFailed {
                Button("Couldn't load skills. Try again.", systemImage: "arrow.clockwise") { Task { await loadSkills() } }
            }
            Toggle(isOn: Binding(get: { planning }, set: { _ in Task { await togglePlan() } })) {
                Label("Plan first", systemImage: "list.bullet.clipboard")
            }
            .disabled(changingPlan || !workspace.canControl)
            if let thread = workspace.thread(model.threadID), workspace.canChooseModel(thread) {
                Button { pickingModel = true } label: {
                    Label("Model", systemImage: "cpu")
                    if let name = workspace.modelName(of: thread) { Text(verbatim: name) }
                }
            }
        } label: {
            Image(systemName: "plus")
                .font(.title3.weight(.medium))
                .foregroundStyle(Color.textPrimary)
                .frame(width: 44, height: 44)
                .contentShape(.rect)
        }
        .accessibilityLabel(Text("Add to message"))
    }

    private var editingChip: some View {
        HStack {
            Button { model.endEditing() } label: { Chip(symbol: "pencil", text: Text("Editing queued message")) }
                .buttonStyle(ComposerButtonStyle())
                .disabled(model.isSending)
                .accessibilityLabel(Text("Editing queued message"))
                .accessibilityHint(Text("Stops editing. The queued message stays as it was."))
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 12)
    }

    @ViewBuilder private var dictationControls: some View {
        if let live = model.liveRun { stopButton(live) }
        DictationControls(dictation: dictation, discard: { text = dictationBase }, done: { focused = true })
    }

    @ViewBuilder private var actions: some View {
        Button {
            dictationBase = text
            focused = false
            Task {
                await dictation.start()
            }
        } label: {
            Image(systemName: "mic").font(.title3).frame(width: 36, height: 36)
                .foregroundStyle(Color.textPrimary)
        }
        .buttonStyle(ComposerButtonStyle())
        .hoverEffect(.highlight)
        .accessibilityLabel(Text("Dictate"))
        .accessibilityHint(Text("Transcribed on this device. The words go in the message box; nothing is sent."))
        if let live = model.liveRun { stopButton(live) }
        if !queues || hasContent { sendButton }
    }

    private var sendButton: some View {
        Button {
            Task { await send() }
        } label: {
            Group {
                if model.isSending { ProgressView().tint(Color.primaryText) }
                else {
                    // Waiting its turn looks different from going now.
                    Image(systemName: queues && !steers && model.editing == nil ? "text.line.first.and.arrowtriangle.forward" : "arrow.up").font(.body.weight(.bold))
                }
            }
            .frame(width: 36, height: 36)
            .foregroundStyle(canSend ? Color.screen : Color.textMuted)
            .background(canSend ? Color.textPrimary : Color.subtleStrong, in: .circle)
        }
        .buttonStyle(ComposerButtonStyle())
        .hoverEffect(.lift)
        .keyboardShortcut(.return, modifiers: .command)
        .disabled(!canSend)
        .contextMenu {
            // The way this message wouldn't go by itself, for this message only.
            if offersOther {
                if steers {
                    Button("Send after this turn", systemImage: "text.line.first.and.arrowtriangle.forward") { Task { await send(steering: false) } }
                } else {
                    Button("Send into this turn", systemImage: "arrow.turn.down.right") { Task { await send(steering: true) } }
                }
            }
        }
        .accessibilityLabel(model.editing != nil ? Text("Save queued message") : steers ? Text("Send into this turn") : queues ? Text("Queue") : Text("Send"))
        .accessibilityHint(!workspace.canControl ? Text("Waiting for your computer. What you type is kept.")
                           : model.editing != nil || !queues ? Text("")
                           : steers ? Text("The agent reads it at its next step. Touch and hold to queue it instead.")
                           : offersOther ? Text("Sends after the current turn finishes. Touch and hold to send it into this turn.")
                           : Text("Sends after the current turn finishes."))
    }

    /// This message could go into the running turn as well as wait behind it.
    private var offersOther: Bool {
        queues && model.editing == nil && workspace.canSteer(threadID: model.threadID)
            && (!hasContent || Workspace.isPlain(text, files: attachments.count, skillID: skill?.id))
    }
    /// What Send does with it, going by the computer's setting.
    private var steers: Bool { offersOther && workspace.steersByDefault }

    /// While a turn runs, the button queues the message behind it instead.
    private var queues: Bool { model.liveRun != nil }
    private var hasContent: Bool {
        if let editing = model.editing { return !trimmed.isEmpty || editing.item.attachments?.isEmpty == false }
        return !trimmed.isEmpty || !attachments.isEmpty
    }
    private var canSend: Bool {
        workspace.canControl && hasContent && !model.isSending && (model.editing != nil || !attachments.blockSending)
    }

    /// Pasted or dropped pictures and text files take their places like picked ones do.
    private func add(_ providers: [NSItemProvider]) {
        for provider in providers {
            guard room > 0 else { error = String(localized: "A message can carry \(Self.maxFiles) files."); return }
            Task {
                switch await PastedFiles.read(provider) {
                case .image(let image): await attachPhoto { await PhotoReducer.shared.reduce(image) }
                case .file(let data, let name): await upload(data, name: name, mimeType: PastedFiles.mimeType(name), preview: nil)
                case .tooLarge: error = SharedInbox.tooLarge
                case nil: error = String(localized: "Capsule can take pictures, PDFs and text files here.")
                }
            }
        }
    }

    /// Its place is taken before it's made smaller, so the message waits for it.
    private func attachPhoto(_ reduce: () async -> PhotoReducer.Photo?) async {
        guard room > 0 else { error = String(localized: "A message can carry \(Self.maxFiles) files."); return }
        let place = PendingAttachment(name: PendingAttachment.photoName(), mimeType: "image/jpeg", data: Data(), preview: nil, reading: true)
        attachments.append(place)
        await fill(place, with: reduce())
    }

    /// Loads a picked photo into the place it holds.
    private func read(_ place: PendingAttachment) async {
        updateAttachment(place.id) { $0.reading = true; $0.error = nil }
        await fill(place, with: place.fetched())
    }

    private func fill(_ place: PendingAttachment, with photo: PhotoReducer.Photo?) async {
        updateAttachment(place.id) { $0.fill(with: photo) }
        // Taken off meanwhile, or unreadable: nothing to send up.
        guard let photo = attachments.first(where: { $0.id == place.id }), photo.error == nil else { return }
        await upload(photo)
    }

    private func retry(_ item: PendingAttachment) async {
        if item.data.isEmpty, item.picked != nil { await read(item) } else { await upload(item) }
    }

    private func loadSkills() async {
        guard let projectID = workspace.thread(model.threadID)?.projectId else { return }
        let loaded = await workspace.skills(projectID: projectID, threadID: model.threadID)
        guard !Task.isCancelled else { return }
        // A failed reload keeps the ones already here.
        if let loaded { skills = loaded }
        skillsFailed = loaded == nil && workspace.isConnected
    }

    /// A message taken off the queue comes back with Undo.
    private func offerBack(_ item: QueuedPrompt, from index: Int) {
        let files = item.attachments?.isEmpty == false
        // Nothing left to change; what was being written before comes back.
        if model.editing?.item.id == item.id { model.endEditing() }
        removed = UndoToast.Action(label: "Removed from the queue") {
            do {
                // With no turn to wait behind it would be sent at once, which Undo doesn't ask for.
                guard model.liveRun != nil else { throw RemoteError(message: String(localized: "The turn has ended.")) }
                try await workspace.requeue(item, at: index, in: model)
            } catch {
                // It went back in, only not to its old place.
                guard !model.followUps.queue.contains(where: { $0.content == item.content }) else { throw error }
                text = text.isEmpty ? item.content : text + "\n" + item.content
                throw RemoteError(message: files ? String(localized: "Couldn't put it back in the queue. Its text is in the message box; attach its files again.")
                                                 : String(localized: "Couldn't put it back in the queue. Its text is in the message box."))
            }
        }
    }

    private func attachFile(_ url: URL) async {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        if SharedInbox.isTooLarge(url) { error = SharedInbox.tooLarge; return }
        guard let data = try? Data(contentsOf: url) else { error = String(localized: "Couldn't read that file."); return }
        await upload(data, name: url.lastPathComponent, mimeType: PastedFiles.mimeType(url.lastPathComponent), preview: nil)
    }

    /// The computer refuses a message with more than this.
    static let maxFiles = 8
    private var room: Int { Self.maxFiles - attachments.count }

    private func upload(_ data: Data, name: String, mimeType: String, preview: UIImage?) async {
        guard room > 0 else { error = String(localized: "A message can carry \(Self.maxFiles) files."); return }
        if let refusal = workspace.refusal(size: data.count, mimeType: mimeType, direct: isDirect) { error = refusal; return }
        let pending = PendingAttachment(name: name, mimeType: mimeType, data: data, preview: preview)
        attachments.append(pending)
        await upload(pending)
    }

    private var isDirect: Bool { workspace.thread(model.threadID)?.isDirect == true }

    private func upload(_ pending: PendingAttachment) async {
        // Its chip shows a failure, with a retry.
        if let refusal = workspace.refusal(size: pending.data.count, mimeType: pending.mimeType, direct: isDirect) {
            updateAttachment(pending.id) { $0.waiting = false; $0.error = refusal }
            return
        }
        guard workspace.isSample || workspace.canControl else {
            updateAttachment(pending.id) { $0.waiting = true; $0.error = nil }
            return
        }
        _ = try? await store(pending)
    }

    /// Files that can go up now: they were chosen with no connection, or not sent before the app was closed.
    private var ready: [PendingAttachment] { workspace.isSample || workspace.canControl ? attachments.filter(\.waiting) : [] }

    /// One after the other: they may have waited for a slow connection.
    private func uploadWaiting() {
        let files = ready
        for file in files { updateAttachment(file.id) { $0.waiting = false } }
        Task { for file in files where attachments.contains(where: { $0.id == file.id }) { await upload(file) } }
    }

    private func updateAttachment(_ id: UUID, _ change: (inout PendingAttachment) -> Void) {
        if let index = attachments.firstIndex(where: { $0.id == id }) { change(&attachments[index]) }
    }

    private func store(_ pending: PendingAttachment) async throws -> MessageAttachment {
        updateAttachment(pending.id) { $0.error = nil }
        do {
            let stored = try await workspace.upload(pending.data, name: pending.name, mimeType: pending.mimeType, threadID: model.threadID)
            updateAttachment(pending.id) { $0.uploaded = stored }
            return stored
        } catch {
            // The connection went, not the file: it goes up when it's back.
            let waits = !workspace.canControl
            updateAttachment(pending.id) { $0.waiting = waits; $0.error = waits ? nil : error.localizedDescription }
            throw error
        }
    }

    /// Only when Stop went unanswered: the turn's state is in the header and its step in the transcript.
    private func ignoredStopStrip(_ run: Run) -> some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            if ignoresStop(run, now: context.date) {
                HStack(spacing: 8) {
                    Text("Not responding to Stop")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Color.attention)
                    Spacer()
                    forceStopButton
                        .accessibilityHint(Text("Ends the agent running this turn on your computer."))
                }
                .padding(.leading, 16)
                .padding(.trailing, 8)
                .padding(.top, 8)
                .padding(.bottom, 2)
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .confirmationDialog("Force stop this turn?", isPresented: $confirmForceStop, titleVisibility: .visible) {
            Button("Force stop", role: .destructive) { Task { await forceStop(run) } }
        } message: {
            Text(workspace.thread(model.threadID)?.isDirect == true
                 ? "The agent didn't stop when asked. Force stop ends the agent's process."
                 : "The agent didn't stop when asked. Force stop closes the agent's session.")
        }
        .accessibilityElement(children: .contain)
    }

    /// Stands where Send does while a turn runs; quiet beside Queue once there's something to send.
    private func stopButton(_ run: Run) -> some View {
        let asked = stopping || stopAsked?.runID == run.id
        return Button {
            // Send was here a moment ago: a second tap meant for it must not stop the turn.
            guard ApprovalCard.accepts(tapAt: .now, arrived: controlsChanged) else { return }
            Task { await stop(run) }
        } label: {
            Group {
                if asked { ProgressView().controlSize(.small).tint(hasContent ? Color.textPrimary : Color.screen) }
                else { Image(systemName: "stop.fill").font(.footnote.weight(.bold)) }
            }
            .frame(width: 36, height: 36)
            .foregroundStyle(hasContent ? Color.textPrimary : Color.screen)
            .background(hasContent ? Color.subtleStrong : Color.textPrimary.opacity(workspace.canControl ? 1 : 0.4), in: .circle)
        }
        .buttonStyle(ComposerButtonStyle())
        .hoverEffect(.lift)
        .keyboardShortcut(".", modifiers: .command)
        .disabled(asked || !workspace.canControl)
        .accessibilityLabel(Text("Stop the running turn"))
    }

    private var forceStopButton: some View {
        Button { confirmForceStop = true } label: {
            HStack(spacing: 5) {
                if stopping { ProgressView().controlSize(.mini) } else { Image(systemName: "xmark.octagon.fill").font(.caption2).imageScale(.small) }
                Text("Force stop")
            }
            .font(.subheadline.weight(.semibold))
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .fixedSize(horizontal: true, vertical: false)
            .background(Color.subtleStrong, in: .capsule)
            .contentShape(.capsule)
        }
        .buttonStyle(ComposerButtonStyle())
        .hoverEffect(.highlight)
        .foregroundStyle(Color.textPrimary)
        .disabled(stopping || !workspace.canControl)
    }

    /// Stop was sent this long ago and the turn is still running.
    nonisolated static let stopGrace: TimeInterval = 8

    private func ignoresStop(_ run: Run, now: Date) -> Bool {
        guard let asked = stopAsked, asked.runID == run.id else { return false }
        return now.timeIntervalSince(asked.at) >= Self.stopGrace
    }

    private var readOnly: some View {
        HStack(spacing: 10) {
            Image(systemName: "eye")
                .foregroundStyle(Color.textMuted)
            Text("Read only. Pair with a phone code to send messages and approve.")
                .font(.footnote)
                .foregroundStyle(Color.textMuted)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .glassSurface(cornerRadius: 20, interactive: false)
        .accessibilityElement(children: .combine)
    }

    /// `steering`: how this one goes when a turn is running; nil leaves it to the computer's setting.
    private func send(steering: Bool? = nil) async {
        let into = queues && (steering ?? steers) && offersOther
        let sent = text, message = trimmed, files = attachments, picked = skill
        guard canSend else { return }
        var refusedSteer = false
        if let editing = model.editing { await save(editing, message); return }
        model.willSend(message, typed: sent, files: files, skillID: picked?.id)
        do {
            try await Uploads.send(files, stored: files.compactMap(\.uploaded), forget: {
                for file in files { updateAttachment(file.id) { $0.uploaded = nil } }
            }, upload: { try await store($0) }) { stored in
                if queues {
                    let steer: (() async throws -> Void)? = into ? { try await workspace.steer(message, in: model) } : nil
                    let went = try await Workspace.deliver(steer: steer) {
                        try await workspace.queue(message, in: model, skillID: picked?.id, attachments: stored)
                    }
                    if went == .steered { onSent() }
                    refusedSteer = went == .queuedInstead
                } else {
                    try await workspace.send(message, to: model, skillID: picked?.id, attachments: stored)
                    onSent()
                }
            }
            model.didSend()
            if refusedSteer { error = String(localized: "The agent couldn't take that during this turn, so it's queued and goes when the turn ends.") }
            Haptics.success()
        } catch {
            model.sendFailed(error)
            Haptics.warning()
        }
    }

    private func save(_ editing: QueuedEdit, _ message: String) async {
        model.isSending = true
        defer { model.isSending = false }
        do {
            try await workspace.replaceQueued(editing.item, with: message, in: model)
            if model.editing?.item == editing.item { model.endEditing() }
            Haptics.success()
        } catch {
            // It went before the change did: the words are the start of the next message now. For anything
            // else the editing goes on, and saving again changes the same message.
            if error.localizedDescription == Workspace.alreadyStarted, model.editing?.item == editing.item { model.endEditing(keeping: text) }
            self.error = error.localizedDescription
            Haptics.warning()
        }
    }

    private func stop(_ run: Run) async {
        stopping = true
        defer { stopping = false }
        do {
            try await workspace.stop(run)
            if model.runs[run.id]?.status.isLive != false { stopAsked = (run.id, .now) }
            Haptics.success()
        } catch {
            self.error = error.localizedDescription
            Haptics.warning()
        }
    }

    private func forceStop(_ run: Run) async {
        stopping = true
        defer { stopping = false }
        do {
            try await workspace.forceStop(run)
            Haptics.success()
        } catch {
            self.error = error.localizedDescription
            Haptics.warning()
        }
    }

    private func togglePlan() async {
        changingPlan = true
        defer { changingPlan = false }
        do {
            if let detail = try await workspace.setPlanning(!planning, threadID: model.threadID) { error = detail }
            Haptics.selection()
        } catch {
            self.error = error.localizedDescription
            Haptics.warning()
        }
    }
}

private struct ControlsShown: Equatable { let runID: String?; let content: Bool }

struct ErrorStrip: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.openURL) private var openURL
    let message: String
    let dismiss: () -> Void

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "exclamationmark.circle.fill").foregroundStyle(Color.failure)
            Text(message).font(.footnote).foregroundStyle(Color.textPrimary)
            Spacer(minLength: 4)
            if message == Dictation.refused {
                Button {
                    if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                } label: {
                    Text("Open Settings").font(.footnote.weight(.semibold)).foregroundStyle(Color.textPrimary)
                        .frame(minHeight: 44).contentShape(.rect)
                }
                .buttonStyle(.plain)
            }
            Button(action: dismiss) {
                Image(systemName: "xmark").font(.caption.weight(.semibold)).foregroundStyle(Color.textMuted)
                    .frame(width: 44, height: 44).contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(Text("Dismiss"))
        }
        .padding(.leading, 14)
        .padding(.vertical, 2)
        .background(Color.failureBackground, in: .rect(cornerRadius: 16, style: .continuous))
        .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
    }
}

extension View {
    /// Liquid Glass; iOS 26 is the minimum, so there is no fallback branch.
    /// Only something to press or type in answers a touch; a notice that did would look like a button.
    func glassSurface(cornerRadius: CGFloat, interactive: Bool = true) -> some View {
        glassEffect(.regular.interactive(interactive), in: .rect(cornerRadius: cornerRadius, style: .continuous))
    }

    /// A resting card: flat, with a hairline edge.
    func cardSurface() -> some View {
        background(Color.card, in: .rect(cornerRadius: 26, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 26, style: .continuous).strokeBorder(Color.hairline, lineWidth: 0.5))
    }
}

/// Messages waiting behind the running turn, in the order they'll be sent.
private struct QueueStrip: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(Workspace.self) private var workspace
    let model: ThreadModel
    @Binding var error: String?
    /// A message was taken off, and where it was.
    let removed: (QueuedPrompt, Int) -> Void
    let edit: (QueuedPrompt) -> Void
    @State private var expanded = false

    var body: some View {
        let queue = model.followUps.queue
        VStack(alignment: .leading, spacing: 0) {
            Button {
                Haptics.selection()
                expanded.toggle()
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "text.line.first.and.arrowtriangle.forward").font(.caption)
                    Text(queue.count == 1 ? String(localized: "1 queued") : String(localized: "\(queue.count) queued"))
                        .font(.subheadline.weight(.medium))
                    Spacer()
                    Image(systemName: "chevron.down")
                        .font(.caption2.weight(.semibold))
                        .rotationEffect(.degrees(expanded ? 180 : 0))
                }
                .foregroundStyle(Color.textSecondary)
                .frame(minHeight: 44)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityHint(Text(expanded ? "Hides the queued messages." : "Shows the queued messages."))
            if let why = model.followUps.held ?? model.followUps.blocked {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(why).font(.footnote).foregroundStyle(Color.attention).fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    if model.followUps.held != nil {
                        Button("Send now") { run { try await workspace.releaseQueue(in: model) } }
                            .font(.footnote.weight(.semibold))
                            .buttonStyle(.plain)
                            .foregroundStyle(Color.textPrimary)
                            .frame(minHeight: 44)
                            .contentShape(.rect)
                            .disabled(!workspace.canControl)
                            .accessibilityHint(Text("Sends the first queued message; the rest follow in order."))
                    }
                }
            }
            if expanded {
                ForEach(Array(queue.enumerated()), id: \.element.id) { index, item in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text("\(index + 1)")
                            .font(.caption.monospacedDigit())
                            .foregroundStyle(Color.textTertiary)
                        VStack(alignment: .leading, spacing: 2) {
                            if !item.content.isEmpty {
                                Text(QuotedPart.ownWords(item.content))
                                    .font(.subheadline)
                                    .foregroundStyle(Color.textPrimary)
                                    .lineLimit(2)
                            }
                            if let files = item.attachmentLabel {
                                Label { Text(verbatim: files).lineLimit(1).truncationMode(.middle) } icon: { Image(systemName: "paperclip") }
                                    .labelIconToTitleSpacing(4)
                                    .font(.caption)
                                    .foregroundStyle(Color.textMuted)
                            }
                        }
                        Spacer(minLength: 4)
                        Menu {
                            if workspace.mayEdit(item) { Button("Edit", systemImage: "pencil") { edit(item) } }
                            if canSteer(item) {
                                Button("Send into this turn", systemImage: "arrow.turn.down.right") { run { try await workspace.steerQueued(item, in: model) } }
                            }
                            if index > 0 { Button("Move up", systemImage: "arrow.up") { run { try await workspace.moveQueued(item.id, up: true, in: model) } } }
                            if index < queue.count - 1 { Button("Move down", systemImage: "arrow.down") { run { try await workspace.moveQueued(item.id, up: false, in: model) } } }
                            Button("Remove", systemImage: "trash", role: .destructive) { run { try await workspace.removeQueued(item.id, in: model); removed(item, index) } }
                        } label: {
                            Image(systemName: "ellipsis")
                                .foregroundStyle(Color.textMuted)
                                .frame(width: 44, height: 44)
                                .contentShape(.rect)
                        }
                        .accessibilityLabel(Text("Options for queued message \(index + 1)"))
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 2)
        .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
    }

    /// Not while it's in the message box being changed: the words there would go nowhere.
    private func canSteer(_ item: QueuedPrompt) -> Bool {
        model.liveRun != nil && model.editing?.item.id != item.id && workspace.canSteer(threadID: model.threadID)
            && Workspace.isPlain(item.content, files: item.attachments?.count ?? 0, skillID: item.skillId)
    }

    private func run(_ action: @escaping () async throws -> Void) {
        Task {
            do { try await action(); Haptics.tap() } catch { self.error = error.localizedDescription; Haptics.warning() }
        }
    }
}

struct Chip: View {
    let symbol: String
    let text: Text
    var skill: SkillInfo?

    var body: some View {
        HStack(spacing: 5) {
            if let skill { SkillBadge(skill: skill, size: 18) }
            else { Image(systemName: symbol).font(.caption2.weight(.semibold)) }
            text.font(.caption.weight(.medium)).lineLimit(1)
            Image(systemName: "xmark").font(.caption2.weight(.bold)).imageScale(.small)
        }
        .foregroundStyle(Color.textPrimary)
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background(Color.subtleStrong, in: .capsule)
        .frame(minHeight: 44)
        .contentShape(.rect)
    }
}

/// Plan mode and the chosen skill, each a tap from off. Shared by a reply and a new conversation.
struct SelectedOptions: View {
    let planning: Bool
    let skill: SkillInfo?
    let inset: CGFloat
    var planLocked = false
    let endPlan: () -> Void
    let removeSkill: () -> Void

    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                if planning {
                    Button(action: endPlan) { Chip(symbol: "list.bullet.clipboard", text: Text("Plan")) }
                        .disabled(planLocked)
                        .accessibilityValue(Text("On"))
                        .accessibilityHint(Text("Turns off plan mode."))
                }
                if let skill {
                    Button(action: removeSkill) { Chip(symbol: "wand.and.stars", text: Text(skill.name), skill: skill) }
                        .accessibilityLabel(Text("Skill: \(skill.name)"))
                        .accessibilityHint(Text("Removes the skill."))
                }
            }
            .buttonStyle(ComposerButtonStyle())
            .padding(.horizontal, inset)
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollIndicators(.hidden)
    }
}

/// One suggestion: an icon, a name, and a quiet line under it.
private struct SuggestionRow<Icon: View>: View {
    let title: Text
    let detail: String?
    /// A path keeps both its ends.
    var isPath = false
    let pick: () -> Void
    @ViewBuilder let icon: Icon

    var body: some View {
        Button(action: pick) {
            HStack(spacing: 10) {
                icon
                VStack(alignment: .leading, spacing: 1) {
                    title.foregroundStyle(Color.textPrimary).lineLimit(isPath ? 1 : nil)
                    if let detail {
                        Text(verbatim: detail).font(.caption).foregroundStyle(Color.textMuted).lineLimit(1).truncationMode(isPath ? .middle : .tail)
                    }
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 6)
            .frame(minHeight: 44)
            .contentShape(.rect)
        }
        .buttonStyle(RowButtonStyle())
    }
}

/// Skills matching what follows "/" in the message box.
private struct SkillSuggestions: View {
    let skills: [SkillInfo]
    let commands: [AgentCommandInfo]
    let pick: (SkillInfo) -> Void
    let pickCommand: (AgentCommandInfo) -> Void

    var body: some View {
        // Never taller than leaves the conversation in view above the keyboard.
        CappedHeight(max: 240) {
            ScrollView { rows }.scrollBounceBehavior(.basedOnSize)
        }
    }

    private var rows: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(commands) { command in
                SuggestionRow(title: Text(verbatim: "/\(command.name)").font(.subheadline.weight(.medium).monospaced()),
                              detail: command.description.isEmpty ? nil : command.description) { pickCommand(command) } icon: {
                    Image(systemName: "chevron.left.forwardslash.chevron.right").font(.caption).foregroundStyle(Color.textMuted).frame(width: 18)
                }
                .accessibilityHint(Text("Agent command. Adds it to the message box."))
            }
            ForEach(skills) { skill in
                SuggestionRow(title: Text(skill.name).font(.subheadline.weight(.medium)), detail: skill.description) { pick(skill) } icon: {
                    SkillBadge(skill: skill, size: 24)
                }
            }
        }
        .padding(.top, 6)
    }
}

/// Project files matching what follows "@" in the message box.
private struct FileSuggestions: View {
    let files: [FileEntry]
    let pick: (FileEntry) -> Void

    var body: some View {
        CappedHeight(max: 240) {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(files) { file in
                        SuggestionRow(title: Text(verbatim: file.name).font(.subheadline.weight(.medium)),
                                      detail: file.path == file.name ? nil : file.path, isPath: true) { pick(file) } icon: {
                            Image(systemName: FileKind.of(file.name).symbol).font(.subheadline).foregroundStyle(Color.textMuted).frame(width: 24)
                        }
                        .accessibilityLabel(Text(verbatim: file.path))
                        .accessibilityHint(Text("Adds the file's path to the message."))
                    }
                }
                .padding(.top, 6)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
    }
}

/// Pictures and text files from the clipboard or another app.
enum PastedFiles {
    enum Item { case image(Data), file(Data, name: String), tooLarge }
    /// What isn't a picture.
    static func files(pdf: Bool) -> [UTType] { (pdf ? [.pdf] : []) + [.plainText, .json, UTType(filenameExtension: "md") ?? .plainText] }
    static let types: [UTType] = [.image] + files(pdf: true)

    /// The types the computer takes. Anything else that's text goes as plain text.
    nonisolated static func mimeType(_ name: String) -> String {
        switch (name as NSString).pathExtension.lowercased() {
        case "json": "application/json"
        case "md", "markdown": "text/markdown"
        case "pdf": "application/pdf"
        default: "text/plain"
        }
    }

    static func read(_ provider: NSItemProvider) async -> Item? {
        if provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
            return await data(provider, .image).map { Item.image($0.data) }
        }
        for type in types.dropFirst() where provider.hasItemConformingToTypeIdentifier(type.identifier) {
            guard let file = await data(provider, type) else { continue }
            if file.tooLarge { return .tooLarge }
            guard type == .pdf ? SharedInbox.isPDF(file.data) : String(data: file.data, encoding: .utf8) != nil else { continue }
            let ending = type.preferredFilenameExtension ?? "txt"
            let name = file.name ?? provider.suggestedName ?? String(localized: "Pasted text")
            return .file(file.data, name: (name as NSString).pathExtension.isEmpty ? "\(name).\(ending)" : name)
        }
        return nil
    }

    private static func data(_ provider: NSItemProvider, _ type: UTType) async -> (data: Data, name: String?, tooLarge: Bool)? {
        await withCheckedContinuation { done in
            // As a file first: it knows its own name.
            provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, _ in
                done.resume(returning: url.flatMap { url in
                    // A picture is made to fit on the way; anything else goes as it is.
                    if type != .image, SharedInbox.isTooLarge(url) { return (Data(), url.lastPathComponent, true) }
                    return (try? Data(contentsOf: url)).map { ($0, url.lastPathComponent, false) }
                })
            }
        }
    }
}

/// A photo or file on its way to the computer, then ready to send.
struct PendingAttachment: Identifiable, Equatable {
    var id = UUID()
    var name: String
    let mimeType: String
    var data: Data
    var preview: UIImage?
    /// Still being fetched from the photo library.
    var reading = false
    /// Goes up once there's a connection.
    var waiting = false
    var uploaded: MessageAttachment?
    var error: String?
    /// Where a picked photo comes from, to fetch it again after a failure.
    var picked: PhotosPickerItem?

    /// One place for each picked photo, in the order they were picked, as far as there's room.
    static func places(for items: [PhotosPickerItem], room: Int) -> [PendingAttachment] {
        items.prefix(max(0, room)).enumerated().map { index, item in
            PendingAttachment(name: photoName(index), mimeType: "image/jpeg", data: Data(), preview: nil, reading: true, picked: item)
        }
    }

    /// What came with a share.
    static func shared(_ item: SharedItem) -> [PendingAttachment] {
        SharedInbox.imageData(item).map { data in
            PendingAttachment(name: "", mimeType: "image/jpeg", data: data, preview: UIImage(data: data)?.scaledDown(toLongSide: 240))
        } + SharedInbox.fileData(item).map { PendingAttachment(name: $0.name, mimeType: PastedFiles.mimeType($0.name), data: $0.data) }
    }

    var isImage: Bool { mimeType.hasPrefix("image/") }

    static func photoName(_ index: Int = 0) -> String {
        "Photo \(Date.now.formatted(.dateTime.hour().minute().second()))\(index == 0 ? "" : " \(index + 1)").jpg"
    }

    /// The photo as it will be sent, or why it can't be.
    mutating func fill(with photo: PhotoReducer.Photo?) {
        reading = false
        guard let photo else {
            error = String(localized: "Couldn't read that photo.")
            return
        }
        data = photo.jpeg
        preview = photo.preview
        error = photo.jpeg.count > SharedInbox.maxFileSize ? SharedInbox.tooLarge : nil
    }

    /// Fetches a picked photo and makes it small enough to send.
    func fetched() async -> PhotoReducer.Photo? {
        guard let data = try? await picked?.loadTransferable(type: Data.self) else { return nil }
        return await PhotoReducer.shared.reduce(data)
    }
}

extension [PendingAttachment] {
    /// One that is still uploading or failed holds the message: sending without it would drop it silently.
    var blockSending: Bool { contains { $0.uploaded == nil } }
    /// Not every photo has arrived from the library yet, or one can't be read.
    var blockStarting: Bool { contains { $0.reading || $0.error != nil } }
}

struct PendingStrip: View {
    @Binding var items: [PendingAttachment]
    let retry: (PendingAttachment) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            strip
            if let failure = items.lazy.compactMap(\.error).first {
                Text("\(failure) Tap to try again, or remove it to send without it.")
                    .font(.footnote)
                    .foregroundStyle(Color.failure)
                    .padding(.horizontal, 16)
                    .padding(.top, 4)
            } else if items.contains(where: \.waiting) {
                Text("Waiting for your computer.")
                    .font(.footnote)
                    .foregroundStyle(Color.textMuted)
                    .padding(.horizontal, 16)
                    .padding(.top, 4)
            }
        }
    }

    private var strip: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(items) { item in
                    ZStack(alignment: .topTrailing) {
                        Group {
                            if let preview = item.preview {
                                Image(uiImage: preview).resizable().scaledToFill()
                            } else if item.reading {
                                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.subtle)
                            } else {
                                VStack(spacing: 4) {
                                    Image(systemName: FileKind.of(item.name).symbol).font(.title3)
                                    Text(item.name).font(.caption2).lineLimit(1)
                                }
                                .foregroundStyle(Color.textSecondary)
                                .padding(6)
                                .frame(maxWidth: .infinity, maxHeight: .infinity)
                                .background(Color.subtle)
                            }
                        }
                        .frame(width: 64, height: 64)
                        .clipShape(.rect(cornerRadius: 12, style: .continuous))
                        .overlay {
                            if item.waiting {
                                Image(systemName: "clock").font(.body.weight(.semibold)).foregroundStyle(.white)
                                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                                    .background(.black.opacity(0.4), in: .rect(cornerRadius: 12))
                                    .accessibilityHidden(true)
                            } else if item.uploaded == nil && item.error == nil && !item.reading {
                                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
                                    .background(.black.opacity(0.25), in: .rect(cornerRadius: 12))
                            } else if item.error != nil {
                                Button { retry(item) } label: {
                                    Image(systemName: "arrow.clockwise").font(.body.weight(.semibold)).foregroundStyle(.white)
                                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                                        .background(.black.opacity(0.5), in: .rect(cornerRadius: 12))
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel(Text("Upload \(item.name) again"))
                            }
                        }
                        Button {
                            items.removeAll { $0.id == item.id }
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .symbolRenderingMode(.palette)
                                .foregroundStyle(.white, .black.opacity(0.6))
                                .font(.body)
                                // The mark sits on the corner; the target around it is full size.
                                .frame(width: 44, height: 44)
                                .contentShape(.rect)
                        }
                        .buttonStyle(.plain)
                        .offset(x: 16, y: -16)
                        .accessibilityLabel(Text("Remove \(item.name)"))
                    }
                    .accessibilityElement(children: .contain)
                    .accessibilityLabel(Text(item.error ?? item.name))
                    .accessibilityValue(item.waiting ? Text("Waiting for your computer.") : Text(verbatim: ""))
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 16)
        }
    }
}

/// The camera, for a photo of what's in front of you (a whiteboard, a device).
struct CameraPicker: UIViewControllerRepresentable {
    let onImage: (UIImage) -> Void
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(onImage: onImage, dismiss: { dismiss() }) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let onImage: (UIImage) -> Void
        let dismiss: () -> Void
        init(onImage: @escaping (UIImage) -> Void, dismiss: @escaping () -> Void) { self.onImage = onImage; self.dismiss = dismiss }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let image = info[.originalImage] as? UIImage { onImage(image) }
            dismiss()
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { dismiss() }
    }
}

extension UIImage {
    func scaledDown(toLongSide limit: CGFloat) -> UIImage {
        let long = max(size.width, size.height)
        guard long > limit else { return self }
        let ratio = limit / long
        let target = CGSize(width: (size.width * ratio).rounded(), height: (size.height * ratio).rounded())
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        return UIGraphicsImageRenderer(size: target, format: format).image { _ in draw(in: CGRect(origin: .zero, size: target)) }
    }
}

/// The meter, and what to do with what was heard. Shared by a reply and a new conversation.
struct DictationControls: View {
    let dictation: Dictation
    let discard: () -> Void
    let done: () -> Void

    var body: some View {
        // Fetching the speech model can take a while the first time; five still bars don't say so.
        if dictation.state == .preparing, dictation.isDownloading {
            Text("Preparing dictation…").font(.footnote).foregroundStyle(Color.textMuted).lineLimit(1).padding(.trailing, 8)
        }
        DictationMeter(level: dictation.level, preparing: dictation.state == .preparing)
        Button {
            dictation.cancel()
            discard()
        } label: {
            Image(systemName: "xmark").font(.footnote.weight(.bold)).frame(width: 34, height: 34)
                .foregroundStyle(Color.textSecondary).background(Color.subtle, in: .circle)
        }
        .buttonStyle(ComposerButtonStyle())
        .accessibilityLabel(Text("Discard dictation"))
        Button {
            Task { await dictation.stop(); done() }
        } label: {
            Image(systemName: "checkmark").font(.footnote.weight(.bold)).frame(width: 34, height: 34)
                .foregroundStyle(Color.primaryText).background(Color.primaryFill, in: .circle)
        }
        .buttonStyle(ComposerButtonStyle())
        .accessibilityLabel(Text("Done dictating"))
    }
}

/// Five bars that follow the microphone level while dictating.
private struct DictationMeter: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let level: Float
    let preparing: Bool

    var body: some View {
        HStack(spacing: 2.5) {
            ForEach(0..<5) { index in
                let weight: Float = [0.5, 0.8, 1, 0.8, 0.5][index]
                Capsule()
                    .fill(Color.textSecondary)
                    .frame(width: 3, height: preparing ? 4 : CGFloat(4 + 14 * (reduceMotion ? 0.5 : level) * weight))
            }
        }
        .frame(height: 18)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.12), value: level)
        .accessibilityLabel(preparing ? Text("Getting ready to listen") : Text("Listening"))
    }
}
