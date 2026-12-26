import SwiftUI

struct RootView: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(Workspace.self) private var workspace
    @Environment(\.horizontalSizeClass) private var horizontalSize
    @State private var selection: String?
    @State private var path: [String] = []
    @State private var columns = NavigationSplitViewVisibility.all
    @State private var columnsBefore: NavigationSplitViewVisibility?
    @State private var pairingLink: PairingSheetRequest?
    @State private var handledShare: String?
    /// A conversation link named a computer that isn't paired here.
    @State private var linkNotPaired = false
    private let router = Router.shared

    var body: some View {
        Group {
            if workspace.hosts.isEmpty && !workspace.isSample {
                WelcomeView()
            } else if horizontalSize == .compact {
                // iPhone: a plain stack, so every way into a thread pushes the same way.
                NavigationStack(path: $path) {
                    ThreadListView(selection: openBinding)
                        .navigationDestination(for: String.self) { id in
                            ThreadView(threadID: id).id(id)
                        }
                }
            } else {
                NavigationSplitView(columnVisibility: $columns) {
                    ThreadListView(selection: $selection)
                } detail: {
                    if let selection {
                        ThreadView(threadID: selection)
                            .id(selection)
                    } else {
                        ContentUnavailableView("Choose a conversation", systemImage: "bubble.left.and.text.bubble.right",
                                               description: Text("Conversations from your computer appear in the list."))
                            .background(Color.screen)
                    }
                }
                .navigationSplitViewStyle(.balanced)
                // An open inspector takes the sidebar's room; closing it gives it back.
                .environment(\.sidebarRoom, SidebarRoom { needed in
                    withAnimation(reduceMotion ? nil : .smooth(duration: 0.26)) {
                        // Back to how the sidebar was, hidden if you had hidden it.
                        if needed { columnsBefore = columnsBefore ?? columns; columns = .detailOnly }
                        else { columns = columnsBefore ?? .all; columnsBefore = nil }
                    }
                })
            }
        }
        .tint(Color.textPrimary)
        .onAppear {
            #if DEBUG
            // Screen checks without touch input: `-CapsuleSample YES -CapsuleOpen <thread id>`.
            if UserDefaults.standard.bool(forKey: "CapsuleSample") { workspace.startSample() }
            // `-CapsuleActivity YES` with the sample: the approval's Live Activity, for checking the Lock Screen.
            if UserDefaults.standard.bool(forKey: "CapsuleActivity") { workspace.supervise(.approval(SampleData.approval)) }
            // `-CapsuleShare YES`: a share as if it came from another app's share sheet.
            if UserDefaults.standard.bool(forKey: "CapsuleShare"),
               let item = try? SharedInbox.save(text: "Why does the hourly chart skip midnight?", url: "https://example.com/issue/42", images: []) {
                router.pendingShare = item
            }
            // `-CapsuleFixture question|visual|risky|many|working|held|limit|unanswered|interrupted|replies|empty|noprojects|links|pair|untrusted|network|offline|computers`: a state the sample doesn't reach by itself.
            if let fixture = UserDefaults.standard.string(forKey: "CapsuleFixture") {
                if fixture == "pair" {
                    workspace.showFixture("computers")
                    router.pendingLink = "capsule://pair?host=192.168.1.50&port=51102&fp=\(String(repeating: "ab", count: 32))&token=sample&name=Workshop"
                } else {
                    workspace.showFixture(fixture)
                }
            }
            if let id = UserDefaults.standard.string(forKey: "CapsuleOpen") {
                Task { try? await Task.sleep(for: .milliseconds(600)); open(id) }
            }
            #endif
        }
        .onChange(of: router.pendingThread, initial: true) { _, request in
            guard let request else { return }
            router.pendingThread = nil
            // A notification from another computer makes it the active one first.
            guard let hostID = request.hostID, hostID != workspace.activeHostID else {
                if workspace.isSample, workspace.thread(request.threadID) == nil { workspace.endSample() }
                open(request.threadID)
                return
            }
            Task { await workspace.activate(hostID); open(request.threadID) }
        }
        .onChange(of: router.pendingThreadLink, initial: true) { _, link in
            guard let link else { return }
            router.pendingThreadLink = nil
            Task {
                switch await workspace.open(threadLink: link) {
                case .thread(let id): open(id)
                case .notPaired: linkNotPaired = true
                case .notALink: break
                }
            }
        }
        .onChange(of: router.pendingLink, initial: true) { _, link in
            guard let link else { return }
            router.pendingLink = nil
            pairingLink = PairingSheetRequest(link: link)
        }
        .onChange(of: workspace.isSample) { wasSample, isSample in
            // Never carry a sample thread into a paired workspace or a later visit.
            // A thread a notification or link just opened isn't one, and stays.
            if wasSample && !isSample {
                if let last = path.last, workspace.thread(last) == nil { path = [] }
                if let selection, workspace.thread(selection) == nil { self.selection = nil }
                columns = .all
            }
        }
        .onChange(of: horizontalSize) { _, size in
            // Rotating an iPad or resizing a window keeps the open thread open.
            if size == .compact, let selection, path.isEmpty { path = [selection] }
            if size == .regular, let last = path.last { selection = last; path = [] }
        }
        .alert("This computer isn't paired", isPresented: $linkNotPaired) {
            Button("Pair") { pairingLink = PairingSheetRequest(link: nil) }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("The link opens a conversation on a computer that isn't paired with this device. Pair with it, then open the link again.")
        }
        .sheet(item: $pairingLink) { request in
            PairingView(initialLink: request.link)
        }
        .sheet(item: Bindable(router).pendingShare, onDismiss: {
            // Only a share that was started or thrown away is done with; swiping the sheet down keeps it.
            if let id = handledShare { router.postponedShares.insert(id); handledShare = nil }
            // Two things shared before opening the app are offered one after the other.
            Task { router.offerShare(in: workspace) }
        }) { item in
            NewThreadView(project: workspace.projects.count == 1 ? workspace.projects.first : nil,
                          message: item.message, files: PendingAttachment.shared(item),
                          onDiscard: { SharedInbox.remove(item.id) },
                          onKeep: { SharedInbox.rewrite(item, message: $0) }) { thread in
                SharedInbox.remove(item.id)
                open(thread.id)
            }
            .onAppear { handledShare = item.id }
        }
    }

    /// The list writes a thread id here; on iPhone that pushes it.
    private var openBinding: Binding<String?> {
        Binding(get: { path.last }, set: { id in if let id { open(id) } })
    }

    private func open(_ id: String) {
        if horizontalSize == .compact {
            if path.last != id { path = [id] }
        } else {
            selection = id
        }
    }
}

