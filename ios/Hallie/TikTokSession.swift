import Foundation
import AuthenticationServices
import CryptoKit
import UIKit

/// TikTok sign-in for the app. The sign-in runs in a private browser sheet on the site; the site hands
/// the login back with a one-time code that only works with a secret this app generated (PKCE-style).
/// The login lives only in the Keychain on this device, in the same form the website keeps it in its cookie.
@MainActor
final class TikTokSession: NSObject, ObservableObject, ASWebAuthenticationPresentationContextProviding {
    static let account = "acct_token"
    @Published var connected = false
    @Published var busy = false
    @Published var error = ""
    private var authSession: ASWebAuthenticationSession?

    override init() {
        super.init()
        connected = Self.hasValidToken()
    }

    /// True when a saved login exists and has not expired.
    static func hasValidToken() -> Bool {
        guard let raw = Keychain.read(account),
              let decoded = raw.removingPercentEncoding,
              let data = decoded.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return false }
        if let expires = obj["expires_at"] as? Double, Date().timeIntervalSince1970 * 1000 > expires { return false }
        return true
    }

    private static func randomURLSafe(_ bytes: Int) -> String {
        var data = Data(count: bytes)
        _ = data.withUnsafeMutableBytes { SecRandomCopyBytes(kSecRandomDefault, bytes, $0.baseAddress!) }
        return data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    func connect() {
        guard !busy else { return }
        error = ""
        busy = true
        let verifier = Self.randomURLSafe(32)
        let challenge = SHA256.hash(data: Data(verifier.utf8)).map { String(format: "%02x", $0) }.joined()
        var parts = URLComponents(url: AdminSession.base.appendingPathComponent("auth/tiktok/system-login"), resolvingAgainstBaseURL: false)!
        parts.queryItems = [URLQueryItem(name: "app_challenge", value: challenge)]
        let session = ASWebAuthenticationSession(url: parts.url!, callbackURLScheme: "hallie") { [weak self] url, err in
            Task { @MainActor in await self?.finish(url: url, err: err, verifier: verifier) }
        }
        session.presentationContextProvider = self
        session.prefersEphemeralWebBrowserSession = true
        authSession = session
        if !session.start() {
            busy = false
            error = "Could not open the TikTok sign-in."
        }
    }

    func disconnect() {
        Keychain.delete(Self.account)
        connected = false
    }

    private func finish(url: URL?, err: Error?, verifier: String) async {
        defer { busy = false; authSession = nil }
        if let err = err as? ASWebAuthenticationSessionError, err.code == .canceledLogin { return }
        if err != nil { error = "The TikTok sign-in did not finish."; return }
        guard let url,
              let code = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "code" })?.value,
              code.count == 32 else { error = "The TikTok sign-in did not return a code. Try again."; return }
        var req = URLRequest(url: AdminSession.base.appendingPathComponent("api/app/tiktok-token"))
        req.httpMethod = "POST"
        req.timeoutInterval = 30
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("1", forHTTPHeaderField: "x-hallie-app")
        req.httpBody = try? JSONSerialization.data(withJSONObject: ["code": code, "verifier": verifier])
        do {
            let (data, resp) = try await URLSession.shared.data(for: req)
            let json = (try? JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
            guard (resp as? HTTPURLResponse)?.statusCode == 200, let token = json["token"] as? String else {
                error = (json["error"] as? String) ?? "The TikTok sign-in could not be completed."
                return
            }
            Keychain.save(Self.account, token)
            connected = true
        } catch {
            self.error = "Could not reach the site."
        }
    }

    nonisolated func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        MainActor.assumeIsolated {
            UIApplication.shared.connectedScenes
                .compactMap { $0 as? UIWindowScene }
                .flatMap { $0.windows }
                .first { $0.isKeyWindow } ?? ASPresentationAnchor()
        }
    }
}
