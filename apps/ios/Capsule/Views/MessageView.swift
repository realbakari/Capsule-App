import SwiftUI

struct MessageView: View {
    @Environment(Workspace.self) private var workspace
    let message: ChatMessage
    let model: ThreadModel
    /// A turn's final answer carries a quiet row of actions under it.
    var actions = false
    @State private var loadingWhole = false
    @State private var wholeError: String?

    /// All of it, once it was asked for.
    private var text: String { model.whole[message.id] ?? message.content }
    private var isCut: Bool { message.contentTruncated == true && model.whole[message.id] == nil }

    /// A long message comes cut short; the rest is a tap away, and nothing passes on the short one unsaid.
    @ViewBuilder private var shortened: some View {
        if isCut {
            HStack(spacing: 8) {
                Label("Shortened here.", systemImage: "text.append").foregroundStyle(Color.textTertiary)
                Button { Task { await loadWhole() } } label: {
                    HStack(spacing: 6) {
                        if loadingWhole { ProgressView().controlSize(.mini) }
                        Text("Show all")
                    }
                    .fontWeight(.semibold).frame(minHeight: 44).contentShape(.rect)
                }
                .buttonStyle(.plain)
                .foregroundStyle(Color.textSecondary)
                .disabled(loadingWhole || !workspace.isConnected)
                .accessibilityHint(Text("Loads the whole message from your computer."))
            }
            .font(.footnote)
            if let wholeError { Text(wholeError).font(.footnote).foregroundStyle(Color.failure) }
        }
    }

    @discardableResult private func loadWhole() async -> Bool {
        loadingWhole = true
        defer { loadingWhole = false }
        do {
            try await workspace.loadWhole(message, in: model)
            wholeError = nil
            return true
        } catch {
            wholeError = error.localizedDescription
            Haptics.warning()
            return false
        }
    }

