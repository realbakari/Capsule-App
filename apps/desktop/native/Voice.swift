import Foundation
import AVFoundation
import Speech

// This helper owns one bounded microphone session, not a conversational agent.
// `--dictate` captures free text for the composer, streaming partial results.
// Speech stays on this device; `--check` only reports whether that is possible.
func emit(_ value: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: value), let line = String(data: data, encoding: .utf8) {
        print(line)
        fflush(stdout)
    }
}

let limitSeconds = 300.0
let textLimit = 8000

/// Turns audio into text on this device. It reports everything heard so far each time, and last with `final`.
protocol Recognizer: AnyObject {
    var heard: (_ text: String, _ final: Bool) -> Void { get set }
    var failed: () -> Void { get set }
    /// `words` are names to expect, such as the project's files, so they are spelled as they are written.
    /// They count only when they are known before the first sound is read.
    func start(expecting words: [String])
    /// Called on the audio thread. What comes before `start` waits for it.
    func append(_ buffer: AVAudioPCMBuffer)
    func end()
}

#if compiler(>=6.2)
/// The recognizer behind the system's own dictation since macOS 26. It keeps what came before a pause.
@available(macOS 26, *)
final class SystemDictation: Recognizer {
    var heard: (String, Bool) -> Void = { _, _ in }
    var failed: () -> Void = {}
    private let transcriber: DictationTranscriber
    private let analyzer: SpeechAnalyzer
    private let format: AVAudioFormat
    private let audio: AsyncStream<AnalyzerInput>
    private let input: AsyncStream<AnalyzerInput>.Continuation
    private var converter: AVAudioConverter?

    /// The system language, when its model is already on this Mac.
    static func locale() async -> Locale? {
        guard let locale = await DictationTranscriber.supportedLocale(equivalentTo: .current) else { return nil }
        return await DictationTranscriber.installedLocales.contains { $0.identifier == locale.identifier } ? locale : nil
    }
    init?(locale: Locale) async {
        transcriber = DictationTranscriber(locale: locale, contentHints: [], transcriptionOptions: [.punctuation],
            reportingOptions: [.volatileResults, .frequentFinalization], attributeOptions: [])
        guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber]) else { return nil }
        self.format = format
        analyzer = SpeechAnalyzer(modules: [transcriber])
        (audio, input) = AsyncStream.makeStream()
    }
    func start(expecting words: [String]) {
        let context = AnalysisContext()
        context.contextualStrings[.general] = words
        Task { @MainActor in
            do {
                try await analyzer.setContext(context)
                try await analyzer.start(inputSequence: audio)
                var settled = ""
                for try await result in transcriber.results {
                    let text = settled + String(result.text.characters)
                    if result.isFinal { settled = text }
                    heard(text, false)
                }
                heard(settled, true)
            } catch { failed() }
        }
    }
    func append(_ buffer: AVAudioPCMBuffer) {
        // A microphone plugged in or out can change the format midway.
        if converter?.inputFormat != buffer.format { converter = AVAudioConverter(from: buffer.format, to: format) }
        let frames = Double(buffer.frameLength) * format.sampleRate / buffer.format.sampleRate
        guard let converter, let converted = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(frames) + 64) else { return }
        var given = false
        converter.convert(to: converted, error: nil) { _, status in
            status.pointee = given ? .noDataNow : .haveData
            defer { given = true }
            return given ? nil : buffer
        }
        if converted.frameLength > 0 { input.yield(AnalyzerInput(buffer: converted)) }
    }
    func end() {
        input.finish()
        Task { try? await analyzer.finalizeAndFinishThroughEndOfInput() }
    }
}
#else
#warning("Built with an older SDK: dictation uses the older recognizer, even on macOS 26 and later.")
#endif

/// The recognizer for older systems, and for a language only it has a model for.
final class LegacyDictation: Recognizer {
    var heard: (String, Bool) -> Void = { _, _ in }
    var failed: () -> Void = {}
    /// The system language when it can be recognized on device, and US English otherwise.
    static let recognizer: SFSpeechRecognizer? = {
        if let local = SFSpeechRecognizer(), local.supportsOnDeviceRecognition { return local }
        return SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
    }()
    static var available: Bool { recognizer?.supportsOnDeviceRecognition == true }
    private let request = SFSpeechAudioBufferRecognitionRequest()
    private var task: SFSpeechRecognitionTask?

    func start(expecting words: [String]) {
        request.contextualStrings = Array(words.prefix(100)) // As many as Apple asks for.
        request.requiresOnDeviceRecognition = true
        request.shouldReportPartialResults = true
        if #available(macOS 13, *) { request.addsPunctuation = true }
        task = Self.recognizer?.recognitionTask(with: request) { result, error in
            DispatchQueue.main.async {
                if let result { self.heard(result.bestTranscription.formattedString, result.isFinal) }
                if error != nil { self.failed() }
            }
        }
    }
    func append(_ buffer: AVAudioPCMBuffer) { request.append(buffer) }
    func end() { request.endAudio() }
}

