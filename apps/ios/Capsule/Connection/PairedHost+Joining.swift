import Foundation

nonisolated extension PairedHost {
    /// Whether pairing with this computer takes the place of an earlier pairing. A pinned computer
    /// is the same one at any address; otherwise the address decides.
    func isReplaced(byFingerprint fingerprint: String?, host: String, port: Int) -> Bool {
        (fingerprint != nil && self.fingerprint == fingerprint) || (self.host == host && self.port == port)
    }

    /// This pairing among the ones there are: the same computer keeps its id, so notifications and
    /// saved threads from before still belong to it. `replaced` are other computers that make way.
    func joining(_ hosts: [PairedHost]) -> (host: PairedHost, replaced: [PairedHost]) {
        let gone = hosts.filter { $0.isReplaced(byFingerprint: fingerprint, host: host, port: port) }
        guard let same = gone.first(where: { $0.fingerprint == fingerprint }) else { return (self, gone) }
        var kept = PairedHost(id: same.id, name: name, host: host, port: port, fingerprint: fingerprint, usesTLS: usesTLS, scopes: scopes,
                              pairedAt: pairedAt, expiresAt: expiresAt)
        // The address set by hand still leads there.
        kept.typed = same.typed
        kept.relay = relay
        kept.learn(same.places)
        return (kept, gone.filter { $0.id != same.id })
    }
}

extension PairedHost {
    /// For computers sharing a name: the address, or the port when they share that, or both when neither is enough.
    nonisolated func distinguisher(among hosts: [PairedHost]) -> String? {
        let twins = hosts.filter { $0.name == name && $0.id != id }
        guard !twins.isEmpty else { return nil }
        if twins.allSatisfy({ $0.host == host }) { return String(localized: "Port \(String(port))") }
        return twins.contains { $0.host == host } ? "\(host):\(port)" : host
    }
}
