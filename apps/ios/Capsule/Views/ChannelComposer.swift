import PhotosUI
import SwiftUI

/// Writes in a channel or a thread, and says which agents the message starts before it is sent.
struct ChannelComposer: View {
    @Environment(Workspace.self) private var workspace
    @Environment(\.dynamicTypeSize) private var typeSize
    let channel: Channel
    let place: ChannelPlace
    let thread: [ChannelMessage]
    let sent: () -> Void
    let failed: (String?) -> Void
    /// A message to begin with, when a task is sent back. What was being written stays.
    @Binding var beginning: String?
    @State private var text: String
    @State private var isTask = false
    @State private var sending = false
    @State private var choosing: Source?
    @State private var chosen: [PhotosPickerItem] = []
    @FocusState private var focused: Bool

    private enum Source { case photos, camera, files }

    init(channel: Channel, place: ChannelPlace, thread: [ChannelMessage], beginning: Binding<String?>, sent: @escaping () -> Void, failed: @escaping (String?) -> Void) {
        self.channel = channel
        self.place = place
        self.thread = thread
        _beginning = beginning
        self.sent = sent
        self.failed = failed
        _text = State(initialValue: Drafts.load(place.draftKey))
    }

    private var isEmpty: Bool { text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    private var length: Int { text.utf16.count }
    private var canSend: Bool {
        workspace.canTalk && (!isEmpty || !files.wrappedValue.isEmpty) && !files.wrappedValue.blockSending && !sending && length <= ChannelNaming.limit
    }
    private var files: Binding<[PendingAttachment]> {
        Binding { workspace.channelFiles[place] ?? [] } set: { workspace.channelFiles[place] = $0.isEmpty ? nil : $0 }
    }
    private var room: Int { ComposerView.maxFiles - files.wrappedValue.count }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if !choices.isEmpty { suggestions }
            else if let starts {
                Text(starts).font(.footnote).foregroundStyle(Color.textMuted).padding(.horizontal, 16).padding(.top, 10)
            }
            if !files.wrappedValue.isEmpty {
                PendingStrip(items: files) { file in Task { await workspace.sendUp(file.id, in: files, threadID: place.channelID) } }.disabled(sending)
            }
            HStack(alignment: .bottom, spacing: 0) {
                addMenu
                let prompt = place.root == nil ? String(localized: "Message #\(channel.name)") : String(localized: "Reply")
                TextField(prompt, text: $text, prompt: Text(prompt).foregroundStyle(Color.textTertiary), axis: .vertical)
                    .font(.body)
                    .lineLimit(typeSize.isAccessibilitySize ? 1...3 : 1...8)
                    .focused($focused)
                    .padding(.horizontal, 5).padding(.vertical, 10)
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                    .accessibilityLabel(Text("Message"))
                sendButton
            }
            .padding(5)
        }
        .glassSurface(cornerRadius: 27)
        .onChange(of: text) { Drafts.save(text, for: place.draftKey) }
        .onChange(of: beginning, initial: true) { _, begin in
            guard let begin else { return }
            beginning = nil
            let name = begin.prefix { $0 != " " }
            if isEmpty { text = begin } else if name.hasPrefix("@"), !text.contains(name) { text = "\(name) \(text)" }
            focused = true
        }
        .photosPicker(isPresented: isChoosing(.photos), selection: $chosen, maxSelectionCount: max(1, min(4, room)), selectionBehavior: .ordered, matching: .images)
        .onChange(of: chosen) { _, items in
            guard !items.isEmpty else { return }
            chosen = []
            add(PendingAttachment.places(for: items, room: room))
        }
        .fullScreenCover(isPresented: isChoosing(.camera)) {
            CameraPicker { image in Task { await addPhoto { await PhotoReducer.shared.reduce(image) } } }.ignoresSafeArea()
        }
        .fileImporter(isPresented: isChoosing(.files), allowedContentTypes: PastedFiles.files(pdf: workspace.takesPDF)) { result in
            if case .success(let url) = result { addFile(url) }
        }
    }

    /// Whoever the message would start, or how to start someone.
    private var starts: String? {
        if length > ChannelNaming.limit { return String(localized: "Too long to send: \(length) of \(ChannelNaming.limit) characters") }
        guard !channel.members.isEmpty else { return nil }
        let names = ChannelNaming.recipients(of: text, in: channel, thread: thread)
        if !names.isEmpty { return isEmpty && !focused && files.wrappedValue.isEmpty ? nil : String(localized: "Starts \(names.formatted(.list(type: .and)))") }
        return isEmpty && files.wrappedValue.isEmpty ? (focused ? String(localized: "Type @ to start an agent") : nil) : String(localized: "Starts no one")
    }

    private var choices: [String] { focused ? ChannelNaming.choices(for: text, members: channel.members) : [] }

    private var suggestions: some View {
        // A full channel is taller than what a small phone leaves above its keyboard.
        CappedHeight(max: 240) {
            ScrollView {
                VStack(spacing: 0) { ForEach(choices, id: \.self, content: suggestion) }
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .padding(.top, 6)
    }

    private func suggestion(_ choice: String) -> some View {
        Button { name(choice) } label: {
            HStack(spacing: 10) {
                ChannelFace(name: choice, channel: channel, size: 24)
                Text(verbatim: choice).foregroundStyle(Color.textPrimary)
                if let role = choice == "all" ? String(localized: "Everyone") : channel.member(choice)?.role {
                    Text(verbatim: role).foregroundStyle(Color.textMuted).lineLimit(1)
                }
                Spacer(minLength: 0)
            }
            .font(.subheadline)
            .padding(.horizontal, 14)
            .frame(minHeight: 44)
            .contentShape(.rect)
        }
        .buttonStyle(RowButtonStyle())
    }

    private func name(_ name: String) {
        text = ChannelNaming.complete(text, with: name)
        focused = true
        Haptics.selection()
    }

    private var addMenu: some View {
        Menu {
            if workspace.canAttachInChannels, room > 0 {
                Section {
                    Button("Photo library", systemImage: "photo.on.rectangle") { choosing = .photos }
                    if UIImagePickerController.isSourceTypeAvailable(.camera) { Button("Take photo", systemImage: "camera") { choosing = .camera } }
                    Button(workspace.takesPDF ? "File" : "Text file", systemImage: "doc.text") { choosing = .files }
                    // Asking what kind of thing is there doesn't read it; iOS asks before that.
                    if UIPasteboard.general.hasImages { Button("Paste image", systemImage: "doc.on.clipboard", action: paste) }
                }
            }
            Section("Name an agent") {
                ForEach(channel.members) { member in
                    Button { name(member.name) } label: {
                        Text(verbatim: member.name)
                        if let role = member.role { Text(verbatim: role) }
                    }
                }
                if channel.members.count > 1 { Button("Everyone", systemImage: "person.2") { name("all") } }
            }
            Toggle(isOn: $isTask) { Label("Track as a task", systemImage: "checklist") }
        } label: {
            Image(systemName: isTask ? "checklist" : "plus").font(.title3.weight(.medium)).foregroundStyle(Color.textPrimary)
                .frame(width: 44, height: 44).contentShape(.rect)
        }
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .accessibilityLabel(Text("Add to message"))
        .accessibilityValue(isTask ? Text("Task") : Text(""))
    }

    private func isChoosing(_ source: Source) -> Binding<Bool> {
        Binding { choosing == source } set: { if !$0, choosing == source { choosing = nil } }
    }

    private func add(_ added: [PendingAttachment]) {
        failed(nil)
        files.wrappedValue += added.prefix(room)
        for file in added { Task { await workspace.sendUp(file.id, in: files, threadID: place.channelID) } }
    }

    private func addPhoto(_ reduce: () async -> PhotoReducer.Photo?) async {
        var photo = PendingAttachment(name: PendingAttachment.photoName(), mimeType: "image/jpeg", data: Data())
        photo.fill(with: await reduce())
        add([photo])
    }

    private func addFile(_ url: URL) {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard !SharedInbox.isTooLarge(url) else { failed(SharedInbox.tooLarge); return }
        guard let data = try? Data(contentsOf: url) else { failed(String(localized: "Couldn't read that file.")); return }
        let mimeType = PastedFiles.mimeType(url.lastPathComponent)
        // An agent in a channel is one Capsule runs itself.
        if let refusal = workspace.refusal(size: data.count, mimeType: mimeType, direct: true) { failed(refusal); return }
        add([PendingAttachment(name: url.lastPathComponent, mimeType: mimeType, data: data)])
    }

    private func paste() {
        guard let provider = UIPasteboard.general.itemProviders.first(where: { $0.hasItemConformingToTypeIdentifier(UTType.image.identifier) }) else { return }
        Task {
            guard case .image(let data) = await PastedFiles.read(provider) else { failed(String(localized: "Couldn't read that photo.")); return }
            await addPhoto { await PhotoReducer.shared.reduce(data) }
        }
    }

    private var sendButton: some View {
        Button { Task { await send() } } label: {
            Group {
                if sending { ProgressView().tint(Color.primaryText) } else { Image(systemName: "arrow.up").font(.body.weight(.bold)) }
            }
            .frame(width: 36, height: 36)
            .foregroundStyle(canSend ? Color.screen : Color.textMuted)
            .background(canSend ? Color.textPrimary : Color.subtleStrong, in: .circle)
        }
        .buttonStyle(ComposerButtonStyle())
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .keyboardShortcut(.return, modifiers: .command)
        .disabled(!canSend)
        .accessibilityLabel(Text("Send"))
        .accessibilityHint(workspace.canTalk ? Text("") : Text("Waiting for your computer. What you type is kept."))
    }

    private func send() async {
        guard canSend else { return }
        let message = text, attached = files.wrappedValue
        sending = true
        defer { sending = false }
        failed(nil)
        do {
            try await Uploads.send(attached, stored: attached.compactMap(\.uploaded), forget: {}) { file in
                try await workspace.upload(file.data, name: file.name, mimeType: file.mimeType, threadID: place.channelID)
            } send: { try await workspace.change(place.channelID, .post(message, replyTo: place.root, task: isTask, files: $0)) }
            files.wrappedValue.removeAll { file in attached.contains { $0.id == file.id } }
            Haptics.success()
            // Anything typed while it was sent is the next message. Saved here too, for a box that is gone by now.
            let rest = Drafts.remaining(Drafts.load(place.draftKey), afterSending: message)
            Drafts.save(rest, for: place.draftKey)
            text = rest
            isTask = false
            sent()
        } catch {
            failed(error.localizedDescription)
            Haptics.warning()
        }
    }
}
