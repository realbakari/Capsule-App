import SwiftUI

/// One message of a channel, with its task and the way to its replies.
struct ChannelMessageView: View {
    @Environment(Workspace.self) private var workspace
    @Environment(\.openRef) private var openRef
    @Environment(\.openURL) private var openURL
    let message: ChannelMessage
    let channel: Channel
    /// Follows its author's last message, so it needs no name again.
    let joined: Bool
    /// It began the thread on screen.
    let isRoot: Bool
    /// Its thread has replies not seen yet.
    let news: Bool
    /// In the feed, where a message opens its thread.
    let openReplies: (() -> Void)?
    let openChanges: (_ runID: String, _ threadID: String) -> Void
    let openFile: (FileRef, ChannelMember) -> Void
    let openThread: (String) -> Void
    let act: (ChannelOp) -> Void

    private var pinned: Bool { channel.pins?.contains(message.seq) == true }

    var body: some View {
        if message.isNotice {
            Text(verbatim: message.text).font(.footnote).foregroundStyle(Color.textMuted).multilineTextAlignment(.center)
                .frame(maxWidth: .infinity).padding(.top, 16)
        } else {
            VStack(alignment: .leading, spacing: 8) {
                if !joined { author }
                MarkdownView(text: ChannelNaming.marked(message, members: channel.members))
                if let task = message.task { TaskLine(message: message, task: task, act: act) }
                if let openReplies, let last = message.lastReply, let count = message.replies, count > 0 {
                    Button(action: openReplies) { replies(count, last) }.buttonStyle(RowButtonStyle())
                }
            }
            .padding(.top, joined ? 8 : 20)
            .padding(.bottom, isRoot ? 4 : 0)
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(.rect)
            .onTapGesture { openReplies?() }
            .liftedWhole()
            .contextMenu { menu }
            .environment(\.openURL, OpenURLAction { url in
                if let ref = FileRef(url: url) ?? FileRef(relativeLink: url) {
                    guard let member = channel.member(message.from) ?? channel.members.first else { return .discarded }
                    openFile(ref, member)
                } else if url.scheme == ChannelNaming.refScheme, let root = url.host().flatMap({ Int($0) }) { openRef?.go(root) }
                else { openURL(url) }
                return .handled
            })
            .accessibilityElement(children: .contain)
            .accessibilityActions { if let openReplies { Button("Reply in thread", action: openReplies) } }
        }
    }

    private var author: some View {
        HStack(spacing: 8) {
            ChannelFace(name: message.from, channel: channel)
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(verbatim: ChannelWords.author(message.from)).font(.subheadline.weight(.semibold)).foregroundStyle(Color.textPrimary)
                Text(message.createdAt.messageTime).font(.footnote.monospacedDigit()).foregroundStyle(Color.textMuted)
                if pinned { Image(systemName: "pin.fill").font(.caption2).foregroundStyle(Color.textMuted).accessibilityLabel(Text("Pinned")) }
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func replies(_ count: Int, _ last: ChannelMessage.Reply) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            if news { Circle().fill(Color.attention).frame(width: 7, height: 7).alignmentGuide(.firstTextBaseline) { $0[.bottom] + 1 }.accessibilityLabel(Text("New")) }
            Text("\(count) replies").fontWeight(.semibold).foregroundStyle(Color.textPrimary).fixedSize()
            Text(verbatim: "\(ChannelWords.author(last.from)): \(ChannelNaming.preview(last.text))").foregroundStyle(Color.textMuted).lineLimit(1)
            Spacer(minLength: 0)
            Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(Color.textMuted).accessibilityHidden(true)
        }
        .font(.subheadline)
        .frame(minHeight: 44)
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private var menu: some View {
        if let openReplies { Button("Reply in thread", systemImage: "arrowshape.turn.up.left", action: openReplies) }
        if workspace.canTalk {
            Button(pinned ? "Unpin" : "Pin", systemImage: pinned ? "pin.slash" : "pin") { act(.pin(message.seq, !pinned)) }
            if message.task == nil { Button("Make this a task", systemImage: "checklist") { act(.task(message.seq, done: false)) } }
        }
        if let member = channel.member(message.from) {
            if let runID = message.runId { Button("Changes in this turn", systemImage: "plusminus") { openChanges(runID, member.sessionId) } }
            Button("Open \(member.name)’s conversation", systemImage: "bubble.left.and.text.bubble.right") { openThread(member.sessionId) }
        }
        CopyButton(text: message.text, cut: false)
    }
}

/// Whose task it is, and whether it is done.
struct TaskLine: View {
    @Environment(Workspace.self) private var workspace
    let message: ChannelMessage
    let task: ChannelMessage.Task
    let act: (ChannelOp) -> Void

    var body: some View {
        Button { act(.task(message.seq, done: !task.isDone)) } label: {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Image(systemName: task.isDone ? "checkmark.circle.fill" : "circle").foregroundStyle(task.isDone ? Color.success : Color.textMuted)
                task.owner.map { Text("Task for \($0)") } ?? Text("Task")
                Text(task.isDone ? "Done" : "Open").foregroundStyle(Color.textMuted)
            }
            .font(.subheadline)
            .foregroundStyle(Color.textSecondary)
        }
        .buttonStyle(InlineButtonStyle())
        .disabled(!workspace.canTalk)
        .accessibilityHint(task.isDone ? Text("Opens the task again.") : Text("Marks the task as done."))
    }
}
