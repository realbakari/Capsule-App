import Charts
import SwiftUI
import WebKit

/// Series colours in the order they are given. The order keeps neighbours apart for colour-blind readers.
private enum ChartColours {
    private static let steps: [(light: UInt32, dark: UInt32)] = [
        (0x257DE0, 0x338CED), (0xF47230, 0xE76624), (0x00B894, 0x00A888), (0xF2A600, 0xD28E05), (0xEE7FAC, 0xE24D8B), (0x008A17, 0x0AAC23),
    ]
    static let all: [Color] = steps.map { step in
        Color(uiColor: UIColor { traits in
            let value = traits.userInterfaceStyle == .dark ? step.dark : step.light
            return UIColor(red: CGFloat(value >> 16 & 0xFF) / 255, green: CGFloat(value >> 8 & 0xFF) / 255, blue: CGFloat(value & 0xFF) / 255, alpha: 1)
        })
    }
}

/*
 * A chart in a reply. Tapping a value reads it above the plot, and the table
 * holds every number, so nothing depends on telling two colours apart.
 */
struct ChartBlock: View {
    @ScaledMetric(relativeTo: .footnote) private var figureWidth: CGFloat = 56
    let spec: ChartSpec
    @State private var table = false
    @State private var picked: Int?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(spec.title).font(.subheadline.weight(.semibold)).foregroundStyle(Color.textPrimary).accessibilityAddTraits(.isHeader)
                    if let summary = spec.summary { Text(summary).font(.footnote).foregroundStyle(Color.textMuted) }
                }
                .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                Button { Haptics.selection(); table.toggle(); picked = nil } label: {
                    Image(systemName: table ? "chart.bar" : "tablecells").font(.subheadline).foregroundStyle(Color.textMuted)
                        .frame(width: 44, height: 44).contentShape(.rect)
                }
                .buttonStyle(.plain)
                .padding(.vertical, -12)
                .padding(.trailing, -12)
                .accessibilityLabel(Text(table ? "Show the chart" : "Show the numbers as a table"))
            }
            if table { numbers } else {
                if spec.series.count > 1 || picked != nil { legend }
                if let above = spec.sideways ? spec.xLabel : spec.yLabel { Text(above).font(.caption).foregroundStyle(Color.textTertiary) }
                plot.padding(.top, 4)
                if let below = spec.sideways ? spec.yLabel : spec.xLabel {
                    Text(below).font(.caption).foregroundStyle(Color.textTertiary).frame(maxWidth: .infinity)
                }
            }
        }
        .fontDesign(.default)
        .padding(14)
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Color.hairline, lineWidth: 1))
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text(spec.title))
    }

    /// Which colour is which, and once a value is tapped, what it is.
    private var legend: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) { keys }
            VStack(alignment: .leading, spacing: 4) { keys }
        }
        .font(.caption)
    }

    @ViewBuilder private var keys: some View {
        if let picked { Text(spec.xTexts[picked]).foregroundStyle(Color.textMuted) }
        ForEach(spec.series.indices, id: \.self) { index in
            HStack(spacing: 6) {
                if spec.series.count > 1 { Circle().fill(ChartColours.all[index]).frame(width: 8, height: 8).accessibilityHidden(true) }
                if spec.series.count > 1 || picked == nil { Text(spec.series[index].name).foregroundStyle(Color.textMuted) }
                if let picked {
                    Text(spec.series[index].values[picked].map { spec.text($0) } ?? String(localized: "No value"))
                        .fontWeight(.semibold).monospacedDigit().foregroundStyle(Color.textPrimary)
                }
            }
            .accessibilityElement(children: .combine)
        }
    }

    /// One mark. A line starts a new run after a missing value, so the gap shows.
    private struct Point: Identifiable { let id: String; let series: Int; let index: Int; let run: Int; let value: Double }
    private var points: [Point] {
        var points: [Point] = []
        for (series, entry) in spec.series.enumerated() {
            var run = 0
            for (index, value) in entry.values.enumerated() {
                if let value { points.append(Point(id: "\(series)-\(index)", series: series, index: index, run: run, value: value)) } else { run += 1 }
            }
        }
        return points
    }

    private var prints: Bool { spec.kind == .bar && spec.series.count == 1 && spec.xTexts.count <= 6 }

    @ViewBuilder private var plot: some View {
        if spec.sideways { rows } else if spec.kind == .bar { bars } else { lines }
    }

    private func dimmed(_ index: Int) -> Double { picked == nil || picked == index ? 1 : 0.45 }

    /// Bars stand on their place in the row, so two that share a name stay two.
    private var bars: some View {
        Chart(points) { point in
            let name = spec.series[point.series].name
            bar(point, name: name)
                .foregroundStyle(ChartColours.all[point.series].opacity(dimmed(point.index)))
                .cornerRadius(4)
                .position(by: .value("Series", spec.stacked ? "all" : "\(point.series)"))
                .annotation(position: .top, spacing: 4) {
                    if prints { Text(spec.text(point.value)).font(.caption).monospacedDigit().foregroundStyle(Color.textMuted) }
                }
                .accessibilityLabel(Text("\(spec.xTexts[point.index]), \(name)"))
                .accessibilityValue(Text(spec.text(point.value)))
        }
        .chartLegend(.hidden)
        .chartXAxis {
            AxisMarks(values: shown.map { "\($0)" }) { mark in
                AxisValueLabel {
                    if let index = mark.as(String.self).flatMap(Int.init) { Text(spec.xTexts[index]).font(.caption).foregroundStyle(Color.textTertiary) }
                }
            }
        }
        .chartYAxis { values }
        // Every bar keeps its place, including one whose value is missing.
        .chartXScale(domain: spec.xTexts.indices.map { "\($0)" })
        .chartOverlay { proxy in tapping(proxy) { proxy.position(forX: "\($0)") } }
        .frame(height: 200)
    }

    /// Names too long to stand under a bar get a line of their own over it, with the value beside them.
    private var rows: some View {
        let sums = spec.xTexts.indices.map { index in spec.series.reduce(0) { $0 + ($1.values[index] ?? 0) } }
        let all = spec.stacked ? sums : spec.series.flatMap { $0.values.compactMap(\.self) }
        let range = min(0, all.min() ?? 0) ... max(0, all.max() ?? 0)
        return VStack(alignment: .leading, spacing: 12) {
            ForEach(spec.xTexts.indices, id: \.self) { index in
                VStack(alignment: .leading, spacing: 5) {
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Text(spec.xTexts[index]).foregroundStyle(Color.textSecondary)
                        Spacer(minLength: 0)
                        if spec.series.count == 1 || spec.stacked { figure(spec.stacked ? sums[index] : spec.series[0].values[index]) }
                    }
                    if spec.stacked {
                        Track(parts: spec.series.indices.compactMap { series in spec.series[series].values[index].map { ($0, ChartColours.all[series]) } }, range: range)
                    } else {
                        ForEach(spec.series.indices, id: \.self) { series in
                            HStack(spacing: 10) {
                                Track(parts: [(spec.series[series].values[index] ?? 0, ChartColours.all[series])], range: range)
                                if spec.series.count > 1 { figure(spec.series[series].values[index]).frame(width: figureWidth, alignment: .trailing) }
                            }
                        }
                    }
                }
                .font(.footnote)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text(spec.xTexts[index]))
                .accessibilityValue(Text(spec.series.map { entry in
                    let value = entry.values[index].map { spec.text($0) } ?? String(localized: "No value")
                    return spec.series.count > 1 ? "\(entry.name) \(value)" : value
                }.formatted(.list(type: .and))))
            }
        }
    }

    private func figure(_ value: Double?) -> some View {
        Text(value.map { spec.text($0) } ?? "–").fontWeight(.medium).monospacedDigit().foregroundStyle(Color.textPrimary).lineLimit(1).minimumScaleFactor(0.7)
    }

    private var lines: some View {
        Chart(points) { point in
            let colour = ChartColours.all[point.series]
            let name = spec.series[point.series].name
            let x = spec.positions[point.index]
            let run = "\(point.series)-\(point.run)"
            if spec.kind == .area {
                AreaMark(x: .value("x", x), y: .value(name, point.value), series: .value("Series", run), stacking: .unstacked)
                    .foregroundStyle(colour.opacity(0.12)).accessibilityHidden(true)
            }
            if spec.kind != .scatter {
                LineMark(x: .value("x", x), y: .value(name, point.value), series: .value("Series", run))
                    .foregroundStyle(colour).lineStyle(StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                    .accessibilityLabel(Text("\(spec.xTexts[point.index]), \(name)"))
                    .accessibilityValue(Text(spec.text(point.value)))
            }
            if spec.kind == .scatter || picked == point.index || alone(point) {
                PointMark(x: .value("x", x), y: .value(name, point.value))
                    .foregroundStyle(colour.opacity(spec.kind == .scatter ? dimmed(point.index) : 1)).symbolSize(56)
                    .accessibilityLabel(Text("\(spec.xTexts[point.index]), \(name)"))
                    .accessibilityValue(Text(spec.text(point.value)))
                    .accessibilityHidden(spec.kind != .scatter)
            }
        }
        .chartLegend(.hidden)
        .chartXScale(domain: span, range: .plotDimension(padding: 6))
        .chartYScale(domain: .automatic(includesZero: fromZero))
        .chartXAxis {
            if spec.scale == .number {
                AxisMarks(values: .automatic(desiredCount: 5)) { AxisValueLabel(anchor: .top).font(.caption).foregroundStyle(Color.textTertiary) }
            } else {
                AxisMarks(values: shown.map { spec.positions[$0] }) { mark in
                    AxisValueLabel(anchor: mark.index == 0 ? .topLeading : .top) { Text(spec.xTexts[shown[mark.index]]).font(.caption).foregroundStyle(Color.textTertiary) }
                }
            }
        }
        .chartYAxis { values }
        .chartOverlay { proxy in tapping(proxy) { proxy.position(forX: spec.positions[$0]) } }
        .frame(height: 200)
    }

    /// Bars that print their value need no scale to read it from.
    @AxisContentBuilder private var values: some AxisContent {
        AxisMarks(position: .leading, values: .automatic(desiredCount: 4)) { mark in
            if !prints {
                AxisGridLine().foregroundStyle(Color.hairline)
                AxisValueLabel { if let value = mark.as(Double.self) { Text(spec.text(value, short: true)).font(.caption).monospacedDigit().foregroundStyle(Color.textTertiary) } }
            }
        }
    }

    /// The x values that fit side by side with their names.
    private var shown: [Int] {
        let room = max(1, Int(290 / (Double(spec.xTexts.map(\.count).max() ?? 1) * 7 + 14)))
        let step = max(1, Int((Double(spec.xTexts.count) / Double(room)).rounded(.up)))
        return Array(stride(from: 0, to: spec.xTexts.count, by: step))
    }

    private var span: ClosedRange<Double> {
        let first = spec.positions.first ?? 0, last = spec.positions.last ?? 0
        return first == last ? first - 1 ... last + 1 : first ... last
    }

    /// A line far above zero keeps its own range; an area is read from zero.
    private var fromZero: Bool {
        let all = points.map(\.value)
        guard let low = all.min(), let high = all.max() else { return true }
        return spec.kind == .area || (low > 0 && low < high * 0.4)
    }

    private func tapping(_ proxy: ChartProxy, place: @escaping (Int) -> CGFloat?) -> some View {
        GeometryReader { box in
            Color.clear.contentShape(.rect).onTapGesture { tap in
                guard let frame = proxy.plotFrame.map({ box[$0] }) else { return }
                let at = tap.x - frame.minX
                let index = spec.xTexts.indices.min { abs((place($0) ?? .infinity) - at) < abs((place($1) ?? .infinity) - at) }
                Haptics.selection()
                picked = picked == index ? nil : index
            }
            .accessibilityHidden(true)
        }
    }

    private func alone(_ point: Point) -> Bool {
        let values = spec.series[point.series].values
        return (point.index == 0 || values[point.index - 1] == nil) && (point.index == values.count - 1 || values[point.index + 1] == nil)
    }

    private func bar(_ point: Point, name: String) -> BarMark {
        BarMark(x: .value("x", "\(point.index)"), y: .value(name, point.value), width: .ratio(0.6))
    }

    private var numbers: some View {
        MarkdownTable(header: [spec.xLabel ?? ""] + spec.series.map(\.name),
                      rows: spec.xTexts.indices.map { index in [spec.xTexts[index]] + spec.series.map { $0.values[index].map { spec.text($0) } ?? "–" } })
    }
}

