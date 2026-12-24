import ActivityKit
import Foundation
import WidgetKit

/*
 * One Live Activity per running turn, driven by the app's own connection.
 *
 * iOS lets an app start an activity only while it's in the foreground, so a
 * turn already running when you lock the phone keeps its activity, and one
 * that starts while the app is closed doesn't get one (that would need push).
 * Updates are coalesced: the system budgets them, and a step that changes
 * every few hundred milliseconds would burn the budget for nothing.
 */
@MainActor
final class LiveActivities {
    typealias State = CapsuleActivityAttributes.ContentState
    /// Thread id → the activity's id. Activities aren't Sendable, so they're
    /// looked up again off the main actor whenever one changes.
    private var activities: [String: String] = [:]
    private var phases: [String: State.Phase] = [:]
    private var lastPush: [String: Date] = [:]
    private var pending: [String: State] = [:]
    /// What each activity shows now, to send again while it's still true.
    private var shown: [String: State] = [:]
    private var heartbeat: Task<Void, Never>?
    /// An approval answered from an activity is never sent twice, whatever the system replays.
    var claims = AnswerClaims()
    /// Which computer each activity's turn runs on.
    private var computers: [String: UUID] = [:]
    /// Whether the app is hearing from that computer now, and when it last did; set by the workspace.
    /// Without a computer, the one in view.
    var isCurrent: (UUID?) -> Bool = { _ in false }
    var lastHeard: (UUID?) -> Date? = { _ in nil }

    /// When what's about to be shown was last true. Showing it again doesn't make it newer.
    private func heard(_ threadID: String) -> Date {
        let computer = computers[threadID]
        return Self.heard(current: isCurrent(computer), last: lastHeard(computer), shown: shown[threadID]?.updatedAt)
    }

    nonisolated static func heard(current: Bool, last: Date?, shown: Date?, now: Date = .now) -> Date {
        current ? now : last ?? shown ?? now.addingTimeInterval(-freshness)
    }

    /// Past this, with nothing heard, the activity says when it was last true instead of counting on.
    nonisolated static let freshness: TimeInterval = 15 * 60
    /// The same once the app has stopped listening: nothing will correct it until the next check.
    nonisolated static let endingFreshness: TimeInterval = 60

    var isEnabled: Bool {
        get { UserDefaults.standard.object(forKey: "liveActivities.enabled") as? Bool ?? true }
        set {
            UserDefaults.standard.set(newValue, forKey: "liveActivities.enabled")
            if !newValue { endAll() }
        }
    }

    /// Takes over activities still on screen, including any from a previous launch. Thread id → its computer.
    func adopt() -> [String: UUID?] {
        var found: [String: UUID?] = [:]
        for activity in Activity<CapsuleActivityAttributes>.activities where activity.activityState == .active || activity.activityState == .stale {
            let threadID = activity.attributes.threadID
            computers[threadID] = activity.attributes.hostID.flatMap(UUID.init(uuidString:))
            if activities[threadID] == nil {
                activities[threadID] = activity.id
                phases[threadID] = activity.content.state.phase
                shown[threadID] = activity.content.state
            }
            if activities[threadID] == activity.id {
                found[threadID] = .some(activity.attributes.hostID.flatMap(UUID.init(uuidString:)))
            } else {
                Self.end(activity.id, nil, .immediate)
            }
        }
        return found
    }

    func isShowing(_ threadID: String) -> Bool { activities[threadID] != nil }

    func update(threadID: String, state: State) {
        guard isEnabled, let id = activities[threadID] else { return }
        schedule(id, threadID: threadID, state: state)
    }

    func end(threadID: String) {
        guard let id = forget(threadID) else { return }
        Self.end(id, nil, .immediate)
    }

    /// A computer was forgotten: nothing about it stays on the Lock Screen.
    func end(hostID: UUID) {
        for (threadID, host) in adopt() where host == hostID { end(threadID: threadID) }
    }

    /// Starts or updates the activity for a thread's live turn.
    func show(threadID: String, title: String, project: String, hostID: UUID?, state: State) {
        guard isEnabled, ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        if let id = activities[threadID] {
            schedule(id, threadID: threadID, state: state)
            return
        }
        computers[threadID] = hostID
        var state = state
        state.updatedAt = heard(threadID)
        let attributes = CapsuleActivityAttributes(threadID: threadID, threadTitle: title.isEmpty ? String(localized: "Untitled conversation") : title,
                                                   projectName: project, hostID: hostID?.uuidString)
        do {
            let activity = try Activity.request(attributes: attributes, content: Self.content(state, now: state.updatedAt ?? .now), pushType: nil)
            activities[threadID] = activity.id
            phases[threadID] = state.phase
            shown[threadID] = state
            lastPush[threadID] = .now
            keepFresh()
        } catch {
            // Not allowed from the background, or turned off by the person: nothing to show.
        }
    }

    /// Shows the final state for a while, then lets it go.
    func finish(threadID: String, state: State) {
        guard let id = forget(threadID) else { return }
        Self.end(id, ActivityContent(state: state, staleDate: nil), .after(.now + 15 * 60))
    }

