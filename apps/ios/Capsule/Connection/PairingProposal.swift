import Foundation

/*
 * A pairing link that came from outside the app: a message, a web page, the
 * Camera app. Anyone can make one, so it's described and waits for a yes. The
 * one-time token is never part of what's shown.
 */
nonisolated struct PairingProposal: Equatable, Sendable {
    let link: PairingLink
    /// What the link calls the computer. It's the link's own claim, so the address always goes with it.
    let name: String
    let address: String
    /// Computers already paired, by name, when this one would take over as the one shown.
    let replacesOnScreen: String?
    /// Another computer paired at this very address, which this pairing takes the place of.
    let replaces: String?
    /// The same computer, paired before.
    let isRenewal: Bool

    init(link: PairingLink, hosts: [PairedHost], active: PairedHost?) {
        self.link = link
        let claimed = (link.hostName ?? "").components(separatedBy: .controlCharacters.union(.newlines)).joined(separator: " ")
            .trimmingCharacters(in: .whitespaces)
        name = claimed.isEmpty ? link.host : String(claimed.prefix(60))
        address = "\(link.host):\(link.port)"
        let fingerprint: String? = if case .pinned(let value) = link.security { value } else { nil }
        let gone = hosts.filter { $0.isReplaced(byFingerprint: fingerprint, host: link.host, port: link.port) }
        let known = gone.first { $0.fingerprint == fingerprint }
        isRenewal = known != nil
        replaces = gone.first { $0.id != known?.id }?.name
        replacesOnScreen = active.flatMap { active in gone.contains { $0.id == active.id } ? nil : active.name }
    }
}
