import Foundation
import Security

/// Admin sign-in for the app: password, then the emailed code, then the authenticator code.
/// The session cookie lives only in the Keychain on this device.
@MainActor
final class AdminSession: ObservableObject {
    static let base = URL(string: "https://tjbmanagementinc.com")!
    @Published var signedIn = false
    @Published var checking = true
    @Published var error = ""

    private let account = "admin_session"
    static let appleAccount = "apple_session"
    static let deviceAccount = "apple_device"
    /// True for the admin login; false for a TJB account signed in with Apple.
    @Published var isAdmin = false

    func restore() async {
        defer { checking = false }
        if let token = Keychain.read(account) {
            if await verify(token) { isAdmin = true; signedIn = true; return }
            Keychain.delete(account)
        }
        if let session = Keychain.read(Self.appleAccount) {
            let device = Keychain.read(Self.deviceAccount) ?? ""
            if (try? await appleCall(["action": "me", "session": session, "device": device]))?["signedIn"] as? Bool == true {
                isAdmin = false; signedIn = true; return
            }
            Keychain.delete(Self.appleAccount)
            Keychain.delete(Self.deviceAccount)
        }
        isAdmin = false
        signedIn = false
    }

    /// Sign in with Apple: the site checks Apple's token and, if that Apple ID is
    /// connected to a TJB account, returns that login's session.
    func signInWithApple(identityToken: String) async {
        error = ""
        do {
            let json = try await appleCall(["action": "signin", "identityToken": identityToken])
            guard let session = json["session"] as? String, !session.isEmpty,
                  let device = json["device"] as? String, !device.isEmpty else {
                error = (json["error"] as? String) ?? "Apple sign-in failed."
                return
            }
            Keychain.save(Self.appleAccount, session)
            Keychain.save(Self.deviceAccount, device)
            isAdmin = false
            signedIn = true
        } catch { self.error = "Could not reach the site." }
    }

    private func appleCall(_ payload: [String: String]) async throws -> [String: Any] {
        var req = URLRequest(url: Self.base.appendingPathComponent("api/app/apple"))
        req.httpMethod = "POST"
        req.timeoutInterval = 30
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("1", forHTTPHeaderField: "x-hallie-app")
        req.httpBody = try JSONSerialization.data(withJSONObject: payload)
        let (data, _) = try await URLSession.shared.data(for: req)
        return (try? JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
    }

    /// Which step is next: "" (password), "email" or "totp".
    @Published var awaiting = ""
    private var stageToken = ""

    /// Step 1: username and password. The site then asks for the emailed code and the
    /// authenticator code, one at a time. (A passkey step is not supported in the app yet.)
    func signIn(username: String, password: String) async {
        await post(["username": username, "password": password])
    }

    func submit(code: String) async {
        await post(["stageToken": stageToken, "stage": awaiting, "code": code])
    }

    func startOver() { awaiting = ""; stageToken = ""; error = "" }

    private func post(_ payload: [String: String]) async {
        error = ""
        var req = URLRequest(url: Self.base.appendingPathComponent("api/admin/login"))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONSerialization.data(withJSONObject: payload)
        do {
            let (data, resp) = try await URLSession.shared.data(for: req)
            guard let http = resp as? HTTPURLResponse else { error = "No response."; return }
            let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            guard http.statusCode == 200 else {
                error = (json?["error"] as? String) ?? "Sign-in failed (\(http.statusCode))."
                return
            }
            if json?["complete"] as? Bool == true,
               let cookie = HTTPCookie.cookies(withResponseHeaderFields: http.allHeaderFields as! [String: String], for: Self.base)
                   .first(where: { $0.name == "admin_session" }) {
                Keychain.save(account, cookie.value)
                isAdmin = true
                signedIn = true
                awaiting = ""; stageToken = ""
            } else if let next = json?["next"] as? String, let token = json?["stageToken"] as? String {
                if next == "passkey" || next == "enroll-passkey" {
                    error = "This account needs a passkey, which the app cannot use yet. Sign in on the website."
                    return
                }
                stageToken = token
                awaiting = next
            } else {
                error = "Sign-in failed."
            }
        } catch { self.error = "Could not reach the site." }
    }

    func signOut() {
        Keychain.delete(account)
        Keychain.delete(Self.appleAccount)
        Keychain.delete(Self.deviceAccount)
        isAdmin = false
        signedIn = false
    }

    private func verify(_ token: String) async -> Bool {
        var req = URLRequest(url: Self.base.appendingPathComponent("api/admin/me"))
        req.setValue("admin_session=\(token)", forHTTPHeaderField: "Cookie")
        guard let (data, resp) = try? await URLSession.shared.data(for: req),
              (resp as? HTTPURLResponse)?.statusCode == 200,
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return false }
        return json["key"] as? String == "session"
    }
}

enum Keychain {
    private static func query(_ account: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "com.tjbmanagementinc.hallie",
         kSecAttrAccount as String: account]
    }
    static func save(_ account: String, _ value: String) {
        delete(account)
        var q = query(account)
        q[kSecValueData as String] = Data(value.utf8)
        q[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        SecItemAdd(q as CFDictionary, nil)
    }
    static func read(_ account: String) -> String? {
        var q = query(account)
        q[kSecReturnData as String] = true
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }
    static func delete(_ account: String) { SecItemDelete(query(account) as CFDictionary) }
}
