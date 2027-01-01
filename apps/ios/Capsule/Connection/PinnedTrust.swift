import CryptoKit
import Foundation
import Network
import Security
import Synchronization

/*
 * Trust for a paired computer.
 *
 * A pinned pairing accepts exactly one certificate: the one whose SHA-256
 * matches the fingerprint in the pairing code. The system's CA list is not
 * consulted, because the desktop's certificate is self-signed and the code
 * scanned off its screen is a better root of trust than any CA could be.
 * Anything else — system-validated HTTPS, plain HTTP — follows the default.
 */
nonisolated final class PinnedTrust: NSObject, URLSessionDelegate, URLSessionTaskDelegate, Sendable {
    let fingerprint: String?
    private let refusal = Mutex(false)

    init(fingerprint: String?) {
        self.fingerprint = fingerprint
    }

    /// Whether another certificate was presented since last asked. The cancelled request
    /// that follows looks like any other, so this is the only sign of it.
    func takeRefusal() -> Bool { refusal.withLock { let was = $0; $0 = false; return was } }

    /// Whether a certificate is the paired computer's own.
    func accepts(_ presented: String?) -> Bool {
        if presented == fingerprint { return true }
        refusal.withLock { $0 = true }
        return false
    }

    func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge)
        async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
        decide(challenge)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge)
        async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
        decide(challenge)
    }

    private func decide(_ challenge: URLAuthenticationChallenge) -> (URLSession.AuthChallengeDisposition, URLCredential?) {
        guard challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
              let trust = challenge.protectionSpace.serverTrust else {
            return (.performDefaultHandling, nil)
        }
        guard fingerprint != nil else { return (.performDefaultHandling, nil) }
        guard accepts((SecTrustCopyCertificateChain(trust) as? [SecCertificate])?.first.map(Self.fingerprint)) else {
            return (.cancelAuthenticationChallenge, nil)
        }
        return (.useCredential, URLCredential(trust: trust))
    }

    static func fingerprint(of certificate: SecCertificate) -> String {
        let der = SecCertificateCopyData(certificate) as Data
        return SHA256.hash(data: der).map { String(format: "%02x", $0) }.joined()
    }

    /// A session that applies this trust to every request and socket it opens. `relay` is the computer's
    /// name there: the relay is asked for it as an HTTPS proxy, and proves itself with a public certificate.
    /// This trust is then asked about what answers behind it, as on a local network.
    func makeSession(through relay: PairedHost.Place? = nil) -> URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 15
        config.waitsForConnectivity = false
        config.httpCookieStorage = nil
        config.urlCache = nil
        if let relay, let port = NWEndpoint.Port(rawValue: UInt16(clamping: relay.port)), let dot = relay.host.firstIndex(of: ".") {
            let proxy = NWEndpoint.hostPort(host: .init(String(relay.host[relay.host.index(after: dot)...])), port: port)
            config.proxyConfigurations = [ProxyConfiguration(httpCONNECTProxy: proxy, tlsOptions: .init())]
        }
        return URLSession(configuration: config, delegate: self, delegateQueue: nil)
    }
}
