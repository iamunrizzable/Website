import Foundation
import Security

/// Who is signed in: a TJB account, the admin, or nobody. The logins live only in the Keychain.
@MainActor
final class AdminSession: ObservableObject {
    nonisolated static let base = URL(string: "https://tjbmanagementinc.com")!
    static let appleAccount = "apple_session"    // hallie_session: the TJB account login
    static let deviceAccount = "apple_device"    // hallie_dev: this device's entry on that account
    private static let adminAccount = "admin_session"

    @Published var checking = true
    @Published var hasAccount = false
    @Published var isAdmin = false
    /// Hallie and her tools need one of these, exactly like the website.
    var signedIn: Bool { hasAccount || isAdmin }

    /// Asks the site whether the saved logins still work. With no connection, a saved login is kept.
    func restore() async {
        defer { checking = false }
        if Keychain.read(Self.adminAccount) != nil {
            let r = await SiteAPI.call("api/admin/me", timeout: 15)
            isAdmin = r.status == 200 ? r.json.str("key") == "session" : r.status != 401
            if !isAdmin { Keychain.delete(Self.adminAccount) }
        } else { isAdmin = false }
        if Keychain.read(Self.appleAccount) != nil {
            let r = await SiteAPI.call("api/hallie/account", body: ["action": "me"], timeout: 15)
            hasAccount = r.status != 200 || r.json["account"] is JSON
            if !hasAccount { Self.forgetAccount() }
        } else { hasAccount = false }
        if !signedIn { MailAccount.shared.disconnect() }
    }

    static func forgetAccount() {
        for item in [appleAccount, deviceAccount] { Keychain.delete(item) }
        TikTokAPI.forget()   // what TikTok answered for this account goes too
    }

    func signOutAdmin() async {
        _ = await SiteAPI.call("api/admin/logout", body: [:])
        Keychain.delete(Self.adminAccount)
        isAdmin = false
        if !hasAccount { MailAccount.shared.disconnect() }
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
