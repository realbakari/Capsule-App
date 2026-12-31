import SwiftUI
import UIKit

enum WorkspaceLayout {
    static let gutter: CGFloat = 16
}

/// The palette, from the asset catalog. Every colour has a dark variant.
extension Color {
    nonisolated static let screen = Color("Screen")
    nonisolated static let card = Color("Card")
    nonisolated static let textPrimary = Color("TextPrimary")
    nonisolated static let textSecondary = Color("TextSecondary")
    nonisolated static let textMuted = Color("TextMuted")
    nonisolated static let textTertiary = Color("TextTertiary")
    nonisolated static let hairline = Color("Hairline")
    nonisolated static let subtle = Color("Subtle")
    nonisolated static let subtleStrong = Color("SubtleStrong")
    nonisolated static let codeBackground = Color("CodeBackground")
    nonisolated static let userBubble = Color("UserBubble")
    nonisolated static let userBubbleText = Color("UserBubbleText")
    nonisolated static let unreadDot = Color("UnreadDot")
    nonisolated static let attention = Color("Attention")
    nonisolated static let attentionBackground = Color("AttentionBackground")
    nonisolated static let success = Color("Success")
    nonisolated static let failure = Color("Failure")
    nonisolated static let failureBackground = Color("FailureBackground")
    nonisolated static let diffAdd = Color("DiffAdd")
    nonisolated static let diffRemove = Color("DiffRemove")
    nonisolated static let primaryFill = Color("Primary")
    nonisolated static let primaryText = Color("PrimaryText")
}

// MARK: Icons

/*
 * Icons carry meaning here, not decoration: what kind of step a tool call
 * was, what kind of file changed, and which project or agent a row belongs
 * to. All are SF Symbols or drawn from the project's own icon, so they
 * follow Dynamic Type, weight and both appearances.
 */
enum Icons {
    static func tool(kind: String?) -> String {
        switch kind {
        case "execute": "apple.terminal"
        case "edit": "pencil.line"
        case "read": "doc.text.magnifyingglass"
        case "search": "magnifyingglass"
        case "fetch", "browse": "globe"
        case "think": "sparkle"
        case "delete": "trash"
        case "move": "arrow.right.doc.on.clipboard"
        case "switch_mode": "arrow.triangle.branch"
        default: "wrench.adjustable"
        }
    }
}

/// A rounded square holding an SF Symbol, the anchor of every list row and step.
struct IconTile: View {
    let symbol: String
    var tint: Color = .textMuted
    var size: CGFloat = 24
    var background: Color = .subtle
    @ScaledMetric(relativeTo: .body) private var scale: CGFloat = 1

    var body: some View {
        let side = size * min(scale, 1.8)
        Image(systemName: symbol)
            .font(.system(size: side * 0.52, weight: .medium))
            .foregroundStyle(tint)
            .frame(width: side, height: side)
            .background(background, in: .rect(cornerRadius: side * 0.28, style: .continuous))
            .accessibilityHidden(true)
    }
}

/// A project's own icon when the computer sent one, otherwise a monogram tile.
struct ProjectIcon: View {
    let name: String
    let dataURL: String?
    var size: CGFloat = 16
    @ScaledMetric(relativeTo: .footnote) private var scale: CGFloat = 1

    var body: some View {
        let size = self.size * min(scale, 1.8)
        Group {
            if let image = ProjectIconCache.image(for: dataURL) {
                Image(uiImage: image).resizable().scaledToFit()
            } else {
                let words = name.split { $0.isWhitespace || $0 == "-" || $0 == "_" || $0 == "." }
                let initials = words.prefix(self.size >= 32 ? 2 : 1).compactMap(\.first)
                let palette: [Color] = [.blue, .teal, .orange, .green, .pink, .indigo]
                let hash = name.lowercased().utf8.reduce(UInt32(0)) { $0 &* 31 &+ UInt32($1) }
                let index = Int(hash) % palette.count
                Text(initials.isEmpty ? "?" : String(initials).uppercased())
                    .font(.system(size: size * (initials.count > 1 ? 0.4 : 0.5), weight: .semibold, design: .rounded))
                    .lineLimit(1)
                    .minimumScaleFactor(0.65)
                    .foregroundStyle(Color.textPrimary)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(palette[index].opacity(0.19))
            }
        }
        .frame(width: size, height: size)
        .clipShape(.rect(cornerRadius: size * 0.25, style: .continuous))
        .accessibilityHidden(true)
    }
}

