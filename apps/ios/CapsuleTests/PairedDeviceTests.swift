import Foundation
import Network
import Testing
import UIKit
@testable import Capsule

private let noon = "2026-01-01T12:00:00.000Z"
private func said(_ id: String, _ role: ChatMessage.Role = .user, at: String = noon, run: String? = nil) -> ChatMessage {
    ChatMessage(id: id, sessionId: "s", role: role, content: id, runId: run, createdAt: at)
}
private func time(_ minute: Int) -> String { String(format: "2026-01-01T12:%02d:00.000Z", minute) }
private func messages(_ minutes: Range<Int>) -> [ChatMessage] { minutes.map { said("m\($0)", at: time($0)) } }

/// A computer on this device that accepts the phone and says `ready`.
private nonisolated final class ReadyComputer: Sendable {
    let port: Int
    private let listener: NWListener

    init(ready: String) async throws {
        let parameters = NWParameters.tcp
        parameters.requiredInterfaceType = .loopback
        parameters.defaultProtocolStack.applicationProtocols.insert(NWProtocolWebSocket.Options(), at: 0)
        let listener = try NWListener(using: parameters)
        let (states, changed) = AsyncStream.makeStream(of: NWListener.State.self)
        listener.stateUpdateHandler = { changed.yield($0) }
        listener.newConnectionHandler = { phone in
            phone.start(queue: .global())
            phone.receiveMessage { _, _, _, _ in
                let text = NWConnection.ContentContext(identifier: "ready", metadata: [NWProtocolWebSocket.Metadata(opcode: .text)])
                phone.send(content: Data(ready.utf8), contentContext: text, completion: .contentProcessed { _ in })
            }
        }
        listener.start(queue: .global())
        for await state in states {
            if case .ready = state { break }
            if case .failed(let error) = state { throw error }
        }
        (self.listener, port) = (listener, Int(listener.port!.rawValue))
    }

    func stop() { listener.cancel() }
}

@Suite("One computer, several addresses", .timeLimit(.minutes(1)))
struct AddressListTests {
    private let pin = String(repeating: "ab", count: 32)
    private func host(_ address: String = "192.168.1.20", port: Int = 51102, pinned: Bool = true) -> PairedHost {
        PairedHost(id: UUID(), name: "Studio", host: address, port: port, fingerprint: pinned ? pin : nil, usesTLS: false, scopes: ["control"],
                   pairedAt: .now, expiresAt: .now.addingTimeInterval(3600))
    }
    private func place(_ address: String, _ port: Int = 51102) -> PairedHost.Place { .init(host: address, port: port) }

    @Test func aPairingSavedBeforeThereWereSeveralStillOpens() throws {
        var fields = try #require(try JSONSerialization.jsonObject(with: JSONEncoder().encode(host())) as? [String: Any])
        fields["typed"] = nil
        fields["known"] = nil
        let old = try JSONDecoder().decode(PairedHost.self, from: JSONSerialization.data(withJSONObject: fields))
        #expect(old.places == [place("192.168.1.20")])
    }

    @Test func theOneThatWorkedComesFirstAndTheOthersStay() {
        var computer = host()
        computer.typed = place("100.64.0.7")
        computer.reached(at: place("10.0.0.5"), reports: [place("10.0.0.5"), place("172.16.0.2")])
        #expect(computer.places == [place("10.0.0.5"), place("100.64.0.7"), place("172.16.0.2"), place("192.168.1.20")])
        // Home again: the address typed for being away is still there.
        computer.reached(at: place("192.168.1.20"))
        #expect(computer.places.first == place("192.168.1.20"))
        #expect(computer.places.contains(place("100.64.0.7")))
    }

    @Test func fewAreKeptAndOnlyRealOnes() {
        var computer = host()
        computer.learn((1...9).map { place("10.0.0.\($0)") } + [place("a:b"), place("10.0.1.1", 0)])
        #expect(computer.places.count == 5)
        #expect(computer.places.last == place("10.0.0.4"))
    }

