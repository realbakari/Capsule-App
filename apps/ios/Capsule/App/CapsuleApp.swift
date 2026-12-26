import BackgroundTasks
import SwiftUI

@main
struct CapsuleApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @State private var workspace: Workspace
    @Environment(\.scenePhase) private var scenePhase

    init() {
        let workspace = Workspace()
        // Here, not in a view: iOS starts the app without one to answer from the Lock Screen.
        workspace.installHandlers()
        _workspace = State(initialValue: workspace)
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(workspace)
                .modifier(ThemeOverride())
                .onOpenURL { url in Router.shared.open(url) }
        }
        .onChange(of: scenePhase) { _, phase in
            switch phase {
            case .active:
                workspace.enterForeground()
                Router.shared.offerShare(in: workspace)
            case .background:
                workspace.setForeground(false)
                Router.shared.postponedShares = []
                workspace.noteAway()
                BackgroundRefresh.schedule()
                if !workspace.isSample { QuickActions.update(threads: workspace.threads) }
                Task { await workspace.enterBackground() }
            default:
                break
            }
        }
        // iPad: a thread in a window of its own, from a row's Open in New Window.
        WindowGroup("Conversation", id: "thread", for: String.self) { $threadID in
            if let threadID {
                NavigationStack { ThreadView(threadID: threadID).id(threadID) }
                    .environment(workspace)
                    .modifier(ThemeOverride())
                    .tint(Color.textPrimary)
            }
        }
        .backgroundTask(.appRefresh(BackgroundRefresh.identifier)) {
            BackgroundRefresh.schedule()
            await workspace.backgroundCheck()
        }
    }
}

/// Pairing links opened from the camera, a message, or a QR code.
@Observable
final class Router {
    static let shared = Router()
    var pendingLink: String?
    var pendingThreadLink: URL?
    /// A thread a notification asked for, and its computer. Waits for a window to show it.
    var pendingThread: ThreadRequest?
    var pendingShare: SharedItem?
    /// Kept for later: not offered again until the app has been away.
    @ObservationIgnored var postponedShares: Set<String> = []

    /// Something shared from another app: when Capsule comes on screen, and again when the one before it is done with.
    /// It waits until there's a computer to start it on.
    func offerShare(in workspace: Workspace) {
        guard pendingShare == nil, !workspace.hosts.isEmpty, !workspace.isSample else { return }
        pendingShare = SharedInbox.next(skipping: postponedShares)
    }

    func open(_ url: URL) {
        if url.scheme == "capsule", url.host == "thread" {
            pendingThreadLink = url
        } else {
            pendingLink = url.absoluteString
        }
    }
}

struct ThreadRequest: Equatable {
    let threadID: String
    let hostID: UUID?
}

nonisolated enum BackgroundRefresh {
    static let identifier = "dev.capsule.mobile.refresh"

    static func schedule() {
        let request = BGAppRefreshTaskRequest(identifier: identifier)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
        try? BGTaskScheduler.shared.submit(request)
    }
}

/*
 * Home Screen quick actions: touch and hold the icon for the three most
 * recently active threads. Each opens through the same thread link a copied
 * link uses.
 */
enum QuickActions {
    static func update(threads: [ChatThread]) {
        let recent = threads.filter { !$0.isArchived }.sorted { $0.updatedAt > $1.updatedAt }.prefix(3)
        UIApplication.shared.shortcutItems = recent.map { thread in
            UIApplicationShortcutItem(type: "dev.capsule.mobile.thread", localizedTitle: thread.title.isEmpty ? String(localized: "Untitled conversation") : thread.title,
                                      localizedSubtitle: nil, icon: UIApplicationShortcutIcon(systemImageName: "bubble.left"),
                                      userInfo: ["id": thread.id as NSString])
        }
    }

    static func handle(_ item: UIApplicationShortcutItem) {
        guard let id = item.userInfo?["id"] as? String,
              let url = URL(string: "capsule://thread?id=\(id.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? id)") else { return }
        Router.shared.open(url)
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        if let item = options.shortcutItem { QuickActions.handle(item) }
        let configuration = UISceneConfiguration(name: nil, sessionRole: session.role)
        configuration.delegateClass = SceneDelegate.self
        return configuration
    }
}

final class SceneDelegate: NSObject, UIWindowSceneDelegate {
    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem) async -> Bool {
        QuickActions.handle(shortcutItem)
        return true
    }
}
