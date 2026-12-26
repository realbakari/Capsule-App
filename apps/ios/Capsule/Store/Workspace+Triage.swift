import Foundation

/*
 * What you've read, what's done and what can wait. The computer keeps all
 * three, so every device agrees. What was read is kept here too until the
 * computer has heard, and for good when it can't be told.
 */
extension Workspace {
    // MARK: Read and unread

    /// Read marks go to the computer: this pairing may write, and the computer knows them.
    private var sharesReading: Bool { !isSample && canControl && hasPhoneControls }

    /// The newest moment this conversation was read, here or on the computer.
    func seen(_ thread: ChatThread) -> String? {
        let here = lastViewed[thread.id].flatMap { $0 == Self.markedUnread ? nil : $0 }
        return [here, thread.lastViewedAt].compactMap(\.self).max()
    }

    /// Marked unread by hand, here or on the computer: being on screen doesn't read it again, opening it does.
    func isHeldUnread(_ threadID: String) -> Bool {
        lastViewed[threadID] == Self.markedUnread
            || (hasPhoneControls && ReadMark.isUnread(thread(threadID)?.lastViewedAt, finished: latestRuns[threadID].map { $0.completedAt ?? $0.updatedAt }))
    }

    func markViewed(_ threadID: String) {
        // Reading it is what its "finished" notification was for.
        if let notificationHost { notifier.removeFinished(threadID: threadID, from: notificationHost) }
        let run = latestRuns[threadID]
        let stamp = run.map { $0.completedAt ?? $0.updatedAt } ?? ISO8601DateFormatter().string(from: .now)
        if sharesReading, lastViewed[threadID] == nil, let known = thread(threadID)?.lastViewedAt, known >= stamp { return }
        guard lastViewed[threadID] != stamp else { return }
        setViewed(stamp, threadID)
        if run?.status.isLive == false { share(threadID) }
    }

    func markUnread(_ threadID: String) {
        setViewed(Self.markedUnread, threadID)
        share(threadID)
    }

    private func setViewed(_ value: String?, _ threadID: String) {
        lastViewed[threadID] = value
        Persistence.setLastViewed(lastViewed)
    }

    private func share(_ threadID: String) {
        guard sharesReading else { return }
        Task { await tell(threadID) }
    }

    /// Once the computer has it, its record is the one that counts, and the one here goes. If it
    /// didn't arrive, it's told again with the next reading of the lists.
    private func tell(_ threadID: String) async {
        guard sharesReading, let mark = lastViewed[threadID], let run = latestRuns[threadID], !run.status.isLive else { return }
        // The computer marks unread only what has a finished turn; otherwise the mark stays here.
        if mark == Self.markedUnread, ![.completed, .failed].contains(run.status) { return }
        let action: ThreadTriage = mark == Self.markedUnread ? .unread : .viewed(at: mark)
        guard (try? await updateThread("triageSession", [.string(threadID), action.json])) != nil else { return }
        if lastViewed[threadID] == mark { setViewed(nil, threadID) }
    }

    /// The lists were read again: what was read here meanwhile goes to the computer, unless it has later news of its own.
    func shareReading(since before: [String: String]) {
        guard sharesReading else { return }
        var telling: [String] = []
        for thread in threads {
            guard let mark = lastViewed[thread.id], let run = latestRuns[thread.id], !run.status.isLive else { continue }
            let now = thread.lastViewedAt ?? ""
            switch ReadMark.next(mark, before: before[thread.id] ?? now, now: now, finished: run.completedAt ?? run.updatedAt) {
            case .drop: lastViewed[thread.id] = nil
            case .tell: telling.append(thread.id)
            }
        }
        Persistence.setLastViewed(lastViewed)
        guard !telling.isEmpty else { return }
        // One after another: a phone that was away for long has many.
        Task { for id in telling { await tell(id) } }
    }

    // MARK: Done, and later

    var canTriage: Bool { hasPhoneControls && canControl }

    /// Where a conversation sits. One that works or waits for an answer is never put away.
    func shelf(of thread: ChatThread, now: Date = .now) -> ThreadShelf {
        guard ![.working, .needsApproval].contains(status(of: thread)) else { return .active }
        return thread.shelf(at: now)
    }

    func maySettle(_ thread: ChatThread) -> Bool { canTriage && !thread.isArchived && ![.working, .needsApproval].contains(status(of: thread)) }

    func triage(_ thread: ChatThread, _ action: ThreadTriage) async throws {
        guard isSample || hasPhoneControls else { throw RemoteError.notConnected }
        try await updateThread("triageSession", [.string(thread.id), action.json])
    }
}

nonisolated enum ThreadShelf: Equatable { case active, settled, snoozed }