final class Capture {
    let engine = AVAudioEngine()
    var recognizer: Recognizer?
    /// Undefined until Capsule has sent them. The microphone does not wait for them; reading what it hears does.
    var words: [String]? { didSet { read() } }
    var reading = false
    var finished = false
    var ending = false
    var latest = ""
    var lastLevel = Date.distantPast

    func finish(_ message: [String: Any]) {
        guard !finished else { return }
        finished = true
        engine.stop()
        emit(message)
        exit(0)
    }
    func end() {
        guard !finished && !ending else { return }
        guard let recognizer else { finish(["type": "cancelled"]); return }
        if words == nil { words = [] }
        ending = true
        // People let go as they say the last word, so it is heard out first.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
            self.engine.stop()
            recognizer.end()
        }
        // A recognizer can fail to deliver its last result after silence.
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { self.finish(["type": "result", "text": self.latest]) }
    }
    private func read() {
        guard let recognizer, let words, !reading else { return }
        reading = true
        recognizer.start(expecting: words)
    }
    func start(_ recognizer: Recognizer) {
        self.recognizer = recognizer
        recognizer.heard = { text, final in
            let text = String(text.prefix(textLimit))
            if text != self.latest && !self.ending { emit(["type": "partial", "text": text]) }
            self.latest = text
            if final { self.finish(["type": "result", "text": text]) }
        }
        recognizer.failed = { self.finish(["type": "error", "message": "Speech recognition stopped. Check the microphone and try again."]) }
        read()
        // The engine stops when headphones come or go. What was heard stays, and it goes on with the microphone there is now.
        NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { _ in
            guard !self.finished && !self.ending else { return }
            self.engine.inputNode.removeTap(onBus: 0)
            self.listen()
        }
        listen()
        guard !finished else { return }
        emit(["type": "listening", "limitMs": Int(limitSeconds * 1000)])
        DispatchQueue.main.asyncAfter(deadline: .now() + limitSeconds) { self.end() }
    }
    private func listen() {
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0 && format.channelCount > 0 else {
            finish(["type": "error", "settings": "microphone", "message": "No microphone is available."])
            return
        }
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
            self.recognizer?.append(buffer)
            self.meter(buffer)
        }
        engine.prepare()
        do { try engine.start() } catch { finish(["type": "error", "settings": "microphone", "message": "Could not start the microphone."]) }
    }
    // A coarse input level so the person can see the microphone hears them.
    private func meter(_ buffer: AVAudioPCMBuffer) {
        guard let samples = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return }
        var sum: Float = 0
        for index in 0..<Int(buffer.frameLength) { sum += samples[index] * samples[index] }
        let level = min(1, sqrt(sum / Float(buffer.frameLength)) * 8)
        DispatchQueue.main.async {
            guard !self.finished && !self.ending, Date().timeIntervalSince(self.lastLevel) >= 0.12 else { return }
            self.lastLevel = Date()
            emit(["type": "level", "value": (Double(level) * 100).rounded() / 100])
        }
    }
}

/// The best recognizer this Mac has a model for, or why there is none.
@MainActor func recognizer() async -> Recognizer? {
    #if compiler(>=6.2)
    if #available(macOS 26, *), let locale = await SystemDictation.locale(), let system = await SystemDictation(locale: locale) { return system }
    #endif
    guard LegacyDictation.available else { return nil }
    // Only this one asks for more than the microphone.
    let allowed = await withCheckedContinuation { reply in SFSpeechRecognizer.requestAuthorization { reply.resume(returning: $0 == .authorized) } }
    guard allowed else {
        capture.finish(["type": "error", "settings": "speech", "message": "Allow Speech Recognition for Capsule in macOS Privacy & Security settings."])
        return nil
    }
    return LegacyDictation()
}

let capture = Capture()
if CommandLine.arguments.contains("--check") {
    Task { @MainActor in
        var available = LegacyDictation.available
        #if compiler(>=6.2)
        if !available, #available(macOS 26, *) { available = await SystemDictation.locale() != nil }
        #endif
        emit(["type": "capability", "available": available])
        exit(0)
    }
    RunLoop.main.run()
}
guard CommandLine.arguments.contains("--dictate") else { exit(2) }

DispatchQueue.global().async {
    while let command = readLine() {
        DispatchQueue.main.async {
            if command == "finish" { capture.end() }
            else if command.hasPrefix("["), let words = try? JSONDecoder().decode([String].self, from: Data(command.utf8)) { capture.words = words }
            else { capture.finish(["type": "cancelled"]) }
        }
    }
    DispatchQueue.main.async { capture.finish(["type": "cancelled"]) }
}
DispatchQueue.main.asyncAfter(deadline: .now() + limitSeconds + 30) { capture.finish(["type": "error", "message": "Voice input timed out."]) }
Task { @MainActor in
    guard let recognizer = await recognizer() else {
        capture.finish(["type": "error", "settings": "dictation", "message": "On-device speech recognition is unavailable. Turn on Dictation in macOS Keyboard settings so the language downloads, then try again."])
        return
    }
    if await AVCaptureDevice.requestAccess(for: .audio) { capture.start(recognizer) }
    else { capture.finish(["type": "error", "settings": "microphone", "message": "Allow Microphone access for Capsule in macOS Privacy & Security settings."]) }
}
RunLoop.main.run()
