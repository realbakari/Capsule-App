import SwiftUI

/*
 * A decision an agent is waiting on.
 *
 * The first line is what would happen, in full: "Run npm test in
 * weather-app". What to look twice at comes straight after it, in red and in
 * words; who asks, and why, comes third. A command too long for the line sits
 * in its own well. Every answer is on one row, the wider ones behind "More
 * choices".
 *
 * Allow once, or (over a pinned phone pairing, on a thread whose agent keeps
 * the answer) allow for the rest of this thread's agent session. Choices the
 * computer would refuse aren't offered. Standing permissions are still
 * changed on the computer. A decision is sent exactly once: if the
 * connection drops before the answer comes back, the card says so and
 * re-enables, leaving it to the user to check rather than resending.
 */
struct ApprovalCard: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(Workspace.self) private var workspace
    let approval: Approval
    /// False once the run that asked has ended; the request can't be answered.
    let runIsLive: Bool
    @State private var sending: Workspace.Decision?
    @State private var error: String?
    @State private var showAll = false
    @State private var detailHeight: CGFloat = 0
    /// When the card came on screen: a tap meant for what was there before it must not answer it.
    @State private var arrived = Date.now
    /// Grows with the text, so the cap stays about ten lines.
    @ScaledMetric(relativeTo: .footnote) private var detailCap: CGFloat = 160

    private var summary: RequestSummary {
        let threadID = workspace.latestRuns.first { $0.value.id == approval.runId }?.key
        return RequestSummary(approval, project: threadID.flatMap(workspace.thread).flatMap { workspace.project($0.projectId) })
    }

    /// The reason, unless it only repeats the action.
    static func reason(_ approval: Approval) -> String? {
        let reason = approval.reason.trimmingCharacters(in: .whitespacesAndNewlines)
        let action = approval.action.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !reason.isEmpty, reason != "The agent is waiting for your approval.", reason.caseInsensitiveCompare(action) != .orderedSame,
              reason.trimmingCharacters(in: CharacterSet(charactersIn: ".")).caseInsensitiveCompare(action) != .orderedSame else { return nil }
        return reason
    }

    /// Long enough to have seen the card, short enough not to be noticed.
    static func accepts(tapAt now: Date, arrived: Date) -> Bool { now.timeIntervalSince(arrived) >= 0.6 }

    private var offersThread: Bool { workspace.offersAllowForThread(approval) }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            RequestSentence(summary: summary, font: .title3).accessibilityAddTraits(.isHeader)
            RequestRisks(risks: summary.risks)
            if let detail {
                // A long command scrolls in place, so the buttons under it stay on screen.
                CappedHeight(max: showAll ? .infinity : cap) {
                    ScrollView {
                        Text(verbatim: detail.showingHidden)
                            .font(.footnote.monospaced())
                            .foregroundStyle(Color.textPrimary)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(12)
                            .textSelection(.enabled)
                            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { detailHeight = $0 }
                    }
                    .scrollBounceBehavior(.basedOnSize)
                }
                .background(Color.screen, in: .rect(cornerRadius: 10, style: .continuous))
                .clipShape(.rect(cornerRadius: 10, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(Color.hairline, lineWidth: 0.5))
                if detailHeight > cap + 1 {
                    Button(showAll ? "Show less" : "Show all") { showAll.toggle() }
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(Color.textSecondary)
                        .buttonStyle(InlineButtonStyle())
                }
                if approval.details?["truncated"]?.bool == true {
                    Label("Only part of this request is shown.", systemImage: "exclamationmark.triangle")
                        .font(.footnote).foregroundStyle(Color.attention)
                }
            }
            HStack(alignment: .firstTextBaseline, spacing: 7) {
                if let harness = Harness(name: approval.agentName) {
                    HarnessMark(harness, size: 14).alignmentGuide(.firstTextBaseline) { $0[.bottom] - 2 }.accessibilityHidden(true)
                }
                let who = approval.agentName ?? String(localized: "The agent")
                Text(verbatim: Self.reason(approval).map { "\(who): \($0.showingHidden)" } ?? String(localized: "\(who) is waiting"))
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .reads(like: Self.reason(approval) ?? who)
            }
            .font(.subheadline)
            .foregroundStyle(Color.textSecondary)
            if let target = approval.namedTarget, target != approval.subject ?? target, summary.place == nil {
                Label {
                    Text(verbatim: target.showingHidden).lineLimit(1).truncationMode(.head)
                } icon: {
                    Image(systemName: "folder")
                }
                .font(.footnote)
                .foregroundStyle(Color.textMuted)
            }

            if let error {
                Text(error).font(.footnote).foregroundStyle(Color.failure)
            }
            if !runIsLive {
                Label("This turn ended before it was answered.", systemImage: "clock.badge.xmark")
                    .font(.footnote)
                    .foregroundStyle(Color.textMuted)
            } else if workspace.mayControl {
                actions
            } else {
                Label("Answer this on your computer. This device can read but not approve.", systemImage: "eye")
                    .font(.footnote)
                    .foregroundStyle(Color.textMuted)
            }
        }
        .decisionCard(flagged: runIsLive && !summary.risks.isEmpty)
        .onAppear { arrived = .now }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("Approval needed: \(summary.text)"))
        .accessibilityActions {
            if runIsLive && workspace.canControl && sending == nil {
                if approval.canApproveOnce { Button("Allow once") { decide(.once) } }
                Button("Deny") { decide(.deny) }
                Button("Deny and reply") { denyAndReply() }
                if offersThread { Button("Allow for this conversation") { decide(.thread) } }
            }
        }
    }

    private var actions: some View {
        let stacked = typeSize.isAccessibilitySize
        let layout = stacked ? AnyLayout(VStackLayout(spacing: 8)) : AnyLayout(HStackLayout(spacing: 10))
        return VStack(alignment: .leading, spacing: 8) {
            layout {
                DecisionButton(title: "Deny", busy: sending == .deny, prominent: false) { decide(.deny) }
                // A choice the computer would refuse isn't drawn.
                if approval.canApproveOnce {
                    DecisionButton(title: "Allow once", busy: sending == .once, prominent: true) { decide(.once) }
                }
                moreChoices(stacked: stacked)
            }
            if !approval.canApproveOnce {
                Text("This agent didn't offer Allow once. Deny, or change the agent's settings on your computer.")
                    .font(.footnote)
                    .foregroundStyle(Color.textMuted)
            }
            if !workspace.canControl {
                Label("Waiting for your computer…", systemImage: "bolt.horizontal")
                    .font(.footnote)
                    .foregroundStyle(Color.textMuted)
            }
        }
        .disabled(sending != nil || !workspace.canControl)
    }

    private func moreChoices(stacked: Bool) -> some View {
        Menu {
            if offersThread {
                Button("Allow for this conversation", systemImage: "checkmark.circle") { decide(.thread) }
                Divider()
            }
            // Say no and steer: the agent hears why from your next message.
            Button("Deny and reply", systemImage: "arrowshape.turn.up.left") { denyAndReply() }
        } label: {
            ZStack {
                if stacked {
                    Text("More choices").opacity(sending == .thread ? 0 : 1)
                } else {
                    Image(systemName: "ellipsis").opacity(sending == .thread ? 0 : 1).accessibilityHidden(true)
                }
                if sending == .thread { ProgressView() }
            }
            .font(.body.weight(.semibold))
            .foregroundStyle(Color.textSecondary)
            .frame(minWidth: 44, maxWidth: stacked ? .infinity : 44, minHeight: 44)
            .background(Color.subtle, in: .capsule)
            .overlay(Capsule().strokeBorder(Color.hairline, lineWidth: 0.5))
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text("More choices"))
        .accessibilityHint(offersThread ? Text("Deny and reply, or allow this kind of request until the agent session ends.")
                                        : Text("Deny, then tell the agent what to do instead."))
    }

    /// The whole request, when the sentence above can't hold it.
    private var detail: String? { summary.body }
    private var cap: CGFloat { min(detailCap, 280) }

    /// Denies, then opens the message box for what to do instead.
    private func denyAndReply() {
        guard Self.accepts(tapAt: .now, arrived: arrived) else { return }
        let threadID = workspace.latestRuns.first { $0.value.id == approval.runId }?.key
        decide(.deny)
        if let threadID { workspace.pendingInsert = (threadID, "") }
    }

    private func decide(_ decision: Workspace.Decision) {
        guard Self.accepts(tapAt: .now, arrived: arrived) else { return }
        sending = decision
        Haptics.tap()
        Task {
            do {
                try await workspace.resolve(approval, decision)
                Haptics.success()
            } catch {
                self.error = error.localizedDescription
                sending = nil
                Haptics.warning()
            }
        }
    }
}

