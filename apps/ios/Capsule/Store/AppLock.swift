import LocalAuthentication
import SwiftUI

/*
 * Face ID, Touch ID or the passcode before anything in the app can be read. A window of its own
 * covers the app, because a view over the app's own would leave its sheets in sight. The cover
 * also goes up whenever the app leaves the screen, so the app switcher's picture shows nothing.
 */
@Observable
final class AppLock {
    static let shared = AppLock()
    private static let key = "lock.enabled"

    private(set) var isOn = UserDefaults.standard.bool(forKey: key)
    /// Until the person has shown who they are. From the start, when the lock is on.
    private(set) var isLocked = UserDefaults.standard.bool(forKey: key)
    /// iOS is asking. Its sheet takes the app off the screen and gives it back, which must not ask again.
    private(set) var isAsking = false
    /// Tells the windows, and what counts as read.
    @ObservationIgnored var changed: () -> Void = {}

    /// "Face ID", as this device calls it. A device with neither asks for its passcode.
    static let method: String = {
        let context = LAContext()
        _ = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
        return switch context.biometryType {
        case .faceID: "Face ID"
        case .touchID: "Touch ID"
        case .opticID: "Optic ID"
        default: String(localized: "passcode")
        }
    }()

    /// On or off takes the same proof as opening the app. Returns why it stayed as it was, if there is something to say.
    func set(_ on: Bool) async -> String? {
        guard on != isOn else { return nil }
        switch await ask(on ? String(localized: "Lock Capsule on this device.") : String(localized: "Turn off the lock.")) {
        case .yes,
             .noPasscode where !on:
            isOn = on
            isLocked = false
            UserDefaults.standard.set(on, forKey: Self.key)
            changed()
            return nil
        case .noPasscode: return String(localized: "Set a passcode for this device in iOS Settings first.")
        case .no: return nil
        }
    }

    /// The app left the screen, also while iOS was asking: its sheet alone never sends the app to the background.
    func lock() {
        guard isOn else { return }
        asked = false
        isLocked = true
        changed()
    }

    /// Once each time it locks. After a refusal the button asks, or refusing would only bring the question back.
    func askOnce() async {
        guard !asked else { return }
        asked = true
        await unlock()
    }
    @ObservationIgnored private var asked = false

    func unlock() async {
        guard isLocked, !isAsking else { return }
        switch await ask(String(localized: "Open Capsule.")) {
        case .yes: isLocked = false
        // Taking the passcode off needs the passcode, so whoever did it had it. Nothing is left to ask for.
        case .noPasscode: isLocked = false; isOn = false; UserDefaults.standard.set(false, forKey: Self.key)
        case .no: break
        }
        changed()
    }

    private enum Answer { case yes, no, noPasscode }
    private func ask(_ reason: String) async -> Answer {
        isAsking = true
        defer { isAsking = false }
        do {
            return try await LAContext().evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) ? .yes : .no
        } catch { return (error as? LAError)?.code == .passcodeNotSet ? .noPasscode : .no }
    }
}

/// The app's name and a way in, over everything.
struct LockCover: View {
    let lock: AppLock

    var body: some View {
        // iOS asks in the middle of the screen, so nothing of the app's is there.
        VStack {
            Spacer()
            Image("Mark").resizable().scaledToFit().frame(width: 56, height: 56).accessibilityLabel(Text("Capsule"))
            Spacer()
            Spacer()
            Spacer()
            WideButton("Unlock") { Task { await lock.unlock() } }
                .frame(maxWidth: 360)
                .opacity(lock.isLocked && !lock.isAsking ? 1 : 0)
                .disabled(!lock.isLocked || lock.isAsking)
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color.screen.ignoresSafeArea())
        .modifier(ThemeOverride())
    }
}