    var body: some View {
        switch message.role {
        case .user:
            HStack {
                Spacer(minLength: 56)
                VStack(alignment: .trailing, spacing: 4) {
                    if let attachments = message.attachments, !attachments.isEmpty {
                        AttachmentStrip(source: .message(message.id), attachments: attachments)
                    }
                    if message.kind == "steer" {
                        Label("Joined the running turn", systemImage: "arrow.turn.down.right")
                            .font(.caption)
                            .foregroundStyle(Color.textTertiary)
                    }
                    let (quotes, words) = QuotedPart.read(text)
                    ForEach(Array(quotes.enumerated()), id: \.offset) { _, quote in
                        QuotedBlock(text: quote.text)
                        if let comment = quote.comment { PromptBubble(text: comment) }
                    }
                    switch ThreadGoal.prompt(words) {
                    case .set(let objective):
                        Label("Goal", systemImage: "target").font(.caption).foregroundStyle(Color.textTertiary)
                        PromptBubble(text: objective)
                    case .resumed:
                        Label("Resumed the goal", systemImage: "target").font(.caption).foregroundStyle(Color.textTertiary)
                    case nil:
                        if !words.isEmpty { PromptBubble(text: words) }
                    }
                    shortened
                }
            }
            .padding(.top, 6)
            .accessibilityElement(children: .contain)
            .contextMenu {
                Text(String(localized: "Sent \(message.createdAt.messageTime)"))
                CopyButton(text: text, cut: isCut)
            }
        case .assistant:
            VStack(alignment: .leading, spacing: 6) {
                MarkdownView(text: text)
                shortened
                if actions, !text.isEmpty {
                    CopyReply {
                        // The whole reply or nothing: a cut one looks complete wherever it's pasted.
                        if isCut { guard await loadWhole() else { return false } }
                        UIPasteboard.general.string = text
                        return true
                    }
                    .disabled(loadingWhole)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .liftedWhole()
            .contextMenu {
                Text(String(localized: "Sent \(message.createdAt.messageTime)"))
                CopyButton(text: text, cut: isCut)
                ShareLink(item: text) { Label(isCut ? "Share shortened text" : "Share", systemImage: "square.and.arrow.up") }
            }
        case .system, .unknown:
            Text(message.content)
                .font(.footnote)
                .foregroundStyle(Color.textTertiary)
                .frame(maxWidth: .infinity)
                .multilineTextAlignment(.center)
        }
    }
}

/*
 * Your message, folded to its first lines when it is long. It folds only
 * when that hides at least as much as it shows: a prompt one line too long
 * isn't worth a tap.
 */
private struct QuotedBlock: View {
    let text: String
    @State private var expanded = false

    var body: some View {
        Button { withAnimation(.snappy(duration: 0.2)) { expanded.toggle() } } label: {
            Text(MarkdownBlock.inline(text))
                .font(.subheadline)
                .foregroundStyle(Color.textSecondary)
                .lineLimit(expanded ? nil : 2)
                .multilineTextAlignment(.leading)
                .padding(.leading, 12)
                .overlay(alignment: .leading) { Capsule().fill(Color.textTertiary).frame(width: 2) }
                .padding(.trailing, 14)
                .padding(.vertical, 4)
                .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text("Quote: \(text)"))
        .accessibilityHint(expanded ? Text("Shows less") : Text("Shows the whole quote"))
    }
}

private struct PromptBubble: View {
    let text: String
    @State private var expanded = false
    @State private var width: CGFloat = 0

    var body: some View {
        let fold = !expanded && LongPrompt.folds(lines: LongPrompt.lines(text, width: width - 28))
        VStack(alignment: .leading, spacing: 6) {
            Text(MarkdownBlock.inline(text, onBubble: true))
                .font(.body)
                .lineSpacing(3)
                .lineLimit(fold ? LongPrompt.shownLines : nil)
                .foregroundStyle(Color.userBubbleText)
                .tint(Color.userBubbleText)
                .textSelection(.enabled)
                .reads(like: text)
            if fold {
                Button { expanded = true } label: {
                    Text("Show full message").frame(minHeight: 44).contentShape(.rect)
                }
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Color.userBubbleText.opacity(0.8))
                    .buttonStyle(.plain)
                    // The target is full size; the bubble keeps its height.
                    .padding(.vertical, -10)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(Color.userBubble, in: .rect(cornerRadius: 22, style: .continuous))
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { if !expanded { width = $0 } }
        .accessibilityElement(children: .combine)
        .accessibilityLabel(Text("You: \(text)"))
    }
}

nonisolated enum LongPrompt {
    static let shownLines = 8

    /// Folding to eight lines has to hide at least eight more.
    static func folds(lines: Int) -> Bool { lines >= shownLines * 2 }

    /// Lines the text takes at this width, wrapped as the bubble's font wraps it.
    static func lines(_ text: String, width: CGFloat) -> Int {
        let font = UIFont.preferredFont(forTextStyle: .body)
        guard width > 40 else { return text.components(separatedBy: "\n").count }
        let height = (text as NSString).boundingRect(with: CGSize(width: width, height: .greatestFiniteMagnitude),
                                                     options: [.usesLineFragmentOrigin, .usesFontLeading],
                                                     attributes: [.font: font], context: nil).height
        return Int((height / font.lineHeight).rounded(.up))
    }
}

/// Copy, always visible under an answer: nobody finds a menu they can't see. Share is in the long press.
private struct CopyReply: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// Puts the reply on the clipboard; false when it couldn't.
    let copy: () async -> Bool
    @State private var copied = false

    var body: some View {
        Button {
            Task {
                guard await copy() else { return }
                Haptics.tap()
                copied = true
                try? await Task.sleep(for: .seconds(1.5))
                copied = false
            }
        } label: {
            Image(systemName: copied ? "checkmark" : "doc.on.doc")
                .contentTransition(reduceMotion ? .identity : .symbolEffect(.replace))
                .frame(width: 44, height: 44, alignment: .leading)
                .contentShape(.rect)
        }
        .accessibilityLabel(copied ? Text("Copied") : Text("Copy"))
        .buttonStyle(.plain)
        .foregroundStyle(Color.textSecondary)
        .font(.body)
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
    }
}

struct CopyButton: View {
    let text: String
    /// Only the first part of it is here.
    var cut = false
    var body: some View {
        Button {
            UIPasteboard.general.string = text
            Haptics.tap()
        } label: {
            Label(cut ? "Copy shortened text" : "Copy", systemImage: "doc.on.doc")
        }
    }
}

/*
 * Markdown for replies. Blocks (headings, fenced code, quotes, lists, rules)
 * are split here; inline styling inside each block is Foundation's. Code is
 * never wrapped, so it scrolls sideways instead of reflowing into nonsense.
 */
struct MarkdownView: View {
    let blocks: [MarkdownBlock]
    /// The last block is still being written: what it holds now isn't worth remembering.
    let streaming: Bool

    init(text: String) { blocks = MarkdownBlock.cachedParse(text); streaming = false }
    init(streaming blocks: [MarkdownBlock]) { self.blocks = blocks; streaming = true }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(blocks.enumerated()), id: \.element.id) { index, block in
                // Its own view, so a block that didn't change isn't built again.
                MarkdownBlockView(block: block, unfinished: streaming && block.id == blocks.last?.id)
                    .padding(.top, block.kind.gap(after: index > 0 ? blocks[index - 1].kind : nil))
            }
        }
    }
}

