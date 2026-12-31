import ActivityKit
import SwiftUI

struct SettingsView: View {
    @Environment(Workspace.self) private var workspace
    @Environment(\.dismiss) private var dismiss
    @State private var showPairing = false
    @State private var showEnded = false
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var notificationsOn = true
    @State private var confirmForget: PairedHost?
    @State private var editAddress: PairedHost?
    @State private var approvalsOn = true
    @State private var turns = Notifier.TurnNotifications.all
    @State private var liveActivitiesOn = true
    /// iOS itself blocks Capsule's notifications, whatever the switch here says.
    @State private var systemBlocksNotifications = false
    @State private var systemBlocksActivities = false
    @State private var usage: ProviderUsageSnapshot?
    @State private var lockProblem: String?
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage("display.theme") private var theme = AppTheme.system.rawValue

    var body: some View {
        NavigationStack {
            CapsuleForm {
                computers

                Section(titled: "Appearance") { themePicker }

                Section {
                    Toggle(isOn: Binding(get: { AppLock.shared.isOn }, set: { on in Task { lockProblem = await AppLock.shared.set(on) } })) {
                        Text("Require \(AppLock.method)")
                    }
                    .tint(Color.success)
                    if let lockProblem { Text(lockProblem).font(.footnote).foregroundStyle(Color.attention) }
                } header: {
                    Text("Lock").foregroundStyle(Color.textMuted)
                } footer: {
                    Text("Asked each time you come back to Capsule. Requests can then be allowed only in the app. Notifications, Live Activities, widgets and the app icon’s menu still show conversation titles.").foregroundStyle(Color.textMuted)
                }

                if workspace.isConnected {
                    UsageSection(snapshot: usage)
                }

                Section {
                    Toggle("Notifications", isOn: $notificationsOn)
                        .tint(Color.success)
                        .onChange(of: notificationsOn) { _, on in
                            workspace.notifier.isEnabled = on
                            if on { Task { await workspace.notifier.requestAuthorizationIfNeeded(); await checkSystemPermission() } }
                        }
                    if notificationsOn && systemBlocksNotifications {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Notifications for Capsule are turned off in iOS Settings, so none arrive.")
                                .font(.footnote).foregroundStyle(Color.attention)
                            if let url = URL(string: UIApplication.openNotificationSettingsURLString) {
                                Link("Open iOS Settings", destination: url).font(.subheadline.weight(.medium)).frame(minHeight: 44)
                            }
                        }
                    }
                    if notificationsOn {
                        Toggle("Approvals", isOn: $approvalsOn)
                            .tint(Color.success)
                            .onChange(of: approvalsOn) { _, on in workspace.notifier.approvalsEnabled = on }
                        Picker("Finished turns", selection: $turns) {
                            Text("All").tag(Notifier.TurnNotifications.all)
                            Text("Only failures").tag(Notifier.TurnNotifications.failures)
                            Text("None").tag(Notifier.TurnNotifications.none)
                        }
                        .onChange(of: turns) { _, value in workspace.notifier.turns = value }
                    }
                    Toggle(isOn: $liveActivitiesOn) {
                        Text("Live Activities")
                        Text("Running turns on the Lock Screen").font(.footnote).foregroundStyle(Color.textMuted)
                    }
                    .tint(Color.success)
                    .onChange(of: liveActivitiesOn) { _, on in workspace.liveActivitiesEnabled = on }
                    if liveActivitiesOn && systemBlocksActivities {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Live Activities for Capsule are turned off in iOS Settings, so none appear.")
                                .font(.footnote).foregroundStyle(Color.attention)
                            if let url = URL(string: UIApplication.openSettingsURLString) {
                                Link("Open iOS Settings", destination: url).font(.subheadline.weight(.medium)).frame(minHeight: 44)
                            }
                        }
                    }
                } header: {
                    Text("Notifications").foregroundStyle(Color.textMuted)
                } footer: {
                    Text("Sent by this device while it's connected and from occasional background checks. They show conversation titles, never messages.").foregroundStyle(Color.textMuted)
                }

                Section {
                    Group {
                        LabeledContent("Version", value: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "—")
                        if let version = workspace.computerVersion {
                            LabeledContent(workspace.isConnected ? "On your computer" : "Last known on your computer", value: version)
                        }
                    }
                    .labeledContentStyle(.capsule)
                    if workspace.computerNeedsUpdate {
                        Label("Update Capsule on your computer for everything in this app to work.", systemImage: "arrow.down.circle")
                            .font(.footnote)
                            .foregroundStyle(Color.attention)
                    }
                    if let privacy = (Bundle.main.object(forInfoDictionaryKey: "CapsulePrivacyPolicyURL") as? String).flatMap(URL.init(string:)) {
                        Link(destination: privacy) { Label("Privacy policy", systemImage: "hand.raised") }
                    }
                    // For trying the app without a computer; with one paired it's only in the way.
                    if workspace.isSample || workspace.hosts.isEmpty {
                        Button {
                            if workspace.isSample { workspace.endSample() } else { workspace.startSample() }
                            dismiss()
                        } label: {
                            Label(workspace.isSample ? "Leave the sample workspace" : "Try the sample workspace", systemImage: "sparkles.rectangle.stack")
                        }
                    }
                } header: {
                    Text("About").foregroundStyle(Color.textMuted)
                } footer: {
                    Text("This app talks only to the computers you pair, never to another server.").foregroundStyle(Color.textMuted)
                }
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(role: .close) { dismiss() }.keyboardShortcut(.cancelAction) }
            }
            .sheet(isPresented: $showPairing) { PairingView() }
            .sheet(item: $editAddress) { host in AddressEditor(host: host) }
            .confirmationDialog(
                "Forget this computer?",
                isPresented: Binding(get: { confirmForget != nil }, set: { if !$0 { confirmForget = nil } }),
                titleVisibility: .visible,
                presenting: confirmForget
            ) { host in
                // Two computers can share a name, so the question says which one.
                let which = [host.name, host.distinguisher(among: workspace.hosts)].compactMap(\.self).joined(separator: " · ")
                Button("Forget \(which)", role: .destructive) {
                    Task { await workspace.forget(host) }
                }
            } message: { _ in
                Text("This device stops connecting and deletes its saved copy. To cut off access on the computer too, choose Revoke under Paired devices there.")
            }
            .task(id: scenePhase) { await checkSystemPermission() }
            // Here, because the section has no view of its own until there's something to show.
            .task(id: workspace.isConnected) { if workspace.isConnected { usage = await workspace.providerUsage() } }
            #if DEBUG
            .task { if UserDefaults.standard.string(forKey: "CapsuleSheet") == "pairing" { showPairing = true } }
            #endif
            .onAppear {
                notificationsOn = workspace.notifier.isEnabled
                approvalsOn = workspace.notifier.approvalsEnabled
                turns = workspace.notifier.turns
                liveActivitiesOn = workspace.liveActivitiesEnabled
            }
        }
    }
}

