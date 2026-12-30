import CoreImage
import Foundation
import KokoroSwift
import MLX
import MLXLLM
import MLXLMCommon
import MLXVLM
import UIKit
import os

/// Which Hallie this device runs, and whether she is downloaded.
@MainActor
final class Brain: ObservableObject {
    enum State: Equatable { case tooSmall, needed, downloading(Double), ready }
    @Published var state = State.needed
    @Published var error = ""

    private struct Choice { let repo: String, size: String, bytes: Int64 }
    /// 4B needs about 3.5 GB while she answers, 2B about 2 GB. iOS gives an app only part of the
    /// phone's memory, so this asks how much this app may really use.
    private static let choice: Choice? = {
        let room = os_proc_available_memory()
        if room >= 4_300_000_000 { return Choice(repo: "mlx-community/Qwen3.5-4B-MLX-4bit", size: "2.9 GB", bytes: 2_900_000_000) }
        if room >= 2_500_000_000 { return Choice(repo: "mlx-community/Qwen3.5-2B-4bit", size: "1.7 GB", bytes: 1_700_000_000) }
        return nil
    }()
    private static let saved = "hallie-model"
    private static var root: URL { FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Hallie", isDirectory: true) }
    private static func folder(_ repo: String) -> URL { root.appendingPathComponent(repo.replacingOccurrences(of: "/", with: "_"), isDirectory: true) }

    var size: String { Self.choice?.size ?? "" }
    var isReady: Bool { state == .ready }
    private var task: Task<Void, Never>?

    init() {
        // The model this one replaced, about 800 MB on phones that ran the first builds.
        try? FileManager.default.removeItem(at: FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Llama-3.2-1B-Instruct-Q4_K_M.gguf"))
        if let repo = UserDefaults.standard.string(forKey: Self.saved), ModelFiles.complete(Self.folder(repo)) { open(repo) }
        else if Self.choice == nil { state = .tooSmall }
        let center = NotificationCenter.default
        for name in [UIApplication.didReceiveMemoryWarningNotification, UIApplication.didEnterBackgroundNotification] {
            center.addObserver(forName: name, object: nil, queue: nil) { _ in Task { await PhoneModel.shared.unload() } }
        }
    }
    private func open(_ repo: String) {
        let dir = Self.folder(repo)
        Task { await PhoneModel.shared.use(dir); state = .ready }
    }

    func download() {
        guard task == nil, let choice = Self.choice else { return }
        error = ""
        let free = (try? URL(fileURLWithPath: NSHomeDirectory()).resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]))?.volumeAvailableCapacityForImportantUsage ?? .max
        guard free > choice.bytes + 1_000_000_000 else { error = "This device needs about \(choice.size) of free space, plus a little room to spare."; return }
        state = .downloading(0)
        UIApplication.shared.isIdleTimerDisabled = true
        task = Task {
            do {
                try await ModelFiles.download(choice.repo, to: Self.folder(choice.repo)) { p in
                    Task { @MainActor in if case .downloading(let was) = self.state, p - was > 0.002 { self.state = .downloading(p) } }
                }
                UserDefaults.standard.set(choice.repo, forKey: Self.saved)
                open(choice.repo)
            } catch {
                self.error = error.localizedDescription
                state = .needed
            }
            UIApplication.shared.isIdleTimerDisabled = false
            task = nil
        }
    }
}

/// iOS closes an app that uses the GPU in the background. Work on the GPU waits here, between steps,
/// while the app is not in front, and goes on when it is back.
final class ScreenGate: @unchecked Sendable {
    static let shared = ScreenGate()
    private let lock = NSLock()
    private var open = true
    private init() {
        let center = NotificationCenter.default
        center.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: nil) { _ in self.set(false) }
        center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil) { _ in self.set(true) }
    }
    private func set(_ value: Bool) { lock.lock(); open = value; lock.unlock() }
    private var isOpen: Bool { lock.lock(); defer { lock.unlock() }; return open }
    func wait() { while !isOpen, !Task.isCancelled { Thread.sleep(forTimeInterval: 0.1) } }
}

struct ChatTurn: Sendable { let role: String; let content: String; var photos: [Data] = [] }

