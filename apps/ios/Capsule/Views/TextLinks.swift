import SwiftUI

/// Links in text someone else wrote: files open here, the web opens in the browser, and
/// anything else shows its address and stops.
extension EnvironmentValues {
    /// Whether a file named in the text can be opened from where it's shown.
    @Entry var opensFiles = false
    /// The Markdown file the text is from: a path in it starts from that file's folder.
    @Entry var document: String?
}

struct TextLinks: ViewModifier {
    /// Opens a file the text names; without it, such links do nothing.
    var openFile: ((FileRef) -> Void)? = nil
    var document: String? = nil
    @State private var stopped: (url: URL, rule: LinkRule)?

    func body(content: Content) -> some View {
        content
            .environment(\.opensFiles, openFile != nil)
            .environment(\.document, document)
            .environment(\.openURL, OpenURLAction { url in
                if let ref = FileRef(url: url) ?? document.map({ FileRef(relativeLink: url, in: $0) }) ?? FileRef(relativeLink: url) {
                    openFile?(ref)
                    return openFile == nil ? .discarded : .handled
                }
                let rule = LinkRule.of(url)
                if rule == .open { return .systemAction }
                stopped = (url, rule)
                return .handled
            })
            .alert(stopped?.rule == .onComputer ? "This address is on your computer" : "This link wasn't opened",
                   isPresented: Binding(get: { stopped != nil }, set: { if !$0 { stopped = nil } }), presenting: stopped) { link in
                Button("Copy address") { UIPasteboard.general.string = link.url.absoluteString }
                Button("OK", role: .cancel) {}
            } message: { link in
                let address = String(link.url.absoluteString.prefix(300))
                Text(link.rule == .onComputer ? "\(address)\n\nOpen it in a browser there." : "\(address)\n\nIt opens something other than a web page.")
            }
    }
}
