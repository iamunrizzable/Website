import SwiftUI

/// The website's chat (app/hallie/ChatWidget.jsx), screen for screen: the same Hallie at /api/chat,
/// the same saved chats at /api/hallie/chats, the same wording. Change the two together.
struct ChatMessage: Identifiable {
    enum State { case open, confirming, done, cancelled }
    struct Pending { let id: String; let summary: String; let count: Int }
    var id = UUID().uuidString
    var text: String
    var fromUser = false
    var time = Date().formatted(date: .omitted, time: .shortened)
    var pending: Pending?
    var state = State.open
    var connect = false
    var adminLogin = false
}

@MainActor
final class ChatModel: ObservableObject {
    @Published var messages: [ChatMessage] = []
    @Published var typing = false
    @Published var accountOn = false
    @Published var chats: [JSON] = []
    @Published var chatId: String?
    @Published var syncBusy = false
    @Published var syncNote = ""
    @Published var menuOpen = false
    @Published var loaded = false

    let session: AdminSession
    let tiktok: TikTokSession
    private var tag: String?
    private var holdSave = false
    private var saving: Task<Void, Never>?

    init(session: AdminSession, tiktok: TikTokSession) { self.session = session; self.tiktok = tiktok }

    // MARK: Saved chats
    /// Opens the saved chat of whoever is signed in. A chat already on screen for that login stays.
    func load() async {
        let r = await SiteAPI.call("api/hallie/chats")
        defer { loaded = true }
        guard r.error == nil else { return }   // offline: what is on screen stays
        guard r.json["connected"] as? Bool == true else {
            // Logged out: nothing from the last login stays on screen.
            if tag != nil || !session.signedIn { messages = [] }
            accountOn = false; tag = nil; chats = []; chatId = nil
            return
        }
        accountOn = true
        let sameLogin = tag != nil && tag == r.json.str("tag")
        tag = r.json.str("tag")
        if sameLogin && !messages.isEmpty { chats = r.json["chats"] as? [JSON] ?? chats; return }
        // A chat started before signing in stays unless this login has one saved.
        let saved = r.json["messages"] as? [JSON] ?? []
        if !typing, messages.isEmpty || !saved.isEmpty { apply(r.json) } else { chatId = r.json.str("active"); chats = r.json["chats"] as? [JSON] ?? [] }
    }
    private func apply(_ data: JSON) {
        chatId = data.str("active")
        chats = data["chats"] as? [JSON] ?? []
        messages = (data["messages"] as? [JSON] ?? []).map {
            ChatMessage(id: $0.str("id") ?? UUID().uuidString, text: $0.str("text") ?? "", fromUser: $0.str("sender") == "user", time: $0.str("time") ?? "")
        }
    }
    private var saveBody: JSON {
        let list: [JSON] = messages.suffix(50).map { ["id": $0.id, "text": $0.text, "sender": $0.fromUser ? "user" : "hallie", "time": $0.time] }
        return ["action": "save", "chatId": chatId.map { $0 as Any } ?? NSNull(), "messages": list]
    }
    /// Saves shortly after the last change, like the website.
    private func saveSoon() {
        saving?.cancel()
        guard accountOn, !holdSave, !messages.isEmpty else { return }
        saving = Task {
            try? await Task.sleep(for: .milliseconds(800))
            guard !Task.isCancelled, !holdSave, !messages.isEmpty else { return }
            let r = await SiteAPI.call("api/hallie/chats", body: saveBody)
            if r.status == 401 { accountOn = false }
            guard r.error == nil, !Task.isCancelled else { return }
            if chatId == nil { chatId = r.json.str("active") }
            if let list = r.json["chats"] as? [JSON] { chats = list }
        }
    }
    private func change(_ body: JSON, saveFirst: Bool, _ failed: String, then: @escaping @MainActor (JSON) -> Void = { _ in }) {
        guard !syncBusy, !typing else { return }
        saving?.cancel()
        syncBusy = true; syncNote = ""
        Task {
            defer { syncBusy = false }
            if saveFirst, !messages.isEmpty, !holdSave {
                let saved = await SiteAPI.call("api/hallie/chats", body: saveBody)
                if let id = saved.json.str("active") { chatId = id }
            }
            let r = await SiteAPI.call("api/hallie/chats", body: body)
            if let e = r.error { syncNote = e.isEmpty ? failed : e; return }
            holdSave = false
            apply(r.json)
            then(r.json)
        }
    }
    func open(_ id: String) {
        guard id != chatId else { return }
        change(["action": "open", "chatId": id], saveFirst: true, "Could not open that conversation.")
    }
    func newChat() { change(["action": "new"], saveFirst: true, "Could not start a new conversation.") }
    func deleteChat() {
        guard accountOn else {
            messages = []; chatId = nil
            syncNote = "This chat is deleted on this device."
            menuOpen = true
            return
        }
        change(["action": "delete", "chatId": chatId.map { $0 as Any } ?? NSNull()], saveFirst: false, "Could not delete.") { data in
            let left = data["chats"] as? [JSON] ?? []
            self.syncNote = left.isEmpty ? "Deleted. Nothing is saved on this login." : "That conversation is deleted."
            self.menuOpen = true
        }
    }
    func logOut() {
        guard !syncBusy else { return }
        syncBusy = true
        saving?.cancel()
        Task {
            defer { syncBusy = false }
            let r = await SiteAPI.call("api/system/disconnect", body: [:])
            if r.error != nil { add("I couldn't log you out. Please try again."); return }
            _ = await SiteAPI.call("api/admin/logout", body: [:])
            accountOn = false; tag = nil; chats = []; chatId = nil; menuOpen = false
            messages = [ChatMessage(text: "You're logged out.")]
            tiktok.forget()
            await session.restore()
        }
    }

