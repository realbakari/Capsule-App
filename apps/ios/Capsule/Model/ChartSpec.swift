import Foundation

/*
 * A chart an agent wrote in a reply: a fenced `chart` block holding JSON, read
 * by the same rules as on the computer. Nothing in it is run or fetched. What
 * can't be drawn keeps its reason, and its source stays readable.
 */
nonisolated struct ChartSpec: Equatable, Sendable {
    enum Kind: String, Sendable { case bar, line, area, scatter }
    /// How the x values are spaced: evenly, or by their own number or date.
    enum Scale: Sendable { case category, number, time }
    struct Series: Equatable, Sendable { let name: String; let values: [Double?] }
    enum Reading: Equatable, Sendable { case chart(ChartSpec), problem(String) }

    let kind: Kind
    let title: String
    let summary: String?
    let stacked: Bool
    let xLabel: String?
    let xTexts: [String]
    /// Where each x value stands: its number, its time in seconds, or its place in the row.
    let positions: [Double]
    let scale: Scale
    let yLabel: String?
    let unit: String?
    let series: [Series]

    /// Names too long to stand under their bars, so the bars lie on their side.
    var sideways: Bool {
        kind == .bar && xTexts.count <= 24 && Double(xTexts.map(\.count).max() ?? 0) * 7 + 8 > 290 / Double(xTexts.count)
    }

    static func read(_ source: String) -> Reading {
        guard source.utf16.count <= 64 * 1024 else { return .problem(String(localized: "It holds too much data.")) }
        guard let input = try? JSONDecoder().decode(Input.self, from: Data(source.utf8)) else {
            return .problem(String(localized: "Its data has a mistake in it."))
        }
        guard let kind = input.type.flatMap(Kind.init) else { return .problem(String(localized: "Its type isn't bar, line, area or scatter.")) }
        let raw = input.x?.values ?? []
        guard !raw.isEmpty else { return .problem(String(localized: "It has no x values.")) }
        guard raw.count <= (kind == .bar ? 60 : 500) else { return .problem(String(localized: "It has too many points to tell apart.")) }
        let numbers = raw.compactMap(\.number), dates = raw.compactMap(\.date)
        let measured: Scale = numbers.count == raw.count ? .number : dates.count == raw.count ? .time : .category
        if kind == .scatter, measured == .category { return .problem(String(localized: "A scatter chart needs numbers or dates as x values.")) }
        guard let given = input.series, !given.isEmpty else { return .problem(String(localized: "It has no series.")) }
        guard given.count <= (kind == .scatter ? 3 : 6) else { return .problem(String(localized: "It has too many series to tell apart.")) }
        guard given.allSatisfy({ $0.values.count == raw.count }) else { return .problem(String(localized: "A series doesn't have one value for each x value.")) }
        guard given.contains(where: { $0.values.contains { $0 != nil } }) else { return .problem(String(localized: "Every value in it is empty.")) }
        let stacked = kind == .bar && input.stacked == true && given.count > 1
        if stacked, given.contains(where: { $0.values.contains { ($0 ?? 0) < 0 } }) { return .problem(String(localized: "Stacked bars can't hold values below zero.")) }

        let even = kind == .bar || measured == .category
        let places = even ? raw.indices.map(Double.init) : measured == .number ? numbers : dates.map(\.timeIntervalSinceReferenceDate)
        let order = even ? Array(raw.indices) : raw.indices.sorted { places[$0] < places[$1] }
        return .chart(ChartSpec(
            kind: kind, title: clean(input.title, 120) ?? String(localized: "Chart"), summary: clean(input.summary, 400), stacked: stacked,
            xLabel: clean(input.x?.label, 120), xTexts: order.map { raw[$0].text }, positions: order.map { places[$0] },
            scale: kind == .bar && measured == .number ? .category : measured, yLabel: clean(input.y?.label, 120), unit: clean(input.y?.unit, 12),
            series: given.enumerated().map { index, entry in
                Series(name: clean(entry.name, 120) ?? (given.count > 1 ? String(localized: "Series \(index + 1)") : String(localized: "Value")), values: order.map { entry.values[$0] })
            }))
    }

    private static func clean(_ text: String?, _ limit: Int) -> String? {
        guard let words = text?.split(whereSeparator: \.isWhitespace).joined(separator: " "), !words.isEmpty else { return nil }
        return words.count > limit ? words.prefix(limit - 1) + "…" : words
    }

    /// A value with its unit: $1,200, 42%, 180 ms. `short` is for an axis: 12K.
    func text(_ value: Double, short: Bool = false, locale: Locale = .current) -> String {
        let size = abs(value)
        let number = short && size >= 10_000
            ? size.formatted(.number.notation(.compactName).precision(.fractionLength(0...1)).locale(locale))
            : size.formatted(.number.precision(.fractionLength(0...(size >= 100 ? 1 : size >= 1 || size == 0 ? 2 : 4))).locale(locale))
        let sign = value < 0 ? "−" : ""
        guard let unit else { return sign + number }
        if unit.count == 1, unit.unicodeScalars.first?.properties.generalCategory == .currencySymbol { return sign + unit + number }
        return sign + number + (unit.hasPrefix("%") || unit.hasPrefix("°") ? "" : " ") + unit
    }

    private struct Input: Decodable {
        struct Y: Decodable { let label: String?; let unit: String? }
        struct Line: Decodable { let name: String?; let values: [Double?] }
        struct X: Decodable {
            let label: String?
            let values: [XValue]
            private enum Key: CodingKey { case label, values }
            init(from decoder: any Decoder) throws {
                // The values alone are enough: `"x": ["Mon", "Tue"]`.
                if let list = try? decoder.singleValueContainer().decode([XValue].self) { label = nil; values = list; return }
                let box = try decoder.container(keyedBy: Key.self)
                label = try? box.decode(String.self, forKey: .label)
                values = try box.decode([XValue].self, forKey: .values)
            }
        }
        let type: String?
        let title: String?
        let summary: String?
        let stacked: Bool?
        let x: X?
        let y: Y?
        let series: [Line]?
    }

    private enum XValue: Decodable {
        case number(Double), word(String)
        init(from decoder: any Decoder) throws {
            let box = try decoder.singleValueContainer()
            if let number = try? box.decode(Double.self) { self = .number(number) } else { self = .word(ChartSpec.clean(try box.decode(String.self), 120) ?? "") }
        }
        var number: Double? { if case .number(let value) = self { value } else { nil } }
        var date: Date? { if case .word(let text) = self { ChartSpec.date(text) } else { nil } }
        var text: String {
            switch self {
            case .number(let value): return value.formatted(.number.precision(.fractionLength(0...4)))
            case .word(let text):
                guard let date else { return text }
                // A date without a time is that date everywhere.
                var style = text.count == 7 ? Date.FormatStyle().month(.abbreviated).year() : text.count == 10 ? Date.FormatStyle().day().month(.abbreviated) : Date.FormatStyle().day().month(.abbreviated).hour().minute()
                if text.count <= 10 { style.timeZone = .gmt }
                return date.formatted(style)
            }
        }
    }

    static func date(_ text: String) -> Date? {
        guard text.wholeMatch(of: #/\d{4}-\d{2}(-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?)?/#) != nil else { return nil }
        let day = text.count == 7 ? text + "-01" : String(text.prefix(10))
        if text.count <= 10 { return try? Date(day, strategy: .iso8601.year().month().day()) }
        var time = text.dropFirst(11)
        var zone = TimeZone.current
        if time.hasSuffix("Z") { time = time.dropLast(); zone = .gmt } else if let sign = time.lastIndex(where: { $0 == "+" || $0 == "-" }) {
            let digits = time[sign...].filter(\.isNumber)
            guard let hours = Int(digits.prefix(2)), let minutes = Int(digits.suffix(2)), let offset = TimeZone(secondsFromGMT: (time[sign] == "-" ? -1 : 1) * (hours * 3600 + minutes * 60)) else { return nil }
            zone = offset
            time = time[..<sign]
        }
        let parts = time.split(separator: ":").compactMap { Double($0) }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let numbers = day.split(separator: "-").compactMap { Int($0) }
        guard numbers.count == 3, parts.count >= 2 else { return nil }
        return calendar.date(from: DateComponents(year: numbers[0], month: numbers[1], day: numbers[2], hour: Int(parts[0]), minute: Int(parts[1]), second: Int(parts.count > 2 ? parts[2] : 0)))
    }
}

/// An `html` fence that says `preview`: a page to show, not code to read.
nonisolated struct Mockup: Equatable, Sendable {
    let html: String
    let title: String?
    let height: Double

    init?(info: String?, html: String) {
        guard let info, let match = info.wholeMatch(of: #/(?i)html?\s+preview(\s.*)?/#), !html.allSatisfy(\.isWhitespace) else { return nil }
        let rest = String(match.1 ?? "")
        self.html = html
        let asked = rest.firstMatch(of: #/(?i)\bheight=["']?(\d{1,5})/#).flatMap { Double($0.1) } ?? 0
        height = asked > 0 ? min(640, max(120, asked)) : 360
        let named = rest.firstMatch(of: #/(?i)\btitle=(?:"([^"]*)"|'([^']*)'|(\S+))/#)
        let name = (named?.1 ?? named?.2 ?? named?.3).map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
        title = name.isEmpty ? nil : String(name.prefix(80))
    }

    /// The page with no scripts and no network, in the reader's colours when it asks for them.
    func page(dark: Bool, colours: [(name: String, value: String)]) -> String {
        let policy = "default-src 'none'; img-src data:; media-src data:; font-src data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"
        let themed = colours.contains { html.contains("var(--\($0.name)") }
        let theme = themed
            ? "<style>:root{color-scheme:\(dark ? "dark" : "light");\(colours.map { "--\($0.name):\($0.value)" }.joined(separator: ";"))}body{margin:16px;background:var(--background);color:var(--foreground);font:15px/1.5 -apple-system,sans-serif}</style>"
            : ""
        let body = html.replacing(#/(?i)<!doctype[^>]*>/#, with: "").replacing(#/(?i)<link\b[^>]*>/#, with: "")
        return "<!doctype html><meta http-equiv=\"Content-Security-Policy\" content=\"\(policy)\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\(theme)\(body)"
    }
}
