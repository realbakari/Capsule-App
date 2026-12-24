import Foundation
import Testing
@testable import Capsule

struct VisualReplyTests {
    private func spec(_ json: String) throws -> ChartSpec {
        guard case .chart(let spec) = ChartSpec.read(json) else { throw Failure.undrawn }
        return spec
    }
    private enum Failure: Error { case undrawn }
    private func reason(_ json: String) -> String? { if case .problem(let reason) = ChartSpec.read(json) { reason } else { nil } }

    @Test func aFinishedChartIsDrawnAndAnUnfinishedOneIsCode() {
        let json = #"{"type":"bar","title":"Tests","x":{"values":["Mon","Tue"]},"series":[{"name":"Passed","values":[4,null]}]}"#
        guard case .chart(let spec)? = MarkdownBlock.parse("```chart\n\(json)\n```").first?.kind else { Issue.record("Not drawn"); return }
        #expect(spec.title == "Tests")
        #expect(spec.series == [.init(name: "Passed", values: [4, nil])])
        #expect(MarkdownBlock.parse("```chart\n\(json)").map(\.kind) == [.code("chart", json)])
    }

    @Test func aChartThatIsWrongKeepsItsReasonAndSource() {
        guard case .undrawn(let reason, let source)? = MarkdownBlock.parse("```chart\n{\"type\":\"pie\"}\n```").first?.kind else { Issue.record("Not refused"); return }
        #expect(reason.contains("bar, line, area or scatter"))
        #expect(source == #"{"type":"pie"}"#)
    }

    @Test(arguments: [
        #"{"type":"bar","x":{"values":[]},"series":[{"values":[]}]}"#,
        #"{"type":"bar","x":{"values":["a"]},"series":[{"values":[1,2]}]}"#,
        #"{"type":"bar","x":{"values":["a"]},"series":[{"values":["1"]}]}"#,
        #"{"type":"line","x":{"values":["a"]},"series":[{"values":[null]}]}"#,
        #"{"type":"scatter","x":{"values":["a"]},"series":[{"values":[1]}]}"#,
        #"{"type":"bar","stacked":true,"x":{"values":["a"]},"series":[{"values":[1]},{"values":[-1]}]}"#,
        "[]", "{",
    ])
    func refuses(_ json: String) { #expect(reason(json) != nil) }

    @Test func datesRunForwardAndKeepTheirSpacing() throws {
        let line = try spec(#"{"type":"line","x":["2026-03-10","2026-03-01"],"series":[{"values":[6,4]}]}"#)
        #expect(line.scale == .time)
        #expect(line.series[0].values == [4, 6])
        #expect(line.positions[1] - line.positions[0] == 9 * 86_400)
        #expect(ChartSpec.date("2026-03-01T10:00Z") == ChartSpec.date("2026-03-01 12:00+02:00"))
        #expect(ChartSpec.date("March 1") == nil)
    }

    @Test func unitsReadTheWayPeopleWriteThem() throws {
        let english = Locale(identifier: "en_US")
        func text(_ value: Double, _ unit: String, short: Bool = false) throws -> String {
            try spec(#"{"type":"bar","x":["a"],"y":{"unit":"\#(unit)"},"series":[{"values":[1]}]}"#).text(value, short: short, locale: english)
        }
        #expect(try text(1200, "$") == "$1,200")
        #expect(try text(-3.456, "%") == "−3.46%")
        #expect(try text(180, "ms") == "180 ms")
        #expect(try text(20_000, "ms", short: true) == "20K ms")
    }

    @Test func onlyHTMLThatAsksIsAMockup() throws {
        #expect(MarkdownBlock.parse("```html\n<p>Hi</p>\n```").map(\.kind) == [.code("html", "<p>Hi</p>")])
        let mockup = try #require(Mockup(info: #"html preview height=9000 title="Sign in""#, html: "<link rel=preconnect href=https://example.test><p>Hi</p>"))
        #expect(mockup.height == 640)
        #expect(mockup.title == "Sign in")
        let page = mockup.page(dark: true, colours: [("background", "red")])
        #expect(page.contains("default-src 'none'"))
        #expect(!page.contains("example.test"))
        #expect(!page.contains("--background"))
    }

    @Test func theSampleDrawsEachKind() {
        let kinds = MarkdownBlock.parse(SampleData.visualReply).map(\.kind)
        #expect(kinds.filter { if case .chart = $0 { true } else { false } }.count == 6)
        #expect(kinds.contains { if case .mockup = $0 { true } else { false } })
    }
}
