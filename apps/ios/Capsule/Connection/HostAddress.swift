import Foundation
import Network

/// A computer's address as typed, scanned or found: a name, IPv4 or IPv6, without scheme, port or path.
nonisolated enum HostAddress {
    /// The address as it goes in a URL, or nil when it can't name a computer.
    static func normalized(_ raw: String) -> String? {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, text.count <= 253 else { return nil }
        if text.contains(":") || text.contains("[") || text.contains("]") {
            let bracketed = text.hasPrefix("[") && text.hasSuffix("]")
            let inner = bracketed ? String(text.dropFirst().dropLast()) : text
            // A zone ("%en0") can't go in the URL, so an address that needs one isn't usable.
            guard !inner.contains("%"), IPv6Address(inner) != nil else { return nil }
            return "[\(inner)]"
        }
        let allowed = text.unicodeScalars.allSatisfy { CharacterSet.alphanumerics.contains($0) || "-._".unicodeScalars.contains($0) }
        let labels = text.split(separator: ".", omittingEmptySubsequences: false)
        // One trailing dot is a fully qualified name; any other empty label is a typo.
        let named = labels.last?.isEmpty == true ? labels.dropLast() : labels[...]
        guard allowed, !named.isEmpty, named.allSatisfy({ !$0.isEmpty && $0.count <= 63 }) else { return nil }
        return text
    }

    /// An address set by hand. A computer paired with a phone code answers only to its own IPv4
    /// addresses, so a name that reaches it is still turned away there.
    static func settable(_ raw: String, pinned: Bool) -> String? {
        guard let address = normalized(raw) else { return nil }
        guard pinned else { return address }
        return address.split(separator: ".", omittingEmptySubsequences: false).count == 4 && IPv4Address(address) != nil ? address : nil
    }

    /// A computer's name at the relay, as `<40 characters>.<relay>:<port>`. Anything else is no way there.
    static func relay(_ raw: String) -> PairedHost.Place? {
        let parts = raw.split(separator: ":", omittingEmptySubsequences: false)
        guard parts.count == 2, let port = Int(parts[1]), (1...65535).contains(port), let host = normalized(String(parts[0])),
              let label = host.split(separator: ".").first, label.count == 40, label.allSatisfy(\.isHexDigit), host.count > 41 else { return nil }
        return PairedHost.Place(host: host, port: port)
    }

    static func url(scheme: String, host: String, port: Int, path: String = "") -> URL? {
        guard let host = normalized(host), (1...65535).contains(port) else { return nil }
        var components = URLComponents()
        components.scheme = scheme
        components.host = host
        components.port = port
        components.path = path
        return components.url
    }
}