    @Test func withoutACertificateOnlyItsOwnAddressIsTried() {
        var computer = host(pinned: false)
        computer.learn([place("10.0.0.5")])
        #expect(computer.places == [place("192.168.1.20")])
    }

    @Test func theRelayIsLastAtHomeAndFirstAway() {
        let relay = place(String(repeating: "0a", count: 20) + ".relay.example", 443)
        var computer = host()
        computer.relay = relay
        computer.learn([place("10.0.0.5")])
        #expect(computer.places == [place("192.168.1.20"), place("10.0.0.5"), relay])
        #expect(relay.behindRelay == place(String(repeating: "0a", count: 20) + ".local", 443))
        #expect(computer.places(relayFirst: true) == [relay, place("192.168.1.20"), place("10.0.0.5")])
        // Answering there doesn't make it the computer's own address, and what it reports is still kept.
        computer.reached(at: relay, reports: [place("10.0.0.9")])
        #expect(computer.host == "192.168.1.20")
        #expect(computer.places == [place("192.168.1.20"), place("10.0.0.9"), place("10.0.0.5"), relay])
        computer.relay = nil
        #expect(computer.places(relayFirst: true).first == place("192.168.1.20"))
        // Nothing would prove who answers there.
        var unpinned = host(pinned: false)
        unpinned.relay = relay
        #expect(unpinned.places(relayFirst: true) == [place("192.168.1.20")])
    }

    @Test func pairingAgainTakesTheRelayFromTheNewCode() {
        var before = host()
        before.relay = place("old.example", 443)
        var again = host("10.0.0.5")
        #expect(again.joining([before]).0.relay == nil)
        again.relay = place("new.example", 443)
        #expect(again.joining([before]).0.relay == place("new.example", 443))
    }

    @Test func aSilentAddressGivesWayToOneThatAnswers() async throws {
        let computer = try await ReadyComputer(ready: #"{"type":"ready","protocol":3,"scopes":["control"],"addresses":["10.1.2.3"],"port":51102,"uploads":["application/pdf"]}"#)
        defer { computer.stop() }
        // Nothing listens on port 1.
        var paired = host("127.0.0.1", port: 1)
        paired.typed = place("127.0.0.1", computer.port)
        let connection = Connection(host: paired, token: "t")
        let started = ContinuousClock.now
        await connection.start()
        var reached: PairedHost.Place?, reports: [PairedHost.Place] = [], uploads: [String]?, waited = false
        for await signal in connection.signals {
            switch signal {
            case .state(.waiting): waited = true
            case .hello(_, _, let kinds, _, _): uploads = kinds
            case .reached(let at, let more): (reached, reports) = (at, more)
            default: break
            }
            if case .state(.ready) = signal { break }
        }
        await connection.stop()
        #expect(reached == place("127.0.0.1", computer.port))
        #expect(reports == [place("10.1.2.3")])
        #expect(uploads == ["application/pdf"])
        #expect(!waited)
        #expect(ContinuousClock.now - started < .seconds(5))
    }

    @Test func pairingAgainKeepsTheTypedAddress() throws {
        var before = host()
        before.typed = place("100.64.0.7")
        var again = host("10.0.0.5")
        again.name = "Studio"
        let joined = again.joining([before]).0
        #expect(joined.id == before.id)
        #expect(joined.places.contains(place("100.64.0.7")))
    }

    @Test func aPhoneIsNamedByItsModelAndKeepsItsOwnId() {
        #expect(Pairing.modelName("iPhone17,1") == "iPhone 16 Pro")
        #expect(Pairing.modelName("iPhone99,1") == nil)
        #expect(Pairing.deviceID == Pairing.deviceID)
    }
}

@Suite("News from the computer")
@MainActor
struct ServerNewsTests {
    private func event(_ payload: [String: Any]) -> ServerEvent? { Connection.decodeEvent(name: "capsule:event:state", payload: payload) }

