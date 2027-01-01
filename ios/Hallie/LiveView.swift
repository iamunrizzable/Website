import SwiftUI

/// LIVE mode: Hallie sits next to the host, reads the chat and answers out loud.
@MainActor
final class LiveHost: ObservableObject {
    @Published var chat = LiveChat()
    @Published var on = false
    @Published var onlyCalled = false
    @Published var saying = ""
    @Published var note = ""
    let reader = LiveReader()
    let voice = Voice()
    private var blocked: ((String) -> Bool)?   // for viewers' comments
    private var ownBlocked: ((String) -> Bool)?   // for her own words: she may cuss
    private var loop: Task<Void, Never>?
    private var thinking = false
    private var talk: [ChatTurn] = []   // the last few turns, so she follows along

    func open(_ username: String) {
        blocked = TikTokAPI.judge()
        ownBlocked = TikTokAPI.judge(cussing: true)
        reader.heard = { [weak self] in self?.chat.add($0, $1) }
        reader.open(username)
        UIApplication.shared.isIdleTimerDisabled = true
    }
    func close() {
        stop(); voice.stop(); reader.close()
        UIApplication.shared.isIdleTimerDisabled = false
    }
    func start() {
        // Without the filter she does not speak to an audience at all.
        guard blocked != nil, ownBlocked != nil else { note = "The comment filter could not start, so Hallie stays quiet."; return }
        note = ""; on = true
        loop?.cancel()
        loop = Task {
            while !Task.isCancelled {
                if !thinking, voice.reading == nil, !voice.listening, let c = pick() { await answer("A viewer called \(c.name) commented: \"\(c.text)\"", lead: "\(c.name) says: \(c.text). ", comment: c.text) }
                try? await Task.sleep(for: .milliseconds(400))
            }
        }
    }
    func stop() { on = false; loop?.cancel(); loop = nil; voice.hush(); saying = "" }
    private func pick() -> LiveChat.Comment? {
        guard let blocked else { return nil }
        return chat.next(onlyCalled: onlyCalled) { blocked($0.text) || blocked($0.name) || Slurs.has($0.text) || Slurs.has($0.name) || LiveChat.says($0.text + " " + $0.name, LiveChat.personal) }
    }
    /// The host talks to her with the microphone.
    func hostTalks() {
        voice.listen { [weak self] words in
            guard let self else { return }
            Task { await self.answer("The host says to you: \"\(words)\"", lead: "") }
        }
    }
    private func answer(_ ask: String, lead: String, comment: String? = nil) async {
        while thinking { try? await Task.sleep(for: .milliseconds(100)); if Task.isCancelled { return } }
        guard let ownBlocked, on else { return }
        thinking = true; defer { thinking = false }
        saying = "Thinking…"
        // Her example chats are about made-up people.
        let turns = [ChatTurn(role: "system", content: halliePersona + LiveChat.rules + Tone.note(for: comment ?? ask, host: true, viewer: comment != nil))] + talk.suffix(6) + [ChatTurn(role: "user", content: ask)]
        do {
            let raw = try await PhoneModel.shared.reply(to: turns, tools: [], maxTokens: 120, temperature: 0.8) { _ in }
            guard on, !Task.isCancelled, let text = LiveChat.spoken(Tone.kind(Tone.ownWords(Tone.human(raw, ask: comment ?? ask, live: true), ask: comment ?? ""), ask: comment ?? "roast"), blocked: ownBlocked) else { saying = ""; return }
            talk = (talk + [ChatTurn(role: "user", content: ask), ChatTurn(role: "assistant", content: text)]).suffix(6)
            saying = text
            voice.say(lead + text, of: UUID().uuidString)
        } catch { saying = ""; if !Task.isCancelled { note = error.localizedDescription } }
    }
}

struct LiveView: View {
    let username: String
    @StateObject private var host = LiveHost()
    var body: some View { LiveScreen(username: username, host: host, reader: host.reader, voice: host.voice) }
}

