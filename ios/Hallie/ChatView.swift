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
    var time = Date().formatted(date: .omitted, time: .shortened)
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

    // Saved to the TJB account, the same chats as the website.
    @Published var chats: [JSON] = []
    @Published var chatId: String?
    @Published var saveError = ""

    private func take(_ r: SiteReply, showMessages: Bool) {
        if let e = r.error { saveError = e; return }
        saveError = ""
        chats = r.json["chats"] as? [JSON] ?? []
        chatId = r.json.str("active")
        guard showMessages else { return }
        bubbles = (r.json["messages"] as? [JSON] ?? []).map {
            Bubble(role: $0.str("sender") == "user" ? "user" : "assistant", text: $0.str("text") ?? "", time: $0.str("time") ?? "")
        }
    }
    func load() async {
        guard admin?.hasAccount == true, bubbles.isEmpty, !busy else { return }
        take(await SiteAPI.call("api/hallie/chats"), showMessages: true)
    }
    private func chatAction(_ body: JSON) {
        stopNow()
        Task { take(await SiteAPI.call("api/hallie/chats", body: body), showMessages: true) }
    }
    func open(_ id: String) { chatAction(["action": "open", "chatId": id]) }
    func delete(_ id: String) { chatAction(["action": "delete", "chatId": id]) }

    private func save() async {
        guard admin?.hasAccount == true else { return }
        let messages: [JSON] = bubbles.filter { !$0.text.isEmpty }.map {
            ["id": $0.id.uuidString, "text": $0.text, "sender": $0.role == "user" ? "user" : "hallie", "time": $0.time]
        }
        guard !messages.isEmpty else { return }
        var body: JSON = ["action": "save", "messages": messages]
        if let chatId { body["chatId"] = chatId }
        take(await SiteAPI.call("api/hallie/chats", body: body), showMessages: false)
    }

    private func stopNow() {
        task?.cancel()
        bubbles = []
        busy = false
    }

    func newChat() {
        if admin?.hasAccount == true { chatAction(["action": "new"]) } else { stopNow() }
    }

    func stop() { task?.cancel() }

    /// Updates one reply. Does nothing when its chat is no longer open.
    private func put(_ id: UUID, _ text: String) {
        if let i = bubbles.firstIndex(where: { $0.id == id }) { bubbles[i].text = text }
    }

    func send(_ text: String) {
        guard brain.ready, !busy, !text.trimmingCharacters(in: .whitespaces).isEmpty else { return }
        bubbles.append(Bubble(role: "user", text: text))
        bubbles.append(Bubble(role: "assistant", text: ""))
        busy = true
        // Last 8 messages, same as the website.
        let history = bubbles.dropLast().suffix(8).map { ChatTurn(role: $0.role, content: $0.text) }
        let idx = bubbles[bubbles.count - 1].id
        task = Task {
            var plan = ToolPlan()
            do { plan = try await ToolAPI.plan(text) }
            catch ToolAPIError.adminLogin { sessionExpired(idx); busy = false; return }
            catch ToolAPIError.offline(let reply) { put(idx, reply); busy = false; return }
            catch { /* no connection: she still answers, without tools */ }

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
            // This chat was closed while she was answering.
            guard let i = bubbles.firstIndex(where: { $0.id == idx }) else { return }
            if bubbles[i].text.isEmpty { bubbles[i].text = "Stopped." }
            busy = false
            Task { await save() }   // its own task: Stop must not cancel the save
        }
    }

    private func generate(_ turns: [ChatTurn], idx: UUID, hideJSON: Bool) async -> String {
        let box = TextBox()
        do {
            try await brain.engine.reply(to: turns) { piece in
                let full = box.append(piece)
                let hide = hideJSON && full.trimmingCharacters(in: .whitespacesAndNewlines).hasPrefix("{")
                // Late pieces of a chat that was just closed are dropped.
                if !hide { Task { @MainActor in self.put(idx, full) } }
            }
        } catch { put(idx, error.localizedDescription) }
        return box.text
    }

    private func useTool(_ call: (tool: String, args: [String: Any]), plan: ToolPlan, idx: UUID, turns: [ChatTurn], raw: String) async {
        guard plan.tools.contains(where: { $0.name == call.tool }) else {
            put(idx, "I couldn't match that to one of my tools. Try asking another way.")
            return
        }
        put(idx, "Working on it…")
        do {
            switch try await ToolAPI.run(tool: call.tool, args: call.args) {
            case .pending(let p):
                put(idx, "Please confirm this:\n\(p.summary)")
                if let i = bubbles.firstIndex(where: { $0.id == idx }) { bubbles[i].pending = p }
            case .error(let message):
                put(idx, message)
            case .result(let result):
                var again = turns
                again.append(ChatTurn(role: "assistant", content: raw))
                again.append(ChatTurn(role: "user", content: "TOOL RESULT from the site: \(result)\nAnswer my request using only this result. Do not make anything up."))
                put(idx, "")
                _ = await generate(again, idx: idx, hideJSON: false)
            }
        } catch ToolAPIError.adminLogin {
            sessionExpired(idx)
        } catch {
            put(idx, "I couldn't reach the site. Try again in a moment.")
        }
    }

    private func sessionExpired(_ idx: UUID) {
        guard admin?.isAdmin ?? false else {
            put(idx, "Create or sign in to a TJB account to chat with me.")
            Task { await admin?.restore() }
            return
        }
        put(idx, "Your admin session expired. Sign in again to use my tools.")
        Task { await admin?.restore() }
    }

    func confirm(_ id: UUID) {
        guard let i = bubbles.firstIndex(where: { $0.id == id }), let p = bubbles[i].pending else { return }
        bubbles[i].pending = nil
        Task {
            do {
                let reply = try await ToolAPI.confirm(p.id)
                bubbles.append(Bubble(role: "assistant", text: reply))
                await save()
            } catch ToolAPIError.adminLogin {
                if admin?.isAdmin ?? false {
                    bubbles.append(Bubble(role: "assistant", text: "Your admin session expired. Sign in again to use my tools."))
                    await admin?.restore()
                } else {
                    bubbles.append(Bubble(role: "assistant", text: "Create or sign in to a TJB account to chat with me."))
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

/// Watches the download itself: the chat screen only watches `brain`, which does not change while it runs.
private struct ModelStatus: View {
    @ObservedObject var brain: Brain
    @ObservedObject var store: ModelStore
    var body: some View {
        VStack(spacing: 6) {
            if store.downloading {
                ProgressView(value: store.progress)
                Text("Downloading Hallie (one time, about 800 MB) \(Int(store.progress * 100))%")
                Text("Keep the app open until it finishes.")
            } else { Text(brain.status) }
            if brain.failed { Button("Try again") { Task { await brain.start() } } }
        }
        .font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center).padding()
    }
}

struct ChatView: View {
    @ObservedObject var brain: Brain
    @ObservedObject var session: AdminSession
    @StateObject private var m = ChatModel()
    @State private var input = ""

    var body: some View {
        VStack(spacing: 0) {
            ZStack {
                Text("Hallie").font(.headline)
                HStack {
                    if session.hasAccount { savedChats }
                    Spacer()
                    Button("New chat") { m.newChat() }
                        .font(.footnote)
                        .disabled(m.bubbles.isEmpty)
                }
            }.padding(10)
            if !m.saveError.isEmpty { Note(m.saveError, Theme.warn) }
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
            if !brain.ready { ModelStatus(brain: brain, store: brain.store) }
            HStack {
                TextField("Message Hallie", text: $input).textFieldStyle(.roundedBorder).disabled(!brain.ready)
                if m.busy {
                    Button("Stop") { m.stop() }
                } else {
                    Button("Send") { m.send(input); input = "" }.disabled(!brain.ready)
                }
            }.padding()
        }
        .onAppear { m.brain = brain; m.admin = session }
        .task(id: session.hasAccount) { m.admin = session; await m.load() }
        .task { await brain.start() }
    }

    private var savedChats: some View {
        Menu {
            ForEach(m.chats.indices, id: \.self) { i in
                let c = m.chats[i]
                let id = c.str("id") ?? ""
                Button { m.open(id) } label: {
                    if id == m.chatId { Label(c.str("title") ?? "New chat", systemImage: "checkmark") } else { Text(c.str("title") ?? "New chat") }
                }
            }
            if let id = m.chatId {
                Divider()
                Button("Delete this chat", role: .destructive) { m.delete(id) }
            }
        } label: { Label("Chats", systemImage: "list.bullet").labelStyle(.titleAndIcon).font(.footnote) }
    }
}