/// What the person did about a conversation, as the computer takes it.
nonisolated enum ThreadTriage: Equatable, Sendable {
    case viewed(at: String), unread, settle, unsettle, wake, snooze(until: Date)

    var json: JSONValue {
        switch self {
        case .viewed(let at): .object(["kind": .string("viewed"), "at": .string(at)])
        case .unread: .object(["kind": .string("unread")])
        case .settle: .object(["kind": .string("settle")])
        case .unsettle: .object(["kind": .string("unsettle")])
        case .wake: .object(["kind": .string("wake")])
        case .snooze(let until): .object(["kind": .string("snooze"), "until": .string(until.formatted(.iso8601))])
        }
    }
}

nonisolated extension ChatThread {
    var wakesAt: Date? { snoozedUntil.flatMap(Timestamp.date) }

    func shelf(at now: Date) -> ThreadShelf {
        if let wakesAt, wakesAt > now { return .snoozed }
        return settledAt == nil ? .active : .settled
    }

    /// The sample's own bookkeeping, by the computer's rules.
    mutating func triage(_ action: JSONValue, now: Date) {
        switch action["kind"]?.string {
        case "settle": settledAt = now.formatted(.iso8601); snoozedUntil = nil
        case "unsettle": settledAt = nil
        case "snooze": snoozedUntil = action["until"]?.string; settledAt = nil
        case "wake": snoozedUntil = nil
        default: break
        }
    }
}

/// Which of two records of reading a conversation stands: the one here, or the computer's.
nonisolated enum ReadMark {
    enum Next: Equatable { case drop, tell }

    /// The computer marks unread by putting the time just before the turn finished.
    static func isUnread(_ viewed: String?, finished: String?) -> Bool {
        guard let viewed = viewed.flatMap(Timestamp.date), let finished = finished.flatMap(Timestamp.date) else { return false }
        let gap = finished.timeIntervalSince(viewed)
        return gap > 0 && gap < 0.002
    }

    /// `before` and `now` are the computer's times when the lists were last read and just now; empty for none.
    static func next(_ mark: String, before: String, now: String, finished: String) -> Next {
        if mark == Workspace.markedUnread {
            // Read on the computer since, or unread there already.
            return now > before || now < finished ? .drop : .tell
        }
        if now >= mark { return .drop }
        // Marked unread on the computer since it was read here.
        return now != before && isUnread(now, finished: finished) ? .drop : .tell
    }
}

/// Times to come back that people think in. The computer offers the same ones.
nonisolated struct SnoozePreset: Identifiable, Equatable {
    enum Kind { case laterToday, thisEvening, tomorrow, nextWeek }
    let id: Kind
    let date: Date

    var label: String {
        switch id {
        case .laterToday: String(localized: "Later today")
        case .thisEvening: String(localized: "This evening")
        case .tomorrow: String(localized: "Tomorrow")
        case .nextWeek: String(localized: "Next week")
        }
    }

    static func all(from now: Date = .now, calendar: Calendar = .current) -> [SnoozePreset] {
        func at(_ days: Int, _ hour: Int) -> Date? {
            calendar.date(byAdding: .day, value: days, to: now).flatMap { calendar.date(bySettingHour: hour, minute: 0, second: 0, of: $0) }
        }
        let inThree = now.addingTimeInterval(3 * 3600)
        let hour = calendar.dateInterval(of: .hour, for: inThree)
        let later = hour.map { $0.start == inThree ? inThree : $0.end } ?? inThree
        // Monday, or the one after when today is one.
        let toMonday = (9 - calendar.component(.weekday, from: now)) % 7
        let offers: [(Kind, Date?)] = [(.laterToday, later), (.thisEvening, at(0, 18)), (.tomorrow, at(1, 9)), (.nextWeek, at(toMonday == 0 ? 7 : toMonday, 9))]
        return offers.compactMap { kind, date in
            guard let date, date.timeIntervalSince(now) >= 3600 else { return nil }
            if kind == .laterToday, !calendar.isDate(date, inSameDayAs: now) { return nil }
            if kind == .thisEvening, date <= later { return nil }
            return SnoozePreset(id: kind, date: date)
        }
    }

    /// "Mon 9:00 AM", or with the date once it's more than a week away.
    static func when(_ date: Date, now: Date = .now) -> String {
        if Calendar.current.isDate(date, inSameDayAs: now) { return date.formatted(date: .omitted, time: .shortened) }
        return date.timeIntervalSince(now) < 6 * 86_400
            ? date.formatted(.dateTime.weekday(.abbreviated).hour().minute()) : date.formatted(.dateTime.month(.abbreviated).day().hour().minute())
    }
}
