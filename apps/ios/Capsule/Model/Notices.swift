import Foundation

/*
 * What a notification says, decided the way the computer decides it, so a
 * phone and its computer describe the same moment in the same words.
 *
 * The thread's name is the title: "Finished" alone doesn't say which of a
 * dozen threads it was. Stopping a turn yourself isn't news, so a stopped
 * turn has no notice at all.
 */
nonisolated struct Notice: Equatable, Sendable {
    enum Kind: String, Sendable {
        case finished, failed, usageLimit, needsApproval, question

        /// Lower is more urgent: a decision outranks a failure, which outranks a finish.
        var rank: Int {
            switch self {
            case .question, .needsApproval: 0
            case .failed, .usageLimit: 1
            case .finished: 2
            }
        }

        var verb: String {
            switch self {
            case .question: String(localized: "has a question")
            case .needsApproval: String(localized: "needs your approval")
            case .failed: String(localized: "failed")
            case .usageLimit: String(localized: "hit a usage limit")
            case .finished: String(localized: "finished")
            }
        }
    }

    var kind: Kind
    var threadID: String?
    var threadTitle: String
    /// The specifics: the question, what wants approving, why it failed, when a limit lifts.
    var detail: String?

    static let detailLimit = 140

    static func firstLine(_ text: String?) -> String? {
        guard let line = text?.split(separator: "\n").map({ $0.trimmingCharacters(in: .whitespaces) }).first(where: { !$0.isEmpty })
        else { return nil }
        return line.count > detailLimit ? String(line.prefix(detailLimit - 1)) + "…" : line
    }

    /// What a settled turn has to say, or nothing.
    static func run(_ run: Run, threadTitle: String, now: Date = .now) -> Notice? {
        switch run.status {
        case .completed:
            return Notice(kind: .finished, threadID: run.sessionId, threadTitle: threadTitle)
        case .failed:
            let limit = UsageLimit.detect(run.error, now: now)
            if limit.limited {
                return Notice(kind: .usageLimit, threadID: run.sessionId, threadTitle: threadTitle,
                              detail: limit.resetsAt.map { String(localized: "Resets at \(UsageLimit.formatReset($0, now: now))") })
            }
            return Notice(kind: .failed, threadID: run.sessionId, threadTitle: threadTitle, detail: firstLine(run.error))
        case .blocked:
            return Notice(kind: .failed, threadID: run.sessionId, threadTitle: threadTitle,
                          detail: firstLine(run.error) ?? String(localized: "A rule stopped it before it ran."))
        default:
            return nil
        }
    }

    /// A pending approval is a question when the agent asked one.
    static func approval(_ approval: Approval, threadID: String?, threadTitle: String) -> Notice {
        if let question = approval.questions.first?.question {
            return Notice(kind: .question, threadID: threadID, threadTitle: threadTitle, detail: firstLine(question))
        }
        let who = approval.agentName ?? String(localized: "The agent")
        let summary = RequestSummary(approval)
        // Allow is offered beside this, so it names the command and not only the folder it runs in.
        if summary.code != nil {
            return Notice(kind: .needsApproval, threadID: threadID, threadTitle: threadTitle, detail: "\(who): \(summary.text)")
        }
        // A title that is already a question, "Allow Bash?", says the rest by itself.
        let asks = approval.action.hasPrefix("Allow ") && approval.action.hasSuffix("?")
        let what = asks ? "\(who): \(approval.action) \(approval.subject ?? approval.namedTarget ?? "")"
            : "\(who) \(String(localized: "wants to")) \(ApprovalWording.verbPhrase(approval.action)) \(approval.namedTarget ?? "")"
        return Notice(kind: .needsApproval, threadID: threadID, threadTitle: threadTitle,
                      detail: firstLine(what.trimmingCharacters(in: .whitespaces)))
    }

    /// "Has a question: Which database?"
    var body: String {
        let verb = kind.verb.prefix(1).uppercased() + kind.verb.dropFirst()
        return detail.map { "\(verb): \($0)" } ?? verb
    }

    /// One line per thread inside a burst: "“Fix login” failed".
    var summary: String { "\u{201C}\(threadTitle)\u{201D} \(kind.verb)" }

    /// A burst as one notification. Each thread keeps its latest notice; the
    /// most urgent thread is the one a tap opens.
    static func coalesce(_ notices: [Notice]) -> (title: String, body: String, threadID: String?)? {
        var order: [String] = []
        var latest: [String: Notice] = [:]
        for (index, notice) in notices.enumerated() {
            let key = notice.threadID ?? "notice:\(index)"
            order.removeAll { $0 == key }
            order.append(key)
            latest[key] = notice
        }
        let ordered = order.compactMap { latest[$0] }.enumerated()
            .sorted { ($0.element.kind.rank, $0.offset) < ($1.element.kind.rank, $1.offset) }.map(\.element)
        guard let first = ordered.first else { return nil }
        if ordered.count == 1 { return (first.threadTitle, first.body, first.threadID) }
        let needYou = ordered.filter { $0.kind.rank < 2 }.count
        let title = needYou == 1 ? String(localized: "1 conversation needs you")
            : needYou > 1 ? String(localized: "\(needYou) conversations need you")
            : String(localized: "\(ordered.count) conversations finished")
        return (title, ordered.map(\.summary).joined(separator: " · "), first.threadID)
    }
}

