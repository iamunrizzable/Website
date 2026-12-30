import Foundation
import KokoroSwift
import MLX

/// Hallie's own voice: a small speech model packed inside the app, run on this device.
/// It runs on the same actor as her words, so the two never use the GPU at once.
extension PhoneModel {
    /// One stretch of speech, 24,000 samples a second.
    func speech(_ text: String) throws -> [Float] {
        guard let model = Bundle.main.url(forResource: "kokoro-v1_0", withExtension: "safetensors"),
              let file = Bundle.main.url(forResource: "hallie-voice", withExtension: "safetensors") else {
            throw SignInError("Hallie's voice is missing from this copy of the app.")
        }
        ScreenGate.shared.wait()
        try Task.checkCancellation()
        if speaker == nil { speaker = KokoroTTS(modelPath: model) }
        if voiceStyle == nil { voiceStyle = try MLX.loadArrays(url: file)["voice"] }
        guard let speaker, let voice = voiceStyle else { throw SignInError("Hallie's voice could not be loaded.") }
        defer { Stream.defaultStream.synchronize(); Memory.clearCache() }
        return try speaker.generateAudio(voice: voice, language: .enUS, text: text, speed: 0.92).0
    }

    /// Short sentences are read together, or they come out rushed and choppy. The model takes only
    /// so much at once, so a long answer is read in pieces.
    nonisolated static func pieces(of text: String, limit: Int = 240) -> [String] {
        var sentences: [String] = []
        text.enumerateSubstrings(in: text.startIndex..., options: .bySentences) { s, _, _, _ in
            if let s = s?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty { sentences.append(s) }
        }
        var out: [String] = [], piece = ""
        for sentence in sentences {
            var rest = sentence[...]
            while rest.count > limit {   // one very long sentence is cut at a space
                let head = rest.prefix(limit)
                let cut = head.lastIndex(of: " ") ?? head.endIndex
                if !piece.isEmpty { out.append(piece); piece = "" }
                out.append(String(rest[..<cut]))
                rest = rest[cut...].drop { $0 == " " }
            }
            if !piece.isEmpty, piece.count + rest.count + 1 > limit { out.append(piece); piece = "" }
            piece += (piece.isEmpty ? "" : " ") + rest
        }
        if !piece.isEmpty { out.append(piece) }
        return out
    }
}
