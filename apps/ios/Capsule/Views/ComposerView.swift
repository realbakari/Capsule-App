import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

/*
 * The message box, floating over the transcript. With a control pairing it
 * sends; while a turn runs, a strip above the field says what the agent is
 * doing and for how long, with Stop beside it — the computer runs one turn
 * per thread, so the send button queues. The box stays editable while the
 * connection comes back; only Send waits for it, and nothing typed is sent
 * on its own once it returns. Without control it says so plainly instead of
 * offering a box that would fail. Drafts are kept per thread.
 */
struct ComposerView: View {
    @Environment(Workspace.self) private var workspace
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let model: ThreadModel
    let onSent: () -> Void
    @State private var text = ""
    @State private var sending = false
    @State private var stopping = false
    @State private var error: String?
    @State private var stopAsked: (runID: String, at: Date)?
    @State private var confirmForceStop = false
    @State private var changingPlan = false
    @State private var skill: SkillInfo?
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var pickingSkill = false
    @State private var skills: [SkillInfo] = []
    @State private var attachments: [PendingAttachment] = []
    @State private var photoItems: [PhotosPickerItem] = []
    @State private var showPhotos = false
    @State private var showCamera = false
    @State private var showFiles = false
    @State private var dictation = Dictation()
    /// The draft as it was when dictation started; heard words go after it.
    @State private var dictationBase = ""
    @State private var commands: [AgentCommandInfo] = []
    @FocusState private var focused: Bool

    private var draftKey: String { "draft.\(model.threadID)" }

    /// The agent this thread talks to; its mark sits in the composer.
    private var harness: Harness? {
        workspace.thread(model.threadID).flatMap { Harness($0.harnessId ?? $0.agentId) }
    }

    private var planning: Bool { workspace.thread(model.threadID)?.isPlanning == true }