struct PairingSheetRequest: Identifiable {
    let id = UUID()
    /// Nil to scan or paste one.
    let link: String?
}

/// First launch, with enough room for larger text and compact windows.
struct WelcomeView: View {
    @Environment(Workspace.self) private var workspace
    @State private var showPairing = false

    var body: some View {
        GeometryReader { proxy in
            ScrollView {
                VStack(spacing: 0) {
                    HStack(spacing: 8) {
                        Image("Mark").resizable().scaledToFit().frame(width: 30, height: 30)
                            .accessibilityHidden(true)
                        Text("Capsule").font(.title3.weight(.semibold))
                    }
                    Spacer(minLength: 36)
                    Text("Your workspace in your pocket")
                        .font(.system(.largeTitle, design: .serif, weight: .semibold))
                        .accessibilityAddTraits(.isHeader)
                    Text("Follow your agents, review changes and approve work from your phone.")
                        .foregroundStyle(Color.textSecondary)
                        .lineSpacing(3)
                        .padding(.top, 12)
                    Spacer(minLength: 36)
                    VStack(alignment: .leading, spacing: 16) {
                        step("laptopcomputer", "Open Capsule on your computer.")
                        Divider()
                        step("gearshape", "In Settings, open Devices & access.")
                        Divider()
                        step("qrcode", "Choose Pair a phone to show the code.")
                    }
                    .multilineTextAlignment(.leading)
                    .padding(20)
                    .background(Color.card, in: .rect(cornerRadius: 26))
                    .overlay(RoundedRectangle(cornerRadius: 26).strokeBorder(Color.hairline, lineWidth: 0.5))
                    Spacer(minLength: 36)
                    Button { showPairing = true } label: {
                        Label("Pair with your computer", systemImage: "qrcode.viewfinder")
                    }
                    .buttonStyle(BrandButtonStyle())
                    Button("Try a sample workspace") { workspace.startSample() }
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Color.textSecondary)
                        .buttonStyle(ComposerButtonStyle())
                        .padding(.top, 8)
                        .accessibilityHint(Text("Explore Capsule with made-up conversations. Nothing is sent anywhere."))
                }
                .multilineTextAlignment(.center)
                .foregroundStyle(Color.textPrimary)
                .padding(.horizontal, 22)
                .padding(.vertical, 20)
                .frame(maxWidth: 480, minHeight: proxy.size.height)
                .frame(maxWidth: .infinity)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .background(Color.screen.ignoresSafeArea())
        .sheet(isPresented: $showPairing) { PairingView() }
    }

    private func step(_ symbol: String, _ text: LocalizedStringKey) -> some View {
        HStack(spacing: 16) {
            IconTile(symbol: symbol, tint: .textPrimary, size: 36)
            Text(text).font(.callout).fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// Lets a thread hide the sidebar while its inspector column is open.
struct SidebarRoom {
    let set: (Bool) -> Void
    func callAsFunction(_ needed: Bool) { set(needed) }
}

extension EnvironmentValues {
    @Entry var sidebarRoom: SidebarRoom? = nil
}
