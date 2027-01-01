import SwiftUI

/// What a channel is about, who is in it, its tasks and what was pinned.
struct ChannelDetails: View {
    @Environment(Workspace.self) private var workspace
    @Environment(\.dismiss) private var dismiss
    let summary: ChannelSummary
    let page: ChannelPage?
    @Binding var error: String?
    let act: (ChannelOp) -> Void
    let openMessage: (Int) -> Void
    let openThread: (String) -> Void

    var body: some View {
        let channel = summary.channel
        NavigationStack {
            CapsuleList {
                if let goal = channel.goal, !goal.isEmpty { Section { Text(verbatim: goal).foregroundStyle(Color.textSecondary) } }
                Section {
                    ForEach(channel.members) { member in
                        Button { openThread(member.sessionId) } label: { row(member, channel) }.buttonStyle(.plain)
                    }
                } header: {
                    Text("Agents").foregroundStyle(Color.textMuted)
                } footer: {
                    Text("Add or remove agents in Capsule on your computer.").foregroundStyle(Color.textMuted)
                }
                if let tasks = page?.tasks, !tasks.isEmpty {
                    Section(titled: "Tasks") {
                        ForEach(tasks) { message in
                            VStack(alignment: .leading, spacing: 6) {
                                said(message, channel)
                                if let task = message.task { TaskLine(message: message, task: task, act: act) }
                            }
                        }
                    }
                }
                if let pinned = page?.pinned, !pinned.isEmpty {
                    Section(titled: "Pinned") {
                        ForEach(pinned) { message in
                            said(message, channel).swipeActions {
                                if workspace.canTalk { Button("Unpin", systemImage: "pin.slash") { act(.pin(message.seq, false)) }.tint(.gray) }
                            }
                        }
                    }
                }
            }
            .safeAreaInset(edge: .bottom) {
                if let error { ErrorStrip(message: error) { self.error = nil }.padding(.horizontal, WorkspaceLayout.gutter).padding(.bottom, 8) }
            }
            .navigationTitle(Text(verbatim: "#\(channel.name)"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(role: .close) { dismiss() }.keyboardShortcut(.cancelAction) } }
        }
    }

    private func row(_ member: ChannelMember, _ channel: Channel) -> some View {
        HStack(spacing: 12) {
            ChannelFace(name: member.name, channel: channel, size: 32)
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: member.name).font(.body.weight(.medium)).foregroundStyle(Color.textPrimary)
                let about = [member.projectId.flatMap { workspace.project($0)?.name }, member.role].compactMap(\.self).filter { !$0.isEmpty }.joined(separator: " · ")
                if !about.isEmpty { Text(verbatim: about).font(.footnote).foregroundStyle(Color.textMuted) }
            }
            Spacer(minLength: 8)
            switch summary.states[member.sessionId] {
            case "needs-you": Text("Needs you").font(.footnote.weight(.medium)).foregroundStyle(Color.attention)
            case "working": Text("Working").font(.footnote).foregroundStyle(Color.textSecondary)
            case "queued": Text("Waiting").font(.footnote).foregroundStyle(Color.textSecondary)
            default: EmptyView()
            }
            Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(Color.textMuted).accessibilityHidden(true)
        }
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
        .accessibilityHint(Text("Opens its conversation."))
    }

    private func said(_ message: ChannelMessage, _ channel: Channel) -> some View {
        Button { openMessage(message.thread ?? message.seq) } label: {
            VStack(alignment: .leading, spacing: 4) {
                Text(verbatim: ChannelNaming.preview(message.words)).lineLimit(3).foregroundStyle(Color.textPrimary).multilineTextAlignment(.leading)
                Text(verbatim: "\(ChannelWords.author(message.from)) · \(message.createdAt.messageTime)").font(.footnote).foregroundStyle(Color.textMuted)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
    }
}
