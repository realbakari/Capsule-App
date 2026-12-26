import SwiftUI

/// Which way a piece of text reads, from its own first letter. iOS orders the letters by itself, but
/// lines a paragraph up with the phone's language, which leaves a Hebrew reply on the wrong side of an English phone.
nonisolated enum ReadingDirection {
    /// Nil when nothing in it says: numbers, signs, code.
    static func of(_ text: String) -> LayoutDirection? {
        var inCode = false
        for scalar in text.unicodeScalars {
            // Code reads left to right whatever the sentence around it does.
            if scalar == "`" { inCode.toggle(); continue }
            guard !inCode, scalar.properties.isAlphabetic else { continue }
            return isRightToLeft(scalar.value) ? .rightToLeft : .leftToRight
        }
        return nil
    }

    private static func isRightToLeft(_ value: UInt32) -> Bool {
        switch value {
        case 0x0590...0x08FF, 0xFB1D...0xFDFF, 0xFE70...0xFEFF, 0x10800...0x10FFF, 0x1E800...0x1EFFF: true
        default: false
        }
    }
}

extension View {
    /// Lays text out from the side it starts on: the line, a list's bullet, a quote's bar.
    func reads(like text: String) -> some View { modifier(ReadsLike(direction: ReadingDirection.of(text))) }
}

private struct ReadsLike: ViewModifier {
    @Environment(\.layoutDirection) private var layout
    let direction: LayoutDirection?

    func body(content: Content) -> some View {
        content
            .multilineTextAlignment(.leading)
            .environment(\.layoutDirection, direction ?? layout)
    }
}