    // MARK: Talking to Hallie
    private func add(_ text: String, _ data: JSON = [:]) {
        var m = ChatMessage(text: text, connect: data["connect"] as? Bool == true, adminLogin: data["adminLogin"] as? Bool == true)
        if let p = data["pendingAction"] as? JSON, let id = p.str("id"), let summary = p.str("summary") {
            m.pending = .init(id: id, summary: summary, count: Int(p.num("count") ?? 1))
        }
        messages.append(m)
    }
    private var history: [JSON] {
        messages.suffix(8).map { m in
            var text = m.text
            if let p = m.pending {
                let state = m.state == .cancelled ? "Cancelled" : m.state == .done ? "Confirmed" : "Waiting for confirmation"
                text += "\n[\(state): \(p.summary)]"
            }
            return ["role": m.fromUser ? "user" : "assistant", "content": text]
        }
    }
    /// The same test as lib/chat-wipe.js.
    private func isWipe(_ text: String) -> Bool {
        func has(_ words: String) -> Bool { text.range(of: "\\b(\(words))\\b", options: [.regularExpression, .caseInsensitive]) != nil }
        if has("comments?|videos?|rules?|filters?|posts?") { return false }
        return has("wipe|erase|delete|clear|remove|forget") && has("chats?|conversations?|history|data")
    }
    /// What signing in or out during a reply means for the app.
    private func follow(_ data: JSON) async {
        tiktok.reload()
        if data["adminLogin"] as? Bool == true || data["needAccount"] as? Bool == true { await session.restore() }
    }

