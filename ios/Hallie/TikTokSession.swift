import Foundation

/// The TikTok connection. The TikTok credentials stay encrypted on the site; the Keychain holds only
/// the reference the website keeps in its cookie.
@MainActor
final class TikTokSession: ObservableObject {
    static let account = "acct_token"
    @Published var connected = false
    @Published var busy = false
    @Published var error = ""
    private let web = WebSignIn()

    init() { connected = Self.hasValidToken() }

    /// Signing in or out of a TJB account can add or remove the TikTok connection.
    func reload() { connected = Self.hasValidToken() }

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
                reload()
            } catch { self.error = error.localizedDescription }
        }
    }

    func forget() {
        Keychain.delete(Self.account)
        connected = false
    }
}
