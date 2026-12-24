import SwiftUI

/*
 * Says, without being asked, whether what's on screen is live. Hidden when
 * connected; otherwise one line with what's happening and one action. A
 * connection that comes back within a second never shows "Connecting…": the
 * banner would only flash.
 */
struct ConnectionBanner: View {
    @Environment(Workspace.self) private var workspace
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.openURL) private var openURL
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var showPairing = false
    /// Set once a connection attempt has lasted long enough to mention.
    @State private var connectingShown = false

    private var isConnecting: Bool { if case .connecting = workspace.connectionState { true } else { false } }

    var body: some View {
        VStack(spacing: 0) {
            if !workspace.isSample, let content {
                // At the largest text sizes the button goes below, so the words keep the full width.
                let stacked = typeSize.isAccessibilitySize
                let layout = stacked ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8)) : AnyLayout(HStackLayout(spacing: 10))
                layout {
                    HStack(alignment: stacked ? .firstTextBaseline : .center, spacing: 10) {
                        Image(systemName: content.symbol)
                            .foregroundStyle(content.tint)
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(content.title).font(.subheadline.weight(.semibold))
                            if let detail = content.detail {
                                Text(detail).font(.caption).foregroundStyle(Color.textMuted)
                            }
                        }
                        Spacer(minLength: 0)
                    }
                    if let action = content.action {
                        Button(action.title) {
                            switch action.kind {
                            case .retry: Task { await workspace.retryNow() }
                            case .pair: showPairing = true
                            case .settings: if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                            }
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.regular)
                        .frame(minHeight: 44)
                        .contentShape(.rect)
                    }
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(Color.card, in: .rect(cornerRadius: 14))
                .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Color.hairline, lineWidth: 0.5))
                .padding(.horizontal, WorkspaceLayout.gutter)
                .padding(.top, 4)
                .padding(.bottom, 6)
                .accessibilityElement(children: .combine)
                .sheet(isPresented: $showPairing) { PairingView() }
                .transition(.move(edge: .top).combined(with: .opacity))
            }
        }
        .task(id: isConnecting) {
            connectingShown = false
            guard isConnecting else { return }
            try? await Task.sleep(for: .seconds(1))
            guard !Task.isCancelled else { return }
            withAnimation(reduceMotion ? nil : .snappy) { connectingShown = true }
        }
    }

    private struct Content {
        enum Kind { case retry, pair, settings }
        var symbol: String
        var tint: Color
        var title: LocalizedStringResource
        var detail: String?
        var action: (title: LocalizedStringResource, kind: Kind)?
    }

    private var savedCopy: String? {
        workspace.lastSynced.map { String(localized: "Showing what was saved \($0.formatted(.relative(presentation: .named))).") }
    }

    private var content: Content? {
        switch workspace.connectionState {
        case .ready:
            return nil
        case .idle:
            return workspace.activeHost == nil ? nil
                : Content(symbol: "bolt.horizontal.circle", tint: .secondary, title: "Not connected", detail: savedCopy, action: ("Connect", .retry))
        case .connecting(let attempt):
            guard connectingShown else { return nil }
            return Content(symbol: "arrow.triangle.2.circlepath", tint: .secondary,
                           title: attempt > 1 ? "Reconnecting…" : "Connecting…", detail: savedCopy, action: nil)
        case .waiting where workspace.localNetworkBlocked:
            return Content(symbol: "network.slash", tint: .attention, title: "Local Network is off",
                           detail: String(localized: "iOS is keeping Capsule off your local network. Turn on Local Network for Capsule in iOS Settings."),
                           action: ("Open Settings", .settings))
        case .untrusted:
            return Content(symbol: "exclamationmark.shield", tint: .failure, title: "Couldn't verify your computer",
                           detail: String(localized: "What answered at its address isn't the computer you paired, so nothing was sent. If you reset Capsule there, pair again."),
                           action: ("Pair again", .pair))
        case .waiting(_, let reason):
            return Content(symbol: "wifi.exclamationmark", tint: .attention,
                           // Whose problem it is: this device has no network at all, or the computer didn't answer.
                           title: workspace.isDeviceOffline ? "This device is offline" : "Offline. Retrying.",
                           // Why matters only when retrying can't fix it; Settings has the last problem otherwise.
                           detail: workspace.activeHost?.baseURL == nil ? reason : savedCopy,
                           action: ("Retry now", .retry))
        case .unauthorized:
            return Content(symbol: "lock.slash", tint: .failure, title: "Pairing ended",
                           detail: String(localized: "It expired or was removed on your computer. Pair again to see live updates."),
                           action: ("Pair again", .pair))
        }
    }
}

/// The connection banner in a screen's top inset, over the screen colour that runs up
/// under the navigation bar. What scrolls up then disappears under a plain ground, so
/// the bar's glass buttons never sit on a stray line of text or a code chip.
struct CoveredBanner: View {
    var body: some View {
        VStack(spacing: 0) { ConnectionBanner() }
            .frame(maxWidth: .infinity)
            .background { Color.screen.ignoresSafeArea(edges: .top) }
            // Lines fade out as they reach the cover instead of being cut through.
            .overlay(alignment: .bottom) {
                LinearGradient(colors: [Color.screen, Color.screen.opacity(0)], startPoint: .top, endPoint: .bottom)
                    .frame(height: 20)
                    .offset(y: 20)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
    }
}