enum ProjectIconCache {
    nonisolated(unsafe) private static let cache = NSCache<NSString, UIImage>()

    static func image(for dataURL: String?) -> UIImage? {
        guard let dataURL, dataURL.hasPrefix("data:image/"), let comma = dataURL.firstIndex(of: ",") else { return nil }
        let key = dataURL as NSString
        if let cached = cache.object(forKey: key) { return cached }
        guard dataURL[..<comma].hasSuffix(";base64"),
              let data = Data(base64Encoded: String(dataURL[dataURL.index(after: comma)...])),
              let image = UIImage(data: data) else { return nil }
        cache.setObject(image, forKey: key)
        return image
    }
}

/// Text with a light sweeping across it while something is in progress.
/// Only the overlay comes and goes with `active`, so a step finishing keeps
/// the same view (and its text selection).
struct Shimmer: ViewModifier {
    let active: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    func body(content: Content) -> some View {
        content.overlay {
            if active && !reduceMotion {
                ShimmerSweep()
                    .mask(content)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
        }
    }
}

/// Removing the overlay also stops its repeating animation.
private struct ShimmerSweep: View {
    @State private var phase: CGFloat = -1

    var body: some View {
        GeometryReader { proxy in
            LinearGradient(colors: [.clear, Color.screen.opacity(0.85), .clear], startPoint: .leading, endPoint: .trailing)
                .frame(width: proxy.size.width * 0.5)
                .offset(x: phase * proxy.size.width * 1.5)
        }
        .onAppear {
            withAnimation(.linear(duration: 1.6).repeatForever(autoreverses: false)) { phase = 1 }
        }
    }
}

extension View {
    func shimmering(_ active: Bool = true) -> some View {
        modifier(Shimmer(active: active))
    }
}

/// A calendar day in the device's time zone, as "yyyy-MM-dd".
enum DateKey {
    static func date(_ key: String) -> Date? {
        let parts = key.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        return Calendar.current.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
    }
}

extension String {
    /// The local calendar day of an ISO timestamp.
    var dayKey: String? {
        guard let date = Timestamp.date(self) else { return nil }
        let c = Calendar.current.dateComponents([.year, .month, .day], from: date)
        guard let y = c.year, let m = c.month, let d = c.day else { return nil }
        return String(format: "%04d-%02d-%02d", y, m, d)
    }

    /// "14:02" today, otherwise the date and time.
    var messageTime: String {
        guard let date = Timestamp.date(self) else { return "" }
        if Calendar.current.isDateInToday(date) { return date.formatted(date: .omitted, time: .shortened) }
        return date.formatted(.dateTime.day().month(.abbreviated).hour().minute())
    }

    /// "5m"-style text for an ISO timestamp.
    var relativeTime: String {
        guard let date = Timestamp.date(self) else { return "" }
        let seconds = Date.now.timeIntervalSince(date)
        if seconds < 60 { return String(localized: "now") }
        if seconds < 3600 { return String(localized: "\(Int(seconds / 60))m") }
        if seconds < 86_400 { return String(localized: "\(Int(seconds / 3600))h") }
        if seconds < 7 * 86_400 { return String(localized: "\(Int(seconds / 86_400))d") }
        return date.formatted(.dateTime.month(.abbreviated).day())
    }
}

enum Haptics {
    static func success() { UINotificationFeedbackGenerator().notificationOccurred(.success) }
    static func warning() { UINotificationFeedbackGenerator().notificationOccurred(.warning) }
    static func tap() { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
    static func selection() { UISelectionFeedbackGenerator().selectionChanged() }
}

/// Keep the hit area stationary while the label responds to the press.
private struct PressFeedback: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let pressed: Bool