    @Test func messagesTakenOutAreNamed() {
        guard case .messagesRemoved(let session, let ids)? = event(["command": "messages-removed", "sessionId": "s", "messageIds": ["a", "b"]]) else {
            Issue.record("not decoded"); return
        }
        #expect(session == "s" && ids == ["a", "b"])
    }

    @Test func onlyWhatTheListsShowReadsThemAgain() {
        #expect(!ServerEvent.changesLists("update-status"))
        #expect(!ServerEvent.changesLists("clone-progress"))
        #expect(ServerEvent.changesLists("session-updated"))
        // One this version doesn't know could be about anything.
        #expect(ServerEvent.changesLists("something-new"))
        #expect(ServerEvent.changesLists(nil))
    }

    @Test func aBurstOfNewsIsReadTwiceAtMost() async {
        let reading = OneAtATime()
        var reads = 0
        let (gate, open) = AsyncStream.makeStream(of: Void.self)
        let (begun, begin) = AsyncStream.makeStream(of: Void.self)
        let (finished, done) = AsyncStream.makeStream(of: Int.self)
        func ask() {
            reading.ask {
                reads += 1
                if reads == 1 {
                    begin.yield()
                    for await _ in gate { break }
                }
                done.yield(reads)
            }
        }
        ask()
        // Only what is asked once a read has begun can be missing from it.
        for await _ in begun { break }
        for _ in 0..<20 { ask() }
        open.yield()
        for await read in finished where read == 2 { break }
        await Task.yield()
        #expect(reads == 2)
    }

    @Test func aRemovedMessageLeavesTheConversation() {
        let model = ThreadModel(threadID: "s", keeps: false)
        model.replaceMessages(MessagePage(messages: messages(0..<3), hasMore: false))
        model.remove(messages: ["m1", "unknown"])
        #expect(model.messages.map(\.id) == ["m0", "m2"])
    }

    @Test func oneRemovedWhileAwayDoesNotStayAfterReadingAgain() {
        let model = ThreadModel(threadID: "s", keeps: false)
        model.replaceMessages(MessagePage(messages: messages(0..<3), hasMore: false))
        let held = Set(model.messages.map(\.id))
        // Arrives while the page is on its way.
        model.apply(message: said("live", at: time(9)))
        model.replaceMessages(MessagePage(messages: messages(0..<2), hasMore: false), held: held)
        #expect(model.messages.map(\.id) == ["m0", "m1", "live"])
    }
}

@Suite("A question that closed elsewhere")
@MainActor
struct ClosedQuestionTests {
    private func question(_ status: String = "pending") -> Approval {
        Approval(id: "q", runId: "r", action: "Question", target: "", reason: "", status: .pending, details: .object(["questions": .array([
            .object(["id": .string("where"), "question": .string("Where?"), "allowOther": .bool(true)]),
            .object(["id": .string("key"), "question": .string("Key?"), "allowOther": .bool(true), "secret": .bool(true)]),
        ])]), createdAt: noon)
    }

    @Test func whatWasTypedGoesToTheMessageBoxButNeverASecret() {
        let model = ThreadModel(threadID: "s", keeps: false)
        model.draft = "Already here"
        let photo = PendingAttachment(name: "a.jpg", mimeType: "image/jpeg", data: Data([1]))
        model.answersInProgress["q"] = .init(index: 0, drafts: ["where": .init(other: "In the west wing", photos: [photo]), "key": .init(other: "hunter2")])
        model.keepAnswer(to: question())
        #expect(model.draft == "Already here\n\nIn the west wing")
        #expect(model.attachments.map(\.name) == ["a.jpg"])
        #expect(model.attachments[0].waiting)
        #expect(model.sendError != nil)
        #expect(model.answersInProgress.isEmpty)
        model.draft = ""
    }

