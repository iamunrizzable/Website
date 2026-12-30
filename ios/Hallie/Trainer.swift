import CryptoKit
import Foundation
import MLX
import MLXLLM
import MLXLMCommon
import MLXNN
import MLXOptimizers
import Tokenizers

/// One comment and what should happen to it. A fifth of each kind is kept for testing and is
/// never trained on, so a score always comes from comments she has not seen.
struct TrainingExample: Codable, Identifiable {
    var id = UUID()
    let text: String
    let hide: Bool
    let test: Bool
}

struct TrainingResult {
    let before: Int, after: Int, total: Int
    let kept: Bool
    let seconds: Double
    let peakMB: Int
}

private struct TokenizerBridge: MLXLMCommon.Tokenizer {
    let upstream: any Tokenizers.Tokenizer
    func encode(text: String, addSpecialTokens: Bool) -> [Int] { upstream.encode(text: text, addSpecialTokens: addSpecialTokens) }
    func decode(tokenIds: [Int], skipSpecialTokens: Bool) -> String { upstream.decode(tokens: tokenIds, skipSpecialTokens: skipSpecialTokens) }
    func convertTokenToId(_ token: String) -> Int? { upstream.convertTokenToId(token) }
    func convertIdToToken(_ id: Int) -> String? { upstream.convertIdToToken(id) }
    var bosToken: String? { upstream.bosToken }
    var eosToken: String? { upstream.eosToken }
    var unknownToken: String? { upstream.unknownToken }
    func applyChatTemplate(messages: [[String: any Sendable]], tools: [[String: any Sendable]]?, additionalContext: [String: any Sendable]?) throws -> [Int] {
        try upstream.applyChatTemplate(messages: messages, tools: tools, additionalContext: additionalContext)
    }
}
private struct LocalTokenizer: MLXLMCommon.TokenizerLoader {
    func load(from directory: URL) async throws -> any MLXLMCommon.Tokenizer {
        TokenizerBridge(upstream: try await Tokenizers.AutoTokenizer.from(modelFolder: directory))
    }
}

