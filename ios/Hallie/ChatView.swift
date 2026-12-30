import SwiftUI

/// Admin sign-in only. When Tyler asks, Hallie drafts a message as him, in his voice.
/// Drafts only: she never sends anything, he sends it himself.
private let writeAsTylerNote: String = {
    let samples = tylerVoiceBaseline.enumerated().map { "[\($0.offset + 1)] \($0.element)" }.joined(separator: "\n")
    return """


    WRITING AS TYLER: This app is Tyler's own. When he asks you to write an email, DM or reply as him, write it in first person as Tyler, in his own voice, not a generic professional voice. Match the sentence length, capitalization, punctuation and tone of these real things he has written, and do not clean up his grammar:
    \(samples)
    Give only the draft. It is a draft only: he reads it and sends it himself, you never send anything. If he asks for it from you instead, write it as Hallie.
    """
}()

struct Bubble: Identifiable {
    let id = UUID()
    let role: String
    var text: String
    var pending: PendingAction? = nil
}

/// Collects the model's streamed text from the engine's background callback.
private final class TextBox: @unchecked Sendable {
    private let lock = NSLock()
    private var value = ""
    func append(_ piece: String) -> String {
        lock.lock(); defer { lock.unlock() }
        value += piece
        return value
    }
    var text: String { lock.lock(); defer { lock.unlock() }; return value }
}

/// The tool-use instructions for the phone model: a few tools, one line of JSON to call one.
private func toolsNote(_ tools: [ToolInfo]) -> String {
    let list = tools.map { "- \($0.name)\($0.changes ? " (changes something)" : ""): \($0.description) Arguments: \($0.args)" }.joined(separator: "\n")
    return """


    TOOLS: You can use these tools on the TJB site. If what the user asked is something a tool does, reply with ONLY one line of JSON and nothing else: {"tool":"NAME","args":{...}} using the exact tool name and argument names. Changes are confirmed by the user before they run. If no tool fits, answer normally.
    \(list)
    """
}

/// Live data the site already fetched for this message.
private func siteDataNote(_ items: [(tool: String, result: String)]) -> String {
    let data = items.map { "[\($0.tool)] \($0.result)" }.joined(separator: "\n")
    return """


    SITE DATA: The user's message needed live data from the TJB site, and it was just fetched. Answer using only this data. Do not make anything up.
    \(data)
    """
}

/// Finds {"tool": ..., "args": {...}} in the model's reply.
private func parseToolCall(_ text: String) -> (tool: String, args: [String: Any])? {
    guard let start = text.firstIndex(of: "{"), let end = text.lastIndex(of: "}"), start < end,
          let data = String(text[start...end]).data(using: .utf8),
          let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let tool = obj["tool"] as? String else { return nil }
    return (tool, (obj["args"] as? [String: Any]) ?? [:])
}

@MainActor
final class ChatModel: ObservableObject {
    @Published var bubbles: [Bubble] = []
    @Published var busy = false
    var brain: Brain!
    weak var admin: AdminSession?
    private var task: Task<Void, Never>?

    func newChat() {
        task?.cancel()
        bubbles = []
        busy = false
    }

    func stop() { task?.cancel() }

    func send(_ text: String) {
        guard brain.ready, !busy, !text.trimmingCharacters(in: .whitespaces).isEmpty else { return }
        bubbles.append(Bubble(role: "user", text: text))
        bubbles.append(Bubble(role: "assistant", text: ""))
        busy = true
        // Last 8 messages, same as the website.
        let history = bubbles.dropLast().suffix(8).map { ChatTurn(role: $0.role, content: $0.text) }
        let idx = bubbles.count - 1
        task = Task {
            var plan = ToolPlan()
            do { plan = try await ToolAPI.plan(text) }
            catch ToolAPIError.adminLogin where admin?.isAdmin ?? false { sessionExpired(idx); busy = false; return }
            catch { /* offline or the site is down: chat without tools */ }

            var system = halliePersona + ((admin?.isAdmin ?? false) ? writeAsTylerNote : "")
            if !plan.prefetched.isEmpty { system += siteDataNote(plan.prefetched) }
            let toolMode = plan.prefetched.isEmpty && plan.actionLike && !plan.tools.isEmpty
            if toolMode { system += toolsNote(plan.tools) }
            var turns = [ChatTurn(role: "system", content: system)]
            turns += history

            let out = await generate(turns, idx: idx, hideJSON: toolMode)
            if toolMode, !Task.isCancelled, let call = parseToolCall(out) {
                await useTool(call, plan: plan, idx: idx, turns: turns, raw: out)
            }
            busy = false
        }
    }

    private func generate(_ turns: [ChatTurn], idx: Int, hideJSON: Bool) async -> String {
        let box = TextBox()
        do {
            try await brain.engine.reply(to: turns) { piece in
                let full = box.append(piece)
                let hide = hideJSON && full.trimmingCharacters(in: .whitespacesAndNewlines).hasPrefix("{")
                if !hide { Task { @MainActor in self.bubbles[idx].text = full } }
            }
        } catch { bubbles[idx].text = error.localizedDescription }
        return box.text
    }