    func send(_ raw: String) {
        guard !typing, !syncBusy, !raw.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        holdSave = isWipe(raw)
        let body: JSON = ["message": raw, "history": history]
        messages.append(ChatMessage(text: raw, fromUser: true))
        typing = true
        saveSoon()
        Task {
            let r = await SiteAPI.call("api/chat", body: body, timeout: 120)
            typing = false
            guard r.status != 0, r.json.str("reply") != nil || r.error == nil else {
                add("Connection error. Please try emailing me at hallie@tjbmanagementinc.com instead.")
                saveSoon()
                return
            }
            if r.json["chatDeleted"] as? Bool == true {
                holdSave = true
                saving?.cancel()
                messages = [ChatMessage(text: r.json.str("reply") ?? "Done. This chat is wiped.")]
                // The copy saved to the TJB account goes too, or it would come back next time.
                if accountOn, let id = chatId {
                    let gone = await SiteAPI.call("api/hallie/chats", body: ["action": "delete", "chatId": id])
                    if let e = gone.error { add("The copy saved to your account is still there: \(e)") }
                    else { chatId = gone.json.str("active"); chats = gone.json["chats"] as? [JSON] ?? [] }
                }
                return
            }
            add(r.json.str("reply") ?? "I received your message.", r.json)
            saveSoon()
            await follow(r.json)
        }
    }
    private func set(_ id: String, _ state: ChatMessage.State) {
        if let i = messages.firstIndex(where: { $0.id == id }) { messages[i].state = state }
    }
    func confirm(_ m: ChatMessage) {
        guard let p = m.pending, m.state == .open, !typing else { return }
        set(m.id, .confirming)
        typing = true
        Task {
            let r = await SiteAPI.call("api/chat", body: ["confirm": p.id], timeout: 120)
            typing = false
            guard r.status != 0, r.json.str("reply") != nil || r.error == nil else {
                set(m.id, .open)
                add("Connection error. Please try again, or email support@tjbmanagementinc.com.")
                return
            }
            set(m.id, .done)
            if r.json["disconnected"] as? Bool == true {
                saving?.cancel()
                messages = [ChatMessage(text: r.json.str("reply") ?? "Done.")]
                accountOn = false; tag = nil
                tiktok.reload()
                await session.restore()
                return
            }
            add(r.json.str("reply") ?? "Done.", r.json)
            saveSoon()
            await follow(r.json)
        }
    }
    func cancel(_ m: ChatMessage) {
        guard m.state == .open else { return }
        set(m.id, .cancelled)
        add("Cancelled — nothing was changed.")
        saveSoon()
    }
    /// After an admin sign-in, asks again for what needed it.
    func resume() {
        guard let i = messages.lastIndex(where: { $0.fromUser }) else { return }
        let ask = messages[i].text
        messages.removeSubrange(i...)
        send(ask)
    }
}

struct ChatView: View {
    @ObservedObject var m: ChatModel
    @ObservedObject var session: AdminSession
    @ObservedObject var tiktok: TikTokSession
    @EnvironmentObject private var router: Router
    @State private var input = ""
    @State private var adminLogin = false
    private static let termsPath = "/legal/policies/and/procedures/hallie/terms"