nonisolated struct ThreadNews: Equatable, Sendable {
    enum Kind: Sendable { case operation, question, failure }
    var kind: Kind
    var text: String
    /// Requests waiting behind this one.
    var more = 0

    /// Why a thread wants you, in one line: what it asks to do, its question, or why it failed.
    static func of(_ requests: [Approval], failure: String?) -> ThreadNews? {
        if let first = requests.min(by: { $0.createdAt < $1.createdAt }) {
            let question = first.questions.first?.question
            let text = question ?? shortPath(first.subject ?? first.namedTarget ?? first.action)
            let line = text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
            return ThreadNews(kind: question == nil ? .operation : .question, text: line.showingHidden, more: requests.count - 1)
        }
        return Notice.firstLine(failure).map { ThreadNews(kind: .failure, text: $0) }
    }

    /// A lone path keeps its end, where the file's name is. A command is never shortened: its start is what matters.
    static func shortPath(_ text: String) -> String {
        guard text.hasPrefix("/") || text.hasPrefix("~"), !text.contains(where: \.isWhitespace) else { return text }
        let parts = text.split(separator: "/", omittingEmptySubsequences: false)
        return parts.count > 4 ? "…/" + parts.suffix(2).joined(separator: "/") : text
    }
}

extension String {
    /// Spells out characters that can't be seen, so a request can't hide or reorder what it would do.
    nonisolated var showingHidden: String {
        unicodeScalars.reduce(into: "") { out, scalar in
            switch scalar.properties.generalCategory {
            case .control where scalar == "\n" || scalar == "\t": out.unicodeScalars.append(scalar)
            case .control, .format, .lineSeparator, .paragraphSeparator:
                let hex = String(scalar.value, radix: 16, uppercase: true)
                out += "[U+" + String(repeating: "0", count: max(0, 4 - hex.count)) + hex + "]"
            default: out.unicodeScalars.append(scalar)
            }
        }
    }
}

/// "Run a command" reads as "wants to run a command"; "NPM install" keeps its capitals.
nonisolated enum ApprovalWording {
    static func verbPhrase(_ action: String) -> String {
        let chars = Array(action)
        guard chars.count > 1, chars[0].isUppercase, chars[1].isLowercase else { return action }
        return chars[0].lowercased() + String(chars.dropFirst())
    }
}

/*
 * A turn that stopped because the provider is out of allowance. Only the
 * error's text reaches the phone, so this reads its words and, when they
 * name a time, when the limit lifts.
 */