private struct MarkdownBlockView: View {
    let block: MarkdownBlock
    let unfinished: Bool

    var body: some View {
        switch block.kind {
        case .paragraph(let body):
            Text(MarkdownBlock.inline(body))
                .font(.body)
                .lineSpacing(3)
                .foregroundStyle(Color.textPrimary)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .reads(like: body)
        case .heading(let level, let body):
            let style: Font.TextStyle = level <= 1 ? .title3 : level == 2 ? .headline : .callout
            Text(MarkdownBlock.inline(body, in: style))
                .font(.system(style).weight(.semibold))
                .foregroundStyle(Color.textPrimary)
                .accessibilityAddTraits(.isHeader)
                .frame(maxWidth: .infinity, alignment: .leading)
                .reads(like: body)
        case .listItem(let marker, let depth, let body):
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(marker).font(.body.monospacedDigit()).foregroundStyle(Color.textSecondary)
                    .frame(minWidth: 14, alignment: .trailing)
                Text(MarkdownBlock.inline(body)).font(.body).lineSpacing(3).foregroundStyle(Color.textPrimary).textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.leading, CGFloat(depth) * 16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .reads(like: body)
        case .quote(let body):
            Text(MarkdownBlock.inline(body))
                .font(.body)
                .lineSpacing(3)
                .foregroundStyle(Color.textSecondary)
                .padding(.leading, 12)
                .overlay(alignment: .leading) { Capsule().fill(Color.subtleStrong).frame(width: 3) }
                .frame(maxWidth: .infinity, alignment: .leading)
                .reads(like: body)
        case .code(let language, let code):
            CodeBlock(language: language, code: code, unfinished: unfinished)
        case .chart(let spec):
            ChartBlock(spec: spec)
        case .undrawn(let reason, let source):
            UndrawnChart(reason: reason, source: source)
        case .mockup(let mockup):
            MockupBlock(mockup: mockup)
        case .image(let alt, let url):
            RemoteImageBlock(alt: alt, url: url)
        case .table(let header, let rows):
            MarkdownTable(header: header, rows: rows).fontDesign(.default)
        case .rule:
            Divider()
        }
    }
}

struct CodeBlock: View {
    let language: String?
    let code: String
    var unfinished = false
    @State private var copied = false
    /// Some of the code is past the trailing edge.
    @State private var moreCode = false

    var body: some View {
        content.fontDesign(.default)
    }

    private var content: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 6) {
                Image(systemName: FileKind.of("x.\(language ?? "")").symbol)
                    .font(.caption2)
                    .foregroundStyle(Color.textTertiary)
                Text(language?.isEmpty == false ? language! : String(localized: "code"))
                    .font(.caption.monospaced())
                    .foregroundStyle(Color.textMuted)
                Spacer()
                Button {
                    UIPasteboard.general.string = code
                    Haptics.tap()
                    copied = true
                    Task { try? await Task.sleep(for: .seconds(1.5)); copied = false }
                } label: {
                    Image(systemName: copied ? "checkmark" : "square.on.square")
                        .font(.caption.weight(.medium))
                        .foregroundStyle(copied ? Color.success : Color.textMuted)
                        .contentTransition(.symbolEffect(.replace))
                        .frame(width: 44, height: 44)
                        .contentShape(.rect)
                }
                .buttonStyle(.plain)
                // The target reaches past the header strip; the strip keeps its height.
                .padding(.vertical, -10)
                .padding(.trailing, -6)
                .accessibilityLabel(Text(copied ? "Copied" : "Copy code"))
            }
            .padding(.leading, 12)
            .padding(.trailing, 6)
            .padding(.vertical, 4)
            ScrollView(.horizontal, showsIndicators: false) {
                Text(Highlighted.code(code, language: SyntaxHighlighter.language(language), key: language ?? "", keep: !unfinished))
                    .font(.footnote.monospaced())
                    .monospaced()
                    .lineSpacing(2)
                    .foregroundStyle(Color.textPrimary)
                    .textSelection(.enabled)
                    .padding(.horizontal, 12)
                    .padding(.bottom, 12)
                    .padding(.top, 2)
            }
            .onScrollGeometryChange(for: Bool.self) { $0.contentSize.width - $0.visibleRect.maxX > 1 } action: { moreCode = $1 }
            // Fading into the block's own colour says there's more to scroll to; a cut letter doesn't.
            .mask {
                HStack(spacing: 0) {
                    Color.black
                    LinearGradient(colors: [.black, .black.opacity(moreCode ? 0 : 1)], startPoint: .leading, endPoint: .trailing).frame(width: 16)
                }
            }
        }
        .background(Color.codeBackground, in: .rect(cornerRadius: 12, style: .continuous))
        .accessibilityElement(children: .contain)
    }
}