    @Test func nothingTypedLeavesTheBoxAlone() {
        let model = ThreadModel(threadID: "s", keeps: false)
        model.answersInProgress["q"] = .init(index: 0, drafts: ["key": .init(other: "hunter2")])
        model.keepAnswer(to: question())
        #expect(model.draft.isEmpty && model.sendError == nil && model.answersInProgress.isEmpty)
    }
}

@Suite("Files for the computer")
@MainActor
struct FileRuleTests {
    @Test func anAgentCapsuleRunsItselfTakesLess() {
        let workspace = Workspace(preview: true)
        let size = 2 * 1024 * 1024 + 1
        #expect(workspace.refusal(size: size, mimeType: "text/plain", direct: true) != nil)
        #expect(workspace.refusal(size: size, mimeType: "text/plain", direct: false) == nil)
        // Pictures are made to fit on the computer.
        #expect(workspace.refusal(size: size, mimeType: "image/jpeg", direct: true) == nil)
        #expect(workspace.refusal(size: SharedInbox.maxFileSize + 1, mimeType: "text/plain", direct: false) != nil)
    }

    @Test func aPDFIsKnownByItsHeader() {
        #expect(PastedFiles.mimeType("Plan.PDF") == "application/pdf")
        #expect(SharedInbox.isPDF(Data("%PDF-1.7".utf8)))
        #expect(SharedInbox.isPDF(Data([0xEF, 0xBB, 0xBF]) + Data("%PDF-1.4".utf8)))
        #expect(!SharedInbox.isPDF(Data("A note about %PDF".utf8)))
    }

    @Test func aPhotoIsReducedWithAPreview() async throws {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let big = UIGraphicsImageRenderer(size: CGSize(width: 3000, height: 1500), format: format).jpegData(withCompressionQuality: 0.8) { $0.fill(CGRect(x: 0, y: 0, width: 3000, height: 1500)) }
        let photo = try #require(await PhotoReducer.shared.reduce(big))
        #expect(UIImage(data: photo.jpeg)?.size == CGSize(width: 2000, height: 1000))
        #expect(photo.preview?.size == CGSize(width: 240, height: 120))
        #expect(await PhotoReducer.shared.reduce(Data("not a picture".utf8)) == nil)
    }

    @Test func oneNotSentBeforeTheAppClosedWaitsForTheComputer() throws {
        let root = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let file = PendingAttachment(name: "a.txt", mimeType: "text/plain", data: Data("a".utf8), error: "No connection")
        DraftFiles.save([file], skill: nil, unconfirmed: nil, for: "t", in: root)
        let kept = try #require(DraftFiles.load("t", in: root).files.first)
        #expect(kept.waiting && kept.error == nil)
        #expect([kept].blockSending && ![kept].blockStarting)
    }
}

@Suite("Going to a message far back")
@MainActor
struct FarMessageTests {
    private func model() -> ThreadModel {
        let model = ThreadModel(threadID: "s", keeps: false)
        model.replaceMessages(MessagePage(messages: messages(50..<55), hasMore: true))
        return model
    }
    private func page(_ minutes: Range<Int>, more: Bool = true) -> MessagePage { MessagePage(messages: messages(minutes), hasMore: more) }
    private func rows(_ model: ThreadModel) -> [String] {
        TranscriptItem.build(messages: model.messages, runs: [:], streaming: [], hasOlder: model.hasOlder, gap: model.gap).map(\.id).filter { !$0.hasPrefix("d-") }
    }

    @Test func itOpensWithOneGapBeforeWhatWasHere() {
        let model = model()
        #expect(model.show(around: "m10", page(8..<12)))
        #expect(rows(model) == ["older", "m-m8", "m-m9", "m-m10", "m-m11", "gap", "m-m50", "m-m51", "m-m52", "m-m53", "m-m54"])
    }