extension SettingsView {
    private var computers: some View {
        let list = ComputerList(workspace.hosts, active: workspace.activeHostID)
        return Section(titled: "Computers") {
            ForEach(list.usable) { computerRow($0) }
            if !list.ended.isEmpty {
                Button { withAnimation(reduceMotion ? nil : .snappy(duration: 0.25)) { showEnded.toggle() } } label: {
                    HStack(spacing: 12) {
                        if !typeSize.isAccessibilitySize {
                            Image(systemName: "clock.arrow.circlepath").font(.body).foregroundStyle(Color.textMuted).frame(width: 28)
                        }
                        Text("\(list.ended.count) ended pairings").foregroundStyle(Color.textSecondary)
                        Spacer(minLength: 8)
                        Image(systemName: "chevron.down").font(.footnote.weight(.semibold)).foregroundStyle(Color.textMuted)
                            .rotationEffect(.degrees(showEnded ? 180 : 0))
                    }
                    .contentShape(.rect)
                }
                .accessibilityLabel(Text("\(list.ended.count) ended pairings"))
                .accessibilityValue(showEnded ? Text("Expanded") : Text("Collapsed"))
                if showEnded { ForEach(list.ended) { computerRow($0) } }
            }
            Button { showPairing = true } label: { Label("Pair another computer", systemImage: "plus") }
        }
    }

    private func computerRow(_ host: PairedHost) -> some View {
        NavigationLink {
            ComputerDetail(host: host, onForget: { confirmForget = host }, onEditAddress: { editAddress = host }, onPair: { showPairing = true })
        } label: {
            HostRow(host: host)
        }
        .swipeActions {
            // No destructive role: the list would take the row away before the question is answered.
            Button("Forget") { confirmForget = host }.tint(Color.failure)
        }
        .contextMenu {
            Button("Forget this computer", systemImage: "trash", role: .destructive) { confirmForget = host }
        }
    }

