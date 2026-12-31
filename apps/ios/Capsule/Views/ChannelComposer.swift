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
    @State private var text: String
    @State private var isTask = false
    @State private var sending = false
    @FocusState private var focused: Bool

    init(channel: Channel, place: ChannelPlace, thread: [ChannelMessage], sent: @escaping () -> Void, failed: @escaping (String?) -> Void) {
        self.channel = channel
        self.place = place
        self.thread = thread
        self.sent = sent
        self.failed = failed
        _text = State(initialValue: Drafts.load(place.draftKey))
    }

    private var isEmpty: Bool { text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    private var length: Int { text.utf16.count }
    private var canSend: Bool { workspace.canTalk && !isEmpty && !sending && length <= ChannelNaming.limit }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if !choices.isEmpty { suggestions }
            else if let starts {
                Text(starts).font(.footnote).foregroundStyle(Color.textMuted).padding(.horizontal, 16).padding(.top, 10)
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
    }

    /// Whoever the message would start, or how to start someone.
    private var starts: String? {
        if length > ChannelNaming.limit { return String(localized: "Too long to send: \(length) of \(ChannelNaming.limit) characters") }
        guard !channel.members.isEmpty else { return nil }
        let names = ChannelNaming.recipients(of: text, in: channel, thread: thread)
        if !names.isEmpty { return isEmpty && !focused ? nil : String(localized: "Starts \(names.formatted(.list(type: .and)))") }
        return isEmpty ? (focused ? String(localized: "Name an agent with @ to start it") : nil) : String(localized: "Starts no one")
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
            Image(systemName: isTask ? "checklist" : "at").font(.title3.weight(.medium)).foregroundStyle(Color.textPrimary)
                .frame(width: 44, height: 44).contentShape(.rect)
        }
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .accessibilityLabel(Text("Name an agent or make a task"))
        .accessibilityValue(isTask ? Text("Task") : Text(""))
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
        let message = text
        sending = true
        defer { sending = false }
        failed(nil)
        do {
            try await workspace.change(place.channelID, .post(message, replyTo: place.root, task: isTask))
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
