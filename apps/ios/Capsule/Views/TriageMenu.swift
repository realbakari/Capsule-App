import SwiftUI

/// Done and later, for a conversation's menus. Coming back from either is in the same place.
struct TriageMenu: View {
    @Environment(Workspace.self) private var workspace
    let thread: ChatThread
    let settle: () -> Void
    let snooze: (Date) -> Void
    let pickTime: () -> Void

    var body: some View {
        let shelf = workspace.shelf(of: thread)
        if shelf != .active, workspace.canTriage, !thread.isArchived {
            Button(shelf == .snoozed ? "Wake now" : "Return to active", systemImage: shelf == .snoozed ? "bell" : "tray.and.arrow.up", action: settle)
        } else if workspace.maySettle(thread) {
            Button("Settle", systemImage: "tray.and.arrow.down", action: settle)
            Menu {
                ForEach(SnoozePreset.all()) { preset in
                    Button { snooze(preset.date) } label: {
                        Text(verbatim: preset.label)
                        Text(verbatim: SnoozePreset.when(preset.date))
                    }
                }
                Button("Pick a time…", systemImage: "calendar", action: pickTime)
            } label: {
                Label("Snooze", systemImage: "moon.zzz")
            }
        }
    }
}

/// Until when: the same times as the menu, and any other.
struct SnoozeSheet: View {
    @Environment(\.dismiss) private var dismiss
    let title: String
    let snooze: (Date) -> Void
    @State private var date = SnoozePreset.all().first { $0.id == .tomorrow }?.date ?? .now.addingTimeInterval(86_400)

    var body: some View {
        // The computer takes a time from half a minute to a year ahead.
        let range = Date.now.addingTimeInterval(120)...Date.now.addingTimeInterval(365 * 86_400)
        NavigationStack {
            CapsuleForm {
                Section {
                    ForEach(SnoozePreset.all()) { preset in
                        Button { choose(preset.date) } label: {
                            LabeledContent { Text(verbatim: SnoozePreset.when(preset.date)) } label: { Text(verbatim: preset.label) }
                                .labeledContentStyle(.capsule)
                                .contentShape(.rect)
                        }
                        .buttonStyle(.plain)
                    }
                }
                Section {
                    DatePicker("Another time", selection: $date, in: range)
                    Button("Snooze until then") { choose(max(date, range.lowerBound)) }.fontWeight(.semibold)
                } footer: {
                    Text("It comes back at that time, or as soon as its agent starts a new turn.").foregroundStyle(Color.textMuted)
                }
            }
            .navigationTitle("Snooze")
            .navigationSubtitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(role: .close) { dismiss() } } }
        }
        .tint(Color.textPrimary)
        .presentationDetents([.medium, .large])
    }

    private func choose(_ date: Date) {
        snooze(date)
        dismiss()
    }
}

/// The label of conversations put away: how many, and a tap shows them.
struct ShelfHeader: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let label: LocalizedStringResource
    let count: Int
    let open: Bool
    let toggle: () -> Void

    var body: some View {
        Button(action: toggle) {
            HStack(spacing: 8) {
                Text(label).font(.subheadline.weight(.semibold)).foregroundStyle(Color.textSecondary)
                Text(count, format: .number).font(.subheadline.monospacedDigit()).foregroundStyle(Color.textMuted)
                Spacer(minLength: 0)
                Image(systemName: "chevron.down").font(.caption2.weight(.semibold)).foregroundStyle(Color.textMuted)
                    .rotationEffect(.degrees(open ? 180 : 0))
                    .animation(reduceMotion ? nil : .snappy(duration: 0.2), value: open)
            }
            .frame(minHeight: 44)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits([.isHeader, .isButton])
        .accessibilityHint(Text(open ? "Hides them." : "Shows them."))
        .listRowInsets(EdgeInsets(top: 4, leading: WorkspaceLayout.gutter, bottom: 0, trailing: WorkspaceLayout.gutter))
        .listRowBackground(Color.screen)
        .listRowSeparator(.hidden)
    }
}