nonisolated struct MarkdownBlock: Identifiable, Equatable {
    enum Kind: Equatable {
        case paragraph(String)
        case heading(Int, String)
        case listItem(marker: String, depth: Int, String)
        case quote(String)
        case code(String?, String)
        case chart(ChartSpec)
        case undrawn(reason: String, source: String)
        case mockup(Mockup)
        case table(header: [String], rows: [[String]])
        case image(alt: String, url: String)
        case rule

        var isListItem: Bool { if case .listItem = self { true } else { false } }

        /// The space above this block. A list reads as one thing; a heading belongs to what follows it.
        func gap(after previous: Kind?) -> CGFloat {
            guard let previous else { return 0 }
            if isListItem, previous.isListItem { return 5 }
            if case .heading = self { return 16 }
            return 10
        }
    }
    let id: Int
    let kind: Kind

    /// The size code takes inside text of this style: a step down, as monospace looks larger.
    static func codeStyle(in style: Font.TextStyle) -> Font.TextStyle {
        switch style {
        case .title3: .body
        case .headline: .callout
        case .callout: .subheadline
        default: .footnote
        }
    }

    /// Inline Markdown, with code spans set as small tinted chips and links underlined.
    static func inline(_ text: String, in style: Font.TextStyle = .body, onBubble: Bool = false) -> AttributedString {
        let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace, failurePolicy: .returnPartiallyParsedIfPossible)
        var result = (try? AttributedString(markdown: text, options: options)) ?? AttributedString(text)
        for run in result.runs {
            if run.inlinePresentationIntent?.contains(.code) == true {
                result[run.range].font = .system(codeStyle(in: style), design: .monospaced).weight(style == .body ? .medium : .semibold)
                result[run.range].backgroundColor = onBubble ? Color.subtleStrong : Color.codeBackground
                // A file name opens the file; the transcript handles the link.
                if run.link == nil, let url = FileRef.read(String(result[run.range].characters))?.url {
                    result[run.range].link = url
                    continue
                }
            }
            if run.link != nil {
                result[run.range].underlineStyle = .single
            }
        }
        return result
    }

    nonisolated(unsafe) private static let cache: NSCache<NSString, Box> = {
        let cache = NSCache<NSString, Box>()
        cache.countLimit = 300
        return cache
    }()
    final class Box { let blocks: [MarkdownBlock]; init(_ blocks: [MarkdownBlock]) { self.blocks = blocks } }

    /// Parsing is cheap but runs on every body; long transcripts re-render often.
    static func cachedParse(_ text: String) -> [MarkdownBlock] {
        let key = text as NSString
        if let hit = cache.object(forKey: key) { return hit.blocks }
        let blocks = parse(text)
        cache.setObject(Box(blocks), forKey: key)
        return blocks
    }

    static func parse(_ text: String) -> [MarkdownBlock] { parsed(text).blocks }

    /// `settled` is where the last blank line between blocks ended: how many lines and blocks
    /// come before it. Nothing written later changes those, so a streaming reply keeps them.
    static func parsed(_ text: String) -> (blocks: [MarkdownBlock], lines: [String], settled: (lines: Int, blocks: Int)) {
        var settled = (lines: 0, blocks: 0)
        var kinds: [Kind] = []
        var paragraph: [String] = []
        var quote: [String] = []
        var fence: (mark: Character, count: Int, indent: Int, language: String?, lines: [String])?
        var table: [String] = []

        func flushTable() {
            guard !table.isEmpty else { return }
            let rows = table.map(cells)
            // A table needs a header and a --- separator; otherwise it's just text with bars.
            if rows.count >= 2, isSeparator(table[1]) {
                kinds.append(.table(header: rows[0], rows: Array(rows.dropFirst(2))))
            } else {
                kinds.append(.paragraph(table.joined(separator: "\n")))
            }
            table = []
        }
        func flush() {
            flushTable()
            // A single newline inside a paragraph is a soft break, which reads as a
            // space. Only an explicit backslash keeps the break: agents leave stray
            // trailing spaces that would otherwise chop sentences in half.
            if !paragraph.isEmpty {
                var text = ""
                for (index, line) in paragraph.enumerated() {
                    if index > 0 { text += text.hasSuffix("\\") ? "\n" : " " }
                    text += line
                }
                kinds.append(.paragraph(text.replacingOccurrences(of: "\\\n", with: "\n")))
                paragraph = []
            }
            if !quote.isEmpty {
                // Lines run on like a paragraph's; an empty one starts a new paragraph inside the quote.
                let parts = quote.split(separator: "", omittingEmptySubsequences: true).map { $0.joined(separator: " ") }
                kinds.append(.quote(parts.joined(separator: "\n\n")))
                quote = []
            }
        }

        let normalized = text.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
        let source = normalized.components(separatedBy: "\n")
        /// The next plain line still belongs to the list item above it.
        var itemOpen = false
        var inComment = false
        for (number, raw) in source.enumerated() {
            var line = raw.replacingOccurrences(of: "\t", with: "    ")
            var trimmed = line.trimmingCharacters(in: .whitespaces)
            if let open = fence {
                // Only a bare fence at least as long closes it: a shorter one, or one naming a language, is content.
                if trimmed.count >= open.count, trimmed.allSatisfy({ $0 == open.mark }) {
                    kinds.append(drawn(open.language, open.lines.joined(separator: "\n")))
                    fence = nil
                } else {
                    // Tabs stay tabs. In a list, the block's own indent isn't part of the code.
                    let extra = min(open.indent, raw.prefix { $0 == " " }.count)
                    fence?.lines.append(String(raw.dropFirst(extra)))
                }
                continue
            }
            if inComment || trimmed.hasPrefix("<!--") {
                inComment = !trimmed.contains("-->")
                guard let end = trimmed.range(of: "-->") else { continue }
                line = String(trimmed[end.upperBound...])
                trimmed = line.trimmingCharacters(in: .whitespaces)
                if trimmed.isEmpty { continue }
            }
            if trimmed.hasPrefix("<"), let text = unwrapped(trimmed) {
                if text.isEmpty { flush(); itemOpen = false; continue }
                line = text; trimmed = text
            }
            if let open = openingFence(trimmed) {
                flush(); itemOpen = false
                fence = (open.mark, open.count, line.prefix { $0 == " " }.count, open.language, [])
                continue
            }
            if trimmed.isEmpty {
                flush(); itemOpen = false
                // The last line may still grow, blank or not.
                if number < source.count - 1 { settled = (number + 1, kinds.count) }
                continue
            }
            if let image = imageLine(trimmed) {
                flush(); itemOpen = false
                kinds.append(.image(alt: image.alt, url: image.url))
                continue
            }
            // A table may leave out its outer bars; the separator under the header tells it from prose.
            let startsTable = table.isEmpty && cells(trimmed).count > 1 && number + 1 < source.count && isSeparator(source[number + 1])
            if trimmed.hasPrefix("|") || startsTable || (table.count == 1 && isSeparator(trimmed)) || (table.count >= 2 && cells(trimmed).count > 1) {
                if !paragraph.isEmpty || !quote.isEmpty { flush() }
                itemOpen = false
                table.append(trimmed)
                continue
            }
            flushTable()
            if trimmed == "---" || trimmed == "***" || trimmed == "___" { flush(); itemOpen = false; kinds.append(.rule); continue }
            if let hashes = trimmed.firstIndex(where: { $0 != "#" }), trimmed.hasPrefix("#") {
                let level = trimmed.distance(from: trimmed.startIndex, to: hashes)
                if level <= 6, trimmed[hashes] == " " {
                    flush(); itemOpen = false
                    kinds.append(.heading(level, trimmed[hashes...].trimmingCharacters(in: .whitespaces)))
                    continue
                }
            }
            if trimmed.hasPrefix(">") {
                if !paragraph.isEmpty { flush() }
                itemOpen = false
                quote.append(trimmed.dropFirst().trimmingCharacters(in: .whitespaces))
                continue
            }
            let indent = line.prefix { $0 == " " }.count
            if let item = listItem(trimmed) {
                flush()
                kinds.append(.listItem(marker: item.marker, depth: min(indent / 2, 4), item.body))
                itemOpen = true
                continue
            }
            if itemOpen, case .listItem(let marker, let depth, let body)? = kinds.last {
                kinds[kinds.count - 1] = .listItem(marker: marker, depth: depth, body + " " + trimmed)
                continue
            }
            if !quote.isEmpty { flush() }
            paragraph.append(trimmed)
        }
        if let open = fence { kinds.append(.code(open.language, open.lines.joined(separator: "\n"))) }
        flush()
        return (kinds.enumerated().map { MarkdownBlock(id: $0.offset, kind: $0.element) }, source, settled)
    }

    /// A line that is only `![alt](url)`.
    static func imageLine(_ line: String) -> (alt: String, url: String)? {
        guard line.hasPrefix("!["), line.hasSuffix(")"),
              let close = line.range(of: "]("), close.lowerBound > line.index(line.startIndex, offsetBy: 1) else { return nil }
        let alt = String(line[line.index(line.startIndex, offsetBy: 2)..<close.lowerBound])
        let url = String(line[close.upperBound..<line.index(before: line.endIndex)]).trimmingCharacters(in: .whitespaces)
        guard !url.isEmpty, !url.contains(" ") else { return nil }
        return (alt, url)
    }

    private static func cells(_ line: String) -> [String] {
        var body = line.trimmingCharacters(in: .whitespaces)
        if body.hasPrefix("|") { body.removeFirst() }
        if body.hasSuffix("|") { body.removeLast() }
        // A bar inside a code span or after a backslash belongs to the cell.
        var cells = [""], code = false, escaped = false
        for character in body {
            if escaped {
                cells[cells.count - 1] += character == "|" ? "|" : "\\" + String(character)
                escaped = false
            } else if character == "\\" {
                escaped = true
            } else if character == "|", !code {
                cells.append("")
            } else {
                if character == "`" { code.toggle() }
                cells[cells.count - 1].append(character)
            }
        }
        if escaped { cells[cells.count - 1] += "\\" }
        return cells.map { $0.trimmingCharacters(in: .whitespaces) }
    }

    private static func isSeparator(_ line: String) -> Bool {
        line.contains("|") && cells(line).allSatisfy { $0.contains("-") && $0.allSatisfy { "-: ".contains($0) } }
    }

    /// A finished fence: a chart or a mockup where it asks to be one, else code.
    private static func drawn(_ info: String?, _ body: String) -> Kind {
        if info?.lowercased() == "chart" {
            switch ChartSpec.read(body) {
            case .chart(let spec): return .chart(spec)
            case .problem(let reason): return .undrawn(reason: reason, source: body)
            }
        }
        return Mockup(info: info, html: body).map(Kind.mockup) ?? .code(info, body)
    }

    private static func openingFence(_ line: String) -> (mark: Character, count: Int, language: String?)? {
        guard let mark = line.first, mark == "`" || mark == "~" else { return nil }
        let count = line.prefix { $0 == mark }.count
        let info = line.dropFirst(count).trimmingCharacters(in: .whitespaces)
        // "```like this```" is a code span.
        guard count >= 3, !(mark == "`" && info.contains("`")) else { return nil }
        return (mark, count, info.isEmpty ? nil : info)
    }

    /// The folding tags pull requests use: the summary as a heading of its own, the rest dropped.
    private static func unwrapped(_ line: String) -> String? {
        guard line.wholeMatch(of: #/(?i)(<\/?(details|summary)[^>]*>|[^<>])*/#) != nil, line.lowercased().contains(#/<\/?(details|summary)/#) else { return nil }
        let text = line.replacing(#/(?i)<\/?(details|summary)[^>]*>/#, with: "").trimmingCharacters(in: .whitespaces)
        return text.isEmpty || !line.lowercased().contains("<summary") ? text : "**\(text)**"
    }

    private static func listItem(_ line: String) -> (marker: String, body: String)? {
        for bullet in ["- [ ] ", "- [x] ", "- [X] "] where line.hasPrefix(bullet) {
            return (bullet.contains("x") || bullet.contains("X") ? "☑" : "☐", String(line.dropFirst(bullet.count)))
        }
        for bullet in ["- ", "* ", "+ "] where line.hasPrefix(bullet) {
            return ("•", String(line.dropFirst(2)))
        }
        let digits = line.prefix { $0.isNumber }
        if !digits.isEmpty, digits.count <= 3 {
            let rest = line.dropFirst(digits.count)
            if rest.hasPrefix(". ") || rest.hasPrefix(") ") { return ("\(digits).", String(rest.dropFirst(2))) }
        }
        return nil
    }
}

/// A Markdown table: a grid that scrolls sideways when it's wider than the screen.
struct MarkdownTable: View {
    let header: [String]
    let rows: [[String]]

    var body: some View {
        ScrollView(.horizontal) {
            Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 8) {
                GridRow {
                    ForEach(Array(header.enumerated()), id: \.offset) { _, cell in
                        Text(MarkdownBlock.inline(cell)).font(.subheadline.weight(.semibold))
                    }
                }
                Divider()
                ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                    GridRow {
                        ForEach(Array(header.indices), id: \.self) { column in
                            Text(MarkdownBlock.inline(column < row.count ? row[column] : ""))
                                .font(.subheadline)
                                .fixedSize(horizontal: false, vertical: true)
                                .frame(maxWidth: 280, alignment: .leading)
                        }
                    }
                }
            }
            .padding(12)
        }
        .background(Color.card, in: .rect(cornerRadius: 12, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Color.hairline, lineWidth: 0.5))
        .textSelection(.enabled)
    }
}

