import SwiftUI

@main
struct HallieApp: App {
    @StateObject private var device = DeviceCheck()
    @StateObject private var state = AppState()

    var body: some Scene {
        WindowGroup {
            DeviceGate(device: device) { RootView(state: state, session: state.session, router: state.router).environmentObject(device) }
                .tint(Color(red: 1.0, green: 0.18, blue: 0.58))
                .preferredColorScheme(.dark)
        }
    }
}

/// The app's one set of logins and connections, the open chat and Hallie's model.
@MainActor
final class AppState: ObservableObject {
    let session: AdminSession
    let tiktok: TikTokSession
    let chat: ChatModel
    let router = Router()
    let account: AccountModel
    init() {
        let s = AdminSession(), t = TikTokSession()
        session = s; tiktok = t
        chat = ChatModel(session: s, tiktok: t)
        account = AccountModel(session: s, tiktok: t)
    }
}

/// Goes up each time the app comes back from the background. Screens reload when it changes,
/// because iOS can cut off whatever they were loading while the app was away.
private struct ResumesKey: EnvironmentKey { static let defaultValue = 0 }
extension EnvironmentValues {
    var resumes: Int {
        get { self[ResumesKey.self] }
        set { self[ResumesKey.self] = newValue }
    }
}

struct RootView: View {
    let state: AppState
    @ObservedObject var session: AdminSession
    @ObservedObject var router: Router
    @Environment(\.scenePhase) private var phase
    @State private var maintenance = false
    @State private var resumes = 0
    @State private var away = false
    @ObservedObject private var siri = SiriAsk.shared

    var body: some View {
        Group {
            if session.checking { ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity).background(SiteBackground()) } else { tabs }
        }
        .environmentObject(router)
        .environment(\.resumes, resumes)
        .onChange(of: siri.asked, initial: true) { _, _ in if siri.waiting { router.tab = .chat } }
        .task { await checkMaintenance(); await session.restore(); await state.tiktok.refresh() }
        .onChange(of: phase) { _, new in
            if new == .background { away = true }
            guard new == .active else { return }
            let back = away
            away = false
            if back { resumes += 1 }
            Task { await checkMaintenance(); if back { await session.restore() }; await state.tiktok.refresh() }
        }
    }

    /// Pages are open to everyone. Hallie and the moderation system need a TJB account, as on the website.
    private var tabs: some View {
        TabView(selection: $router.tab) {
            HomeView().tabItem { Label("Home", systemImage: "house") }.tag(Router.Tab.home)
            NavigationStack { AccountView(session: session, tiktok: state.tiktok, m: state.account) }
                .tabItem { Label("Account", systemImage: "person.crop.circle") }.tag(Router.Tab.account)
            gate {
                if session.signedIn { ChatView(m: state.chat, brain: state.chat.brain, voice: state.chat.voice, session: session, tiktok: state.tiktok) }
                else { NeedsAccount(text: "Create or sign in to a TJB account to chat with me.") }
            }.tabItem { Label("Hallie", systemImage: "bubble.left.and.bubble.right") }.tag(Router.Tab.chat)
            gate {
                if session.signedIn { NavigationStack { ModerationView(admin: session, tiktok: state.tiktok) } }
                else { NeedsAccount(text: "Create or sign in to a TJB account first.") }
            }.tabItem { Label("Moderation", systemImage: "shield.lefthalf.filled") }.tag(Router.Tab.moderation)
        }
    }

    @ViewBuilder private func gate<C: View>(@ViewBuilder _ content: () -> C) -> some View {
        if maintenance {
            VStack(spacing: 16) {
                Text("We have taken our systems offline for maintenance.").font(.title2.bold()).foregroundStyle(Theme.warn)
                Text("Thank you for your patience, we look forward to bringing our systems back online as soon as our system upgrades and maintenance are complete.").foregroundStyle(Theme.pink)
                BigButton(title: "System Status →") { router.open("/system/status") }
            }
            .multilineTextAlignment(.center).frame(maxWidth: 460).padding(28).frame(maxWidth: .infinity, maxHeight: .infinity).background(SiteBackground())
        } else { content() }
    }

    /// Like the website, only a clear "yes" from the site counts as maintenance.
    private func checkMaintenance() async {
        let r = await SiteAPI.call("api/maintenance", timeout: 3)
        maintenance = r.json["maintenance"] as? Bool == true
    }
}
