import SwiftUI

/// Paired computers in the order Settings lists them: the one in use, then the
/// others, with pairings that ended kept apart.
nonisolated struct ComputerList {
    let usable: [PairedHost]
    let ended: [PairedHost]

    init(_ hosts: [PairedHost], active: UUID?) {
        // The one in use stays in sight even when its pairing has ended.
        let current = hosts.filter { $0.id == active }
        let others = hosts.filter { $0.id != active }
        let over = others.filter(\.isExpired)
        // One is no longer than the line that would hide it.
        let folds = over.count > 1
        usable = current + others.filter { !$0.isExpired } + (folds ? [] : over)
        ended = folds ? over : []
    }
}

/// How a paired computer is doing, in the words and colour every screen uses.
struct ComputerStanding {
    let text: String
    let color: Color
    var needsPairing = false
    var isConnected = false

    @MainActor init(_ host: PairedHost, in workspace: Workspace) {
        let active = host.id == workspace.activeHostID && !workspace.isSample
        let watcher = workspace.watchers[host.id]
        guard !host.isExpired, let state = active ? workspace.connectionState : watcher?.state else {
            needsPairing = host.isExpired
            text = host.isExpired ? String(localized: "Pairing ended") : String(localized: "Not in use")
            color = host.isExpired ? .failure : .textMuted
            return
        }
        switch state {
        case .ready:
            isConnected = true
            text = active ? String(localized: "Connected") : watcher.map(HostMenu.summary) ?? String(localized: "Connected")
            color = !active && (watcher?.needsYou ?? 0) > 0 ? .attention : .success
        case .connecting: text = String(localized: "Connecting…"); color = .textMuted
        case .waiting: text = String(localized: "Offline"); color = .attention
        case .untrusted: text = String(localized: "Couldn't verify"); color = .failure
        case .unauthorized: text = String(localized: "Pairing ended"); color = .failure; needsPairing = true
        case .idle: text = String(localized: "Not connected"); color = .textMuted
        }
    }
}

struct HostRow: View {
    @Environment(Workspace.self) private var workspace
    @Environment(\.dynamicTypeSize) private var typeSize
    let host: PairedHost

    /// What sets this pairing apart; being able to send and approve is the usual case and goes unsaid.
    private var notes: [String] {
        var parts: [String] = []
        if let apart = host.distinguisher(among: workspace.hosts) { parts.append(apart) }
        if !host.canControl { parts.append(String(localized: "Read only")) }
        if !host.isExpired, host.expiresAt.timeIntervalSinceNow < 7 * 86_400 {
            parts.append(String(localized: "ends \(host.expiresAt.formatted(.relative(presentation: .named)))"))
        }
        return parts
    }

    var body: some View {
        let large = typeSize.isAccessibilitySize
        let standing = ComputerStanding(host, in: workspace)
        HStack(spacing: 12) {
            // At the largest text sizes the words need its room.
            if !large {
                Image(systemName: "desktopcomputer").font(.title3).foregroundStyle(Color.textMuted)
                    .frame(width: 28).accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: host.name).font(.body.weight(.medium)).foregroundStyle(Color.textPrimary).lineLimit(large ? nil : 1)
                (Text(verbatim: standing.text).foregroundStyle(standing.color)
                    + Text(verbatim: notes.map { " · " + $0 }.joined()).foregroundStyle(Color.textMuted))
                    .font(.footnote).lineLimit(large ? nil : 2)
            }
        }
        .padding(.vertical, 2)
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(host.id == workspace.activeHostID ? .isSelected : [])
    }
}

/*
 * For a computer reached by a name Bonjour can't see (a VPN or tailnet
 * address). The pinned certificate still has to match, so a wrong address
 * fails safely.
 */
struct AddressEditor: View {
    @Environment(Workspace.self) private var workspace
    @Environment(\.dismiss) private var dismiss
    let host: PairedHost
    @State private var address = ""
    @State private var port = ""
    @State private var invalid = false

    private var portNumber: Int? { Int(port).flatMap { (1...65535).contains($0) ? $0 : nil } }
    private var trimmed: String { address.trimmingCharacters(in: .whitespaces) }

    private func save() async {
        guard let portNumber, await workspace.updateAddress(of: host.id, host: trimmed, port: portNumber) else {
            invalid = true
            Haptics.warning()
            return
        }
        dismiss()
    }

    var body: some View {
        NavigationStack {
            CapsuleForm {
                Section {
                    LabeledContent("Address") {
                        TextField("Address", text: $address, prompt: Text(verbatim: "192.168.1.20"))
                            .multilineTextAlignment(.trailing)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)
                            .onChange(of: address) { invalid = false }
                    }
                    LabeledContent("Port") {
                        TextField("Port", text: $port, prompt: Text(verbatim: "51102"))
                            .multilineTextAlignment(.trailing)
                            .keyboardType(.numberPad)
                            .onChange(of: port) { invalid = false }
                    }
                    if invalid {
                        Text(host.fingerprint != nil
                             ? "Enter your computer's IP address, such as 192.168.1.20. It doesn't answer to a name. The port goes below it."
                             : "Enter only a name or IP address, such as studio.local or 192.168.1.20, without http:// or a path. The port goes below it.")
                            .font(.footnote).foregroundStyle(Color.failure)
                    }
                } footer: {
                    Text(host.fingerprint != nil
                         ? "Capsule finds your computer on the same network by itself. Set an address for a VPN or private network. The computer's identity is still checked."
                         : "This pairing isn't encrypted, so the address isn't verified. Pair with a phone code for a checked connection.").foregroundStyle(Color.textMuted)
                }
            }
            .navigationTitle(host.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction) }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { Task { await save() } }
                    .disabled(trimmed.isEmpty || portNumber == nil)
                }
            }
            .onAppear { address = host.host; port = String(host.port) }
        }
    }
}