/// Images sent with a message: the computer's previews, tap for a closer look.
struct AttachmentStrip: View {
    let source: PictureSource
    let attachments: [MessageAttachment]
    /// Where one small image sits: over the edge of your bubble, or under the words of a channel's message.
    var edge: UnitPoint = .trailing
    @State private var viewing: ImageViewer.Request?

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(Array(attachments.enumerated()), id: \.offset) { index, file in
                    if file.isImage {
                        Button {
                            viewing = ImageViewer.Request(source: source, index: index, preview: file.thumbnail, name: file.name)
                        } label: {
                            Group {
                                if let image = ProjectIconCache.image(for: file.thumbnail) {
                                    Image(uiImage: image).resizable().scaledToFill()
                                } else {
                                    Image(systemName: "photo").font(.title2).foregroundStyle(Color.textMuted)
                                        .frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.subtle)
                                }
                            }
                            .frame(width: 96, height: 72)
                            .clipShape(.rect(cornerRadius: 12, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Color.hairline, lineWidth: 0.5))
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(Text("Image \(file.name)"))
                        .accessibilityHint(Text("Opens a larger view."))
                    } else {
                        Label(file.name, systemImage: FileKind.of(file.name).symbol)
                            .font(.caption)
                            .lineLimit(1)
                            // The end of a name tells files apart as often as the start.
                            .truncationMode(.middle)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 8)
                            .frame(maxWidth: 220)
                            .background(Color.subtle, in: .capsule)
                            .foregroundStyle(Color.textSecondary)
                    }
                }
            }
        }
        .defaultScrollAnchor(edge, for: .alignment)
        .frame(maxWidth: 280)
        .sheet(item: $viewing) { request in ImageViewer(request: request) }
    }
}

