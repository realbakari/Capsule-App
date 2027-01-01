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
    let sendBack: (ChannelMessage, _ begin: String) -> Void
    let act: (ChannelOp) -> Void

    private var pinned: Bool { channel.pins?.contains(message.seq) == true }

    var body: some View {
        if message.isNotice {
            Text(verbatim: message.text).font(.footnote).foregroundStyle(Color.textMuted).multilineTextAlignment(.center)
                .frame(maxWidth: .infinity).padding(.top, 16)
        } else {
            VStack(alignment: .leading, spacing: 8) {
                if !joined { author }
                if !message.text.isEmpty { MarkdownView(text: ChannelNaming.marked(message, members: channel.members)) }
                if let files = message.files, !files.isEmpty { AttachmentStrip(source: .channel(channel.id, seq: message.seq), attachments: files, edge: .leading) }
                if let task = message.task {
                    TaskLine(message: message, task: task, act: act)
                    if isRoot, task.isDone { TaskResult(message: message, task: task, channel: channel, openChanges: openChanges, sendBack: sendBack) }
                }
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
                Text(verbatim: ChannelWords.author(message.from)).font(.subheadline.weight(.semibold)).foregroundStyle(Color.textPrimary).lineLimit(1)
                Text(message.createdAt.messageTime).font(.footnote.monospacedDigit()).foregroundStyle(Color.textMuted).fixedSize()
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
        if !message.text.isEmpty { CopyButton(text: message.text, cut: false) }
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

/// What came of a finished task, at the head of its thread: who changed what, the checks that ran, who read it and what was not checked.
private struct TaskResult: View {
    @Environment(Workspace.self) private var workspace
    let message: ChannelMessage
    let task: ChannelMessage.Task
    let channel: Channel
    let openChanges: (_ runID: String, _ threadID: String) -> Void
    /// Opens the task again, with a message to its owner begun.
    let sendBack: (ChannelMessage, _ begin: String) -> Void
    @State private var report: TaskReport?
    @State private var showsPassed = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let report {
                if !report.changes.isEmpty { part("Changed") { ForEach(report.changes, id: \.sessionId, content: changed) } }
                if !report.changes.isEmpty || !report.checks.isEmpty { part("Checks") { checks(report) } }
                if !report.readers.isEmpty { part("Read by") { Text(verbatim: report.readers.formatted(.list(type: .and))) } }
            }
            if let left = task.notChecked { part("Not checked") { Text(verbatim: left) } }
            if workspace.mayTalk, channel.endedAt == nil {
                Button("Send back") { sendBack(message, task.opening(missing: report?.missing ?? "")) }
                    .fontWeight(.semibold).buttonStyle(InlineButtonStyle())
                    .disabled(!workspace.canTalk)
                    .accessibilityHint(Text("Opens the task again, so you can write what is missing."))
            }
        }
        .font(.subheadline)
        .foregroundStyle(Color.textPrimary)
        .padding(.top, 2)
        // Its turns may still be ending when the task is marked done.
        .task(id: workspace.channel(channel.id)?.working(in: message.seq).count) { report = await workspace.taskReport(channel.id, message.seq) ?? report }
    }

    private func part(_ title: LocalizedStringKey, @ViewBuilder _ content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.footnote).foregroundStyle(Color.textMuted).accessibilityAddTraits(.isHeader)
            content().fixedSize(horizontal: false, vertical: true)
        }
    }

    private func changed(_ change: TaskReport.Change) -> some View {
        Button { openChanges(change.runId, change.sessionId) } label: {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                let name = Text(verbatim: change.member).fontWeight(.semibold)
                Group {
                    if change.files == 0 { Text("\(name) files that weren’t recorded") }
                    else if change.lost == true { Text("\(name) \(change.files) files, and more that wasn’t recorded") }
                    else { Text("\(name) \(change.files) files") }
                }
                .multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                if change.added != nil || change.removed != nil { LineCounts(added: change.added, removed: change.removed).fixedSize() }
            }
        }
        .buttonStyle(InlineButtonStyle())
        .disabled(change.files == 0)
    }

    /// What needs the person is named. Checks that passed are counted when there are many.
    @ViewBuilder private func checks(_ report: TaskReport) -> some View {
        let passed = report.checks.filter(\.stands), open = report.openChecks
        if report.checks.isEmpty { Text("None ran") }
        ForEach(open, id: \.self, content: ran)
        if passed.count <= 3 || showsPassed { ForEach(passed, id: \.self, content: ran) }
        else {
            Button { showsPassed = true } label: {
                HStack {
                    open.isEmpty ? Text("All \(passed.count) passed") : Text("\(passed.count) others passed")
                    Spacer(minLength: 12)
                    Text("Show").foregroundStyle(Color.textSecondary)
                }
            }
            .buttonStyle(InlineButtonStyle())
        }
    }

    private func ran(_ check: TaskReport.Check) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(verbatim: check.command).font(.footnote.monospaced()).lineLimit(2).truncationMode(.middle)
            Spacer(minLength: 0)
            outcome(check).foregroundStyle(check.result == "failed" ? Color.failure : .textSecondary).fixedSize()
        }
        .accessibilityElement(children: .combine)
    }

    private func outcome(_ check: TaskReport.Check) -> Text {
        switch check.result {
        case "passed": check.stale == true ? Text("Out of date") : Text("Passed")
        case "failed": Text("Failed")
        case "none": Text("Ran no tests")
        default: Text("No result")
        }
    }
}
