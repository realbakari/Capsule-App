import Foundation
import Security

/// Session tokens live in the Keychain, never in defaults or the cache file.
nonisolated enum Keychain {
    private static let service = "dev.capsule.mobile.session"

    private static func entry(_ account: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
    }

    static func save(_ token: String, account: String) throws {
        let data = Data(token.utf8)
        var item = entry(account)
        SecItemDelete(item as CFDictionary)
        item[kSecValueData as String] = data
        // Readable by a background refresh after the first unlock, and never
        // restored onto another device from a backup.
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(item as CFDictionary, nil)
        guard status == errSecSuccess else { throw KeychainError(status: status) }
    }

    static func read(account: String) -> String? {
        var query = entry(account)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func delete(account: String) {
        SecItemDelete(entry(account) as CFDictionary)
    }

    struct KeychainError: LocalizedError {
        let status: OSStatus
        var errorDescription: String? {
            String(localized: "Capsule couldn't save the pairing securely on this device (error \(String(status))).")
        }
    }
}
