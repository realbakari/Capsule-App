import AVFoundation
import Observation
import Speech
import UIKit

/*
 * The composer's microphone. Speech is transcribed on the device, never sent
 * anywhere, and the words land in the draft for you to edit and send yourself.
 *
 * The microphone tap feeds a converter into the analyzer's preferred format.
 * Volatile (in-progress) text shows as it's heard and is replaced by the
 * final text for the same stretch of audio.
 */
@Observable
final class Dictation {
    enum State: Equatable { case idle, preparing, listening, failed(String) }

    private(set) var state: State = .idle {
        // Nobody touches the screen while speaking, and locking ends the microphone.
        didSet { if isActive != (oldValue == .preparing || oldValue == .listening) { keepAwake(isActive) } }
    }
    /// Final text so far, plus the volatile tail.
    private(set) var finalText = ""
    private(set) var volatileText = ""
    /// 0…1, for the level meter.
    private(set) var level: Float = 0

    /// iOS is still fetching the speech model for this language, which can take a while the first time.
    private(set) var isDownloading = false

    /// Only iOS Settings can change this one, so it's shown with a way there.
    nonisolated static let refused = String(localized: "Allow the microphone for Capsule in Settings to dictate.")

    var transcript: String { (finalText + volatileText).trimmingCharacters(in: .whitespaces) }
    var isActive: Bool { state == .preparing || state == .listening }

    /// The message with what was heard after it.
    nonisolated static func joined(_ base: String, _ heard: String) -> String {
        guard !base.isEmpty, !heard.isEmpty else { return base + heard }
        return base + (base.last?.isWhitespace == true ? "" : " ") + heard
    }

    @ObservationIgnored private var engine: AVAudioEngine?
    @ObservationIgnored private var analyzer: SpeechAnalyzer?
    @ObservationIgnored private var input: AsyncStream<AnalyzerInput>.Continuation?
    @ObservationIgnored private var tasks: [Task<Void, Never>] = []
    /// Changes whenever dictation starts, stops or is cancelled, so a start that was waiting
    /// (for permission, a download) finds out it's no longer wanted before opening the microphone.
    @ObservationIgnored private var attempt = 0
    @ObservationIgnored private let askPermission: () async -> Bool
    @ObservationIgnored private let keepAwake: (Bool) -> Void

    init(askPermission: @escaping () async -> Bool = { await AVAudioApplication.requestRecordPermission() },
         keepAwake: @escaping (Bool) -> Void = { UIApplication.shared.isIdleTimerDisabled = $0 }) {
        self.askPermission = askPermission
        self.keepAwake = keepAwake
    }