/// A zoomable image with share, from the computer's preview.
struct ImageViewer: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    struct Request: Identifiable {
        let source: PictureSource
        let index: Int
        let preview: String?
        let name: String
        var id: Int { index }
    }
    @Environment(Workspace.self) private var workspace
    @Environment(\.dismiss) private var dismiss
    let request: Request
    @State private var image: UIImage?
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Group {
                if let image {
                    ZoomingImage(image: image, name: request.name, animated: !reduceMotion).ignoresSafeArea(edges: .bottom)
                } else if let error {
                    LoadFailure(title: "Couldn't load the image", error: error) { Task { await load() } }
                } else {
                    ProgressView()
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Color.screen)
            .navigationTitle(request.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(role: .close) { dismiss() }.keyboardShortcut(.cancelAction) }
                if let image {
                    ToolbarItem(placement: .topBarTrailing) {
                        ShareLink(item: Image(uiImage: image), preview: SharePreview(request.name, image: Image(uiImage: image)))
                    }
                }
            }
        }
        .task {
            image = ProjectIconCache.image(for: request.preview)
            await load()
        }
    }

    private func load() async {
        error = nil
        do {
            let fetched = try await workspace.picture(request.source, index: request.index)
            if let better = ProjectIconCache.image(for: fetched) {
                if (image?.size.width ?? 0) < better.size.width { image = better }
            } else if image == nil {
                error = String(localized: "The image is no longer on your computer.")
            }
        } catch {
            // With a preview on screen there's something to look at.
            if image == nil, !Task.isCancelled { self.error = error.localizedDescription }
        }
    }
}