extension View {
    /// The surface an approval and a question share: flat, at the message box's level.
    /// The red edge of a flagged request is a warning, so it is drawn heavier than a resting one.
    func decisionCard(flagged: Bool = false) -> some View {
        padding(16)
            .background(Color.card, in: .rect(cornerRadius: 26, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 26, style: .continuous).strokeBorder(flagged ? Color.failure.opacity(0.45) : .hairline, lineWidth: flagged ? 1 : 0.5))
    }
}

struct DecisionButton: View {
    let title: LocalizedStringKey
    let busy: Bool
    let prominent: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            ZStack {
                Text(title).opacity(busy ? 0 : 1)
                if busy { ProgressView().tint(prominent ? Color.screen : Color.textPrimary) }
            }
            .font(.body.weight(.semibold))
            .lineLimit(1)
            .minimumScaleFactor(0.75)
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(prominent ? Color.textPrimary : Color.subtle, in: .capsule)
            // A hairline keeps the quiet choice a button without competing with the filled one.
            .overlay { if !prominent { Capsule().strokeBorder(Color.hairline, lineWidth: 0.5) } }
            .foregroundStyle(prominent ? Color.screen : Color.textPrimary)
        }
        .buttonStyle(.plain)
        .hoverEffect(.highlight)
    }
}
