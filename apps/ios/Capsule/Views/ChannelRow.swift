import SwiftUI

/// One channel in the list: who is at work there, or what was said last.
struct ChannelRow: View {
    let summary: ChannelSummary
    /// No connection: an agent that was working may have stopped since.
    var outOfTouch = false
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let large = typeSize.isAccessibilitySize
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            if !large { IconTile(symbol: "number", size: 24).alignmentGuide(.firstTextBaseline) { $0[.bottom] - 6 } }
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(verbatim: summary.channel.name).font(.title3.weight(summary.unread > 0 ? .semibold : .regular)).foregroundStyle(Color.textPrimary)
                        .lineLimit(large ? nil : 1)
                    if summary.channel.endedAt != nil { Image(systemName: "archivebox").font(.footnote).accessibilityLabel(Text("Archived")) }
                    Spacer(minLength: 0)
                    if let at = summary.last?.at { Text(at.relativeTime).font(.subheadline.monospacedDigit()).fixedSize() }
                    if summary.unread > 0 {
                        Text(verbatim: summary.unread > 99 ? "99+" : "\(summary.unread)")
                            .font(.caption.weight(.semibold).monospacedDigit())
                            .foregroundStyle(summary.asked > 0 ? Color.attention : Color.textPrimary)
                            .padding(.horizontal, 7).padding(.vertical, 2)
                            .background(summary.asked > 0 ? Color.attentionBackground : Color.subtleStrong, in: .capsule)
                            .fixedSize()
                            .accessibilityLabel(summary.asked > 0 ? Text("\(summary.unread) unread, and you were asked") : Text("\(summary.unread) unread"))
                    }
                }
                news.font(.subheadline).lineLimit(large ? 3 : 1).multilineTextAlignment(.leading)
            }
        }
        .foregroundStyle(Color.textMuted)
        .padding(.vertical, 11)
        .frame(maxWidth: .infinity, minHeight: 46, alignment: .leading)
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private var news: some View {
        let working = summary.working(), waiting = working.filter { summary.states[$0.sessionId] == "needs-you" }
        if !waiting.isEmpty {
            Text(ChannelWords.working(waiting, summary.states)).fontWeight(.medium).foregroundStyle(Color.attention)
        } else if !working.isEmpty, !outOfTouch {
            HStack(spacing: 6) {
                WorkingPulse()
                Text(ChannelWords.working(working, summary.states)).fontWeight(.medium)
            }
            .foregroundStyle(Color.textSecondary)
        } else if let last = summary.last {
            Text(verbatim: "\(ChannelWords.author(last.from)): \(ChannelNaming.preview(last.text))")
        } else {
            Text("No messages yet")
        }
    }
}

enum ChannelWords {
    static func author(_ name: String) -> String {
        switch name { case "you": String(localized: "You"); case "capsule": "Capsule"; default: name }
    }
    /// Who is at work. When all of them wait for an answer, that.
    static func working(_ all: [ChannelMember], _ states: [String: String]) -> String {
        let busy = all.filter { states[$0.sessionId] != "needs-you" }, members = busy.isEmpty ? all : busy
        if busy.isEmpty { return members.count == 1 ? String(localized: "\(members[0].name) is waiting for you") : String(localized: "\(members.map(\.name).formatted(.list(type: .and))) are waiting for you") }
        return members.count == 1 ? String(localized: "\(members[0].name) is working") : String(localized: "\(members.map(\.name).formatted(.list(type: .and))) are working")
    }
}

/// Who wrote something: the agent's own mark, or the person's.
struct ChannelFace: View {
    let name: String
    let channel: Channel
    var size: CGFloat = 26
    @ScaledMetric(relativeTo: .body) private var scale: CGFloat = 1

    var body: some View {
        let side = size * min(scale, 1.8)
        Group {
            if let harness = channel.member(name).flatMap({ Harness($0.harnessId) }) {
                HarnessMark(harness, size: size * 0.58)
            } else {
                Image(systemName: name == "you" ? "person.fill" : name == "all" ? "person.2.fill" : "terminal").font(.system(size: side * 0.5, weight: .medium))
                    .foregroundStyle(name == "you" ? Color.screen : Color.textMuted)
            }
        }
        .frame(width: side, height: side)
        .background(name == "you" ? Color.textPrimary : Color.subtle, in: .rect(cornerRadius: side * 0.28, style: .continuous))
        .accessibilityHidden(true)
    }
}