/// An image to pinch, drag and double-tap, as in Photos.
struct ZoomingImage: UIViewRepresentable {
    let image: UIImage
    let name: String
    let animated: Bool

    func makeUIView(context: Context) -> Scroller { Scroller() }
    func updateUIView(_ view: Scroller, context: Context) {
        view.picture.image = image
        view.picture.accessibilityLabel = name
        view.animatesZoom = animated
    }

    final class Scroller: UIScrollView, UIScrollViewDelegate {
        let picture = UIImageView()
        var animatesZoom = true

        init() {
            super.init(frame: .zero)
            delegate = self
            maximumZoomScale = 5
            showsVerticalScrollIndicator = false
            showsHorizontalScrollIndicator = false
            picture.contentMode = .scaleAspectFit
            picture.isAccessibilityElement = true
            picture.accessibilityTraits = .image
            addSubview(picture)
            let tap = UITapGestureRecognizer(target: self, action: #selector(doubleTapped))
            tap.numberOfTapsRequired = 2
            addGestureRecognizer(tap)
        }
        required init?(coder: NSCoder) { nil }

        override func layoutSubviews() {
            super.layoutSubviews()
            // Refit only at rest: while zoomed the scroll view owns the frame.
            if zoomScale == 1, picture.frame.size != bounds.size { picture.frame = CGRect(origin: .zero, size: bounds.size); contentSize = bounds.size }
        }
        func viewForZooming(in scrollView: UIScrollView) -> UIView? { picture }

        @objc private func doubleTapped(_ tap: UITapGestureRecognizer) {
            guard zoomScale == 1 else { setZoomScale(1, animated: animatesZoom); return }
            let at = tap.location(in: picture), size = CGSize(width: bounds.width / 2.5, height: bounds.height / 2.5)
            zoom(to: CGRect(x: at.x - size.width / 2, y: at.y - size.height / 2, width: size.width, height: size.height), animated: animatesZoom)
        }
    }
}

/// `![alt](url)` from an agent. Nothing is fetched until it's tapped, so a
/// reply can't make the phone call out to a server on its own.
///
/// One in the project opens as any other file there does.
struct RemoteImageBlock: View {
    @Environment(\.openURL) private var openURL
    @Environment(\.opensFiles) private var opensFiles
    @Environment(\.document) private var document
    let alt: String
    let url: String
    @State private var load = false
    private var file: FileRef? {
        guard opensFiles, var ref = FileRef(image: url) else { return nil }
        if let document { ref.path = FileRef.beside(document, ref.path) }
        return ref
    }