    func body(content: Content) -> some View {
        content
            .scaleEffect(pressed && !reduceMotion ? 0.98 : 1)
            .opacity(pressed ? 0.82 : 1)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.12), value: pressed)
    }
}

struct ComposerButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .modifier(PressFeedback(pressed: configuration.isPressed && isEnabled))
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(.rect)
    }
}

/// A word or two set in running text. The target is full size at every text size; the line keeps its height.
struct InlineButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .opacity(!isEnabled ? 0.4 : configuration.isPressed ? 0.6 : 1)
            .padding(.vertical, 15)
            .contentShape(.rect)
            .padding(.vertical, -15)
    }
}

/// The main action on a screen: a full-width graphite capsule, never white.
struct PrimaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled
    var height: CGFloat = 50

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.semibold))
            .foregroundStyle(Color.primaryText)
            .frame(maxWidth: .infinity, minHeight: height)
            .background(Color.primaryFill.opacity(isEnabled ? 1 : 0.4), in: .capsule)
            .modifier(PressFeedback(pressed: configuration.isPressed))
    }
}

/// High-contrast pairing action in either appearance.
struct BrandButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.semibold))
            .foregroundStyle(Color.screen)
            .padding(.horizontal, 24)
            .padding(.vertical, 14)
            .frame(maxWidth: .infinity, minHeight: 54)
            .background(Color.textPrimary, in: .capsule)
            .modifier(PressFeedback(pressed: configuration.isPressed))
    }
}

/// Appearance choices, named as on the desktop's Appearance settings.
enum AppTheme: String, CaseIterable, Identifiable {
    case system, light, dark
    var id: String { rawValue }
    var title: LocalizedStringResource {
        switch self { case .system: "System"; case .light: "Light"; case .dark: "Dark" }
    }
    var style: UIUserInterfaceStyle {
        switch self { case .system: .unspecified; case .light: .light; case .dark: .dark }
    }
}

/// As tall as its content up to a cap, after which a scroll view inside it scrolls.
struct CappedHeight: Layout {
    let max: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let view = subviews.first else { return .zero }
        let ideal = view.sizeThatFits(ProposedViewSize(width: proposal.width, height: nil))
        return CGSize(width: proposal.width ?? ideal.width, height: min(ideal.height, max))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(bounds.size))
    }
}

extension View {
    /// Text without a ground of its own, held for its menu. iOS rounds the lifted picture, which cut its first and last letters.
    func liftedWhole() -> some View { contentShape(.contextMenuPreview, RoundedRectangle(cornerRadius: 14, style: .continuous).inset(by: -10)) }
}

/// Applies Settings → Appearance → Theme to a window, and so to every sheet over it.
/// `preferredColorScheme` leaves an open sheet dark when the choice goes back to System.
struct ThemeOverride: ViewModifier {
    @AppStorage("display.theme") private var theme = AppTheme.system.rawValue
    func body(content: Content) -> some View {
        content.background(WindowStyle(style: AppTheme(rawValue: theme)?.style ?? .unspecified).accessibilityHidden(true))
    }
}

private struct WindowStyle: UIViewRepresentable {
    let style: UIUserInterfaceStyle

    func makeUIView(context: Context) -> Holder { Holder() }
    func updateUIView(_ view: Holder, context: Context) { view.style = style }

    final class Holder: UIView {
        var style = UIUserInterfaceStyle.unspecified { didSet { apply() } }
        override func didMoveToWindow() { super.didMoveToWindow(); apply() }
        private func apply() { window?.overrideUserInterfaceStyle = style }
    }
}