/// Hallie's model, run on this device's GPU through Apple's MLX. Nothing here goes to the internet.
actor PhoneModel {
    static let shared = PhoneModel()
    private var folder: URL?
    private var context: ModelContext?
    private var stops: Set<Int> = []
    private var sees = false   // this copy of her can look at photos
    private var busy = false
    var speaker: KokoroTTS?   // her voice (KokoroVoice.swift)
    var voiceStyle: MLXArray?

    func use(_ dir: URL) { if folder != dir { folder = dir; context = nil } }
    /// Gives the memory back. She loads again with the next message.
    func unload() {
        if speaker != nil { speaker = nil; voiceStyle = nil; Memory.clearCache() }
        guard !busy, context != nil else { return }
        context = nil
        Memory.clearCache()
    }

    private func load() async throws -> ModelContext {
        if let context { return context }
        guard let folder else { throw SignInError("Hallie is not downloaded yet.") }
        Memory.cacheLimit = 128 * 1024 * 1024
        // The part of her that sees loads by itself with the first photo, so plain chat needs no extra memory.
        let c: ModelContext
        do { c = try await VLMModelFactory.shared.load(from: folder, using: LocalTokenizer()); sees = true }
        catch { c = try await LLMModelFactory.shared.load(from: folder, using: LocalTokenizer()); sees = false }
        stops = c.configuration.eosTokenIds
        if let end = c.tokenizer.eosTokenId { stops.insert(end) }
        for name in ["<|im_end|>", "<|endoftext|>"] { if let id = c.tokenizer.convertTokenToId(name) { stops.insert(id) } }
        context = c
        return c
    }

    /// One reply, or one tool call. `onText` gets everything written so far, every time it grows.
    func reply(to turns: [ChatTurn], tools: [ToolInfo], maxTokens: Int = 900, onText: @Sendable (String) -> Void) async throws -> String {
        guard !busy else { throw SignInError("Hallie is still answering.") }
        busy = true
        defer {
            busy = false
            // Seeing takes a lot of memory. If little is left she loads again for the next message.
            if turns.contains(where: { !$0.photos.isEmpty }), os_proc_available_memory() < 1_200_000_000 { context = nil }
            Memory.clearCache()
        }
        ScreenGate.shared.wait()
        let c = try await load()

        let photos = turns.flatMap(\.photos).compactMap { CIImage(data: $0) }
        guard photos.isEmpty || sees else { throw SignInError("This copy of Hallie can only read the words in a photo.") }
        let messages: [[String: any Sendable]] = turns.map { t in
            guard !t.photos.isEmpty else { return ["role": t.role, "content": t.content] }
            var parts: [[String: any Sendable]] = t.photos.map { _ in ["type": "image"] }
            parts.append(["type": "text", "text": t.content])
            return ["role": t.role, "content": parts]
        }
        let specs: [[String: any Sendable]] = tools.map { t in
            let function: [String: any Sendable] = ["name": t.name, "description": t.description, "parameters": t.parameters]
            return ["type": "function", "function": function]
        }
        let start: LMInput
        if photos.isEmpty {
            let prompt = MLXArray(try c.tokenizer.applyChatTemplate(messages: messages, tools: specs.isEmpty ? nil : specs, additionalContext: ["enable_thinking": false]))
            start = LMInput(tokens: sees ? prompt.expandedDimensions(axis: 0) : prompt)
        } else {
            var input = UserInput(messages: messages, images: photos.map { .ciImage($0) }, tools: specs.isEmpty ? nil : specs, additionalContext: ["enable_thinking": false])
            input.processing = .init(maxPixels: 800_000)
            start = try await c.processor.prepare(input: input)
        }
        guard start.text.tokens.size < 16_000 else { throw SignInError("This conversation is too long. Start a new one.") }

        var settings = GenerateParameters(maxTokens: maxTokens, temperature: 0.7, topP: 0.8, topK: 20)
        settings.prefill.stepSize = 512
        settings.prefill.progress = { _, _ in ScreenGate.shared.wait() }
        try Task.checkCancellation()
        var tokens = try TokenIterator(input: start, model: c.model, parameters: settings)
        var words = NaiveStreamingDetokenizer(tokenizer: c.tokenizer)
        var text = ""
        while !Task.isCancelled, let token = autoreleasepool(invoking: { tokens.next() }) {
            if stops.contains(token) { break }
            words.append(token: token)
            if let piece = words.next(), !piece.isEmpty { text += piece; onText(text) }
            ScreenGate.shared.wait()
        }
        if let rest = words.finish() { text += rest }
        Stream.defaultStream.synchronize()   // the step already sent to the GPU finishes before its memory is freed
        try Task.checkCancellation()
        return text
    }
}