    var body: some View {
        if load, let target = URL(string: url), target.scheme == "https" {
            AsyncImage(url: target) { phase in
                switch phase {
                case .success(let image): image.resizable().scaledToFit().clipShape(.rect(cornerRadius: 12))
                case .failure:
                    Button { load = false } label: {
                        Label("Couldn't load the image. Try again", systemImage: "photo.badge.exclamationmark").font(.footnote).foregroundStyle(Color.textMuted)
                            .frame(minHeight: 44).contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                default: ProgressView().frame(maxWidth: .infinity, minHeight: 80)
                }
            }
            .frame(maxHeight: 360)
            .accessibilityLabel(Text(alt.isEmpty ? String(localized: "Image") : alt))
        } else {
            let file = file, web = URL(string: url)?.scheme == "https"
            Button {
                if let link = file?.url { openURL(link) } else { load = true }
            } label: {
                Label {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(alt.isEmpty ? String(localized: "Image") : alt).font(.subheadline.weight(.medium))
                        Text(file?.path ?? URL(string: url)?.host() ?? String(localized: "On your computer: \(url)")).font(.caption).foregroundStyle(Color.textTertiary).lineLimit(1)
                    }
                } icon: {
                    Image(systemName: "photo")
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.subtle, in: .rect(cornerRadius: 12, style: .continuous))
            }
            .buttonStyle(.plain)
            .foregroundStyle(Color.textSecondary)
            .disabled(file == nil && !web)
            .accessibilityHint(file != nil ? Text("Opens the image from your computer.")
                               : web ? Text("Loads the image from the internet.") : Text("This image can't be loaded here."))
        }
    }
}