    private func useTool(_ call: (tool: String, args: [String: Any]), plan: ToolPlan, idx: Int, turns: [ChatTurn], raw: String) async {
        guard plan.tools.contains(where: { $0.name == call.tool }) else {
            bubbles[idx].text = "I couldn't match that to one of my tools. Try asking another way."
            return
        }
        bubbles[idx].text = "Working on it…"
        do {
            switch try await ToolAPI.run(tool: call.tool, args: call.args) {
            case .pending(let p):
                bubbles[idx].text = "Please confirm this:\n\(p.summary)"
                bubbles[idx].pending = p
            case .error(let message):
                bubbles[idx].text = message
            case .result(let result):
                var again = turns
                again.append(ChatTurn(role: "assistant", content: raw))
                again.append(ChatTurn(role: "user", content: "TOOL RESULT from the site: \(result)\nAnswer my request using only this result. Do not make anything up."))
                bubbles[idx].text = ""
                _ = await generate(again, idx: idx, hideJSON: false)
            }
        } catch ToolAPIError.adminLogin {
            sessionExpired(idx)
        } catch {
            bubbles[idx].text = "I couldn't reach the site. Try again in a moment."
        }
    }

    private func sessionExpired(_ idx: Int) {
        guard admin?.isAdmin ?? false else {
            bubbles[idx].text = "Sign in or connect TikTok in the Account tab to use my tools."
            return
        }
        bubbles[idx].text = "Your admin session expired. Sign in again to use my tools."
        admin?.signOut()
    }

    func confirm(_ id: UUID) {
        guard let i = bubbles.firstIndex(where: { $0.id == id }), let p = bubbles[i].pending else { return }
        bubbles[i].pending = nil
        Task {
            do {
                let reply = try await ToolAPI.confirm(p.id)
                bubbles.append(Bubble(role: "assistant", text: reply))
            } catch ToolAPIError.adminLogin {
                if admin?.isAdmin ?? false {
                    bubbles.append(Bubble(role: "assistant", text: "Your admin session expired. Sign in again to use my tools."))
                    admin?.signOut()
                } else {
                    bubbles.append(Bubble(role: "assistant", text: "Sign in or connect TikTok in the Account tab to use my tools."))
                }
            } catch ToolAPIError.failed(let message) {
                bubbles.append(Bubble(role: "assistant", text: message))
            } catch {
                bubbles.append(Bubble(role: "assistant", text: "I couldn't reach the site. Nothing was changed."))
            }
        }
    }

    func cancel(_ id: UUID) {
        guard let i = bubbles.firstIndex(where: { $0.id == id }) else { return }
        bubbles[i].pending = nil
        bubbles.append(Bubble(role: "assistant", text: "Cancelled. Nothing was changed."))
    }
}

struct ChatView: View {
    @ObservedObject var brain: Brain
    @ObservedObject var admin: AdminSession
    @StateObject private var m = ChatModel()
    @State private var input = ""

    var body: some View {
        VStack(spacing: 0) {
            ZStack {
                Text("Hallie").font(.headline)
                HStack {
                    Spacer()
                    Button("New chat") { m.newChat() }
                        .font(.footnote)
                        .disabled(m.bubbles.isEmpty)
                }
            }.padding(10)
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 10) {
                        ForEach(m.bubbles) { b in
                            VStack(alignment: .leading, spacing: 8) {
                                Text(b.text.isEmpty ? "…" : b.text)
                                    .padding(10)
                                    .background(b.role == "user" ? Color(red: 1.0, green: 0.18, blue: 0.58).opacity(0.85) : Color.gray.opacity(0.25))
                                    .foregroundStyle(b.role == "user" ? .white : .primary)
                                    .clipShape(RoundedRectangle(cornerRadius: 14))
                                if b.pending != nil {
                                    HStack(spacing: 12) {
                                        Button("Confirm") { m.confirm(b.id) }.buttonStyle(.borderedProminent).tint(Color(red: 1.0, green: 0.18, blue: 0.58))
                                        Button("Cancel", role: .cancel) { m.cancel(b.id) }.buttonStyle(.bordered)
                                    }
                                }
                            }
                            .frame(maxWidth: .infinity, alignment: b.role == "user" ? .trailing : .leading)
                            .id(b.id)
                        }
                    }.padding()
                }
                .onChange(of: m.bubbles.last?.text) { _ in
                    if let id = m.bubbles.last?.id { proxy.scrollTo(id, anchor: .bottom) }
                }
            }
            if !brain.ready {
                VStack(spacing: 6) {
                    if brain.store.downloading { ProgressView(value: brain.store.progress) }
                    Text(brain.store.downloading ? "Downloading Hallie (one time, about 800 MB) \(Int(brain.store.progress * 100))%" : brain.status)
                        .font(.footnote).foregroundStyle(.secondary)
                    if brain.failed { Button("Try again") { Task { await brain.start() } } }
                }.padding()
            }
            HStack {
                TextField("Message Hallie", text: $input).textFieldStyle(.roundedBorder).disabled(!brain.ready)
                if m.busy {
                    Button("Stop") { m.stop() }
                } else {
                    Button("Send") { m.send(input); input = "" }.disabled(!brain.ready)
                }
            }.padding()
        }
        .onAppear { m.brain = brain; m.admin = admin }
    }
}
