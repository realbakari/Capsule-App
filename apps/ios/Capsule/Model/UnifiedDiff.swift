import Foundation

/// A unified git patch, split per file into lines the diff view can colour.
nonisolated struct UnifiedDiff: Equatable, Sendable {
    nonisolated struct Line: Identifiable, Equatable, Sendable {
        enum Kind: Equatable, Sendable { case context, added, removed, hunk, meta }
        let id: Int
        let kind: Kind
        let text: String
        let oldNumber: Int?
        let newNumber: Int?
        /// Character ranges (UTF-16 offsets) that differ from the paired line, for word highlighting.
        var changed: [Range<Int>] = []
    }

    nonisolated struct FilePatch: Identifiable, Equatable, Sendable {
        var path: String
        var lines: [Line]
        var added: Int
        var removed: Int
        var isBinary: Bool
        /// From the patch's own header, when it says the file was created, deleted or moved.
        var status: ChangeStatus? = nil
        /// Where a moved file came from.
        var oldPath: String? = nil
        var id: String { path }
    }

    /// One `@@ -a,b +c,d @@ context` header.
    nonisolated struct Hunk: Equatable, Sendable {
        let oldStart: Int, oldCount: Int, newStart: Int, newCount: Int
        /// The enclosing function or type git names after the second `@@`.
        let context: String

        static func parse(_ header: String) -> Hunk? {
            guard header.hasPrefix("@@") else { return nil }
            let body = header.dropFirst(2)
            guard let close = body.range(of: "@@") else { return nil }
            let ranges = body[..<close.lowerBound].split(separator: " ")
            func range(_ sign: Character) -> (Int, Int)? {
                guard let token = ranges.first(where: { $0.first == sign }) else { return nil }
                let parts = token.dropFirst().split(separator: ",", omittingEmptySubsequences: false)
                guard let start = parts.first.flatMap({ Int($0) }) else { return nil }
                return (start, parts.count > 1 ? Int(parts[1]) ?? 1 : 1)
            }
            guard let old = range("-"), let new = range("+") else { return nil }
            let context = body[close.upperBound...].trimmingCharacters(in: .whitespaces)
            return Hunk(oldStart: old.0, oldCount: old.1, newStart: new.0, newCount: new.1, context: context)
        }

        /// "Lines 26–32" on the new side, or the old side when the hunk only removes.
        var lines: String {
            let (start, count) = newCount > 0 ? (newStart, newCount) : (oldStart, oldCount)
            if count <= 1 { return String(localized: "Line \(start)") }
            return String(localized: "Lines \(start)–\(start + count - 1)")
        }
    }

    var files: [FilePatch]

    static func parse(_ patch: String) -> UnifiedDiff {
        var files: [FilePatch] = []
        var current: FilePatch?
        var oldLine = 0, newLine = 0, counter = 0

        func finish() { if let current { files.append(current) } }

        // After a file's first "@@", a leading "+", "-" or space is always content: a removed
        // "-- comment" reads "--- comment" there and is not a file header.
        var inHunk = false

        for raw in patch.split(omittingEmptySubsequences: false, whereSeparator: { $0 == "\n" || $0 == "\r\n" }).map(String.init) {
            if raw.hasPrefix("diff --git ") {
                finish()
                inHunk = false
                current = FilePatch(path: headerPath(String(raw.dropFirst("diff --git ".count))), lines: [], added: 0, removed: 0, isBinary: false)
                continue
            }
            guard current != nil else { continue }
            counter += 1
            if raw.hasPrefix("@@") {
                inHunk = true
                let hunk = Hunk.parse(raw)
                oldLine = hunk?.oldStart ?? 0
                newLine = hunk?.newStart ?? 0
                current?.lines.append(Line(id: counter, kind: .hunk, text: raw, oldNumber: nil, newNumber: nil))
                continue
            }
            guard inHunk else {
                if let meta = readHeader(raw, into: &current!) {
                    current?.lines.append(Line(id: counter, kind: .meta, text: meta, oldNumber: nil, newNumber: nil))
                }
                continue
            }
            // By scalar: a combining mark after the sign would otherwise hide it.
            let text = String(raw.unicodeScalars.dropFirst())
            switch raw.unicodeScalars.first {
            case "+":
                current?.lines.append(Line(id: counter, kind: .added, text: text, oldNumber: nil, newNumber: newLine))
                current?.added += 1
                newLine += 1
            case "-":
                current?.lines.append(Line(id: counter, kind: .removed, text: text, oldNumber: oldLine, newNumber: nil))
                current?.removed += 1
                oldLine += 1
            case " ":
                current?.lines.append(Line(id: counter, kind: .context, text: text, oldNumber: oldLine, newNumber: newLine))
                oldLine += 1
                newLine += 1
            case "\\":
                current?.lines.append(Line(id: counter, kind: .meta, text: raw, oldNumber: nil, newNumber: nil))
            default:
                break
            }
        }
        finish()
        return UnifiedDiff(files: files.map { file in
            var file = file
            file.lines = markWordChanges(file.lines)
            return file
        })
    }

    /// Reads one line between "diff --git" and the first hunk. Returns text only for a line worth showing as a row.
    private static func readHeader(_ raw: String, into file: inout FilePatch) -> String? {
        func value(_ prefix: String) -> String? { raw.hasPrefix(prefix) ? String(raw.dropFirst(prefix.count)) : nil }
        if let target = value("+++ ").map(fileName) {
            if target != "/dev/null" { file.path = strip("b/", target) }
        } else if let source = value("--- ").map(fileName) {
            // The path of a deleted file; "+++" replaces it for every other.
            if source != "/dev/null" { file.path = strip("a/", source) }
        } else if raw.hasPrefix("new file") {
            file.status = .added
        } else if raw.hasPrefix("deleted file") {
            file.status = .deleted
        } else if let source = value("rename from ") {
            file.status = .renamed
            file.oldPath = fileName(source)
        } else if let target = value("rename to ") {
            file.path = fileName(target)
        } else if raw.hasPrefix("Binary files") || raw.hasPrefix("GIT binary patch") {
            file.isBinary = true
        } else if raw.hasPrefix("old mode") || raw.hasPrefix("new mode") {
            return raw
        }
        return nil
    }

    private static func strip(_ prefix: String, _ path: String) -> String {
        path.hasPrefix(prefix) ? String(path.dropFirst(prefix.count)) : path
    }

    /// The path in "a/x b/x", for files with no "+++" line: binary files and mode changes.
    private static func headerPath(_ header: String) -> String {
        if header.hasSuffix("\""), let open = header.range(of: " \"", options: .backwards) {
            return strip("b/", fileName(String(header[open.lowerBound...].dropFirst())))
        }
        // Both halves name the same file unless it was renamed, which "rename to" settles.
        let characters = Array(header)
        let half = characters.count / 2
        if characters.count % 2 == 1, characters[half] == " " {
            let old = strip("a/", String(characters[..<half])), new = strip("b/", String(characters[(half + 1)...]))
            if old == new { return new }
        }
        return header.components(separatedBy: " b/").last ?? header
    }

    /// Git ends a name containing spaces with a tab, and quotes one with special characters, writing its bytes in octal.
    static func fileName(_ raw: String) -> String {
        guard raw.hasPrefix("\"") else { return raw.hasSuffix("\t") ? String(raw.dropLast()) : raw }
        let source = Array(raw.utf8)
        var bytes: [UInt8] = []
        var index = 1
        while index < source.count, source[index] != UInt8(ascii: "\"") {
            guard source[index] == UInt8(ascii: "\\"), index + 1 < source.count else { bytes.append(source[index]); index += 1; continue }
            let digits = source[(index + 1)...].prefix(3).prefix { (UInt8(ascii: "0")...UInt8(ascii: "7")).contains($0) }
            if digits.count == 3 {
                bytes.append(UInt8(truncatingIfNeeded: digits.reduce(0) { $0 * 8 + Int($1 - UInt8(ascii: "0")) }))
                index += 4
                continue
            }
            let escapes: [UInt8: UInt8] = [UInt8(ascii: "a"): 7, UInt8(ascii: "b"): 8, UInt8(ascii: "t"): 9, UInt8(ascii: "n"): 10,
                                           UInt8(ascii: "v"): 11, UInt8(ascii: "f"): 12, UInt8(ascii: "r"): 13]
            bytes.append(escapes[source[index + 1]] ?? source[index + 1])
            index += 2
        }
        return String(decoding: bytes, as: UTF8.self)
    }

    /*
     * Pairs each run of removed lines with the run of added lines after it,
     * line by line, and marks the words that differ. Lines too different to
     * compare usefully (or too long) are left plain: a fully highlighted line
     * says nothing the colour of the line doesn't already.
     */
    static func markWordChanges(_ lines: [Line]) -> [Line] {
        var lines = lines
        var index = 0
        while index < lines.count {
            guard lines[index].kind == .removed else { index += 1; continue }
            let removedStart = index
            while index < lines.count, lines[index].kind == .removed { index += 1 }
            let addedStart = index
            while index < lines.count, lines[index].kind == .added { index += 1 }
            // Pair each removed line with the next added line that is mostly the
            // same, keeping order. Position alone pairs unrelated lines when a
            // change inserts or drops lines in the middle.
            var nextAdded = addedStart
            for old in removedStart..<addedStart {
                guard let new = (nextAdded..<index).first(where: { similar(lines[old].text, lines[$0].text) }) else { continue }
                nextAdded = new + 1
                guard let (oldRanges, newRanges) = wordDiff(lines[old].text, lines[new].text) else { continue }
                lines[old].changed = oldRanges
                lines[new].changed = newRanges
            }
        }
        return lines
    }

    /// Whether two lines share at least half their words.
    static func similar(_ old: String, _ new: String) -> Bool {
        let a = tokens(old).map(\.text).filter { !$0.allSatisfy(\.isWhitespace) }
        let b = tokens(new).map(\.text).filter { !$0.allSatisfy(\.isWhitespace) }
        guard !a.isEmpty, !b.isEmpty else { return false }
        let removed = b.difference(from: a).removals.count
        return (a.count - removed) * 2 >= max(a.count, b.count)
    }

    /// Changed ranges in each line, or nil when the lines share too little.
    static func wordDiff(_ old: String, _ new: String) -> ([Range<Int>], [Range<Int>])? {
        guard old.utf16.count < 600, new.utf16.count < 600 else { return nil }
        let a = tokens(old), b = tokens(new)
        let difference = b.map(\.text).difference(from: a.map(\.text))
        var removedIdx = Set<Int>(), insertedIdx = Set<Int>()
        for change in difference {
            switch change {
            case .remove(let offset, _, _): removedIdx.insert(offset)
            case .insert(let offset, _, _): insertedIdx.insert(offset)
            }
        }
        let unchanged = a.count - removedIdx.count
        guard unchanged * 2 >= max(a.count, b.count), !removedIdx.isEmpty || !insertedIdx.isEmpty else { return nil }
        func merge(_ toks: [Token], _ picked: Set<Int>) -> [Range<Int>] {
            var ranges: [Range<Int>] = []
            for i in picked.sorted() where !toks[i].text.allSatisfy(\.isWhitespace) {
                let r = toks[i].range
                if let last = ranges.last, last.upperBound >= r.lowerBound - 1 { ranges[ranges.count - 1] = last.lowerBound..<r.upperBound }
                else { ranges.append(r) }
            }
            return ranges
        }
        return (merge(a, removedIdx), merge(b, insertedIdx))
    }

    struct Token { let text: String; let range: Range<Int> }

    /// Words, runs of spaces, and single punctuation characters, with UTF-16 offsets.
    static func tokens(_ text: String) -> [Token] {
        var result: [Token] = []
        var current = "", start = 0, offset = 0, kind = 0
        func flush() { if !current.isEmpty { result.append(Token(text: current, range: start..<offset)) }; current = "" }
        for character in text {
            let k = character.isLetter || character.isNumber || character == "_" ? 1 : character.isWhitespace ? 2 : 3
            if k != kind || k == 3 { flush(); start = offset; kind = k }
            current.append(character)
            offset += character.utf16.count
        }
        flush()
        return result
    }
}