    @Test func theGapFillsFromWhereTheReaderIsAndThenCloses() {
        let model = model()
        _ = model.show(around: "m10", page(8..<12))
        #expect(model.fillGap(page(9..<14)))
        #expect(model.gap == "m13")
        #expect(model.fillGap(page(11..<52)))
        #expect(model.gap == nil)
        #expect(model.messages.map(\.id) == messages(8..<55).map(\.id))
        // The marked message is gone from the computer, which sent something else.
        _ = model.show(around: "m1", page(0..<3))
        #expect(!model.fillGap(page(50..<55)))
    }

    @Test func aSecondJumpKeepsOneGap() {
        let model = model()
        _ = model.show(around: "m10", page(8..<12))
        _ = model.show(around: "m30", page(29..<32))
        #expect(model.gap == "m31")
        #expect(model.messages.map(\.id) == (messages(29..<32) + messages(50..<55)).map(\.id))
    }

    @Test func onePageBackThereIsNoGap() {
        let model = model()
        #expect(model.show(around: "m47", page(45..<51)))
        #expect(model.gap == nil)
        #expect(model.messages.map(\.id) == messages(45..<55).map(\.id))
    }

    @Test func anOlderComputerSendsItsNewestPageInstead() {
        let model = model()
        #expect(!model.show(around: "m10", page(50..<55)))
        #expect(model.gap == nil)
    }

    @Test func theTurnsAreLookedForWhereTheMessagesAre() {
        let model = model()
        _ = model.show(around: "m10", MessagePage(messages: [said("m9", at: time(9), run: "r9"), said("m10", .assistant, at: time(10), run: "r9")], hasMore: true))
        #expect(model.missingRuns()?.createdAt == "2026-01-01T12:10:00~")
        // A turn starts a moment after its message.
        #expect("2026-01-01T12:10:00.950Z" < model.missingRuns()!.createdAt)
        model.apply(older: RunPage(runs: [Run(id: "r9", sessionId: "s", status: .completed, createdAt: time(9), updatedAt: time(10))], hasMore: false))
        #expect(model.missingRuns() == nil)
    }
}

@Suite("Turning the phone")
struct HandoverTests {
    private let now = Date.now

    @Test(arguments: [true, false]) func theNewViewCarriesOnWhicheverGoesFirst(_ oldLeavesFirst: Bool) {
        var place = ThreadModel.Place()
        let old = UUID(), new = UUID()
        let taken1 = place.take(for: old, isWide: false, now: now)
        #expect(!taken1)
        place.reading = "m-1"
        place.changes = "r1"
        if oldLeavesFirst { place.leave(old, now: now) }
        let taken2 = place.take(for: new, isWide: true, now: now.addingTimeInterval(0.1))
        #expect(taken2)
        if !oldLeavesFirst { place.leave(old, now: now.addingTimeInterval(0.2)) }
        #expect(place.reading == "m-1" && place.changes == "r1")
        // And back.
        let taken3 = place.take(for: UUID(), isWide: false, now: now.addingTimeInterval(60))
        #expect(taken3)
    }

    @Test func oneLeftAndOpenedLaterStartsAtItsNewest() {
        var place = ThreadModel.Place()
        let view = UUID()
        _ = place.take(for: view, isWide: false, now: now)
        place.reading = "m-1"
        place.leave(view, now: now)
        let taken4 = place.take(for: UUID(), isWide: true, now: now.addingTimeInterval(30))
        #expect(!taken4)
        #expect(place.reading == nil)
    }

    @Test @MainActor func theOldViewLeavingDoesNotHideTheNewOne() {
        let workspace = Workspace(preview: true)
        workspace.show("t")
        workspace.show("t")
        workspace.hide("t")
        #expect(workspace.visibleThreadIDs == ["t"])
        workspace.hide("t")
        #expect(workspace.visibleThreadIDs.isEmpty)
    }
}