    /// All three in sight, except at text sizes where they wouldn't fit side by side.
    @ViewBuilder private var themePicker: some View {
        let picker = Picker("Theme", selection: $theme) {
            ForEach(AppTheme.allCases) { Text($0.title).tag($0.rawValue) }
        }
        if typeSize.isAccessibilitySize { picker } else { picker.pickerStyle(.segmented).labelsHidden() }
    }

    private func checkSystemPermission() async {
        systemBlocksActivities = !ActivityAuthorizationInfo().areActivitiesEnabled
        systemBlocksNotifications = await workspace.notifier.isBlockedBySystem()
    }
}

/// Usage limits a running agent has reported. Shown only when there is something to show.
private struct UsageSection: View {
    let snapshot: ProviderUsageSnapshot?

    var body: some View {
            if let reports = snapshot?.reports, !reports.isEmpty {
                Section {
                    ForEach(reports) { source in
                        TimelineView(.periodic(from: .now, by: 60)) { context in
                            UsageReport(source: source, now: context.date)
                        }
                    }
                } header: {
                    Text("Usage limits").foregroundStyle(Color.textMuted)
                } footer: {
                    Text("As last reported by a running agent; not a live balance.").foregroundStyle(Color.textMuted)
                }
            }
    }
}

/// How a usage report reads: which window, who reported it, and how old it is.
nonisolated enum UsageWording {
    /// A report older than this may be out of date.
    static let staleAfter: TimeInterval = 5 * 60

    static func windowLabel(minutes: Double?) -> String {
        guard let minutes, minutes > 0 else { return String(localized: "Session window") }
        let whole = Int(minutes.rounded())
        if whole == 7 * 24 * 60 { return String(localized: "Weekly window") }
        return whole % 60 == 0 ? String(localized: "\(whole / 60)-hour window") : String(localized: "\(whole)-minute window")
    }

    static func isStale(observedAt: Date, now: Date) -> Bool {
        abs(now.timeIntervalSince(observedAt)) > staleAfter
    }

    /// "As of 14:05 · 3 min ago"
    static func asOf(_ observedAt: Date, now: Date) -> String {
        let time = observedAt.formatted(date: Calendar.current.isDate(observedAt, inSameDayAs: now) ? .omitted : .abbreviated, time: .shortened)
        guard observedAt <= now else { return String(localized: "As of \(time)") }
        let minutes = Int(now.timeIntervalSince(observedAt) / 60)
        let age = minutes == 0 ? String(localized: "less than a minute ago") : String(localized: "\(minutes) min ago")
        return String(localized: "As of \(time) · \(age)")
    }
}

private struct UsageReport: View {
    let source: ProviderUsageSnapshot.Source
    let now: Date

    var body: some View {
        let report = source.report
        let observed = Date(timeIntervalSince1970: report.observedAtMs / 1000)
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline) {
                Text(report.tier.capitalized).font(.body.weight(.medium))
                Spacer()
                if UsageWording.isStale(observedAt: observed, now: now) {
                    Label("May be out of date", systemImage: "clock.badge.exclamationmark")
                        .font(.caption)
                        .foregroundStyle(Color.attention)
                }
            }
            UsageMeter(label: UsageWording.windowLabel(minutes: report.window.windowDurationMins), window: report.window)
            UsageMeter(label: String(localized: "Weekly window"), window: report.weekly)
            VStack(alignment: .leading, spacing: 1) {
                Text("From \(source.title.isEmpty ? String(localized: "an untitled conversation") : source.title)")
                Text(UsageWording.asOf(observed, now: now))
            }
            .font(.caption)
            .foregroundStyle(Color.textTertiary)
        }
        .padding(.vertical, 4)
    }
}

private struct UsageMeter: View {
    let label: String
    let window: ProviderUsageSnapshot.Window

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(label).font(.footnote)
                Spacer()
                Text("\(Int(window.usedPercent.rounded()))%").font(.footnote.monospacedDigit()).foregroundStyle(Color.textSecondary)
            }
            ProgressView(value: min(1, max(0, window.usedPercent / 100)))
                .tint(window.usedPercent >= 90 ? Color.failure : window.usedPercent >= 70 ? Color.attention : Color.success)
            let reset = Date(timeIntervalSince1970: window.resetsAtMs / 1000)
            Text(reset > .now ? "Resets \(reset.formatted(.relative(presentation: .named)))"
                              : "Reset \(reset.formatted(.relative(presentation: .named))), after this report")
                .font(.caption)
                .foregroundStyle(Color.textTertiary)
        }
        .accessibilityElement(children: .combine)
    }
}
