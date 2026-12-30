import Foundation

/// The TikTok connection. The lasting TikTok credentials stay encrypted on the site; the Keychain holds only
/// the reference the website keeps in its cookie, and TikTokAPI borrows a short-lived token in memory.
@MainActor
final class TikTokSession: ObservableObject {
    static let account = "acct_token"
    @Published var connected = false
    @Published var busy = false
    @Published var error = ""
    private let web = WebSignIn()

    init() { connected = Self.hasValidToken() }

    /// Asks the site. The connection belongs to the TJB account, so it can be made or removed on the
    /// website or another device; the site's answer also brings this device its reference.
    func refresh() async {
        let r = await SiteAPI.call("api/system/status", timeout: 20)
        guard r.status == 200, let now = r.json["connected"] as? Bool else { return }   // offline: keep what we know
        if connected != now { connected = now }
    }
    func reload() { Task { await refresh() } }

    static func hasValidToken() -> Bool {
        guard let raw = Keychain.read(account)?.removingPercentEncoding,
              let obj = (try? JSONSerialization.jsonObject(with: Data(raw.utf8))) as? JSON else { return false }
        if let expires = obj["expires_at"] as? Double, Date().timeIntervalSince1970 * 1000 > expires { return false }
        return true
    }

    func connect() {
        guard !busy else { return }
        busy = true; error = ""
        Task {
            defer { busy = false }
            do {
                guard let r = try await web.run(path: "auth/tiktok/system-login") else { return }
                let reply = await SiteAPI.call("api/app/tiktok-token", body: ["code": r.code, "verifier": r.verifier])
                if let e = reply.error { error = e }
                await refresh()
            } catch { self.error = error.localizedDescription }
        }
    }

    func forget() {
        Keychain.delete(Self.account)
        TikTokAPI.forget()
        connected = false
    }
}
