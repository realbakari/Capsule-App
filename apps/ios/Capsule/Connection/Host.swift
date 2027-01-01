import Foundation
import UIKit

/*
 * A paired computer. Everything here is safe to keep in defaults and the
 * cache; the bearer token is kept in the Keychain under `id`.
 */
nonisolated struct PairedHost: Codable, Identifiable, Hashable, Sendable {
    /// Somewhere a computer may answer. The certificate, not the address, says it is the right one.
    struct Place: Codable, Hashable, Sendable {
        var host: String
        var port: Int

        /// What the computer is called once the relay has led there. The system turns away a certificate
        /// of the computer's own under a public name before `PinnedTrust` is asked, but not under `.local`.
        /// The relay goes by the first part alone.
        var behindRelay: Place { Place(host: host.prefix(while: { $0 != "." }) + ".local", port: port) }
    }

    let id: UUID
    var name: String
    /// Where it answered last, or was paired; tried first.
    var host: String
    var port: Int
    /// The address set by hand, such as a VPN one. Finding the computer at home never replaces it.
    var typed: Place?
    /// Where else it was found, or said it could be reached.
    var known: [Place]?
    /// Its name at the relay, for when this device is on another network. The relay passes sealed bytes
    /// on; the certificate still says which computer answered.
    var relay: Place?
    /// SHA-256 of the computer's certificate, for pinned pairings.
    var fingerprint: String?
    var usesTLS: Bool
    var scopes: [String]
    var pairedAt: Date
    var expiresAt: Date

    var canControl: Bool { scopes.contains("control") || scopes.contains("write") }
    var isExpired: Bool { expiresAt <= .now }

    /// Every place to look, the last that worked first and the relay after them all. Without a pinned
    /// certificate nothing proves another address is the same computer, so only its own is used.
    var places: [Place] {
        let here = Place(host: host, port: port)
        guard fingerprint != nil else { return [here] }
        return ([here] + [typed].compactMap(\.self) + (known ?? []) + [relay].compactMap(\.self)).reduce(into: []) { if !$0.contains($1) { $0.append($1) } }
    }

    /// Away from home no address of the computer's own answers, and each costs a wait.
    func places(relayFirst: Bool) -> [Place] {
        guard relayFirst, let relay, places.contains(relay) else { return places }
        return [relay] + places.filter { $0 != relay }
    }

    /// The same computer, looked for at one of its places.
    func at(_ place: Place) -> PairedHost {
        var copy = self
        (copy.host, copy.port) = (place.host, place.port)
        return copy
    }

    /// It answered at `place`, and says where else it can be reached now.
    mutating func reached(at place: Place, reports: [Place] = []) {
        // The relay is never the computer's own address: at home the way there is shorter.
        guard place != relay else { learn(reports); return }
        let before = Place(host: host, port: port)
        (host, port) = (place.host, place.port)
        learn(reports + [before])
    }

    /// The newest first, and few: every one that no longer answers is a wait.
    mutating func learn(_ more: [Place]) {
        guard fingerprint != nil else { return }
        let here = Place(host: host, port: port)
        let usable = (more + (known ?? [])).filter { $0 != here && $0 != typed && HostAddress.settable($0.host, pinned: true) != nil && (1...65535).contains($0.port) }
        let kept = Array(usable.reduce(into: [Place]()) { if !$0.contains($1) { $0.append($1) } }.prefix(4))
        known = kept.isEmpty ? nil : kept
    }

    /// Nil when the stored address can't be one; the connection says so instead of trying it.
    var baseURL: URL? { HostAddress.url(scheme: usesTLS ? "https" : "http", host: host, port: port) }

    var socketURL: URL? { HostAddress.url(scheme: usesTLS ? "wss" : "ws", host: host, port: port, path: "/rpc") }

    /// Browser-style links are checked against the page origin they name. A
    /// pinned pairing is a native client and sends none.
    var originHeader: String? {
        fingerprint == nil ? baseURL?.absoluteString : nil
    }

    var security: PairingLink.Security {
        if let fingerprint { return .pinned(fingerprint: fingerprint) }
        return usesTLS ? .systemTLS : .plaintext
    }

    /// The connection in a word or two, for a row's value.
    var securityShort: LocalizedStringResource {
        switch security {
        case .pinned: "Encrypted"
        case .systemTLS: "Encrypted (HTTPS)"
        case .plaintext: "Not encrypted"
        }
    }

    /// What that means, for the section's footer.
    var securityDetail: LocalizedStringResource {
        switch security {
        case .pinned: "Only this computer can read what this device sends; the pairing code proved it was yours."
        case .systemTLS: "Encrypted with the computer's HTTPS certificate."
        case .plaintext: "Anyone on the network could read this connection, so this device can only read."
        }
    }
}

