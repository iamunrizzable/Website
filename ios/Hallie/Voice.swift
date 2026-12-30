import AVFoundation
import Speech

/// Talking with Hallie. What the user says is turned into words on this device only, and she reads
/// her answer out in Ava's voice. No sound is recorded or sent anywhere.
@MainActor
final class Voice: NSObject, ObservableObject, AVSpeechSynthesizerDelegate {
    @Published private(set) var listening = false
    @Published private(set) var heard = ""
    @Published private(set) var note = ""

    private let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
    private let engine = AVAudioEngine()
    private let synth = AVSpeechSynthesizer()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var quiet: Task<Void, Never>?
    private var done: ((String) -> Void)?
    private var attempt = 0

    override init() { super.init(); synth.delegate = self }

    // MARK: Hearing
    /// Listens until the user pauses, then hands over what they said.
    func listen(_ done: @escaping (String) -> Void) {
        guard !listening else { finish(); return }
        hush()
        note = ""; heard = ""; listening = true
        attempt += 1
        let mine = attempt
        Task {
            let allowed = await Self.allowed()
            guard mine == attempt else { return }
            guard allowed else { return fail("To talk to me, allow the microphone and speech recognition in Settings.") }
            guard let recognizer, recognizer.isAvailable, recognizer.supportsOnDeviceRecognition else {
                return fail("This device can't understand speech by itself right now, so I'm not listening. You can still type.")
            }
            do {
                let audio = AVAudioSession.sharedInstance()
                try audio.setCategory(.playAndRecord, mode: .default, options: [.duckOthers, .defaultToSpeaker, .allowBluetoothA2DP])
                try audio.setActive(true, options: .notifyOthersOnDeactivation)
                let input = engine.inputNode
                guard input.outputFormat(forBus: 0).sampleRate > 0 else { return fail("No microphone is available.") }
                let request = SFSpeechAudioBufferRecognitionRequest()
                request.shouldReportPartialResults = true
                request.requiresOnDeviceRecognition = true
                request.addsPunctuation = true
                self.request = request
                self.done = done
                Self.tap(input, into: request)
                engine.prepare()
                try engine.start()
                task = Self.recognize(recognizer, request) { [weak self] text, ended in
                    Task { @MainActor in self?.hear(text, ended, mine) }
                }
                wait(8)
            } catch { fail("The microphone could not start. Try again.") }
        }
    }
    private func hear(_ text: String?, _ ended: Bool, _ mine: Int) {
        guard mine == attempt, listening else { return }
        if let text, !text.isEmpty { heard = text; wait(1.6) }
        if ended { finish() }
    }
    private func wait(_ seconds: Double) {
        quiet?.cancel()
        quiet = Task {
            try? await Task.sleep(for: .seconds(seconds))
            if !Task.isCancelled { finish() }
        }
    }
    func finish() {
        guard listening else { return }
        let text = heard.trimmingCharacters(in: .whitespacesAndNewlines), then = done
        stop()
        if !text.isEmpty { then?(text) }
    }
    /// Stops listening without sending anything.
    func stop() {
        attempt += 1
        quiet?.cancel()
        listening = false
        done = nil
        guard request != nil else { return }
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        request?.endAudio()
        task?.cancel()
        request = nil; task = nil
        release()
    }
    private func fail(_ why: String) { stop(); note = why }

    // These are called back off the main thread, so they are kept apart from it.
    private nonisolated static func allowed() async -> Bool {
        let speech = await withCheckedContinuation { c in
            SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0 == .authorized) }
        }
        guard speech else { return false }
        return await AVAudioApplication.requestRecordPermission()
    }
    private nonisolated static func tap(_ input: AVAudioInputNode, into request: SFSpeechAudioBufferRecognitionRequest) {
        input.installTap(onBus: 0, bufferSize: 1024, format: input.outputFormat(forBus: 0)) { buffer, _ in request.append(buffer) }
    }
    private nonisolated static func recognize(_ recognizer: SFSpeechRecognizer, _ request: SFSpeechAudioBufferRecognitionRequest,
                                              _ heard: @escaping @Sendable (String?, Bool) -> Void) -> SFSpeechRecognitionTask {
        recognizer.recognitionTask(with: request) { result, error in
            heard(result?.bestTranscription.formattedString, error != nil || result?.isFinal == true)
        }
    }

    // MARK: Speaking
    /// Ava, in the best version on this device.
    private static var ava: AVSpeechSynthesisVoice? {
        AVSpeechSynthesisVoice.speechVoices()
            .filter { $0.language == "en-US" && $0.name.hasPrefix("Ava") }
            .max { $0.quality.rawValue < $1.quality.rawValue }
    }
    func say(_ text: String) {
        let words = text.replacingOccurrences(of: "**", with: "")
            .replacingOccurrences(of: #"https?://\S+"#, with: "a link", options: .regularExpression)
        guard !words.isEmpty else { return }
        hush()
        let ava = Self.ava
        note = ava == nil ? "To hear my voice, download Ava in Settings, Accessibility, Read & Speak (or Spoken Content), Voices, English." : ""
        let audio = AVAudioSession.sharedInstance()
        try? audio.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
        try? audio.setActive(true)
        let line = AVSpeechUtterance(string: words)
        line.voice = ava ?? AVSpeechSynthesisVoice(language: "en-US")
        synth.speak(line)
    }
    func hush() { synth.stopSpeaking(at: .immediate) }
    /// Lets music and other sound come back.
    private func release() {
        guard !listening, !synth.isSpeaking else { return }
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) { Task { @MainActor in self.release() } }
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) { Task { @MainActor in self.release() } }
}