nonisolated enum UsageLimit {
    struct Result: Equatable { var limited: Bool; var resetsAt: Date? }

    // "quota" alone also matches "Disk quota exceeded", which is not a provider limit.
    // Nor is a limit on the work itself: its context, time, memory or size.
    private static let ofTheWork = "(?<!\\b(?:context(?: window| length)?|time|memory|size) )"
    private static let limit = "rate limit|usage limit|session limit|(?:hit|reached) your (?:[\\w-]+ ){0,3}\(ofTheWork)limit|(?<!disk )quota|too many requests|\(ofTheWork)limit (?:reached|exceeded)|out of (?:credits|budget)"
    private static let units = "seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d"

    private static func unitSeconds(_ raw: String?) -> Double {
        switch (raw ?? "s").lowercased() {
        case let u where u.hasPrefix("d"): 86_400
        case let u where u.hasPrefix("h"): 3_600
        case let u where u.hasPrefix("m"): 60
        default: 1
        }
    }

    private static func regex(_ pattern: String) -> NSRegularExpression? {
        try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive])
    }

    private static func group(_ match: NSTextCheckingResult, _ index: Int, in text: String) -> String? {
        guard index < match.numberOfRanges, let range = Range(match.range(at: index), in: text) else { return nil }
        return String(text[range])
    }

    private static func relative(_ text: String, now: Date) -> Date? {
        let full = NSRange(text.startIndex..., in: text)
        var amount: String?
        if let match = regex("(?:try again|retry|resets?|available|back)\\s+(?:again\\s+)?(?:in|after)\\s+((?:\\d+\\s*(?:\(units))\\b,?\\s*(?:and\\s+)?)+)")?
            .firstMatch(in: text, range: full) {
            amount = group(match, 1, in: text)
        } else if let match = regex("retry-after:?\\s*(\\d+)\\s*(?:s|seconds?)?")?.firstMatch(in: text, range: full) {
            amount = group(match, 1, in: text)
        }
        guard let amount, let parts = regex("(\\d+)\\s*(\(units))?\\b") else { return nil }
        let total = parts.matches(in: amount, range: NSRange(amount.startIndex..., in: amount)).reduce(0.0) { sum, part in
            sum + (Double(group(part, 1, in: amount) ?? "") ?? 0) * unitSeconds(group(part, 2, in: amount))
        }
        return total > 0 ? now.addingTimeInterval(total) : nil
    }

    private static func absolute(_ text: String, now: Date) -> Date? {
        let full = NSRange(text.startIndex..., in: text)
        if let match = regex("(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(?::\\d{2})?(?:\\.\\d+)?(?:Z|[+-]\\d{2}:?\\d{2})?)")?.firstMatch(in: text, range: full),
           let stamp = group(match, 1, in: text), let date = Timestamp.date(stamp), date > now {
            return date
        }
        return clockTime(text, now: now)
    }

    private static let months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
    private static let days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]
    private static let month = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
    private static let weekday = "(?:sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?)"
    private static let dayOfMonth = "\\d{1,2}(?:st|nd|rd|th)?"
    private static let date = "(?:\(weekday),?\\s+)?(?:\(month)\\.?\\s+\(dayOfMonth)|\(dayOfMonth)\\s+\(month))\\b(?:,?\\s+\\d{4}\\b)?|\(weekday)\\b|today\\b|tomorrow\\b"
    /// Whole words only, and a time must carry minutes or am/pm: "chat 4 times" and "at 3" are not clock times.
    private static let clock = "\\b(?:resets?|refresh(?:es)?|renews?|lifts?|available|back|until|again|retry|continue|resumes?)\\s+(?:(?:on|at|after)\\s+)?"
        + "(?:(?<before>\(date)),?\\s+(?:at\\s+)?)?"
        + "(?<hour>\\d{1,2})(?::(?<minute>\\d{2})(?::\\d{2})?)?(?:\\s*(?<half>[ap])\\.?m\\b\\.?)?(?![\\d:])"
        + "(?:,?\\s+(?:on\\s+)?(?<after>\(date)))?"
    private static let region = "^\\s*\\(?\\s*([A-Za-z_]+(?:/[A-Za-z0-9_+-]+)+)\\s*\\)?"
    private static let utc = "^\\s*\\(?\\s*(?:UTC|GMT|Z)\\b(?!\\s*[+-]\\s*\\d)\\s*\\)?"
    /// Beside a time these change what it means, and can't be placed: "3pm PST", "3pm +02:00", "3pm Pacific time".
    private static let otherZone = "^\\s*\\(?\\s*(?:[A-Z]{2,5}\\b|(?:UTC|GMT)?\\s*[+-]\\s*\\d|(?!local\\b|your\\b)[A-Za-z]+\\s+(?:[A-Za-z]+\\s+)?time\\b)"
    /// Day and zone words left over once the times are read: a time was only partly understood.
    private static let unread = "\\b(?:\(month)\\.?\\s+\\d|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?\(month)\\b|\(weekday)\\b|today\\b|tomorrow\\b|next\\s+\\w"
        + "|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}|\\d+\\s+(?:days?|weeks?)\\b|(?:UTC|GMT)\\b|time\\s?zone)"
    /// No allowance runs longer than a couple of months, so a date without a year further off than this is an old one.
    private static let farthest: TimeInterval = 62 * 86_400

    private static func found(_ pattern: String, in text: String, options: NSRegularExpression.Options = [.caseInsensitive]) -> NSTextCheckingResult? {
        (try? NSRegularExpression(pattern: pattern, options: options))?.firstMatch(in: text, range: NSRange(text.startIndex..., in: text))
    }

    /// The one moment the text's clock times name, or nothing when a date, weekday or time zone beside them can't be read.
    private static func clockTime(_ text: String, now: Date) -> Date? {
        var rest = text
        var moment: Date?
        for match in regex(clock)?.matches(in: text, range: NSRange(text.startIndex..., in: text)) ?? [] {
            func part(_ name: String) -> String? { Range(match.range(withName: name), in: text).map { String(text[$0]) } }
            let half = part("half")?.lowercased(), before = part("before"), after = part("after")
            guard part("minute") != nil || half != nil, let whole = Range(match.range, in: text) else { continue }
            let tail = String(text[whole.upperBound...])
            var calendar = Calendar(identifier: .gregorian)
            var zone = ""
            if let named = found(region, in: tail) {
                guard let place = group(named, 1, in: tail).flatMap(TimeZone.init(identifier:)) else { return nil }
                calendar.timeZone = place
                zone = group(named, 0, in: tail) ?? ""
            } else if let named = found(utc, in: tail) {
                calendar.timeZone = .gmt
                zone = group(named, 0, in: tail) ?? ""
            } else if found(otherZone, in: tail, options: []) != nil {
                return nil
            }
            guard before == nil || after == nil, var hour = Int(part("hour") ?? ""), let minute = Int(part("minute") ?? "0") else { return nil }
            if let half {
                guard (1...12).contains(hour) else { return nil }
                hour = hour % 12 + (half == "p" ? 12 : 0)
            }
            guard hour <= 23, minute <= 59, let at = Self.moment(before ?? after, hour: hour, minute: minute, calendar: calendar, now: now),
                  moment == nil || moment == at else { return nil }
            moment = at
            if let read = rest.range(of: text[whole] + zone) { rest.replaceSubrange(read, with: " ") }
        }
        return found(unread, in: rest) == nil ? moment : nil
    }

    /// The next time a clock shows this on the day named, or on the first day it can when none is.
    private static func moment(_ day: String?, hour: Int, minute: Int, calendar: Calendar, now: Date) -> Date? {
        var parts = DateComponents(hour: hour, minute: minute)
        func next() -> Date? { calendar.nextDate(after: now, matching: parts, matchingPolicy: .nextTime, repeatedTimePolicy: .last) }
        guard let day = day?.lowercased() else { return next() }
        if day == "today" || day == "tomorrow" {
            let at = calendar.date(byAdding: .day, value: day == "today" ? 0 : 1, to: now)
                .flatMap { calendar.date(bySettingHour: hour, minute: minute, second: 0, of: $0) }
            return at.flatMap { $0 > now ? $0 : nil }
        }
        guard let named = found("\\b\(month)\\b", in: day).flatMap({ group($0, 0, in: day) }) else {
            parts.weekday = days.firstIndex(of: String(day.prefix(3))).map { $0 + 1 }
            return next()
        }
        parts.month = months.firstIndex(of: String(named.prefix(3))).map { $0 + 1 }
        parts.day = found("\\b\\d{1,2}(?!\\d)", in: day).flatMap { group($0, 0, in: day) }.flatMap { Int($0) }
        parts.year = found("\\b\\d{4}\\b", in: day).flatMap { group($0, 0, in: day) }.flatMap { Int($0) }
        guard let at = parts.year == nil ? next() : calendar.date(from: parts), at > now,
              // 30 February rolls into March, which is not what was said.
              calendar.component(.day, from: at) == parts.day else { return nil }
        return parts.year != nil || at.timeIntervalSince(now) <= farthest ? at : nil
    }

    static func detect(_ error: String?, now: Date = .now) -> Result {
        let text = (error ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, regex(limit)?.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil else { return Result(limited: false) }
        return Result(limited: true, resetsAt: relative(text, now: now) ?? absolute(text, now: now))
    }

    static func formatReset(_ at: Date, now: Date = .now) -> String {
        let time = at.formatted(date: .omitted, time: .shortened)
        if Calendar.current.isDate(at, inSameDayAs: now) { return time }
        // Within the week a weekday is enough; past it the same name would mean a nearer day.
        let day = Date.FormatStyle.dateTime.weekday(.abbreviated)
        return "\(at.formatted(at.timeIntervalSince(now) < 6 * 86_400 ? day : day.month(.abbreviated).day())) \(time)"
    }
}
