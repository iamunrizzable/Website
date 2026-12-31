import AVFoundation
import Speech

/// Talking with Hallie. What the user says is turned into words on this device only, and she reads
/// her answer out in her own voice (KokoroVoice.swift). No sound is recorded or sent anywhere.
@MainActor
final class Voice: NSObject, ObservableObject, AVSpeechSynthesizerDelegate {
    @Published private(set) var listening = false
    @Published private(set) var heard = ""
    @Published private(set) var note = ""
    @Published private(set) var reading: String?   // the message she is reading out

    private let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
    private let engine = AVAudioEngine()
    private let synth = AVSpeechSynthesizer()   // only if her own voice cannot run
    private let out = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let pace = AVAudioUnitTimePitch()
    private let tone = AVAudioUnitEQ(numberOfBands: 10)
    private let format = AVAudioFormat(standardFormatWithSampleRate: 24_000, channels: 1)!
    private var speaking: Task<Void, Never>?
    private var talking = false
    private var line = 0
    private var ready: [AVAudioPCMBuffer] = []   // what she has made of the message so far
    private var played = 0, round = 0
    private var allMade = false
    private var next: [(text: String, message: String?)] = []   // answers that wait for this one to end
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var quiet: Task<Void, Never>?
    private var done: ((String) -> Void)?
    private var attempt = 0

    override init() {
        super.init()
        synth.delegate = self
        // The pace and tone Tyler picked by ear.
        pace.rate = 0.92
        let bands: [(Float, Float)] = [(150, -1.4), (250, -0.9), (400, -0.1), (630, 0.4), (1000, 0.5),
                                       (1600, 0.1), (2500, -2.9), (4000, -3), (6300, -2.5), (9000, -2)]
        for (band, (frequency, gain)) in zip(tone.bands, bands) {
            band.filterType = .parametric
            band.frequency = frequency
            band.bandwidth = 0.67
            band.gain = gain
            band.bypass = false
        }
        out.attach(player); out.attach(pace); out.attach(tone)
        out.connect(player, to: pace, format: format)
        out.connect(pace, to: tone, format: format)
        out.connect(tone, to: out.mainMixerNode, format: format)
        // The phone stops the sound when headphones connect, a call comes in or the microphone lets go.
        let center = NotificationCenter.default
        center.addObserver(forName: .AVAudioEngineConfigurationChange, object: out, queue: .main) { [weak self] _ in Task { @MainActor in self?.carryOn() } }
        center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] n in
            let ended = n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt == AVAudioSession.InterruptionType.ended.rawValue
            if ended { Task { @MainActor in self?.carryOn() } }
        }
        center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { [weak self] n in
            // Headphones taken off: she does not go on out loud.
            let gone = n.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue
            if gone { Task { @MainActor in self?.hush() } }
        }
    }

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
    private func fail(_ why: String) { stop(); release(); note = why }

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
    /// Reads this after what she is saying now, instead of cutting it off.
    func sayNext(_ text: String, of message: String? = nil) {
        if talking || synth.isSpeaking { next.append((text, message)) } else { say(text, of: message) }
    }
    func say(_ text: String, of message: String? = nil) {
        let words = text.replacingOccurrences(of: "**", with: "")
            .replacingOccurrences(of: #"https?://\S+"#, with: "a link", options: .regularExpression)
        let pieces = PhoneModel.pieces(of: words)
        guard !pieces.isEmpty else { return }
        hush()
        note = ""
        let audio = AVAudioSession.sharedInstance()
        try? audio.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
        try? audio.setActive(true)
        line += 1
        let mine = line
        talking = true
        reading = message
        speaking = Task {
            guard mine == line, !Task.isCancelled else { return }   // stopped before she began
            do {
                try out.start()
                player.play()
                for piece in pieces {
                    let samples = try await PhoneModel.shared.speech(piece)
                    guard mine == line, !Task.isCancelled else { return }
                    guard let buffer = buffer(samples) else { continue }
                    ready.append(buffer)
                    play(ready.count - 1)
                }
                allMade = true
                if played == ready.count { spoken(mine) }
            } catch {
                guard mine == line, !Task.isCancelled else { return }
                talking = false
                // Better the phone's own voice than silence, for what is left unsaid.
                let rest = AVSpeechUtterance(string: pieces.dropFirst(ready.count).joined(separator: " "))
                rest.voice = AVSpeechSynthesisVoice(language: "en-US")
                rest.rate = AVSpeechUtteranceDefaultSpeechRate * 0.9
                synth.speak(rest)
            }
        }
    }
    private func play(_ n: Int) {
        let mine = line, turn = round
        player.scheduleBuffer(ready[n], completionCallbackType: .dataPlayedBack) { [weak self] _ in
            Task { @MainActor in self?.heardOut(n, mine, turn) }
        }
    }
    private func heardOut(_ n: Int, _ mine: Int, _ turn: Int) {
        // The phone also reports a piece as played when it stops the sound; carryOn() plays that one again.
        guard mine == line, turn == round, out.isRunning else { return }
        played = n + 1
        if allMade, played == ready.count { spoken(mine) }
    }
    /// Starts the sound again from the piece that was cut off.
    private func carryOn() {
        guard talking, !out.isRunning else { return }
        round += 1
        player.stop()
        try? AVAudioSession.sharedInstance().setActive(true)
        guard (try? out.start()) != nil, out.isRunning else { return }   // still in a call: tried again when it ends
        for n in played..<ready.count { play(n) }
        player.play()
    }
    private func buffer(_ samples: [Float]) -> AVAudioPCMBuffer? {
        guard !samples.isEmpty, let b = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(samples.count)),
              let channel = b.floatChannelData?[0] else { return nil }
        b.frameLength = b.frameCapacity
        samples.withUnsafeBufferPointer { channel.update(from: $0.baseAddress!, count: samples.count) }
        return b
    }
    private func spoken(_ mine: Int) {
        guard mine == line else { return }
        talking = false
        reading = nil
        player.stop(); out.stop()
        if !sayWaiting() { release() }
    }
    private func sayWaiting() -> Bool {
        guard !next.isEmpty else { return false }
        let one = next.removeFirst(), rest = next
        say(one.text, of: one.message)   // starts by clearing the list
        next = rest
        return true
    }
    func hush() {
        line += 1
        reading = nil
        next = []; ready = []; played = 0; allMade = false
        speaking?.cancel(); speaking = nil
        synth.stopSpeaking(at: .immediate)
        guard talking || out.isRunning else { return }
        talking = false
        player.stop(); out.stop()
        release()
    }
    /// Lets music and other sound come back.
    private func release() {
        guard !listening, !talking, !synth.isSpeaking else { return }
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) { Task { @MainActor in
        guard !self.talking else { return }
        self.reading = nil
        if !self.sayWaiting() { self.release() }
    } }
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) { Task { @MainActor in self.release() } }
}