    /// Text after a leading "/", which searches skills instead of being sent.
    private var skillQuery: String? {
        guard text.hasPrefix("/"), !text.contains(" "), !text.contains("\n") else { return nil }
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

    var body: some View {
        VStack(spacing: 8) {
            if let error {
                ErrorStrip(message: error) { self.error = nil }
            }
            if workspace.mayControl {
                VStack(spacing: 0) {
                    if let live = model.liveRun { workingStrip(live) }
                    if !workspace.canControl { waitingStrip }
                    if !model.followUps.queue.isEmpty {
                        QueueStrip(model: model, error: $error)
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
                    if !attachments.isEmpty {
                        PendingStrip(items: $attachments)
                    }
                    if planning || skill != nil { selectedOptions }
                    field
                }
                .glassSurface(cornerRadius: 27)
                .sheet(isPresented: $pickingSkill) { SkillPicker(skills: skills, selection: $skill) }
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
        .onAppear { text = UserDefaults.standard.string(forKey: draftKey) ?? "" }
        .onChange(of: workspace.pendingInsert?.text) { _, _ in
            // "Ask about this file" from the project view: add to the draft, never send.
            guard let insert = workspace.pendingInsert, insert.threadID == model.threadID else { return }
            workspace.pendingInsert = nil
            // An empty insert only focuses the box (after "Deny and reply").
            if !insert.text.isEmpty {
                text = text.isEmpty ? insert.text : text + (text.hasSuffix(" ") ? "" : " ") + insert.text
            }
            focused = true
        }
        .photosPicker(isPresented: $showPhotos, selection: $photoItems, maxSelectionCount: 4, matching: .images)
        .onChange(of: photoItems) { _, items in
            guard !items.isEmpty else { return }
            photoItems = []
            for item in items {
                Task {
                    guard let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) else { return }
                    await attachImage(image)
                }
            }
        }
        .fullScreenCover(isPresented: $showCamera) {
            CameraPicker { image in Task { await attachImage(image) } }.ignoresSafeArea()
        }
        .fileImporter(isPresented: $showFiles, allowedContentTypes: [.plainText, .json, UTType(filenameExtension: "md") ?? .plainText],
                      allowsMultipleSelection: false) { result in
            guard case .success(let urls) = result, let url = urls.first else { return }
            Task { await attachFile(url) }
        }
        .task(id: workspace.isConnected) {
            guard workspace.canControl, let projectID = workspace.thread(model.threadID)?.projectId else { return }
            skills = await workspace.skills(projectID: projectID, threadID: model.threadID)
            commands = await workspace.agentCommands(threadID: model.threadID)
        }
        .onChange(of: dictation.transcript) { _, heard in
            guard dictation.isActive || !heard.isEmpty else { return }
            text = dictationBase.isEmpty ? heard : dictationBase + (dictationBase.hasSuffix(" ") || dictationBase.hasSuffix("\n") ? "" : " ") + heard
        }
        .onDisappear { if dictation.isActive { Task { await dictation.stop() } } }
        .onChange(of: text) { _, value in
            UserDefaults.standard.set(value.isEmpty ? nil : value, forKey: draftKey)
        }
    }

    private var field: some View {
        // Let the field use a full line when the surrounding controls would crowd it.
        let stacked = typeSize.isAccessibilitySize || dictation.isActive || text.contains("\n")
        let layout = stacked ? AnyLayout(VStackLayout(spacing: 0)) : AnyLayout(HStackLayout(alignment: .bottom, spacing: 0))
        return layout {
            if !stacked { addMenu }
            TextField(harness.map { String(localized: "Reply to \($0.name)") } ?? String(localized: "Reply"), text: $text, axis: .vertical)
                .font(.body)
                .lineLimit(typeSize.isAccessibilitySize ? 1...3 : 1...8)
                .focused($focused)
                .padding(.horizontal, stacked ? 12 : 5)
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .accessibilityLabel(Text("Message"))
            HStack(spacing: 0) {
                if stacked {
                    if !dictation.isActive { addMenu }
                    Spacer(minLength: 0)
                }
                if dictation.isActive { dictationControls } else { actions }
            }
            .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        }
        .padding(5)
    }

    @ViewBuilder private var addMenu: some View {
        if workspace.canAttach || !skills.isEmpty {
            Menu {
                if workspace.canAttach {
                    Button("Photo library", systemImage: "photo.on.rectangle") { showPhotos = true }
                    if UIImagePickerController.isSourceTypeAvailable(.camera) {
                        Button("Take photo", systemImage: "camera") { showCamera = true }
                    }
                    Button("Text file", systemImage: "doc.text") { showFiles = true }
                }
                if !skills.isEmpty {
                    Button("Skill", systemImage: "wand.and.stars") { pickingSkill = true }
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
    }

    private var selectedOptions: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                if planning {
                    Button { Task { await togglePlan() } } label: {
                        Chip(symbol: "list.bullet.clipboard", text: Text("Plan"))
                    }
                    .disabled(changingPlan)
                    .accessibilityValue(Text("On"))
                    .accessibilityHint(Text("Turns off plan mode."))
                }
                if let skill {
                    Button { self.skill = nil } label: {
                        Chip(symbol: "wand.and.stars", text: Text(skill.name), skill: skill)
                    }
                    .accessibilityLabel(Text("Skill: \(skill.name)"))
                    .accessibilityHint(Text("Removes the skill."))
                }
            }
            .buttonStyle(ComposerButtonStyle())
            .padding(.horizontal, 12)
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollIndicators(.hidden)
    }

    @ViewBuilder private var dictationControls: some View {
        DictationMeter(level: dictation.level, preparing: dictation.state == .preparing)
        Button {
            dictation.cancel()
            text = dictationBase
        } label: {
            Image(systemName: "xmark").font(.footnote.weight(.bold)).frame(width: 34, height: 34)
                .foregroundStyle(Color.textSecondary).background(Color.subtle, in: .circle)
        }
        .buttonStyle(ComposerButtonStyle())
        .accessibilityLabel(Text("Discard dictation"))
        Button {
            Task { await dictation.stop(); focused = true }
        } label: {
            Image(systemName: "checkmark").font(.footnote.weight(.bold)).frame(width: 34, height: 34)
                .foregroundStyle(Color.primaryText).background(Color.primaryFill, in: .circle)
        }
        .buttonStyle(ComposerButtonStyle())
        .accessibilityLabel(Text("Done dictating"))
    }

    @ViewBuilder private var actions: some View {
        Button {
            dictationBase = text
            focused = false
            Task {
                await dictation.start()
                if case .failed(let message) = dictation.state { error = message }
            }
        } label: {
            Image(systemName: "mic").font(.title3).frame(width: 36, height: 36)
                .foregroundStyle(Color.textPrimary)
        }
        .buttonStyle(ComposerButtonStyle())
        .hoverEffect(.highlight)
        .accessibilityLabel(Text("Dictate"))
        .accessibilityHint(Text("Transcribed on this device. The words go in the message box; nothing is sent."))
        Button {
            Task { await send() }
        } label: {
            Group {
                if sending { ProgressView().tint(Color.primaryText) }
                else {
                    Image(systemName: queues ? "text.badge.plus" : "arrow.up")
                        .font(.body.weight(.bold))
                        .contentTransition(reduceMotion ? .identity : .symbolEffect(.replace))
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
        .accessibilityLabel(queues ? Text("Queue") : Text("Send"))
        .accessibilityHint(queues ? Text("Sends after the current turn finishes.") : Text(""))
    }

    /// While a turn runs, the button queues the message behind it instead.
    private var queues: Bool { model.liveRun != nil }
    private var canSend: Bool {
        workspace.canControl && (!trimmed.isEmpty || attachments.contains { $0.uploaded != nil }) && !sending
            && !attachments.contains { $0.uploaded == nil && $0.error == nil }
    }

    private var readyAttachments: [MessageAttachment] { attachments.compactMap(\.uploaded) }

    /// Photos go up as JPEG at most 2048 px on the long side.
    private func attachImage(_ image: UIImage) async {
        let scaled = image.scaledDown(toLongSide: 2048)
        guard let data = scaled.jpegData(compressionQuality: 0.8) else { return }
        let name = "Photo \(Date.now.formatted(.dateTime.hour().minute().second())).jpg"
        await upload(data, name: name, mimeType: "image/jpeg", preview: scaled.scaledDown(toLongSide: 240))
    }

    private func attachFile(_ url: URL) async {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let data = try? Data(contentsOf: url) else { error = String(localized: "Couldn't read that file."); return }
        let mime = url.pathExtension.lowercased() == "json" ? "application/json" : url.pathExtension.lowercased() == "md" ? "text/markdown" : "text/plain"
        await upload(data, name: url.lastPathComponent, mimeType: mime, preview: nil)
    }

    private func upload(_ data: Data, name: String, mimeType: String, preview: UIImage?) async {
        guard data.count <= 3 * 1024 * 1024 else { error = String(localized: "That file is over 3 MB."); return }
        let pending = PendingAttachment(name: name, preview: preview)
        attachments.append(pending)
        do {
            let stored = try await workspace.upload(data, name: name, mimeType: mimeType, threadID: model.threadID)
            if let index = attachments.firstIndex(where: { $0.id == pending.id }) { attachments[index].uploaded = stored }
        } catch {
            if let index = attachments.firstIndex(where: { $0.id == pending.id }) { attachments[index].error = error.localizedDescription }
        }
    }

    private func workingStrip(_ run: Run) -> some View {
        HStack(spacing: 8) {
            WorkingPulse().foregroundStyle(run.status == .approvalRequired ? Color.attention : Color.textSecondary)
            TimelineView(.periodic(from: .now, by: 1)) { context in
                let ignored = ignoresStop(run, now: context.date)
                HStack(spacing: 8) {
                    HStack(spacing: 6) {
                        Text(ignored ? String(localized: "Not responding to Stop")
                             : run.status == .approvalRequired ? String(localized: "Waiting for you") : String(localized: "Working"))
                            .foregroundStyle(ignored ? Color.attention : Color.textSecondary)
                        if !typeSize.isAccessibilitySize, let elapsed = Self.elapsed(since: run.createdAt) {
                            Text(elapsed).foregroundStyle(Color.textTertiary)
                        }
                    }
                    .font(.subheadline.weight(.medium).monospacedDigit())
                    Spacer()
                    if ignored {
                        stripButton(title: "Force stop", symbol: "xmark.octagon.fill", busy: stopping) { confirmForceStop = true }
                            .accessibilityHint(Text("Ends the agent running this turn on your computer."))
                    } else {
                        stripButton(title: "Stop", symbol: "stop.fill", busy: stopping) { Task { await stop(run) } }
                            .keyboardShortcut(".", modifiers: .command)
                            .accessibilityLabel(Text("Stop the running turn"))
                    }
                }
            }
        }
        // The full-size timer also appears in the work log. Keep Stop reachable above the keyboard.
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .confirmationDialog("Force stop this turn?", isPresented: $confirmForceStop, titleVisibility: .visible) {
            Button("Force stop", role: .destructive) { Task { await forceStop(run) } }
        } message: {
            Text(workspace.thread(model.threadID)?.isDirect == true
                 ? "The agent didn't stop when asked. Force stop ends the agent's process."
                 : "The agent didn't stop when asked. Force stop closes the agent's session.")
        }
        .padding(.leading, 16)
        .padding(.trailing, 8)
        .padding(.top, 8)
        .padding(.bottom, 2)
        .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
        .accessibilityElement(children: .contain)
    }

    private func stripButton(title: LocalizedStringKey, symbol: String, busy: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 5) {
                if busy { ProgressView().controlSize(.mini) } else { Image(systemName: symbol).font(.caption2).imageScale(.small) }
                Text(title)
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
        .disabled(busy || !workspace.canControl)
    }

    /// Stop was sent this long ago and the turn is still running.
    nonisolated static let stopGrace: TimeInterval = 8

    private func ignoresStop(_ run: Run, now: Date) -> Bool {
        guard let asked = stopAsked, asked.runID == run.id else { return false }
        return now.timeIntervalSince(asked.at) >= Self.stopGrace
    }

    /// The box stays; only sending waits.
    private var waitingStrip: some View {
        HStack(spacing: 8) {
            ProgressView().controlSize(.mini)
            Text("Waiting for your computer…")
            Spacer()
        }
        .font(.footnote)
        .foregroundStyle(Color.textMuted)
        .padding(.horizontal, 16)
        .padding(.top, 10)
        .accessibilityElement(children: .combine)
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
        .glassSurface(cornerRadius: 20)
        .accessibilityElement(children: .combine)
    }

    static func elapsed(since timestamp: String) -> String? {
        guard let start = Timestamp.date(timestamp) else { return nil }
        let seconds = max(0, Int(Date.now.timeIntervalSince(start)))
        return seconds < 3600 ? String(format: "%d:%02d", seconds / 60, seconds % 60)
            : String(format: "%d:%02d:%02d", seconds / 3600, (seconds % 3600) / 60, seconds % 60)
    }

    private func send() async {
        let message = trimmed
        guard !message.isEmpty || !readyAttachments.isEmpty else { return }
        sending = true
        defer { sending = false }
        do {
            if queues {
                try await workspace.queue(message, in: model, attachments: readyAttachments)
            } else {
                try await workspace.send(message, to: model, skillID: skill?.id, attachments: readyAttachments)
                skill = nil
                onSent()
            }
            attachments = []
            text = ""
            error = nil
            Haptics.success()
        } catch {
            // The text stays in the box: nothing is lost, and nothing is resent behind the user's back.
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

private struct ErrorStrip: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let message: String
    let dismiss: () -> Void

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: "exclamationmark.circle.fill").foregroundStyle(Color.failure)
            Text(message).font(.footnote).foregroundStyle(Color.textPrimary)
            Spacer(minLength: 4)
            Button(action: dismiss) {
                Image(systemName: "xmark").font(.caption.weight(.semibold)).foregroundStyle(Color.textMuted)
                    .frame(width: 24, height: 24).contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(Text("Dismiss"))
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(Color.failureBackground, in: .rect(cornerRadius: 16, style: .continuous))
        .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
    }
}

extension View {
    /// Liquid Glass; iOS 26 is the minimum, so there is no fallback branch.
    func glassSurface(cornerRadius: CGFloat) -> some View {
        glassEffect(.regular.interactive(), in: .rect(cornerRadius: cornerRadius, style: .continuous))
    }
}

/// Messages waiting behind the running turn, in the order they'll be sent.
private struct QueueStrip: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(Workspace.self) private var workspace
    let model: ThreadModel
    @Binding var error: String?
    @State private var expanded = false

    var body: some View {
        let queue = model.followUps.queue
        VStack(alignment: .leading, spacing: 6) {
            Button {
                Haptics.selection()
                expanded.toggle()
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "text.line.first.and.arrowtriangle.forward").font(.caption)
                    Text(queue.count == 1 ? String(localized: "1 queued") : String(localized: "\(queue.count) queued"))
                        .font(.subheadline.weight(.medium))
                    if let blocked = model.followUps.blocked {
                        Text(blocked).font(.caption).foregroundStyle(Color.attention).lineLimit(1)
                    }
                    Spacer()
                    Image(systemName: "chevron.down")
                        .font(.caption2.weight(.semibold))
                        .rotationEffect(.degrees(expanded ? 180 : 0))
                }
                .foregroundStyle(Color.textSecondary)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityHint(Text(expanded ? "Hides the queued messages." : "Shows the queued messages."))
            if expanded {
                ForEach(Array(queue.enumerated()), id: \.element.id) { index, item in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text("\(index + 1)")
                            .font(.caption.monospacedDigit())
                            .foregroundStyle(Color.textTertiary)
                        Text(item.content)
                            .font(.subheadline)
                            .foregroundStyle(Color.textPrimary)
                            .lineLimit(2)
                        Spacer(minLength: 4)
                        Menu {
                            if index > 0 { Button("Move up", systemImage: "arrow.up") { run { try await workspace.moveQueued(item.id, up: true, in: model) } } }
                            if index < queue.count - 1 { Button("Move down", systemImage: "arrow.down") { run { try await workspace.moveQueued(item.id, up: false, in: model) } } }
                            Button("Remove", systemImage: "trash", role: .destructive) { run { try await workspace.removeQueued(item.id, in: model) } }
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
        .padding(.top, 10)
        .padding(.bottom, 2)
        .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
    }

    private func run(_ action: @escaping () async throws -> Void) {
        Task {
            do { try await action(); Haptics.tap() } catch { self.error = error.localizedDescription; Haptics.warning() }
        }
    }
}

private struct Chip: View {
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
        .contentShape(.capsule)
    }
}

/// Skills matching what follows "/" in the message box.
private struct SkillSuggestions: View {
    let skills: [SkillInfo]
    let commands: [AgentCommandInfo]
    let pick: (SkillInfo) -> Void
    let pickCommand: (AgentCommandInfo) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(commands) { command in
                Button { pickCommand(command) } label: {
                    HStack(spacing: 10) {
                        Image(systemName: "chevron.left.forwardslash.chevron.right").font(.caption).foregroundStyle(Color.textMuted).frame(width: 18)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(verbatim: "/\(command.name)").font(.subheadline.weight(.medium).monospaced()).foregroundStyle(Color.textPrimary)
                            if !command.description.isEmpty {
                                Text(command.description).font(.caption).foregroundStyle(Color.textMuted).lineLimit(1)
                            }
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 8)
                    .contentShape(.rect)
                }
                .buttonStyle(RowButtonStyle())
                .accessibilityHint(Text("Agent command. Adds it to the message box."))
            }
            ForEach(skills) { skill in
                Button { pick(skill) } label: {
                    HStack(spacing: 10) {
                        SkillBadge(skill: skill, size: 24)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(skill.name).font(.subheadline.weight(.medium)).foregroundStyle(Color.textPrimary)
                            if let detail = skill.description {
                                Text(detail).font(.caption).foregroundStyle(Color.textMuted).lineLimit(1)
                            }
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 8)
                    .contentShape(.rect)
                }
                .buttonStyle(RowButtonStyle())
            }
        }
        .padding(.top, 6)
    }
}

/// A photo or file on its way to the computer, then ready to send.
struct PendingAttachment: Identifiable {
    let id = UUID()
    let name: String
    let preview: UIImage?
    var uploaded: MessageAttachment?
    var error: String?
}

private struct PendingStrip: View {
    @Binding var items: [PendingAttachment]

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(items) { item in
                    ZStack(alignment: .topTrailing) {
                        Group {
                            if let preview = item.preview {
                                Image(uiImage: preview).resizable().scaledToFill()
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
                            if item.uploaded == nil && item.error == nil {
                                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
                                    .background(.black.opacity(0.25), in: .rect(cornerRadius: 12))
                            } else if item.error != nil {
                                Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Color.failure)
                                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                                    .background(.black.opacity(0.25), in: .rect(cornerRadius: 12))
                            }
                        }
                        Button {
                            items.removeAll { $0.id == item.id }
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .symbolRenderingMode(.palette)
                                .foregroundStyle(.white, .black.opacity(0.6))
                                .font(.body)
                        }
                        .buttonStyle(.plain)
                        .offset(x: 6, y: -6)
                        .accessibilityLabel(Text("Remove \(item.name)"))
                    }
                    .accessibilityElement(children: .contain)
                    .accessibilityLabel(Text(item.error ?? item.name))
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 12)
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
