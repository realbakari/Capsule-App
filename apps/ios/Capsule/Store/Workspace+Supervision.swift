import ActivityKit
import Foundation

/*
 * Supervising from the Lock Screen: a Live Activity for each running turn,
 * and the numbers the Home Screen widget shows. Both are fed by the same
 * events the thread list uses, so they can't disagree with it.
 */
extension Workspace {
    /// Called once as the app starts, with or without a window: what a notification or the Live
    /// Activity asks for. Both answer an approval the same way.
    func installHandlers() {
        notifier.onApprovalAction = { [weak self] id, decision, hostID in
            await self?.resolveFromNotification(approvalID: id, decision, hostID: hostID) ?? false
        }
        notifier.onOpenThread = { id, hostID in Router.shared.pendingThread = ThreadRequest(threadID: id, hostID: hostID) }
        ApprovalHandling.answer = { [weak self] id, hostID, allow in
            guard let self, self.liveActivities.claims.claim(id) else { return false }
            let host = hostID.flatMap(UUID.init(uuidString:))
            let done = await self.resolveFromNotification(approvalID: id, allow ? .once : .deny, hostID: host)
            if !done {
                // The buttons stay on the Lock Screen: say what happened, and let them work again.
                self.liveActivities.claims.release(id)
                self.notifier.answerUnconfirmed(approvalID: id, threadID: self.approvalThread(id), hostID: host)
            }
            return done
        }
        liveActivities.isCurrent = { [weak self] id in
            guard let self else { return false }
            if isSample { return id == nil }
            return id == nil || id == activeHostID ? isConnected : id.flatMap { self.watchers[$0] }?.isConnected == true
        }
        liveActivities.lastHeard = { [weak self] id in
            guard let self, id == nil || id == activeHostID else { return nil }
            return lastSynced
        }
        // Before the first refresh there's only the saved copy to go by; without one, wait.
        if lastSynced != nil { reconcileActivities() }
    }

    private func approvalThread(_ approvalID: String) -> String? {
        pendingApprovals.first { $0.id == approvalID }.flatMap { sessionID(forRun: $0.runId) }
    }

    /// Brings every activity on the Lock Screen in line with what's known now, and ends the ones nothing is known about.
    func reconcileActivities() {
        guard !isSample else { return }
        for (threadID, hostID) in liveActivities.adopt() {
            if let hostID, hostID != activeHostID {
                if !hosts.contains(where: { $0.id == hostID }) { liveActivities.end(threadID: threadID) }
                // Another computer's own connection keeps its activities up to date.
            } else if latestRuns[threadID] != nil {
                updateActivity(threadID: threadID)
            } else {
                liveActivities.end(threadID: threadID)
            }
        }
    }

    var liveActivitiesEnabled: Bool {
        get { liveActivities.isEnabled }
        set { liveActivities.isEnabled = newValue }
    }

    func supervise(_ event: ServerEvent) {
        switch event {
        case .run(let run):
            updateActivity(threadID: run.sessionId)
        case .runEvent(let event):
            guard event.type == "tool", let step = ToolStep.fold([event]).first, step.state == .running else { return }
            guard let threadID = event.sessionId ?? latestRuns.first(where: { $0.value.id == event.runId })?.key else { return }
            liveSteps[threadID] = step.sentence
            updateActivity(threadID: threadID)
        case .approval(let approval):
            if let threadID = latestRuns.first(where: { $0.value.id == approval.runId })?.key { updateActivity(threadID: threadID) }
        default:
            break
        }
    }

    func updateActivity(threadID: String) {
        guard let run = latestRuns[threadID] else { return }
        if !run.status.isLive { liveSteps[threadID] = nil }
        let thread = thread(threadID)
        let state = Self.activityState(run: run, approval: pendingApprovals.first { $0.runId == run.id }, step: liveSteps[threadID], locked: AppLock.shared.isOn)
        guard run.status.isLive else { liveActivities.finish(threadID: threadID, state: state); return }
        liveActivities.show(threadID: threadID, title: thread?.title ?? "", project: thread.flatMap { project($0.projectId) }?.name ?? "",
                            hostID: isSample ? nil : activeHostID, state: state)
    }

    /// Another computer's turn, when it already has an activity from the time that computer was the active one.
    func updateActivity(threadID: String, from watcher: HostWatcher) {
        guard liveActivities.isShowing(threadID), let run = watcher.latestRuns[threadID] else { return }
        let state = Self.activityState(run: run, approval: watcher.pendingApprovals.first { $0.runId == run.id }, step: nil, locked: AppLock.shared.isOn)
        if run.status.isLive { liveActivities.update(threadID: threadID, state: state) } else { liveActivities.finish(threadID: threadID, state: state) }
    }

    /// With the lock on, nothing is allowed from outside the app.
    nonisolated static func activityState(run: Run, approval: Approval?, step: String?, locked: Bool = false) -> CapsuleActivityAttributes.ContentState {
        let started = Timestamp.date(run.createdAt) ?? .now
        if run.status.isLive {
            return CapsuleActivityAttributes.ContentState(
                phase: approval != nil || run.status == .approvalRequired ? .approval : .working,
                step: step, startedAt: started, finishedAt: nil,
                approvalID: approval?.id, approvalAction: approval?.headline,
                approvalDetail: approval.flatMap { $0.isQuestion ? nil : approvalDetail($0) },
                isQuestion: approval?.isQuestion == true ? true : nil,
                denyOnly: approval.map { !locked && QuickAnswer.offered($0) ? nil : true } ?? nil)
        }
        let phase: CapsuleActivityAttributes.ContentState.Phase = switch run.status {
        case .completed, .unknown: .finished
        case .cancelled: .stopped
        default: .failed
        }
        return CapsuleActivityAttributes.ContentState(phase: phase, step: nil, startedAt: started,
                                                      finishedAt: Timestamp.date(run.completedAt ?? run.updatedAt) ?? .now)
    }

    /// The command or path the agent asked about, short enough for the Lock Screen.
    nonisolated static func approvalDetail(_ approval: Approval) -> String {
        let text = approval.subject.map(ToolStep.unwrapShell) ?? (approval.target.isEmpty ? approval.reason : approval.target)
        return text.count > 140 ? String(text.prefix(139)) + "…" : text
    }

    /// `now` skips the pacing, for when what the widget shows must go (another computer, or none).
    func publishWidget(now: Bool = false) {
        guard isSample || activeHost != nil else { widgetPublisher.clear(); return }
        let open = threads.filter { !$0.isArchived }
        let statuses = open.map { ($0, status(of: $0)) }
        let needs = statuses.filter { $0.1 == .needsApproval }
        let working = statuses.filter { $0.1 == .working }
        let items = (needs + working).prefix(4).map { thread, status in
            WidgetSnapshot.Item(id: thread.id, title: thread.title.isEmpty ? String(localized: "Untitled conversation") : thread.title,
                                project: project(thread.projectId)?.name ?? "", needsYou: status == .needsApproval)
        }
        widgetPublisher.publish(WidgetSnapshot(
            computerName: isSample ? String(localized: "Sample workspace") : activeHost?.name ?? "Capsule",
            hostID: isSample ? nil : activeHostID?.uuidString,
            needsYou: needs.count, working: working.count, items: Array(items),
            updatedAt: isConnected ? .now : lastSynced ?? .now, connected: isConnected || isSample), now: now)
    }
}