/// Code with syntax colour, cached: transcripts redraw often and parsing is the slow part.
enum Highlighted {
    private static let cache: NSCache<NSString, Box> = {
        let cache = NSCache<NSString, Box>()
        cache.countLimit = 300
        return cache
    }()
    private final class Box { let value: AttributedString; init(_ value: AttributedString) { self.value = value } }

    static func code(_ code: String, language: SyntaxHighlighter.Language?, key: String, keep: Bool = true) -> AttributedString {
        guard let language else { return AttributedString(code) }
        let cacheKey = "\(key)\u{0}\(code)" as NSString
        if let hit = cache.object(forKey: cacheKey) { return hit.value }
        var text = AttributedString(code)
        let utf16 = code.utf16
        for span in SyntaxHighlighter.spans(code, language) {
            guard let lower = utf16.index(utf16.startIndex, offsetBy: span.range.lowerBound, limitedBy: utf16.endIndex),
                  let upper = utf16.index(utf16.startIndex, offsetBy: span.range.upperBound, limitedBy: utf16.endIndex),
                  let start = AttributedString.Index(lower, within: text),
                  let end = AttributedString.Index(upper, within: text) else { continue }
            text[start..<end].foregroundColor = switch span.kind {
            case .keyword: Color("SyntaxKeyword")
            case .string: Color("SyntaxString")
            case .comment: Color("SyntaxComment")
            case .number: Color("SyntaxNumber")
            }
        }
        if keep { cache.setObject(Box(text), forKey: cacheKey) }
        return text
    }
}

/// A section's title in the app's own grey: the system's is too faint on the warm screen colour.
extension Section where Parent == Text, Content: View, Footer == EmptyView {
    init(titled title: LocalizedStringKey, @ViewBuilder content: () -> Content) {
        self.init(content: content, header: { Text(title).foregroundStyle(Color.textMuted) })
    }
}

/*
 * Grouped screens on the app's own surfaces. The system's grouped colours are
 * a cool grey with pure white rows in light mode and near black in dark, so a
 * Form beside a thread read as a different app. These keep the warm screen
 * behind and the app's card colour on every row.
 */
struct CapsuleForm<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        Form { content.listRowBackground(Color.card) }
            .scrollContentBackground(.hidden)
            .background(Color.screen)
    }
}

/// The one thing to do on a screen or card, as wide as what it sits in.
struct WideButton: View {
    let title: LocalizedStringKey
    let working: Bool
    let action: () -> Void

    init(_ title: LocalizedStringKey, working: Bool = false, action: @escaping () -> Void) {
        self.title = title
        self.working = working
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if working { ProgressView().tint(Color.screen) }
                Text(title).font(.body.weight(.semibold))
            }
            .foregroundStyle(Color.screen)
            .frame(maxWidth: .infinity, minHeight: 50)
            .background(Color.textPrimary, in: .capsule)
        }
        // Plain, or a form makes the whole row the button.
        .buttonStyle(.plain)
        .disabled(working)
    }
}

struct CapsuleList<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        List { content.listRowBackground(Color.card) }
            .scrollContentBackground(.hidden)
            .background(Color.screen)
    }
}

/// A label and its value in the app's own tones: every value one warm grey,
/// unless the value itself says otherwise (a green "Connected", a red "Ended").
struct CapsuleLabeledContentStyle: LabeledContentStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 12) {
            configuration.label.foregroundStyle(Color.textPrimary)
            Spacer(minLength: 8)
            configuration.content
                .foregroundStyle(Color.textMuted)
                .multilineTextAlignment(.trailing)
        }
        .accessibilityElement(children: .combine)
    }
}

extension LabeledContentStyle where Self == CapsuleLabeledContentStyle {
    static var capsule: CapsuleLabeledContentStyle { .init() }
}