    var body: some View {
        VStack(spacing: 0) {
            header
            if m.menuOpen { menu }
            list
            composer
        }
        .background {
            // Hallie's photo is the chat itself, dimmed by half.
            Color.clear.overlay(alignment: .top) {
                SiteImage(src: "/bg-hallie.png") { image, _ in if let image { image.resizable().scaledToFill() } }
            }
            .overlay(Theme.navy.opacity(0.5))
        }
        .clipShape(RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(Theme.toggle, lineWidth: 2))
        .shadow(color: Theme.purple.opacity(0.4), radius: 8)
        .padding(8)
        .background(SiteBackground(backdrop: .mark))
        .task(id: "\(session.hasAccount)-\(session.isAdmin)-\(tiktok.connected)") { await m.load() }
        .sheet(isPresented: $adminLogin) {
            NavigationStack {
                AdminLoginView(session: session)
                    .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { adminLogin = false } } }
            }
        }
        .onChange(of: session.isAdmin) { _, on in
            if on, adminLogin { adminLogin = false; m.resume() }
        }
    }

    // MARK: Header
    private var header: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 10) {
                Button("← Back") { router.open("/hallie") }.font(Theme.font(15, .bold)).foregroundStyle(Theme.ice)
                Text("Chat with Hallie™").font(Theme.font(16, .bold)).foregroundStyle(Theme.title).lineLimit(1).minimumScaleFactor(0.7)
                Spacer(minLength: 0)
                SiteMenu()
            }
            HStack(spacing: 8) {
                Spacer(minLength: 0)
                Button("Menu") { m.menuOpen.toggle() }.buttonStyle(ChatChip())
                Button(m.syncBusy ? "Deleting…" : "Delete chat") { m.deleteChat() }.buttonStyle(ChatChip()).disabled(m.syncBusy || m.typing)
                if m.accountOn { Button("Log out") { m.logOut() }.buttonStyle(ChatChip()).disabled(m.syncBusy) }
            }
        }
        .padding(12).background(Theme.navy.opacity(0.45))
        .overlay(alignment: .bottom) { Theme.purple.opacity(0.2).frame(height: 1) }
    }
    private var menu: some View {
        VStack(alignment: .leading, spacing: 8) {
            if m.accountOn {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(m.chats.indices, id: \.self) { i in
                            let id = m.chats[i].str("id") ?? ""
                            Button { m.open(id) } label: { Text(m.chats[i].str("title") ?? "New chat").lineLimit(1).frame(maxWidth: 140) }
                                .buttonStyle(ChatChip(on: id == m.chatId))
                        }
                        Button("New chat") { m.newChat() }.buttonStyle(ChatChip())
                    }
                }.disabled(m.syncBusy || m.typing)
            } else {
                Text("Sign in below to keep your chats on every device.")
            }
            HStack(spacing: 8) {
                if !session.hasAccount { Button { router.tab = .account } label: { Text("Log in").frame(maxWidth: .infinity) }.buttonStyle(ChatChip()) }
                Button { router.tab = .account } label: { Text("Account settings").frame(maxWidth: .infinity) }.buttonStyle(ChatChip())
            }
            if !m.syncNote.isEmpty { Text(m.syncNote).foregroundStyle(Theme.hex(0xf9a8d4)) }
        }
        .font(Theme.font(13)).foregroundStyle(Theme.hex(0xc084fc))
        .padding(12).frame(maxWidth: .infinity, alignment: .leading).background(.black.opacity(0.35))
    }

    // MARK: Messages
    private var list: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(spacing: 12) {
                    if m.messages.isEmpty, m.loaded { bubble("Hey, I'm Hallie. Ask me anything.", fromUser: false) }
                    ForEach(m.messages) { row($0) }
                    if m.typing { bubble("Hallie is typing…", fromUser: false) }
                    Color.clear.frame(height: 1).id("end")
                }.padding(16)
            }
            .scrollDismissesKeyboard(.interactively)
            .defaultScrollAnchor(.bottom)
            .onChange(of: m.messages.count) { _, _ in withAnimation { proxy.scrollTo("end", anchor: .bottom) } }
            .onChange(of: m.typing) { _, _ in withAnimation { proxy.scrollTo("end", anchor: .bottom) } }
        }
    }
    private func bubble(_ text: String, fromUser: Bool) -> some View {
        let shape = UnevenRoundedRectangle(topLeadingRadius: 12, bottomLeadingRadius: fromUser ? 12 : 2, bottomTrailingRadius: fromUser ? 2 : 12, topTrailingRadius: 12)
        return Text(Self.bold(text)).font(Theme.font(14)).lineSpacing(3).textSelection(.enabled)
            .foregroundStyle(fromUser ? Theme.hex(0x67e8f9) : Theme.hex(0xc084fc))
            .padding(.horizontal, 14).padding(.vertical, 10)
            .background(.black.opacity(0.5), in: shape)
            .background(.ultraThinMaterial.opacity(0.5), in: shape)
            .overlay(shape.stroke(Theme.purple.opacity(0.3)))
            .frame(maxWidth: .infinity, alignment: fromUser ? .trailing : .leading)
            .padding(fromUser ? .leading : .trailing, 44)
    }
    /// **bold**, the only styling her replies use.
    private static func bold(_ text: String) -> AttributedString {
        let parts = text.components(separatedBy: "**")
        guard parts.count > 2, parts.count % 2 == 1 else { return AttributedString(text) }
        var out = AttributedString()
        for (i, part) in parts.enumerated() {
            var piece = AttributedString(part)
            if i % 2 == 1 { piece.inlinePresentationIntent = .stronglyEmphasized }
            out += piece
        }
        return out
    }
    private func row(_ msg: ChatMessage) -> some View {
        VStack(alignment: msg.fromUser ? .trailing : .leading, spacing: 8) {
            bubble(msg.text, fromUser: msg.fromUser)
            if let p = msg.pending { confirmCard(msg, p) }
            if msg.connect {
                action(session.hasAccount ? "connect me to your tiktok" : "create or sign in to a TJB account") {
                    if session.hasAccount { tiktok.connect() } else { router.tab = .account }
                }.disabled(tiktok.busy)
                if !tiktok.error.isEmpty { Note(tiktok.error, Theme.warn) }
            }
            if msg.adminLogin { action("log in as admin") { adminLogin = true } }
            Text(msg.time).font(Theme.font(11)).foregroundStyle(Theme.ice).shadow(color: .black, radius: 2)
        }
    }
    private func action(_ title: String, _ tap: @escaping () -> Void) -> some View {
        Button(action: tap) {
            Text(title).font(Theme.font(15, .semibold)).foregroundStyle(Theme.ice)
                .padding(.horizontal, 18).frame(minHeight: 44)
                .background(Theme.toggle, in: RoundedRectangle(cornerRadius: 12))
        }.buttonStyle(.plain)
    }
    private func confirmCard(_ msg: ChatMessage, _ p: ChatMessage.Pending) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(p.summary).font(Theme.font(14)).foregroundStyle(Theme.pink)
            if msg.state == .open || msg.state == .confirming {
                HStack(spacing: 8) {
                    Button { m.confirm(msg) } label: {
                        Text(msg.state == .confirming ? "Working…" : p.count > 1 ? "Confirm all" : "Confirm")
                            .foregroundStyle(Theme.ice).frame(maxWidth: .infinity, minHeight: 44).background(Theme.purple, in: RoundedRectangle(cornerRadius: 8))
                    }
                    Button { m.cancel(msg) } label: {
                        Text("Cancel").foregroundStyle(Theme.title).frame(maxWidth: .infinity, minHeight: 44)
                            .contentShape(Rectangle()).overlay(RoundedRectangle(cornerRadius: 8).stroke(Theme.purple.opacity(0.5)))
                    }
                }
                .buttonStyle(.plain).font(Theme.font(15, .semibold))
                .disabled(msg.state != .open || m.typing).opacity(msg.state != .open || m.typing ? 0.5 : 1)
            } else {
                Text(msg.state == .done ? "Confirmed" : "Cancelled").font(Theme.font(12, .semibold)).foregroundStyle(Theme.dim)
            }
        }
        .padding(12).background(Theme.navy.opacity(0.9), in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.purple.opacity(0.5)))
    }

    // MARK: Composer
    private var composer: some View {
        VStack(spacing: 8) {
            HStack(spacing: 8) {
                TextField("", text: $input, prompt: Text("Message Hallie…").foregroundStyle(Theme.hex(0xff6ab0)))
                    .foregroundStyle(Theme.ice).padding(.horizontal, 14).frame(minHeight: 48)
                    .background(Theme.card, in: RoundedRectangle(cornerRadius: 8))
                    .overlay(RoundedRectangle(cornerRadius: 8).stroke(Theme.hex(0xc084fc)))
                    .submitLabel(.send).onSubmit(send)
                    .accessibilityLabel("Message Hallie")
                Button(action: send) {
                    Text("Send").font(Theme.font(16, .heavy)).foregroundStyle(Theme.ice).padding(.horizontal, 16).frame(minHeight: 48)
                        .background(Theme.hex(0x6d28d9), in: RoundedRectangle(cornerRadius: 8))
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(Theme.hex(0xc084fc)))
                }
                .buttonStyle(.plain).disabled(cannotSend).opacity(cannotSend ? 0.5 : 1)
            }
            HStack(spacing: 0) {
                Text("By chatting you agree to the ")
                Button { router.open(Self.termsPath) } label: { Text("Hallie Terms").underline().foregroundStyle(Theme.hex(0xc084fc)) }.buttonStyle(.plain)
                Text(".")
            }.font(Theme.font(11)).foregroundStyle(Theme.lilac)
        }
        .padding(12).background(Theme.navy)
    }
    private var cannotSend: Bool { m.typing || m.syncBusy || input.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    private func send() {
        guard !cannotSend else { return }
        m.send(input)
        input = ""
    }
}

/// The chat header's buttons.
private struct ChatChip: ButtonStyle {
    var on = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(Theme.font(14, .heavy))
            .foregroundStyle(on ? Theme.hex(0x3b0764) : Theme.ice)
            .padding(.horizontal, 10).padding(.vertical, 9)
            .background(on ? Color.white : Theme.hex(0x4c1d95), in: RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).stroke(Theme.hex(0xc084fc)))
            .opacity(configuration.isPressed ? 0.7 : 1)
    }
}
