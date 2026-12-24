import Foundation
import Network
import dnssd

/*
 * Finding a paired computer again after its address changed.
 *
 * The computer advertises `_capsule._tcp` on the local network with the
 * first 16 hex characters of its certificate fingerprint in the TXT record.
 * A match here is only a hint about where to look: the connection that
 * follows still has to present the pinned certificate before the token is
 * sent, so a spoofed advert gets nothing.
 */
nonisolated enum Discovery {
    static let serviceType = "_capsule._tcp"

    struct Found: Equatable, Sendable {
        let host: String
        let port: Int
    }

    enum Outcome: Equatable, Sendable {
        case found(Found), nothing
        /// The person said no to Local Network for Capsule; only iOS Settings can change that.
        case blocked
    }

    private enum Browse: Sendable { case endpoint(NWEndpoint), nothing, blocked }

    /// Whether iOS keeps the app off the local network.
    static func isBlocked() async -> Bool { await find(fingerprint: "", timeout: .seconds(2)) == .blocked }

    /// What a browser that can't start is telling us.
    static func isBlocked(by error: NWError) -> Bool {
        if case .dns(let code) = error { return code == kDNSServiceErr_PolicyDenied }
        return false
    }

    /// Browses for up to `timeout` for the advert whose fingerprint prefix matches, and gives its address.
    static func find(fingerprint: String, timeout: Duration = .seconds(5)) async -> Outcome {
        let prefix = String(fingerprint.prefix(16)).lowercased()
        let browse: Browse = await withCheckedContinuation { done in
            let once = Once()
            let browser = NWBrowser(for: .bonjourWithTXTRecord(type: serviceType, domain: nil), using: .tcp)
            let queue = DispatchQueue(label: "capsule.discovery")
            browser.browseResultsChangedHandler = { results, _ in
                for result in results {
                    guard case .bonjour(let txt) = result.metadata,
                          !prefix.isEmpty, txt["fp"]?.lowercased() == prefix else { continue }
                    if once.claim() { browser.cancel(); done.resume(returning: .endpoint(result.endpoint)) }
                    return
                }
            }
            browser.stateUpdateHandler = { state in
                switch state {
                case .waiting(let error) where isBlocked(by: error), .failed(let error) where isBlocked(by: error):
                    if once.claim() { browser.cancel(); done.resume(returning: .blocked) }
                case .failed:
                    if once.claim() { browser.cancel(); done.resume(returning: .nothing) }
                default: break
                }
            }
            browser.start(queue: queue)
            queue.asyncAfter(deadline: .now() + .milliseconds(Int(timeout.components.seconds * 1000))) {
                if once.claim() { browser.cancel(); done.resume(returning: .nothing) }
            }
        }
        switch browse {
        case .endpoint(let endpoint): return await resolve(endpoint).map(Outcome.found) ?? .nothing
        case .nothing: return .nothing
        case .blocked: return .blocked
        }
    }

    /// A service name resolves to an address by connecting to it briefly.
    /// IPv4 only: a link-local IPv6 address needs a zone the URL can't carry.
    private static func resolve(_ endpoint: NWEndpoint) async -> Found? {
        let parameters = NWParameters.tcp
        if let ip = parameters.defaultProtocolStack.internetProtocol as? NWProtocolIP.Options {
            ip.version = .v4
        }
        let connection = NWConnection(to: endpoint, using: parameters)
        let queue = DispatchQueue(label: "capsule.discovery.resolve")
        return await withCheckedContinuation { done in
            let once = Once()
            connection.stateUpdateHandler = { state in
                switch state {
                case .ready:
                    var found: Found?
                    if case .hostPort(let host, let port)? = connection.currentPath?.remoteEndpoint {
                        let name: String? = switch host {
                        case .ipv4(let address): "\(address)".components(separatedBy: "%").first
                        case .name(let name, _): name
                        default: nil
                        }
                        if let name { found = Found(host: name, port: Int(port.rawValue)) }
                    }
                    if once.claim() { connection.cancel(); done.resume(returning: found) }
                case .failed, .cancelled:
                    if once.claim() { done.resume(returning: nil) }
                default:
                    break
                }
            }
            connection.start(queue: queue)
            queue.asyncAfter(deadline: .now() + 4) {
                if once.claim() { connection.cancel(); done.resume(returning: nil) }
            }
        }
    }
}

/// Looks for computers one search each, apart from the connection that asked, whose own
/// news must not wait seconds behind it. Browsing is throttled; the backoff does the rest.
final class Rediscovery {
    static let interval: TimeInterval = 30
    private var last: [UUID: Date] = [:]
    private var running: [UUID: Task<Void, Never>] = [:]

    /// Returns at once. False when a search for that computer is running or was just made.
    @discardableResult
    func start(_ id: UUID, now: Date = .now, _ search: @escaping () async -> Void) -> Bool {
        guard running[id] == nil else { return false }
        if let last = last[id], now.timeIntervalSince(last) < Self.interval { return false }
        last[id] = now
        running[id] = Task { [weak self] in
            await search()
            self?.running[id] = nil
        }
        return true
    }
}
