import Foundation
import Testing
import UserNotifications
@testable import Capsule

/// iOS redraws the app's snapshot when it hears a tap was dealt with, and stops an app that says so
/// from another thread.
@Suite("Tapping a notification", .serialized)
@MainActor
struct NotificationTapTests {
    private let appDelegate = UNUserNotificationCenter.current().delegate

    private func notifier() -> Notifier {
        let notifier = Notifier()
        UNUserNotificationCenter.current().delegate = appDelegate
        notifier.deliver = { _ in }
        return notifier
    }

    /// iOS alone makes these, so they come from the factories it uses itself.
    private func response(_ action: String, info: [String: String]) throws -> UNNotificationResponse {
        let content = UNMutableNotificationContent()
        content.userInfo = info
        let request = UNNotificationRequest(identifier: "tapped", content: content, trigger: nil)
        let makeNotification = NSSelectorFromString("notificationWithRequest:date:")
        let makeResponse = NSSelectorFromString("responseWithNotification:actionIdentifier:")
        try #require(UNNotification.responds(to: makeNotification))
        try #require(UNNotificationResponse.responds(to: makeResponse))
        let notification = (UNNotification.self as AnyObject).perform(makeNotification, with: request, with: Date.now)?.takeUnretainedValue()
        let made = (UNNotificationResponse.self as AnyObject).perform(makeResponse, with: try #require(notification), with: action)?.takeUnretainedValue()
        return try #require(made as? UNNotificationResponse)
    }

    /// Whether iOS was told on the main thread that the tap was dealt with.
    private func tap(_ response: UNNotificationResponse, on delegate: any UNUserNotificationCenterDelegate) async -> Bool {
        await withCheckedContinuation { told in
            delegate.userNotificationCenter?(.current(), didReceive: response, withCompletionHandler: { @Sendable in
                told.resume(returning: Thread.isMainThread)
            })
        }
    }

    @Test func openingAConversationReportsBackOnTheMainThread() async throws {
        let notifier = notifier()
        let host = UUID()
        var opened: [String] = []
        notifier.onOpenThread = { thread, from in opened.append("\(thread) \(from == host)") }
        let tapped = try response(UNNotificationDefaultActionIdentifier, info: [Notifier.threadKey: "t", Notifier.hostKey: host.uuidString])
        #expect(await tap(tapped, on: notifier))
        #expect(opened == ["t true"])
    }

    @Test(arguments: [true, false]) func answeringAnApprovalReportsBackOnTheMainThread(allow: Bool) async throws {
        let notifier = notifier()
        var answers: [String] = []
        notifier.onApprovalAction = { approval, decision, _ in
            // The computer takes a moment to confirm.
            try? await Task.sleep(for: .milliseconds(20))
            answers.append("\(approval) \(decision == .once)")
            return true
        }
        let tapped = try response(allow ? Notifier.allowAction : Notifier.denyAction, info: [Notifier.approvalKey: "a", Notifier.threadKey: "t"])
        #expect(await tap(tapped, on: notifier))
        #expect(answers == ["a \(allow)"])
    }

    @Test func aNotificationAboutNoConversationStillReportsBack() async throws {
        let tapped = try response(UNNotificationDefaultActionIdentifier, info: [:])
        #expect(await tap(tapped, on: notifier()))
    }
}