    func start() async {
        guard !isActive else { return }
        attempt += 1
        let mine = attempt
        finalText = ""; volatileText = ""; level = 0
        state = .preparing
        let allowed = await askPermission()
        guard mine == attempt else { return }
        guard allowed else {
            state = .failed(Self.refused)
            return
        }
        let supported = await SpeechTranscriber.supportedLocale(equivalentTo: .current)
        guard mine == attempt else { return }
        guard let locale = supported else {
            state = .failed(String(localized: "Dictation isn't available in your language on this device."))
            return
        }
        let transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [.volatileResults], attributeOptions: [])
        do {
            if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
                isDownloading = true
                defer { isDownloading = false }
                try await request.downloadAndInstall()
            }
            let best = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber])
            // Nothing below waits until the microphone is running, so this is the last point to back out.
            guard mine == attempt else { return }
            guard let format = best else { throw DictationError.noFormat }
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.record, mode: .measurement, options: .duckOthers)
            try session.setActive(true, options: .notifyOthersOnDeactivation)

            let (stream, continuation) = AsyncStream.makeStream(of: AnalyzerInput.self)
            input = continuation
            let analyzer = SpeechAnalyzer(modules: [transcriber])
            self.analyzer = analyzer

            tasks.append(Task { [weak self] in
                do {
                    for try await result in transcriber.results {
                        // Not by attempt: the last words arrive while stopping.
                        guard let self, self.analyzer === analyzer else { return }
                        let text = String(result.text.characters)
                        if result.isFinal {
                            self.finalText += text
                            self.volatileText = ""
                        } else {
                            self.volatileText = text
                        }
                    }
                } catch {
                    self?.recogniserFailed(attempt: mine)
                }
            })
            // A call or another app took the microphone: keep what was heard and let go of it.
            tasks.append(Task { [weak self] in
                let interruptions = NotificationCenter.default.notifications(named: AVAudioSession.interruptionNotification)
                    .compactMap { $0.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt }
                for await kind in interruptions where kind == AVAudioSession.InterruptionType.began.rawValue {
                    guard let self, mine == self.attempt else { return }
                    Task { await self.stop() }
                    return
                }
            })

            let engine = AVAudioEngine()
            let node = engine.inputNode
            let micFormat = node.outputFormat(forBus: 0)
            // No input (another app holds the mic, a call): a zero-rate tap would abort.
            guard micFormat.sampleRate > 0, micFormat.channelCount > 0,
                  let converter = AVAudioConverter(from: micFormat, to: format) else { throw DictationError.noFormat }
            let meter: @Sendable (Float) -> Void = { [weak self] level in
                Task { @MainActor in self?.level = level }
            }
            node.installTap(onBus: 0, bufferSize: 4096, format: micFormat,
                            block: Self.tap(converter: converter, format: format, into: continuation, meter: meter))
            // Kept first, so a failure from here on stops it.
            self.engine = engine
            // Headphones came or went: iOS stops the engine and the tap no longer fits the new microphone.
            // Keep what was heard rather than look like it's still listening.
            tasks.append(Task { [weak self, weak engine] in
                for await _ in NotificationCenter.default.notifications(named: .AVAudioEngineConfigurationChange).map({ _ in () }) {
                    guard let self, let engine, mine == self.attempt else { return }
                    guard self.engine === engine, !engine.isRunning, self.state == .listening else { continue }
                    Task { await self.stop() }
                    return
                }
            })
            engine.prepare()
            try engine.start()
            try await analyzer.start(inputSequence: stream)
            guard mine == attempt else { return }
            state = .listening
            // It can change while the recogniser is starting, too.
            if !engine.isRunning { await stop() }
        } catch {
            guard mine == attempt else { return }
            teardown()
            state = .failed(String(localized: "Dictation couldn't start. Try the keyboard's microphone instead."))
        }
    }

    /// The recogniser gave up midway. The microphone goes off with it; what was heard stays.
    func recogniserFailed(attempt failed: Int? = nil) {
        guard isActive, failed ?? attempt == attempt else { return }
        attempt += 1
        if !volatileText.isEmpty { finalText += volatileText; volatileText = "" }
        let old = analyzer
        teardown()
        Task { await old?.cancelAndFinishNow() }
        state = .failed(String(localized: "Dictation stopped. What was heard is in the message box."))
    }

    /// Stops listening and keeps what was heard.
    func stop() async {
        guard isActive else { return }
        attempt += 1
        let mine = attempt
        engine?.inputNode.removeTap(onBus: 0)
        engine?.stop()
        input?.finish()
        try? await analyzer?.finalizeAndFinishThroughEndOfInput()
        guard mine == attempt else { return }
        if !volatileText.isEmpty { finalText += volatileText; volatileText = "" }
        teardown()
        state = .idle
    }

    func cancel() {
        attempt += 1
        engine?.inputNode.removeTap(onBus: 0)
        engine?.stop()
        input?.finish()
        Task { [analyzer] in await analyzer?.cancelAndFinishNow() }
        teardown()
        finalText = ""; volatileText = ""
        state = .idle
    }

    private func teardown() {
        tasks.forEach { $0.cancel() }
        tasks = []
        if let engine {
            engine.inputNode.removeTap(onBus: 0)
            engine.stop()
        }
        input?.finish()
        engine = nil; analyzer = nil; input = nil; level = 0
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    enum DictationError: Error { case noFormat }

    /// The microphone tap, built outside the main actor. Audio calls it on its own
    /// thread; a closure written inside `start()` would be main-actor isolated and
    /// stop the app on the first buffer.
    nonisolated private static func tap(converter: AVAudioConverter, format: AVAudioFormat,
                                        into continuation: AsyncStream<AnalyzerInput>.Continuation,
                                        meter: @escaping @Sendable (Float) -> Void) -> AVAudioNodeTapBlock {
        return { buffer, _ in
            meter(rms(buffer))
            guard let converted = convert(buffer, with: converter, to: format) else { return }
            continuation.yield(AnalyzerInput(buffer: converted))
        }
    }

    nonisolated private static func convert(_ buffer: AVAudioPCMBuffer, with converter: AVAudioConverter, to format: AVAudioFormat) -> AVAudioPCMBuffer? {
        let ratio = format.sampleRate / buffer.format.sampleRate
        let capacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 1
        guard let output = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: capacity) else { return nil }
        nonisolated(unsafe) var supplied = false
        var error: NSError?
        converter.convert(to: output, error: &error) { _, status in
            if supplied { status.pointee = .noDataNow; return nil }
            supplied = true
            status.pointee = .haveData
            return buffer
        }
        return error == nil && output.frameLength > 0 ? output : nil
    }

    nonisolated private static func rms(_ buffer: AVAudioPCMBuffer) -> Float {
        guard let data = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }
        var sum: Float = 0
        for i in 0..<Int(buffer.frameLength) { sum += data[i] * data[i] }
        let rms = sqrt(sum / Float(buffer.frameLength))
        return min(1, max(0, (20 * log10(max(rms, 0.000_01)) + 50) / 50))
    }
}
