import Foundation
import UserNotifications

/*
 * Local notifications for the moments worth interrupting someone for: an
 * agent is waiting on a decision or a question, and a turn ended. They are
 * posted by this device from what the connection (or a background refresh)
 * saw, so nothing about a conversation passes through any server but the
 * user's own computer. The wording follows the computer's own notices: the
 * thread's name, then what happened and why. Replies are never shown.
 *
 * Turn endings that arrive together post as one notification. Approvals and
 * questions post at once and alone: each carries its own answer.
 */
final class Notifier: NSObject, UNUserNotificationCenterDelegate {
    nonisolated static let threadKey = "threadID"
    /// Which paired computer it came from, when it isn't the active one.
    nonisolated static let hostKey = "hostID"
    /// Set by a tapped notification; the root view navigates (switching computer if needed).
    var onOpenThread: ((String, UUID?) -> Void)?

    nonisolated static let approvalKey = "approvalID"
    nonisolated static let approvalCategory = "capsule.approval"
    /// The agent offered no "allow once": only Deny is offered here.
    nonisolated static let denyOnlyCategory = "capsule.approval.denyOnly"
    /// A question is answered in the thread; the notification only opens it.
    nonisolated static let questionCategory = "capsule.question"
    nonisolated static let allowAction = "capsule.approval.allow"
    nonisolated static let denyAction = "capsule.approval.deny"

    /// Answers an approval from its notification; returns whether it went through.
    var onApprovalAction: ((String, Workspace.Decision, UUID?) async -> Bool)?

    override init() {
        super.init()
        let center = UNUserNotificationCenter.current()
        center.delegate = self
        // Both actions need the phone unlocked: a lock-screen tap must not run commands.
        let allow = UNNotificationAction(identifier: Self.allowAction, title: String(localized: "Allow once"),
                                         options: [.authenticationRequired])
        let deny = UNNotificationAction(identifier: Self.denyAction, title: String(localized: "Deny"),
                                        options: [.authenticationRequired, .destructive])
        center.setNotificationCategories([
            UNNotificationCategory(identifier: Self.approvalCategory, actions: [allow, deny], intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: Self.denyOnlyCategory, actions: [deny], intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: Self.questionCategory, actions: [], intentIdentifiers: [], options: []),
        ])
    }