    func endAll() {
        for id in activities.values { Self.end(id, nil, .immediate) }
        activities = [:]
        phases = [:]
        pending = [:]
        shown = [:]
    }

    /// The app is about to stop listening; what's shown can't be vouched for much longer.
    func connectionEnding() {
        for (threadID, id) in activities {
            guard let state = pending.removeValue(forKey: threadID) ?? shown[threadID] else { continue }
            push(id, threadID: threadID, state: state, freshFor: Self.endingFreshness)
        }
    }

    private func forget(_ threadID: String) -> String? {
        pending[threadID] = nil
        phases[threadID] = nil
        shown[threadID] = nil
        computers[threadID] = nil
        return activities.removeValue(forKey: threadID)
    }

    /// A long quiet step sends no events. While the computer is connected its silence is
    /// still an answer, so the same state goes out again before it would go stale.
    private func keepFresh() {
        guard heartbeat == nil else { return }
        heartbeat = Task { [weak self] in
            while true {
                try? await Task.sleep(for: .seconds(Self.freshness / 3))
                guard let self else { return }
                guard !self.activities.isEmpty else { self.heartbeat = nil; return }
                for (threadID, id) in self.activities where self.isCurrent(self.computers[threadID]) {
                    if let state = self.shown[threadID] { self.push(id, threadID: threadID, state: state) }
                }
            }
        }
    }

    nonisolated static func content(_ state: State, freshFor: TimeInterval = freshness, now: Date = .now) -> ActivityContent<State> {
        var state = state
        state.updatedAt = now
        return ActivityContent(state: state, staleDate: now.addingTimeInterval(freshFor))
    }

    private func schedule(_ id: String, threadID: String, state: State) {
        // Phase changes (an approval arriving) go out at once; step changes at most every 2 s.
        let phaseChanged = phases[threadID] != state.phase
        let since = Date.now.timeIntervalSince(lastPush[threadID] ?? .distantPast)
        if phaseChanged || since >= 2 {
            pending[threadID] = nil
            push(id, threadID: threadID, state: state)
            return
        }
        let wasPending = pending[threadID] != nil
        pending[threadID] = state
        guard !wasPending else { return }
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(2 - since))
            guard let self, let latest = self.pending.removeValue(forKey: threadID), let id = self.activities[threadID] else { return }
            self.push(id, threadID: threadID, state: latest)
        }
    }

    private func push(_ id: String, threadID: String, state: State, freshFor: TimeInterval = freshness) {
        lastPush[threadID] = .now
        phases[threadID] = state.phase
        var state = state
        state.updatedAt = heard(threadID)
        shown[threadID] = state
        keepFresh()
        let content = Self.content(state, freshFor: freshFor, now: state.updatedAt ?? .now)
        Task.detached { await Self.find(id)?.update(content) }
    }

    private static func end(_ id: String, _ content: ActivityContent<State>?, _ policy: ActivityUIDismissalPolicy) {
        Task.detached { await find(id)?.end(content, dismissalPolicy: policy) }
    }

    nonisolated private static func find(_ id: String) -> Activity<CapsuleActivityAttributes>? {
        Activity<CapsuleActivityAttributes>.activities.first { $0.id == id }
    }
}

/// Approvals being answered, or answered, from outside the app.
nonisolated struct AnswerClaims: Sendable {
    private var ids: Set<String> = []

    /// False when this one was already sent.
    mutating func claim(_ id: String) -> Bool { ids.insert(id).inserted }
    /// It wasn't confirmed, so the person may answer again.
    mutating func release(_ id: String) { ids.remove(id) }
}

/// Keeps the Home Screen widget's numbers current, without reloading it on every event.
@MainActor
final class WidgetPublisher {
    private var last: WidgetSnapshot?
    private var lastReload = Date.distantPast
    private var laterReload: Task<Void, Never>?

    /// No computer is paired: nothing about the last one stays on the Home Screen.
    func clear() {
        last = nil
        WidgetSnapshot.clear()
        reload()
    }

    func publish(_ snapshot: WidgetSnapshot, now: Bool = false) {
        var comparable = snapshot
        comparable.updatedAt = last?.updatedAt ?? snapshot.updatedAt
        guard comparable != last else { return }
        let needsYouChanged = snapshot.needsYou != last?.needsYou
        last = snapshot
        snapshot.save()
        // WidgetKit budgets reloads; the counts don't need sub-minute freshness,
        // but a new request for approval shows at once.
        let wait = 30 - Date.now.timeIntervalSince(lastReload)
        if now || needsYouChanged || wait <= 0 {
            reload()
        } else if laterReload == nil {
            // Without this the last change before a quiet spell would never show.
            laterReload = Task { [weak self] in
                try? await Task.sleep(for: .seconds(wait))
                guard !Task.isCancelled else { return }
                self?.reload()
            }
        }
    }

    private func reload() {
        laterReload?.cancel()
        laterReload = nil
        lastReload = .now
        WidgetCenter.shared.reloadTimelines(ofKind: "CapsuleStatus")
    }
}
