import Foundation

/// What earlier versions stored for options that no longer exist: the reading font and the
/// conversation backdrop, with the copy of each computer's backdrop. Nothing reads them now.
nonisolated enum RetiredPreferences {
    static func clear(_ defaults: UserDefaults = .standard) {
        for key in ["display.typeface", "display.serif", "display.backdrop"] { defaults.removeObject(forKey: key) }
        for key in defaults.dictionaryRepresentation().keys where key.hasPrefix("backdrop.") { defaults.removeObject(forKey: key) }
    }
}