/// One paired computer: how it's doing and what to do about it, then the details.
struct ComputerDetail: View {
    @Environment(Workspace.self) private var workspace
    let host: PairedHost
    let onForget: () -> Void
    let onEditAddress: () -> Void
    let onPair: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var savedBytes = 0

    private var isActive: Bool { workspace.activeHostID == host.id }
    private var current: PairedHost { workspace.hosts.first { $0.id == host.id } ?? host }

    var body: some View {
        let standing = ComputerStanding(current, in: workspace)
        CapsuleForm {
            Section {
                VStack(alignment: .leading, spacing: 14) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(verbatim: standing.text).font(.title3.weight(.semibold)).foregroundStyle(standing.color)
                        Text(explanation(standing)).font(.subheadline).foregroundStyle(Color.textSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .accessibilityElement(children: .combine)
                    if standing.needsPairing {
                        WideButton("Pair again", action: onPair)
                    } else if !isActive {
                        WideButton("Use this computer") { Task { await workspace.activate(current.id) } }
                    } else if !standing.isConnected, !workspace.isSample {
                        WideButton("Reconnect") { Task { await workspace.retryNow() } }
                    }
                }
                .padding(.vertical, 6)
            }
            Section {
                LabeledContent("Security") { Text(current.securityShort) }
                LabeledContent("Address") { Text(verbatim: "\(current.host):\(current.port)").font(.callout.monospaced()) }
                let others = current.places.dropFirst().filter { $0 != current.relay }
                if !others.isEmpty {
                    LabeledContent("Also tries") {
                        VStack(alignment: .trailing, spacing: 2) {
                            ForEach(others, id: \.self) { Text(verbatim: "\($0.host):\($0.port)").font(.callout.monospaced()) }
                        }
                    }
                }
                if current.fingerprint != nil { LabeledContent("From anywhere", value: current.relay != nil ? String(localized: "On") : String(localized: "Off")) }
                if isActive, let version = workspace.computerVersion { LabeledContent(workspace.isConnected ? "Capsule" : "Last known Capsule", value: version) }
                Button("Edit address", action: onEditAddress)
            } header: {
                Text("Connection").foregroundStyle(Color.textMuted)
            } footer: {
                if current.fingerprint != nil, current.relay == nil {
                    Text("\(Text(current.securityDetail)) To connect from another network, turn on Reach it from anywhere on your computer, under Devices & access.").foregroundStyle(Color.textMuted)
                } else {
                    Text(current.securityDetail).foregroundStyle(Color.textMuted)
                }
            }
            Section(titled: "Pairing") {
                LabeledContent("Paired", value: current.pairedAt.formatted(date: .abbreviated, time: .shortened))
                LabeledContent(current.isExpired ? "Ended" : "Ends", value: current.expiresAt.formatted(date: .abbreviated, time: .shortened))
                if isActive, let last = workspace.lastConnected {
                    LabeledContent("Last connected", value: last.formatted(.relative(presentation: .named)))
                }
            }
            Section {
                LabeledContent("Saved copy", value: savedBytes > 0 ? ByteCountFormatter.string(fromByteCount: Int64(savedBytes), countStyle: .file)
                               : String(localized: "None"))
                // Its main button pairs again, so what's kept from it opens here.
                if savedBytes > 0, standing.needsPairing, !isActive {
                    Button("Show saved conversations") { Task { await workspace.activate(current.id) } }
                }
                if savedBytes > 0 {
                    Button("Clear saved copy", role: .destructive) {
                        workspace.clearSavedCopy(of: current)
                        savedBytes = workspace.savedCopySize(of: current)
                    }
                    .tint(Color.failure)
                }
            } footer: {
                Text("Recent conversations kept on this device for when your computer can't be reached.").foregroundStyle(Color.textMuted)
            }
            Section {
                Button("Forget this computer", role: .destructive, action: onForget).tint(Color.failure)
            }
        }
        // Every row here is a label and a value: one warm grey for every value.
        .labeledContentStyle(.capsule)
        .navigationTitle(current.name)
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { savedBytes = workspace.savedCopySize(of: current) }
        // Forgotten from here: there's nothing left to show or change.
        .onChange(of: workspace.hosts.contains { $0.id == host.id }) { _, paired in if !paired { dismiss() } }
    }

    private func explanation(_ standing: ComputerStanding) -> String {
        if standing.needsPairing {
            return savedBytes > 0 ? String(localized: "Pair again to reconnect. Conversations saved on this device stay readable.")
                : String(localized: "Pair again to reconnect.")
        }
        if isActive, !standing.isConnected, let problem = workspace.lastConnectionProblem { return problem }
        if isActive, workspace.canCommit { return String(localized: "This device can send, stop, approve and commit.") }
        return current.canControl ? String(localized: "This device can send, stop and approve.") : String(localized: "This device can only read.")
    }
}