    var isEnabled: Bool {
        get { UserDefaults.standard.object(forKey: "notifications.enabled") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: "notifications.enabled") }
    }

    /// Which turn endings notify: every one, or only the ones that went wrong.
    enum TurnNotifications: String, CaseIterable { case all, failures, none }

    var approvalsEnabled: Bool {
        get { UserDefaults.standard.object(forKey: "notifications.approvals") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: "notifications.approvals") }
    }

    var turns: TurnNotifications {
        get { UserDefaults.standard.string(forKey: "notifications.turns").flatMap(TurnNotifications.init(rawValue:)) ?? .all }
        set { UserDefaults.standard.set(newValue.rawValue, forKey: "notifications.turns") }
    }

    func requestAuthorizationIfNeeded() async {
        let center = UNUserNotificationCenter.current()
        let settings = await center.notificationSettings()
        guard settings.authorizationStatus == .notDetermined else { return }
        _ = try? await center.requestAuthorization(options: [.alert, .sound, .badge])
    }

    /// Turned off for Capsule in iOS Settings, where only the person can turn them back on.
    func isBlockedBySystem() async -> Bool {
        await UNUserNotificationCenter.current().notificationSettings().authorizationStatus == .denied
    }

    func approvalRequested(_ approval: Approval, thread: ChatThread?, visible: Bool, hostID: UUID?) {
        guard !visible, isEnabled, approvalsEnabled, AnnouncedApprovals.insert(approval.id) else { return }
        let notice = Notice.approval(approval, threadID: thread?.id, threadTitle: Self.title(thread))
        var extra: [String: String] = [:]
        if !approval.isQuestion { extra[Self.approvalKey] = approval.id }
        if let hostID { extra[Self.hostKey] = hostID.uuidString }
        post(id: Self.approvalPrefix + approval.id, title: notice.threadTitle, subtitle: hostID.flatMap(hostName), body: notice.body,
             threadID: thread?.id, timeSensitive: true,
             category: approval.isQuestion ? Self.questionCategory : !AppLock.shared.isOn && QuickAnswer.offered(approval) ? Self.approvalCategory : Self.denyOnlyCategory,
             extra: extra)
    }

    /// Answered here or anywhere else: its notification has nothing left to ask.
    func approvalSettled(_ approvalID: String) {
        UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [Self.approvalPrefix + approvalID])
    }

    /// Approvals can be answered while nothing here is listening. After the pending ones were read,
    /// the rest have nothing left to ask. `pending` is asked late, and only notifications from
    /// `before` the reading count, so one that arrives meanwhile stays.
    func removeSettledApprovals(from hostID: UUID, before: Date, pending: @escaping () -> Set<String>?) {
        Task {
            let center = UNUserNotificationCenter.current()
            let shown = await center.deliveredNotifications().map(Shown.init)
            guard let pending = pending() else { return }
            let gone = Self.settledApprovals(shown, hostID: hostID, before: before, pending: pending)
            if !gone.isEmpty { center.removeDeliveredNotifications(withIdentifiers: gone) }
        }
    }

    /// The conversation is open: what a notification said about its turns is on screen.
    func removeFinished(threadID: String, from hostID: UUID) {
        Task {
            let center = UNUserNotificationCenter.current()
            let gone = Self.finished(await center.deliveredNotifications().map(Shown.init), threadID: threadID, hostID: hostID)
            if !gone.isEmpty { center.removeDeliveredNotifications(withIdentifiers: gone) }
        }
    }

    /// The parts of a delivered notification that say whether it still matters.
    nonisolated struct Shown: Sendable {
        var id: String
        var date: Date
        var hostID: String?
        var threadID: String?
    }

    nonisolated static func settledApprovals(_ shown: [Shown], hostID: UUID, before: Date, pending: Set<String>) -> [String] {
        shown.filter { note in
            // "Couldn't confirm your answer" is news about an answer, not a request.
            guard note.id.hasPrefix(approvalPrefix), !note.id.hasPrefix(unconfirmedPrefix) else { return false }
            return note.hostID == hostID.uuidString && note.date < before && !pending.contains(String(note.id.dropFirst(approvalPrefix.count)))
        }.map(\.id)
    }

    /// One turn's notification. Several turns that ended together share one ("runs-"), which also speaks for the others.
    nonisolated static func finished(_ shown: [Shown], threadID: String, hostID: UUID) -> [String] {
        shown.filter { $0.id.hasPrefix(runPrefix) && $0.threadID == threadID && $0.hostID == hostID.uuidString }.map(\.id)
    }

    nonisolated private static let approvalPrefix = "approval-"
    nonisolated private static let unconfirmedPrefix = "approval-failed-"
    nonisolated private static let runPrefix = "run-"

    /// A computer was forgotten: its notifications can't be answered or opened any more.
    func removeAll(from hostID: UUID) {
        Task {
            let center = UNUserNotificationCenter.current()
            let gone = await center.deliveredNotifications().filter { $0.request.content.userInfo[Self.hostKey] as? String == hostID.uuidString }.map(\.request.identifier)
            center.removeDeliveredNotifications(withIdentifiers: gone)
        }
    }

    /// Hands a notification to iOS; a test reads it instead.
    var deliver: (UNNotificationRequest) -> Void = { UNUserNotificationCenter.current().add($0) }

    /// Names another computer in its notifications, so you know which Mac is asking. Every
    /// notification carries its computer: the one in view may have changed by the time it's answered.
    var hostName: ((UUID) -> String?) = { _ in nil }

    private struct Pending { var notice: Notice; var hostID: UUID?; var runID: String }
    private var burst: [Pending] = []
    private var burstTask: Task<Void, Never>?

    func runSettled(_ run: Run, thread: ChatThread?, visible: Bool, hostID: UUID?) {
        guard !visible, turns != .none, turns == .all || run.status != .completed,
              let notice = Notice.run(run, threadTitle: Self.title(thread)) else { return }
        burst.append(Pending(notice: notice, hostID: hostID, runID: run.id))
        guard burstTask == nil else { return }
        // Turns that end within a second of each other are one thing to read.
        burstTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(1))
            guard !Task.isCancelled else { return }
            self?.flushBurst()
        }
    }

    /// Posts any turn endings still being gathered.
    func flushTurns() {
        burstTask?.cancel()
        flushBurst()
    }

    private func flushBurst() {
        guard !burst.isEmpty else { burstTask = nil; return }
        let items = burst
        burst = []
        burstTask = nil
        guard let summary = Notice.coalesce(items.map(\.notice)) else { return }
        let lead = items.first { $0.notice.threadID == summary.threadID } ?? items[0]
        let hosts = Set(items.map(\.hostID))
        let subtitle = hosts.count == 1 ? lead.hostID.flatMap(hostName) : nil
        post(id: items.count == 1 ? Self.runPrefix + lead.runID : "runs-\(UUID().uuidString)", title: summary.title, subtitle: subtitle,
             body: summary.body, threadID: summary.threadID, timeSensitive: false,
             extra: lead.hostID.map { [Self.hostKey: $0.uuidString] } ?? [:])
    }

    private static func title(_ thread: ChatThread?) -> String {
        guard let title = thread?.title, !title.isEmpty else { return String(localized: "Untitled conversation") }
        return title
    }

    private func post(id: String, title: String, subtitle: String? = nil, body: String, threadID: String?, timeSensitive: Bool,
                      category: String? = nil, extra: [String: String] = [:], always: Bool = false) {
        guard isEnabled || always else { return }
        let content = UNMutableNotificationContent()
        content.title = title
        if let subtitle { content.subtitle = subtitle }
        content.body = body
        content.sound = .default
        content.threadIdentifier = threadID ?? "capsule"
        var info: [String: String] = extra
        if let threadID { info[Self.threadKey] = threadID }
        content.userInfo = info
        if let category { content.categoryIdentifier = category }
        // Time-sensitive delivery needs an entitlement the user may not add;
        // without it iOS treats the request as active, so ask for that.
        content.interruptionLevel = .active
        content.relevanceScore = timeSensitive ? 1 : 0.5
        deliver(UNNotificationRequest(identifier: id, content: content, trigger: nil))
    }

    /*
     * Both take iOS's completion handler rather than being `async`. An async one hands back on
     * whichever thread it ended on, and iOS redraws the app's snapshot in the handler for a tap,
     * which stops the app anywhere but on the main thread.
     */
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                            withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list, .sound])
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                            withCompletionHandler completionHandler: @escaping () -> Void) {
        let info = response.notification.request.content.userInfo
        let action = response.actionIdentifier
        let threadID = info[Self.threadKey] as? String
        let approvalID = info[Self.approvalKey] as? String
        let hostID = (info[Self.hostKey] as? String).flatMap(UUID.init(uuidString:))
        // Called once, below, on the main thread.
        nonisolated(unsafe) let finished = completionHandler
        Task { @MainActor in
            if action == Self.allowAction || action == Self.denyAction, let approvalID {
                await answer(approvalID: approvalID, decision: action == Self.allowAction ? .once : .deny, threadID: threadID, hostID: hostID)
            } else if let threadID {
                onOpenThread?(threadID, hostID)
            }
            finished()
        }
    }

    private func answer(approvalID: String, decision: Workspace.Decision, threadID: String?, hostID: UUID?) async {
        let done = await onApprovalAction?(approvalID, decision, hostID) ?? false
        if !done { answerUnconfirmed(approvalID: approvalID, threadID: threadID, hostID: hostID) }
    }

    /// Not resent automatically: it may have reached the computer already.
    func answerUnconfirmed(approvalID: String, threadID: String?, hostID: UUID?) {
        post(id: Self.unconfirmedPrefix + approvalID, title: String(localized: "Couldn't confirm your answer"),
             body: String(localized: "Open Capsule to check the approval before answering again."),
             // Even with notifications off: a button on the Live Activity was just tapped, and this is its answer.
             threadID: threadID, timeSensitive: true, extra: hostID.map { [Self.hostKey: $0.uuidString] } ?? [:], always: true)
    }
}

extension Notifier.Shown {
    nonisolated init(_ notification: UNNotification) {
        let info = notification.request.content.userInfo
        self.init(id: notification.request.identifier, date: notification.date,
                  hostID: info[Notifier.hostKey] as? String, threadID: info[Notifier.threadKey] as? String)
    }
}

/// Approvals already notified about. Each reconnection lists every open one again; telling
/// someone twice about the same request reads as a new one.
nonisolated enum AnnouncedApprovals {
    private static let key = "notifications.announcedApprovals"
    static let limit = 200

    /// False when this one was announced before.
    static func insert(_ id: String, defaults: UserDefaults = .standard) -> Bool {
        var known = defaults.stringArray(forKey: key) ?? []
        guard !known.contains(id) else { return false }
        known.append(id)
        defaults.set(Array(known.suffix(limit)), forKey: key)
        return true
    }
}