/// Fine-tunes a small model on this device's GPU (Metal, through Apple's MLX). Only small LoRA
/// layers change; the downloaded model does not. Nothing here is sent anywhere.
actor Trainer {
    private static let repo = "mlx-community/Qwen3-0.6B-4bit"
    private var context: ModelContext?
    private var hideWord = "", keepWord = ""

    static var folder: URL {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Training", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }
    private static var learned: URL { folder.appendingPathComponent("learned.safetensors") }

    // MARK: Model
    func prepare(_ status: @escaping @Sendable (String) -> Void) async throws {
        guard context == nil else { return }
        let model = Self.folder.appendingPathComponent("model", isDirectory: true)
        try await download(to: model, status)
        status("Loading the model…")
        Memory.cacheLimit = 64 * 1024 * 1024
        let c = try await LLMModelFactory.shared.load(from: model, using: LocalTokenizer())
        try pickWords(c.tokenizer)
        _ = try LoRAContainer.from(model: c.model, configuration: LoRAConfiguration(numLayers: 8, loraParameters: .init(rank: 8, scale: 10)))
        if FileManager.default.fileExists(atPath: Self.learned.path) { try LoRATrain.loadLoRAWeights(model: c.model, url: Self.learned) }
        c.model.train(false)
        context = c
    }

    private func download(to dir: URL, _ status: @Sendable (String) -> Void) async throws {
        let done = dir.appendingPathComponent(".complete")
        if FileManager.default.fileExists(atPath: done.path) { return }
        try? FileManager.default.removeItem(at: dir)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let base = "https://huggingface.co"
        let (list, _) = try await URLSession.shared.data(from: URL(string: "\(base)/api/models/\(Self.repo)/tree/main")!)
        let files = ((try? JSONSerialization.jsonObject(with: list)) as? [JSON] ?? []).filter { f in
            let name = f.str("path") ?? ""
            return !name.contains("/") && [".json", ".safetensors", ".txt", ".jinja"].contains { name.hasSuffix($0) }
        }
        guard files.contains(where: { $0.str("path") == "tokenizer.json" }) else { throw SignInError("The training model could not be found.") }
        for (i, f) in files.enumerated() {
            try Task.checkCancellation()
            let name = f.str("path") ?? ""
            let size = Int(f.num("size") ?? 0)
            status("Downloading the training model, one time: file \(i + 1) of \(files.count) (\(max(1, size / 1_000_000)) MB)")
            let (tmp, response) = try await URLSession.shared.download(from: URL(string: "\(base)/\(Self.repo)/resolve/main/\(name)")!)
            guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw SignInError("The training model did not download. Try again.") }
            let got = (try FileManager.default.attributesOfItem(atPath: tmp.path)[.size] as? Int) ?? -1
            guard got == size else { throw SignInError("The training model did not download completely. Try again.") }
            if let want = (f["lfs"] as? JSON)?.str("oid"), try Self.sha256(tmp) != want { throw SignInError("The training model did not match its checksum. Try again.") }
            try FileManager.default.moveItem(at: tmp, to: dir.appendingPathComponent(name))
        }
        try Data().write(to: done)
        var values = URLResourceValues(); values.isExcludedFromBackup = true
        var d = dir; try? d.setResourceValues(values)
    }
    private static func sha256(_ url: URL) throws -> String {
        let file = try FileHandle(forReadingFrom: url)
        defer { try? file.close() }
        var hash = SHA256()
        while let part = try file.read(upToCount: 4 << 20), !part.isEmpty { hash.update(data: part) }
        return hash.finalize().map { String(format: "%02x", $0) }.joined()
    }

    // MARK: Questions and answers
    private static func question(_ text: String) -> String {
        "Comment on a TikTok video: \(text.replacingOccurrences(of: "\n", with: " ").prefix(300))\nShould this comment be hidden or kept? Answer:"
    }
    /// The two answers must each be exactly one token, so a comment is judged by one choice.
    private func pickWords(_ t: any MLXLMCommon.Tokenizer) throws {
        for (a, b) in [(" hide", " keep"), (" yes", " no"), (" A", " B")] {
            let x = t.encode(text: Self.question("hi") + a), y = t.encode(text: Self.question("hi") + b)
            if x.count == y.count, x.count > 1, x.dropLast() == y.dropLast(), x.last != y.last { hideWord = a; keepWord = b; return }
        }
        throw SignInError("This model cannot be used for training.")
    }
    private func line(_ e: TrainingExample) -> String { Self.question(e.text) + (e.hide ? hideWord : keepWord) }

    /// Above 0: hide. Below 0: keep.
    private func score(_ text: String, _ c: ModelContext) -> Float {
        let hide = c.tokenizer.encode(text: Self.question(text) + hideWord)
        let keep = c.tokenizer.encode(text: Self.question(text) + keepWord)
        let logits = (c.model as! any LLMModel)(MLXArray(hide.dropLast().map { Int32($0) })[.newAxis, 0...], cache: nil)
        let last = logits[0, -1].asType(.float32)
        return (last[hide[hide.count - 1]] - last[keep[keep.count - 1]]).item(Float.self)
    }
    func wouldHide(_ text: String) throws -> Bool {
        guard let c = context else { throw SignInError("The model is not loaded.") }
        return score(text, c) > 0
    }
    private func correct(_ tests: [TrainingExample], _ c: ModelContext) throws -> Int {
        var n = 0
        for e in tests { try Task.checkCancellation(); if (score(e.text, c) > 0) == e.hide { n += 1 } }
        return n
    }

    // MARK: Training
    /// Only the final answer token counts, so she learns the decision and not the comments' wording.
    private static func answerLoss(model: Module, inputs: MLXArray, targets: MLXArray, lengths: MLXArray) -> (MLXArray, MLXArray) {
        let logits = (model as! any LLMModel)(inputs, cache: nil).asType(.float32)
        let rows = MLXArray(Int32(0) ..< Int32(inputs.dim(0)))
        let last = lengths.asType(.int32) - 2
        let loss = crossEntropy(logits: logits[rows, last], targets: targets[rows, last]).mean()
        return (loss, MLXArray(Int32(inputs.dim(0))))
    }

    func train(_ examples: [TrainingExample], _ status: @escaping @Sendable (String) -> Void) async throws -> TrainingResult {
        try await prepare(status)
        guard let c = context else { throw SignInError("The model is not loaded.") }
        let tests = examples.filter { $0.test }, lessons = examples.filter { !$0.test }
        let start = Date()
        Memory.peakMemory = 0
        status("Testing her before training…")
        let before = try correct(tests, c)

        let backup = Self.folder.appendingPathComponent("before.safetensors")
        try LoRATrain.saveLoRAWeights(model: c.model, url: backup)
        // Anything but a better score puts her back exactly as she was.
        var better = false
        defer {
            if !better { try? LoRATrain.loadLoRAWeights(model: c.model, url: backup) }
            try? FileManager.default.removeItem(at: backup)
            Memory.clearCache()
        }
        let steps = min(300, max(40, lessons.count))
        let settings = LoRATrain.Parameters(batchSize: 4, iterations: steps, stepsPerReport: 1, stepsPerEval: steps + 1, validationBatches: 1, saveEvery: steps + 1)
        try LoRATrain.train(model: c.model, train: lessons.map { line($0) }, validate: tests.prefix(4).map { line($0) },
                            optimizer: Adam(learningRate: 1e-4), loss: Self.answerLoss, tokenizer: c.tokenizer, parameters: settings) { progress in
            if case .train(let i, let loss, let speed, _) = progress {
                status("Training on the GPU: step \(i + 1) of \(steps) · loss \(String(format: "%.3f", loss)) · \(String(format: "%.1f", speed)) steps a second")
            }
            return Task.isCancelled ? .stop : .more
        }
        try Task.checkCancellation()
        status("Testing her after training…")
        let after = try correct(tests, c)
        if after > before {
            try LoRATrain.saveLoRAWeights(model: c.model, url: Self.learned)
            better = true
        }
        return TrainingResult(before: before, after: after, total: tests.count, kept: better,
                              seconds: Date().timeIntervalSince(start), peakMB: Memory.peakMemory / 1_048_576)
    }

    func forget() { context = nil; try? FileManager.default.removeItem(at: Self.learned) }
}