/// Trades a one-time pairing token for a session on the computer.
nonisolated enum Pairing {
    enum Failure: LocalizedError {
        case rejected(String), unreachable(String), untrusted, malformed, loopback(String)

        var errorDescription: String? {
            switch self {
            case .rejected(let reason):
                switch reason {
                case "consumed": String(localized: "This pairing code was already used. Create a new one on your computer.")
                case "expired": String(localized: "This pairing code expired. Codes last five minutes — create a new one on your computer.")
                default: String(localized: "Your computer didn't accept this pairing code. Create a new one and try again.")
                }
            case .unreachable(let detail):
                String(localized: "Couldn't reach your computer. Check that Capsule is open and that this device is on the same network. (\(detail))")
            case .untrusted:
                String(localized: "The computer's security certificate doesn't match the pairing code. Nothing was sent. Create a new code on your computer.")
            case .malformed:
                String(localized: "Your computer sent a reply this app doesn't understand. Update Capsule on your computer.")
            case .loopback(let host):
                String(localized: "This code points to \(host), the address a device uses for itself, so this device can't reach your computer with it. On your computer, under Remote access, set Who can reach it to This network, then create a new code.")
            }
        }
    }

    private struct Request: Encodable { let token: String; let label: String; let device: String }
    private struct Response: Decodable { let token: String; let scopes: [String]; let expiresAt: Double }

    @MainActor static var deviceLabel: String {
        var system = utsname()
        uname(&system)
        let model = withUnsafeBytes(of: &system.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
        return "Capsule for \(modelName(model) ?? (UIDevice.current.userInterfaceIdiom == .pad ? "iPad" : "iPhone"))"
    }

    /// The name on the box, for telling two phones apart in the computer's list. iOS gives only
    /// its own code for the model; one newer than this list goes by "iPhone".
    static func modelName(_ code: String) -> String? {
        ["iPhone12,1": "iPhone 11", "iPhone12,3": "iPhone 11 Pro", "iPhone12,5": "iPhone 11 Pro Max", "iPhone12,8": "iPhone SE",
         "iPhone13,1": "iPhone 12 mini", "iPhone13,2": "iPhone 12", "iPhone13,3": "iPhone 12 Pro", "iPhone13,4": "iPhone 12 Pro Max",
         "iPhone14,4": "iPhone 13 mini", "iPhone14,5": "iPhone 13", "iPhone14,2": "iPhone 13 Pro", "iPhone14,3": "iPhone 13 Pro Max", "iPhone14,6": "iPhone SE",
         "iPhone14,7": "iPhone 14", "iPhone14,8": "iPhone 14 Plus", "iPhone15,2": "iPhone 14 Pro", "iPhone15,3": "iPhone 14 Pro Max",
         "iPhone15,4": "iPhone 15", "iPhone15,5": "iPhone 15 Plus", "iPhone16,1": "iPhone 15 Pro", "iPhone16,2": "iPhone 15 Pro Max",
         "iPhone17,3": "iPhone 16", "iPhone17,4": "iPhone 16 Plus", "iPhone17,1": "iPhone 16 Pro", "iPhone17,2": "iPhone 16 Pro Max", "iPhone17,5": "iPhone 16e",
         "iPhone18,3": "iPhone 17", "iPhone18,1": "iPhone 17 Pro", "iPhone18,2": "iPhone 17 Pro Max", "iPhone18,4": "iPhone Air"][code]
    }

    /// This device's own random name for itself, so pairing again ends its earlier pairing on the
    /// computer. In the Keychain, which outlives reinstalling the app. It says nothing about the person.
    static var deviceID: String {
        if let kept = Keychain.read(account: "device") { return kept }
        let made = UUID().uuidString
        try? Keychain.save(made, account: "device")
        return made
    }

    static func exchange(_ link: PairingLink, label: String) async throws -> (PairedHost, String) {
        do { return try await exchange(link, at: PairedHost.Place(host: link.host, port: link.port), label: label) } catch {
            // Guests are often kept apart on one Wi-Fi, and then only the relay leads there.
            guard let relay = link.relay else { throw error }
            switch error {
            case Failure.unreachable, Failure.loopback: return try await exchange(link, at: relay, label: label)
            default: throw error
            }
        }
    }

    private static func exchange(_ link: PairingLink, at place: PairedHost.Place, label: String) async throws -> (PairedHost, String) {
        #if !targetEnvironment(simulator)
        // Say why up front: trying would only time out with "could not connect".
        if place != link.relay, link.isLoopback { throw Failure.loopback(link.host) }
        #endif
        let fingerprint: String? = if case .pinned(let fp) = link.security { fp } else { nil }
        let trust = PinnedTrust(fingerprint: fingerprint)
        let session = trust.makeSession(through: place == link.relay ? place : nil)
        defer { session.finishTasksAndInvalidate() }

        let called = place == link.relay ? place.behindRelay : place
        guard let base = HostAddress.url(scheme: link.security == .plaintext ? "http" : "https", host: called.host, port: called.port) else { throw PairingLink.ParseError.badHost }
        var request = URLRequest(url: base.appending(path: "pair"))
        request.httpMethod = "POST"
        // With the relay left to ask, a silent address isn't worth a long wait.
        if place != link.relay, link.relay != nil { request.timeoutInterval = 4 }
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        if fingerprint == nil {
            request.setValue(base.absoluteString, forHTTPHeaderField: "origin")
        }
        request.httpBody = try JSONEncoder().encode(Request(token: link.token, label: label, device: deviceID))

        let data: Data, response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch let error as URLError where error.code == .cancelled || error.code == .serverCertificateUntrusted
            || error.code == .secureConnectionFailed || error.code == .serverCertificateHasUnknownRoot {
            throw fingerprint == nil ? Failure.unreachable(error.localizedDescription) : Failure.untrusted
        } catch {
            throw Failure.unreachable(error.localizedDescription)
        }
        guard let http = response as? HTTPURLResponse else { throw Failure.malformed }
        guard http.statusCode == 200 else {
            let reason = (try? JSONDecoder().decode([String: String].self, from: data))?["error"] ?? "unknown"
            throw Failure.rejected(reason)
        }
        guard let body = try? JSONDecoder().decode(Response.self, from: data), !body.token.isEmpty else {
            throw Failure.malformed
        }
        let host = PairedHost(
            id: UUID(),
            name: link.hostName ?? link.host,
            host: link.host,
            port: link.port,
            relay: link.relay,
            fingerprint: fingerprint,
            usesTLS: link.security != .plaintext,
            scopes: body.scopes,
            pairedAt: .now,
            expiresAt: Date(timeIntervalSince1970: body.expiresAt / 1000)
        )
        return (host, body.token)
    }
}