private struct LiveScreen: View {
    let username: String
    @ObservedObject var host: LiveHost
    @ObservedObject var reader: LiveReader
    @ObservedObject var voice: Voice
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Panel(title: "Hallie on LIVE") {
                    status
                    BigButton(title: host.on ? "Pause Hallie" : "Start Hallie", disabled: !host.on && reader.state != .reading) { host.on ? host.stop() : host.start() }
                    Button(voice.listening ? "Stop and send" : "Talk to Hallie") { host.hostTalks() }.buttonStyle(SiteButton(wide: true)).disabled(!host.on)
                    Toggle("Only answer when they say Hallie", isOn: $host.onlyCalled).tint(Theme.purple).foregroundStyle(Theme.pink).font(.subheadline)
                    if !host.saying.isEmpty { Note(host.saying, Theme.title) }
                    if !host.note.isEmpty { Note(host.note, Theme.warn) }
                    if !voice.note.isEmpty { Note(voice.note, Theme.warn) }
                }
                Panel(title: "Chat") {
                    if host.chat.recent.isEmpty { Note("New comments show up here.", Theme.dim) }
                    ForEach(host.chat.recent.suffix(12).reversed()) { c in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(c.name).font(.caption.weight(.semibold)).foregroundStyle(Theme.heading)
                            Text(c.text).font(.subheadline).foregroundStyle(Theme.pink)
                        }
                    }
                }
                Panel(title: "TikTok's page") {
                    Note("If TikTok asks for something here, answer it yourself. The sound is off on purpose.", Theme.dim)
                    LivePage(web: reader.web).frame(height: 420).clipShape(RoundedRectangle(cornerRadius: 10))
                }
            }.padding()
        }
        .background(Theme.navy)
        .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Done") { dismiss() } } }
        .onAppear { host.open(username) }
        .onDisappear { host.close() }
        .onChange(of: phase) { _, new in if new == .background { host.stop(); voice.stop() } }
    }
    @ViewBuilder private var status: some View {
        switch reader.state {
        case .loading: Note("Opening your LIVE. Go live on your other device first.", Theme.dim)
        case .reading: Note(host.on ? "Hallie is reading the chat." : "Chat found. Tap Start when you're ready.", Theme.good)
        case .failed(let why): Note("TikTok's page did not open. \(why)", Theme.warn); again
        case .ended: Note("TikTok says this LIVE has ended. Go live on your other device, then try again.", Theme.warn); again
        case .noChat(let parts):
            Note("I can't find the chat on TikTok's page. Make sure you're live, then try again.", Theme.warn); again
            ShareLink("Send this to support", item: "LIVE page parts: \(parts)").buttonStyle(SiteButton(wide: true))
        }
    }
    private var again: some View { Button("Try again") { reader.open(username) }.buttonStyle(SiteButton(wide: true)) }
}

struct LivePanel: View {
    @ObservedObject var tiktok: TikTokSession
    /// The name travels with the screen. With a separate yes/no, the screen opened with the empty name from before TikTok answered.
    private struct Host: Identifiable { let id: String }
    @State private var host: Host?
    @State private var problem = ""
    var body: some View {
        Panel(title: "Hallie on LIVE") {
            Note("Hallie reads your LIVE chat and answers out loud. Go live on one device and open this on another one near it. Stay on camera and tell viewers she's an AI.")
            Button("Open LIVE mode") {
                Task {
                    let r = await TikTokAPI.account()
                    if let u = r.data.str("username"), LiveReader.address(u) != nil { problem = ""; host = Host(id: u) }
                    else { problem = r.error ?? "TikTok did not say your username. Try again in a minute." }
                }
            }.buttonStyle(SiteButton(wide: true))
            if !problem.isEmpty { Note(problem, Theme.warn) }
        }
        .fullScreenCover(item: $host) { h in NavigationStack { LiveView(username: h.id) } }
    }
}