/// One bar lying down, or the parts of a stacked one, from zero.
private struct Track: View {
    let parts: [(value: Double, colour: Color)]
    let range: ClosedRange<Double>

    var body: some View {
        GeometryReader { box in
            let scale = range.upperBound > range.lowerBound ? box.size.width / (range.upperBound - range.lowerBound) : 0
            let zero = -range.lowerBound * scale
            let total = parts.reduce(0) { $0 + $1.value } * scale
            HStack(spacing: 1.5) {
                ForEach(parts.indices, id: \.self) { index in
                    if parts[index].value != 0 { parts[index].colour.frame(width: max(1.5, abs(parts[index].value) * scale - (parts.count > 1 ? 1.5 : 0))) }
                }
            }
            .clipShape(UnevenRoundedRectangle(cornerRadii: total < 0 ? .init(topLeading: 3, bottomLeading: 3) : .init(bottomTrailing: 3, topTrailing: 3)))
            .offset(x: total < 0 ? zero + total : zero)
        }
        .frame(height: 8)
    }
}

/// A chart that can't be drawn says why, over what the agent wrote.
struct UndrawnChart: View {
    let reason: String
    let source: String
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("This chart couldn't be drawn. \(reason)").font(.footnote).foregroundStyle(Color.textMuted).fixedSize(horizontal: false, vertical: true)
            CodeBlock(language: "json", code: source)
        }
    }
}

