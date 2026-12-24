import SwiftUI

/*
 * What the agent keeps working toward, over the message field. One line until
 * it is tapped; then the whole goal and what the last check said. A blocked
 * goal says why at once. Stop stays in the field and pauses the goal with it.
 */
struct GoalStrip: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(Workspace.self) private var workspace
    let goal: ThreadGoal
    let model: ThreadModel
    @Binding var error: String?
    @State private var expanded = false
    @State private var busy = false
    @State private var confirmClear = false

    private var working: Bool { model.liveRun != nil }

    var body: some View {
        let resumes = goal.canResume(working: working) && workspace.mayControl
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 4) {
                Button {
                    Haptics.selection()
                    expanded.toggle()
                } label: { line }
                    .buttonStyle(.plain)
                    .accessibilityElement(children: .ignore)
                    .accessibilityAddTraits(.isButton)
                    .accessibilityLabel(Text("\(goal.label(working: working)): \(goal.objective)"))
                    .accessibilityValue(Text(goal.checksLabel ?? ""))
                    .accessibilityHint(Text(expanded ? "Hides the goal's details." : "Shows the goal's details."))
                if resumes, !typeSize.isAccessibilitySize { resume }
                if workspace.mayControl { clear }
            }
            if expanded || goal.status == .blocked { details }
            if resumes, typeSize.isAccessibilitySize { resume }
        }
        .padding(.leading, 16)
        .padding(.trailing, workspace.mayControl ? 4 : 16)
        .padding(.top, 2)
        .disabled(busy)
        .animation(reduceMotion ? nil : .snappy(duration: 0.25), value: expanded)
        .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
        .confirmationDialog("Stop and clear this goal?", isPresented: $confirmClear, titleVisibility: .visible) {
            Button("Stop and clear", role: .destructive) { run { try await workspace.clearGoal(in: model) } }
        } message: { Text("The running turn stops too.") }
    }

    private var line: some View {
        HStack(spacing: 6) {
            Image(systemName: goal.status == .complete ? "checkmark" : "target").font(.caption)
                .foregroundStyle(tint)
            Text(goal.label(working: working)).foregroundStyle(tint).fixedSize()
            Text(expanded ? "" : goal.objective).fontWeight(.medium).foregroundStyle(Color.textPrimary).lineLimit(1)
            Spacer(minLength: 0)
            Image(systemName: "chevron.down")
                .font(.caption2.weight(.semibold))
                .foregroundStyle(Color.textSecondary)
                .rotationEffect(.degrees(expanded ? 180 : 0))
        }
        .font(.subheadline)
        .frame(minHeight: 44)
        .contentShape(.rect)
    }

    private var details: some View {
        VStack(alignment: .leading, spacing: 4) {
            if expanded {
                Text(goal.objective).font(.subheadline.weight(.medium)).foregroundStyle(Color.textPrimary)
                    .lineLimit(12).fixedSize(horizontal: false, vertical: true)
            }
            if let last = goal.lastCheck, !last.isEmpty {
                Text(last).font(.footnote).foregroundStyle(Color.textSecondary)
                    .lineLimit(expanded ? 8 : 2).fixedSize(horizontal: false, vertical: true)
            }
            if expanded, let checks = goal.checksLabel {
                Text(checks).font(.caption.monospacedDigit()).foregroundStyle(Color.textTertiary)
            }
        }
        .padding(.bottom, 8)
        .padding(.trailing, 12)
        .accessibilityElement(children: .combine)
    }

    private var resume: some View {
        Button("Resume") { run { try await workspace.send("/goal resume", to: model) } }
            .font(.subheadline.weight(.semibold))
            .buttonStyle(.plain)
            .foregroundStyle(Color.textPrimary)
            .padding(.horizontal, typeSize.isAccessibilitySize ? 0 : 8)
            .frame(minHeight: 44)
            .contentShape(.rect)
            .disabled(!workspace.canControl)
            .accessibilityHint(Text("The agent picks the goal up again."))
    }

    private var clear: some View {
        Button {
            if working { confirmClear = true } else { run { try await workspace.clearGoal(in: model) } }
        } label: {
            Image(systemName: "xmark").font(.caption.weight(.semibold)).foregroundStyle(Color.textMuted)
                .frame(width: 44, height: 44).contentShape(.rect)
        }
        .buttonStyle(.plain)
        .disabled(!workspace.canControl)
        .accessibilityLabel(working ? Text("Stop and clear the goal") : Text("Clear the goal"))
    }

    private var tint: Color {
        switch goal.status {
        case .complete: .success
        case .blocked: .failure
        default: .textSecondary
        }
    }

    private func run(_ action: @escaping () async throws -> Void) {
        busy = true
        Task {
            defer { busy = false }
            do { try await action(); Haptics.tap() } catch { self.error = error.localizedDescription; Haptics.warning() }
        }
    }
}
