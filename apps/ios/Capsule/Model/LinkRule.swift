import Foundation

/// What tapping a link in an agent's or a pull request's text may do. The label is whatever its
/// author wrote, so only the web and mail open directly; anything else could start another app.
nonisolated enum LinkRule: Equatable, Sendable {
    case open
    /// Served by the computer to itself: the phone's own localhost is a different place.
    case onComputer
    case refused

    static func of(_ url: URL) -> LinkRule {
        switch url.scheme?.lowercased() {
        case "http", "https":
            guard let host = url.host()?.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "[].")), !host.isEmpty else { return .refused }
            let local = host == "localhost" || host.hasSuffix(".localhost") || host.hasPrefix("127.") || host == "::1" || host == "0.0.0.0"
            return local ? .onComputer : .open
        case "mailto": return .open
        default: return .refused
        }
    }
}
