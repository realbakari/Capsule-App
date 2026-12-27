import ImageIO
import SwiftUI
import UIKit
import UniformTypeIdentifiers

/*
 * "Capsule" in the share sheet. Collects the text, link, photos and text files, keeps
 * them for the app, and says where they'll show up. Nothing leaves the
 * phone here: the app sends them to your computer once you pick a project.
 */
final class ShareViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        let model = ShareModel(context: extensionContext)
        let host = UIHostingController(rootView: ShareView(model: model))
        addChild(host)
        host.view.frame = view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(host.view)
        host.didMove(toParent: self)
        Task { await model.load() }
    }
}

@Observable
final class ShareModel {
    enum State: Equatable { case loading, ready, saved, failed(String) }

    var state: State = .loading
    var text = ""
    var url: String?
    var images: [PhotoReducer.Photo] = []
    var files: [(name: String, data: Data)] = []
    /// A file among several that can't come along.
    var note: String?
    /// Saving didn't work. The form stays, so what was typed isn't lost.
    var saveError: String?

    private weak var context: NSExtensionContext?

    init(context: NSExtensionContext?) { self.context = context }

    func load() async {
        let providers = (context?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
        var texts: [String] = [], problem: String?
        for provider in providers {
            // First: a file in the Files app also calls itself a link and, if it's text, a piece of text.
            if provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier),
               !provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
                guard files.count < SharedInbox.maxFiles else { continue }
                switch await Self.file(from: provider) {
                case .success(let file): files.append(file)
                case .failure(let why): problem = why.text
                }
            } else if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier),
               let value = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier),
               let link = value as? URL, link.scheme == "http" || link.scheme == "https" {
                url = link.absoluteString
            } else if provider.hasItemConformingToTypeIdentifier(UTType.image.identifier), images.count < SharedInbox.maxImages {
                if let image = await Self.image(from: provider) { images.append(image) }
            } else if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
                      let value = try? await provider.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String {
                texts.append(value)
            }
        }
        text = texts.joined(separator: "\n\n")
        note = problem
        state = text.isEmpty && url == nil && images.isEmpty && files.isEmpty
            ? .failed(problem ?? String(localized: "There's nothing here Capsule can use.")) : .ready
    }

    func save() {
        saveError = nil
        let photos = images.map(\.jpeg)
        do {
            _ = try SharedInbox.save(text: text, url: url, images: photos, files: files)
            state = .saved
        } catch {
            saveError = String(localized: "Couldn't save this for Capsule. Try again.")
        }
    }

    func finish() { context?.completeRequest(returningItems: nil) }

    func cancel() { context?.cancelRequest(withError: CocoaError(.userCancelled)) }

    private struct Refusal: Error { let text: String }

    /// A PDF, or a file of text whatever it's called: that's all the computer takes from a phone.
    private static func file(from provider: NSItemProvider) async -> Result<(name: String, data: Data), Refusal> {
        let unusable = Refusal(text: String(localized: "Capsule can take text, links, photos, PDFs and text files."))
        let types = provider.registeredTypeIdentifiers.filter { UTType($0)?.conforms(to: .fileURL) == false }
        guard let type = types.first else { return .failure(unusable) }
        return await withCheckedContinuation { continuation in
            provider.loadFileRepresentation(forTypeIdentifier: type) { url, _ in
                guard let url, let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize else { continuation.resume(returning: .failure(unusable)); return }
                // Before reading it: an extension has little memory.
                guard size <= SharedInbox.maxFileSize else {
                    continuation.resume(returning: .failure(Refusal(text: String(localized: "That file is over 3 MB."))))
                    return
                }
                guard let data = try? Data(contentsOf: url), !data.isEmpty, SharedInbox.isPDF(data) || String(data: data, encoding: .utf8) != nil else {
                    continuation.resume(returning: .failure(unusable))
                    return
                }
                continuation.resume(returning: .success((url.lastPathComponent, data)))
            }
        }
    }

    /// Reduced while it's read from its file: an extension has too little memory for a full-size photo.
    private static func image(from provider: NSItemProvider) async -> PhotoReducer.Photo? {
        let copy: URL? = await withCheckedContinuation { continuation in
            provider.loadFileRepresentation(forTypeIdentifier: UTType.image.identifier) { url, _ in
                // The system's own copy goes when this returns.
                let kept = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
                continuation.resume(returning: url.flatMap { (try? FileManager.default.copyItem(at: $0, to: kept)) == nil ? nil : kept })
            }
        }
        guard let copy else { return nil }
        defer { try? FileManager.default.removeItem(at: copy) }
        return await PhotoReducer.shared.reduce(contentsOf: copy)
    }
}

struct ShareView: View {
    @Bindable var model: ShareModel

    var body: some View {
        NavigationStack {
            Form {
                switch model.state {
                case .loading:
                    ProgressView().frame(maxWidth: .infinity)
                case .failed(let message):
                    Text(message).foregroundStyle(.secondary)
                case .ready, .saved:
                    if let error = model.saveError {
                        Section { Label(error, systemImage: "exclamationmark.triangle") }
                    }
                    Section {
                        TextField("Message", text: $model.text, axis: .vertical).lineLimit(3...10)
                        if let url = model.url {
                            Text(verbatim: url).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                        }
                        ForEach(model.files.indices, id: \.self) { index in
                            Label { Text(verbatim: model.files[index].name).lineLimit(1).truncationMode(.middle) } icon: { Image(systemName: "doc.text") }
                                .font(.footnote).foregroundStyle(.secondary)
                        }
                        if let note = model.note { Text(note).font(.footnote).foregroundStyle(.secondary) }
                        if !model.images.isEmpty {
                            ScrollView(.horizontal) {
                                HStack(spacing: 8) {
                                    ForEach(model.images.indices, id: \.self) { index in
                                        Image(uiImage: model.images[index].preview ?? UIImage()).resizable().scaledToFill()
                                            .frame(width: 64, height: 64).clipShape(.rect(cornerRadius: 10))
                                            .accessibilityLabel(Text("Photo \(index + 1)"))
                                    }
                                }
                            }
                        }
                    } footer: {
                        if model.state == .saved {
                            Label("Open Capsule to choose a project and start the conversation.", systemImage: "checkmark.circle.fill")
                                .foregroundStyle(Color("Primary"))
                        } else {
                            Text("Capsule keeps this on your phone until you open the app, pick a project and start the conversation. Nothing is sent until then.")
                        }
                    }
                }
            }
            .navigationTitle("New conversation")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    if model.state != .saved { Button("Cancel") { model.cancel() } }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if model.state == .saved {
                        Button("Done") { model.finish() }
                    } else {
                        Button("Save") { model.save() }.disabled(model.state != .ready)
                    }
                }
            }
        }
        .tint(Color("Primary"))
    }
}