/// A mockup in a reply: a still page in a view of its own, with no scripts, network or links.
struct MockupBlock: View {
    @Environment(\.colorScheme) private var scheme
    let mockup: Mockup

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text(mockup.title ?? String(localized: "Mockup")).font(.subheadline.weight(.semibold)).foregroundStyle(Color.textPrimary).lineLimit(1)
                Spacer()
                CopyButton(text: mockup.html).labelStyle(.iconOnly).font(.caption.weight(.medium)).foregroundStyle(Color.textMuted)
                    .frame(width: 44, height: 44).contentShape(.rect).padding(.trailing, -12)
            }
            .padding(.horizontal, 14)
            .frame(minHeight: 44)
            Divider()
            StillPage(html: mockup.page(dark: scheme == .dark, colours: Self.colours(scheme)))
                .frame(height: mockup.height)
                .accessibilityLabel(Text(mockup.title ?? String(localized: "Mockup")))
        }
        .fontDesign(.default)
        .clipShape(.rect(cornerRadius: 12, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Color.hairline, lineWidth: 1))
    }

    static func colours(_ scheme: ColorScheme) -> [(name: String, value: String)] {
        let traits = UITraitCollection(userInterfaceStyle: scheme == .dark ? .dark : .light)
        let pairs: [(String, Color)] = [("background", .screen), ("foreground", .textPrimary), ("muted", .textMuted), ("surface", .card), ("border", .hairline), ("accent", .primaryFill), ("accent-foreground", .primaryText)]
        return pairs.map { name, colour in
            var (r, g, b, a): (CGFloat, CGFloat, CGFloat, CGFloat) = (0, 0, 0, 0)
            UIColor(colour).resolvedColor(with: traits).getRed(&r, green: &g, blue: &b, alpha: &a)
            let part = { (value: CGFloat) in Int((min(1, max(0, value)) * 255).rounded()) }
            return (name, "rgb(\(part(r)) \(part(g)) \(part(b)) / \(Double(a).formatted(.number.precision(.fractionLength(0...3)).locale(Locale(identifier: "en_US_POSIX")))))")
        }
    }
}

private struct StillPage: UIViewRepresentable {
    let html: String

    func makeCoordinator() -> Guard { Guard() }

    func makeUIView(context: Context) -> WKWebView {
        let setup = WKWebViewConfiguration()
        setup.defaultWebpagePreferences.allowsContentJavaScript = false
        setup.websiteDataStore = .nonPersistent()
        let view = WKWebView(frame: .zero, configuration: setup)
        view.navigationDelegate = context.coordinator
        view.allowsLinkPreview = false
        view.isOpaque = false
        view.backgroundColor = .clear
        view.scrollView.alwaysBounceVertical = false
        view.scrollView.alwaysBounceHorizontal = false
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        guard context.coordinator.shown != html else { return }
        context.coordinator.shown = html
        view.loadHTMLString(html, baseURL: nil)
    }

    /// Only the page it was given loads here.
    final class Guard: NSObject, WKNavigationDelegate {
        var shown: String?
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            action.navigationType == .other && action.request.url?.absoluteString == "about:blank" ? .allow : .cancel
        }
    }
}
