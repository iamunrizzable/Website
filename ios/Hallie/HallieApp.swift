import SwiftUI

@main
struct HallieApp: App {
    @StateObject private var admin = AdminSession()
    @StateObject private var brain = Brain()
    @StateObject private var tiktok = TikTokSession()

    var body: some Scene {
        WindowGroup {
            Group {
                if admin.checking { ProgressView() }
                else {
                    // Like the website: Hallie is open to everyone. Signing in only unlocks tools.
                    TabView {
                        ChatView(brain: brain, admin: admin).tabItem { Label("Chat", systemImage: "bubble.left.and.bubble.right") }
                        // The website's own pages, live: nothing re-implemented.
                        SiteView(path: "hallie/tiktok/moderation/system").tabItem { Label("Moderation", systemImage: "shield.lefthalf.filled") }
                        SiteView(path: "").tabItem { Label("Website", systemImage: "globe") }
                        ScrollView {
                            VStack(spacing: 16) {
                                if admin.signedIn {
                                    Text(admin.isAdmin ? "Signed in as admin" : "Signed in with Apple").foregroundStyle(.secondary)
                                    Button("Sign out", role: .destructive) { admin.signOut() }
                                } else {
                                    SignInView(admin: admin)
                                }
                                Divider()
                                if tiktok.connected {
                                    Text("TikTok connected").foregroundStyle(.secondary)
                                    Button("Disconnect TikTok", role: .destructive) { tiktok.disconnect() }
                                } else {
                                    Button("Connect TikTok") { tiktok.connect() }.disabled(tiktok.busy)
                                    if !tiktok.error.isEmpty {
                                        Text(tiktok.error).font(.footnote).foregroundStyle(.red).multilineTextAlignment(.center)
                                    }
                                }
                            }.padding()
                        }.tabItem { Label("Account", systemImage: "person.crop.circle") }
                    }
                    .task { await brain.start() }
                }
            }
            .tint(Color(red: 1.0, green: 0.18, blue: 0.58))
            .preferredColorScheme(.dark)
            .task { await admin.restore() }
        }
    }
}
