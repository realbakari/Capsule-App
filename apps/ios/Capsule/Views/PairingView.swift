import AVFoundation
import SwiftUI
import VisionKit

/*
 * Pairing: scan the code on the computer's screen, or paste its link. The
 * code is single use and lasts five minutes, so a failure says which of
 * those it was and what to do, rather than "something went wrong".
 */
struct PairingView: View {
    @Environment(Workspace.self) private var workspace
    @Environment(\.dismiss) private var dismiss
    var initialLink: String?

    @State private var linkText = ""
    @State private var pairing = false
    @State private var error: String?
    @State private var scanning = false
    @State private var scannedOnce = false
    @State private var cameraDenied = false
    /// A link opened from outside the app, waiting for a yes.
    @State private var proposal: PairingProposal?
    @State private var localNetworkBlocked = false
    @Environment(\.scenePhase) private var scenePhase

    @Environment(\.dynamicTypeSize) private var typeSize
    @FocusState private var typing: Bool

    private var canScan: Bool { Self.cameraStandIn != nil || DataScannerViewController.isSupported }
    private var trimmed: String { linkText.trimmingCharacters(in: .whitespacesAndNewlines) }

    /// `-CapsuleCamera ready|live|denied`: the simulator has no camera, so its layouts are checked with a stand-in.
    private static var cameraStandIn: String? {
        #if DEBUG
        UserDefaults.standard.string(forKey: "CapsuleCamera")
        #else
        nil
        #endif
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 20) {
                    if let proposal { proposed(proposal) } else { entry }
                }
                .padding(.horizontal, WorkspaceLayout.gutter)
                .padding(.vertical, 12)
                .frame(maxWidth: 560)
                .frame(maxWidth: .infinity)
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollDismissesKeyboard(.interactively)
            .background(Color.screen)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                VStack(spacing: 10) {
                    problem
                    if let proposal {
                        WideButton(pairing ? "Pairing…" : "Pair", working: pairing) { Task { await pair(with: proposal.link) } }
                    } else {
                        linkBox
                    }
                }
                .padding(.horizontal, WorkspaceLayout.gutter)
                .padding(.top, 20)
                .padding(.bottom, 8)
                .frame(maxWidth: 560)
                .frame(maxWidth: .infinity)
                // What scrolls under fades out instead of showing around the button.
                .background {
                    VStack(spacing: 0) {
                        LinearGradient(colors: [Color.screen.opacity(0), Color.screen], startPoint: .top, endPoint: .bottom).frame(height: 28)
                        Color.screen
                    }
                    .ignoresSafeArea()
                    .allowsHitTesting(false)
                }
            }
            .navigationTitle("Pair a computer")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(role: .close) { dismiss() }.keyboardShortcut(.cancelAction) }
            }
            .tint(Color.textPrimary)
            // Again on return from iOS Settings, where camera access may have changed.
            .task(id: scenePhase) {
                guard scenePhase == .active, initialLink == nil else { return }
                await startScanning()
            }
            .onAppear {
                guard let initialLink, proposal == nil else { return }
                // Opened from outside: say what it is and wait. Nothing is contacted until then.
                do {
                    proposal = PairingProposal(link: try PairingLink.parse(initialLink), hosts: workspace.hosts, active: workspace.activeHost)
                } catch {
                    self.error = error.localizedDescription
                }
            }
        }
    }

    // MARK: Scanning

    @ViewBuilder private var entry: some View {
        if canScan { camera }
        VStack(alignment: .leading, spacing: 16) {
            step(1, "On your computer, open Capsule, then **Settings → Devices & access**.")
            step(2, "Set **Who can reach it** to **This network**.")
            step(3, canScan && !cameraDenied ? "Choose **Pair a phone** and point the camera at the code." : "Choose **Pair a phone** and copy its link.")
        }
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .pairingCard()
        Text("A phone code is encrypted, and lets you send messages, answer approvals, and commit and push. A browser link over plain HTTP only lets you read.")
            .font(.footnote)
            .foregroundStyle(Color.textMuted)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 18)
    }

    private func step(_ number: Int, _ text: LocalizedStringKey) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(verbatim: "\(number)")
                .font(.subheadline.weight(.semibold).monospacedDigit())
                .foregroundStyle(Color.textMuted)
                .frame(minWidth: 16)
            Text(text).font(.subheadline).foregroundStyle(Color.textPrimary).fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }

    private var camera: some View {
        ZStack {
            if scanning {
                Group {
                    if Self.cameraStandIn != nil {
                        Color.black
                    } else {
                        QRScanner { value in
                            guard !scannedOnce else { return }
                            scannedOnce = true
                            scanning = false
                            Task { await pair(value) }
                        }
                    }
                }
                .accessibilityLabel(Text("Camera viewfinder for the pairing code"))
            } else if pairing {
                VStack(spacing: 12) {
                    ProgressView()
                    Text("Pairing with your computer…").font(.subheadline).foregroundStyle(Color.textSecondary)
                }
                .accessibilityElement(children: .combine)
            } else {
                VStack(spacing: 14) {
                    Image(systemName: cameraDenied ? "camera.badge.ellipsis" : "qrcode.viewfinder")
                        .font(.largeTitle).foregroundStyle(Color.textMuted).accessibilityHidden(true)
                    if cameraDenied {
                        Text("Capsule can't use the camera. Allow it in iOS Settings, or paste the link below.")
                            .font(.subheadline).foregroundStyle(Color.textSecondary).multilineTextAlignment(.center)
                        settingsLink
                    } else {
                        Button {
                            scannedOnce = false
                            error = nil
                            Task { await startScanning() }
                        } label: {
                            Text(scannedOnce ? "Scan again" : "Scan the code")
                                .font(.body.weight(.semibold)).padding(.horizontal, 20).frame(minHeight: 44)
                                .background(Color.subtleStrong, in: .capsule)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(20)
            }
        }
        .frame(maxWidth: .infinity, minHeight: typeSize.isAccessibilitySize ? 220 : 300, maxHeight: scanning ? 300 : nil)
        .pairingCard()
        .clipShape(.rect(cornerRadius: 26, style: .continuous))
    }

    /// The message box's shape: a link goes in, a round button sends it.
    private var linkBox: some View {
        HStack(alignment: .bottom, spacing: 4) {
            TextField("Pairing link", text: $linkText, prompt: Text(canScan ? "Or paste the link" : "Paste the link").foregroundStyle(Color.textTertiary), axis: .vertical)
                .font(trimmed.isEmpty ? .body : .callout.monospaced())
                .lineLimit(1...3)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .keyboardType(.URL)
                .focused($typing)
                .disabled(pairing)
                .padding(.horizontal, 12)
                .padding(.vertical, 11)
                .onChange(of: linkText) { error = nil }
                .accessibilityLabel(Text("Pairing link"))
            if trimmed.isEmpty {
                PasteButton(payloadType: String.self) { strings in
                    if let pasted = strings.first { linkText = pasted }
                }
                .buttonBorderShape(.capsule)
                .tint(Color.primaryFill)
                .frame(minHeight: 44)
                .padding(.trailing, 4)
            } else {
                Button { typing = false; Task { await pair(linkText) } } label: {
                    Group {
                        if pairing { ProgressView().tint(Color.screen) } else { Image(systemName: "arrow.up").font(.body.weight(.bold)) }
                    }
                    .frame(width: 36, height: 36)
                    .foregroundStyle(Color.screen)
                    .background(Color.textPrimary, in: .circle)
                }
                .buttonStyle(ComposerButtonStyle())
                .disabled(pairing)
                .accessibilityLabel(pairing ? Text("Pairing…") : Text("Pair"))
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .padding(5)
        .glassSurface(cornerRadius: 27)
    }

    // MARK: What went wrong

    @ViewBuilder private var problem: some View {
        if let error {
            VStack(alignment: .leading, spacing: 6) {
                Label {
                    Text(error).foregroundStyle(Color.textPrimary).fixedSize(horizontal: false, vertical: true)
                } icon: {
                    Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Color.failure)
                }
                if localNetworkBlocked {
                    Text("iOS is keeping Capsule off your local network. In iOS Settings, turn on Local Network for Capsule, then try again.")
                        .foregroundStyle(Color.textSecondary).fixedSize(horizontal: false, vertical: true)
                    settingsLink
                }
            }
            .font(.footnote)
            .dynamicTypeSize(...DynamicTypeSize.accessibility2)
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .pairingCard()
        }
    }

    @ViewBuilder private var settingsLink: some View {
        if let url = URL(string: UIApplication.openSettingsURLString) {
            Link("Open iOS Settings", destination: url).font(.subheadline.weight(.semibold)).frame(minHeight: 44)
        }
    }

    // MARK: Confirming

    @ViewBuilder private func proposed(_ proposal: PairingProposal) -> some View {
        VStack(spacing: 6) {
            Image(systemName: "desktopcomputer").font(.largeTitle).foregroundStyle(Color.textMuted)
                .padding(.bottom, 8).accessibilityHidden(true)
            Text(proposal.isRenewal ? "Pair this computer again?" : "Pair with this computer?")
                .font(.subheadline).foregroundStyle(Color.textSecondary)
            Text(verbatim: proposal.name).font(.title.weight(.semibold)).foregroundStyle(Color.textPrimary).lineLimit(3)
            Text(verbatim: proposal.address).font(.callout.monospaced()).foregroundStyle(Color.textMuted)
                .lineLimit(1).minimumScaleFactor(0.5)
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
        .padding(.top, 28)
        .padding(.bottom, 8)
        .accessibilityElement(children: .combine)
        VStack(alignment: .leading, spacing: 14) {
            note("link", "A link opened this. Pair only if you just created it on your own computer; the name is what the link says.")
            if let replaced = proposal.replaces { note("arrow.triangle.2.circlepath", "It replaces \(replaced), which was paired at the same address.") }
            if let other = proposal.replacesOnScreen { note("arrow.left.arrow.right", "Capsule switches to it from \(other), which stays paired.") }
        }
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .pairingCard()
    }

    private func note(_ symbol: String, _ text: LocalizedStringKey) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Image(systemName: symbol).foregroundStyle(Color.textMuted).frame(minWidth: 20).accessibilityHidden(true)
            Text(text).foregroundStyle(Color.textSecondary).fixedSize(horizontal: false, vertical: true)
        }
        .font(.subheadline)
    }

    /// Opens the camera at once: scanning is why most people are here.
    private func startScanning() async {
        guard canScan, !scannedOnce, !pairing, !scanning else { return }
        if let standIn = Self.cameraStandIn {
            cameraDenied = standIn == "denied"
            scanning = standIn == "live"
            return
        }
        var status = AVCaptureDevice.authorizationStatus(for: .video)
        if status == .notDetermined {
            status = await AVCaptureDevice.requestAccess(for: .video) ? .authorized : .denied
            guard !Task.isCancelled else { return }
        }
        cameraDenied = status != .authorized
        scanning = status == .authorized
    }

    private func pair(_ text: String) async {
        do {
            await pair(with: try PairingLink.parse(text))
        } catch {
            self.error = error.localizedDescription
            Haptics.warning()
        }
    }

    private func pair(with link: PairingLink) async {
        guard !pairing else { return }
        error = nil
        localNetworkBlocked = false
        pairing = true
        defer { pairing = false }
        do {
            try await workspace.pair(with: link)
            Haptics.success()
            dismiss()
        } catch {
            self.error = error.localizedDescription
            Haptics.warning()
            if case Pairing.Failure.unreachable = error { localNetworkBlocked = await Discovery.isBlocked() }
        }
    }
}

private extension View {
    func pairingCard() -> some View {
        background(Color.card, in: .rect(cornerRadius: 26, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 26, style: .continuous).strokeBorder(Color.hairline, lineWidth: 0.5))
    }
}

/// The system's live-text scanner, limited to QR codes.
struct QRScanner: UIViewControllerRepresentable {
    let onFound: (String) -> Void

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let scanner = DataScannerViewController(
            recognizedDataTypes: [.barcode(symbologies: [.qr])],
            qualityLevel: .balanced,
            isHighlightingEnabled: true
        )
        scanner.delegate = context.coordinator
        try? scanner.startScanning()
        return scanner
    }

    func updateUIViewController(_ controller: DataScannerViewController, context: Context) {}

    static func dismantleUIViewController(_ controller: DataScannerViewController, coordinator: Coordinator) {
        controller.stopScanning()
    }

    func makeCoordinator() -> Coordinator { Coordinator(onFound: onFound) }

    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        let onFound: (String) -> Void
        init(onFound: @escaping (String) -> Void) { self.onFound = onFound }

        func dataScanner(_ scanner: DataScannerViewController, didAdd items: [RecognizedItem], allItems: [RecognizedItem]) {
            for item in items {
                if case .barcode(let code) = item, let value = code.payloadStringValue,
                   (try? PairingLink.parse(value)) != nil {
                    onFound(value)
                    return
                }
            }
        }
    }
}
