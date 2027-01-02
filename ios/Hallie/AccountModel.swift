import Foundation

/// The website's account page logic (app/hallie/account): same steps, same server actions, same wording.
@MainActor
final class AccountModel: ObservableObject {
    enum Mode { case login, signup, verify, chain, profile, reset, forgot }
    struct TotpSetup { let secret: String; let uri: String }

    @Published var mode: Mode = .login
    @Published var me: JSON = [:]
    @Published var passkeys: [JSON] = []
    @Published var connections: [JSON] = []
    @Published var stage: JSON = [:]
    @Published var totpSetup: TotpSetup?
    @Published var pendingId = ""
    @Published var error = ""
    @Published var busy = false
    // Reset
    @Published var resetTarget = "password"
    @Published var resetMethods: JSON = [:]
    @Published var resetStep = "target"
    @Published var resetMessage = ""
    // Settings
    @Published var settingsMessage = ""
    @Published var emailChangePending = false
    @Published var emailChangeMessage = ""

    private let keys = Passkeys()
    private let web = WebSignIn()
    private unowned let session: AdminSession
    private unowned let tiktok: TikTokSession

    init(session: AdminSession, tiktok: TikTokSession) { self.session = session; self.tiktok = tiktok }

    var next: String { stage.str("next") ?? "" }
    var needsPasskey: Bool { resetTarget != "passkey" && has("passkey") }

    private func call(_ body: JSON) async throws -> JSON {
        var full = body
        if let marker = DeviceCheck.sharedMarker { full["marker"] = marker }
        let r = await SiteAPI.call("api/hallie/account", body: full)
        if let e = r.error { throw SignInError(e) }
        return r.json
    }

    func run(_ work: @escaping @MainActor () async throws -> Void) {
        guard !busy else { return }
        busy = true; error = ""
        Task {
            do { try await work() } catch { self.error = error.localizedDescription }
            busy = false
        }
    }

    /// Like the website, a failed lookup reads as signed out; the saved login itself is only cleared by the site.
    func refresh() async {
        guard let data = try? await call(["action": "me"]) else { return }
        me = data["account"] as? JSON ?? [:]
        passkeys = data["passkeys"] as? [JSON] ?? []
        connections = data["connections"] as? [JSON] ?? []
        stage = [:]
        session.hasAccount = !me.isEmpty
        tiktok.reload()
        if !me.isEmpty { mode = .profile } else if mode == .profile { mode = .login }
    }

    private func advance(_ data: JSON) async throws {
        if data["complete"] as? Bool == true { await refresh(); return }
        stage = data
        totpSetup = nil
        mode = .chain
        if let e = data.str("emailError"), !e.isEmpty { error = e }
        if next == "enroll-totp" {
            let t = try await call(["action": "step", "stage": "enroll-totp", "phase": "options", "stageToken": token])
            totpSetup = TotpSetup(secret: t.str("secret") ?? "", uri: t.str("uri") ?? "")
        }
    }
    private var token: String { stage.str("stageToken") ?? "" }

    // MARK: Sign in and sign up
    func login(_ identifier: String, _ password: String) {
        run { try await self.advance(self.call(["action": "login", "identifier": identifier, "password": password])) }
    }
    func loginWithApple() {
        run {
            let identity = try await self.keys.appleToken()
            try await self.advance(self.call(["action": "login-apple", "identityToken": identity]))
        }
    }
    /// Apple verified the email, so a new account only needs a username.
    func appleSignup(_ username: String) {
        run { try await self.advance(self.call(["action": "apple-signup", "stageToken": self.token, "username": username])) }
    }
    func signup(_ username: String, _ email: String, _ password: String) {
        run {
            let d = try await self.call(["action": "signup", "username": username, "email": email, "password": password])
            self.pendingId = d.str("pendingId") ?? ""
            self.mode = .verify
        }
    }
    func verify(_ code: String) {
        run { try await self.advance(self.call(["action": "verify", "pendingId": self.pendingId, "code": code])) }
    }
    private func step(_ extra: JSON) async throws {
        var body: JSON = ["action": "step", "stage": next, "stageToken": token]
        body.merge(extra) { _, new in new }
        try await advance(call(body))
    }
    func submitCode(_ code: String) { run { try await self.step(["code": code]) } }
    func skip() { run { try await self.step(["skip": true]) } }
    func usePasskey() {
        run {
            let answer = try await self.keys.use(self.stage["options"] as? JSON ?? [:])
            try await self.step(["token": self.stage.str("token") ?? "", "response": answer])
        }
    }
    func enrollPasskey(_ name: String) {
        run {
            let start = try await self.call(["action": "step", "stage": "enroll-passkey", "phase": "options", "stageToken": self.token])
            let answer = try await self.keys.create(start["options"] as? JSON ?? [:])
            try await self.step(["phase": "verify", "token": start.str("token") ?? "", "response": answer, "name": name.isEmpty ? "My passkey" : name])
        }
    }
    func startOver() { stage = [:]; error = ""; mode = .login }
    func show(_ m: Mode) { error = ""; resetMessage = ""; mode = m }
    func forgotUsername(_ email: String) {
        run {
            _ = try await self.call(["action": "forgot-username", "email": email.trimmingCharacters(in: .whitespaces)])
            self.resetMessage = "If an account uses that email, we sent the username to it."
        }
    }

    // MARK: Reset, one page per item
    private func has(_ method: String) -> Bool { resetMethods[method] as? Bool == true }
    private var resetSteps: [String] {
        var s = ["target", "who"]
        if resetTarget != "password", has("password"), !has("noPassword") { s.append("password") }
        if resetTarget != "email", has("email") { s.append("email-code") }
        if resetTarget != "authenticator", has("authenticator") { s.append("authenticator") }
        if resetTarget == "password" { s.append("new-password") }
        if resetTarget == "email" { s.append("new-email") }
        return s + ["confirm"]
    }
    func openReset() { resetStep = "target"; resetMethods = [:]; show(.reset) }
    func resetSendEmail(_ identifier: String) {
        run {
            _ = try await self.call(["action": "reset-start", "identifier": identifier])
            self.resetMessage = "We emailed you a code."
        }
    }
    func resetBack() {
        error = ""; resetMessage = ""
        let steps = resetSteps
        guard let i = steps.firstIndex(of: resetStep), i > 0 else { mode = .login; return }
        resetStep = steps[i - 1]
    }
    struct ResetForm {
        var identifier = "", password = "", emailCode = "", totp = "", newPassword = "", newEmail = "", newEmailCode = ""
    }
    func resetNext(_ f: ResetForm) {
        let identifier = f.identifier.trimmingCharacters(in: .whitespaces)
        run {
            self.resetMessage = ""
            switch self.resetStep {
            case "who":
                let d = try await self.call(["action": "reset-options", "identifier": identifier])
                guard let methods = d["methods"] as? JSON else { throw SignInError("We could not find that account.") }
                guard methods[self.resetTarget] as? Bool == true else { throw SignInError("That is not turned on for this account.") }
                self.resetMethods = methods
                self.resetStep = self.resetSteps[2]
            case "new-email-code":
                _ = try await self.call(["action": "reset-email-finish", "identifier": identifier, "code": f.newEmailCode])
                self.resetStep = "done"
                self.resetMessage = "Email changed. Sign in again using your new email address."
            case "confirm":
                var proofs: JSON = ["password": f.password, "email": f.emailCode, "totp": f.totp]
                if self.needsPasskey {
                    let start = try await self.call(["action": "reset-passkey-options", "identifier": identifier])
                    guard let options = start["options"] as? JSON, let t = start.str("token") else {
                        throw SignInError("A passkey is enabled, but a passkey challenge could not be started.")
                    }
                    let answer = try await self.keys.use(options)
                    proofs["passkey"] = ["token": t, "response": answer] as JSON
                }
                var body: JSON = ["action": "reset-finish", "identifier": identifier, "target": self.resetTarget, "proofs": proofs, "newPassword": f.newPassword]
                if self.resetTarget == "email" { body["newEmail"] = f.newEmail }
                let result = try await self.call(body)
                if result["emailChangePending"] as? Bool == true {
                    self.resetStep = "new-email-code"
                    self.resetMessage = "A verification code was sent to the new email address."
                } else {
                    self.resetStep = "done"
                    self.resetMessage = "Done. Log in again. You will be asked to set up anything you reset."
                }
            default:
                let steps = self.resetSteps
                if let i = steps.firstIndex(of: self.resetStep), i + 1 < steps.count { self.resetStep = steps[i + 1] }
            }
        }
    }

    // MARK: Signed in
    /// An account made with Apple has no password until its owner adds one.
    var noPassword: Bool { me["hasPassword"] as? Bool == false }
    func addPassword(_ password: String) {
        run {
            _ = try await self.call(["action": "set-password", "password": password])
            self.me["hasPassword"] = true
            self.settingsMessage = "Password added."
        }
    }
    func isOff(_ key: String) -> Bool { (me["requirements"] as? JSON)?[key] as? Bool == false }
    func setRequirement(_ key: String, on: Bool, password: String) {
        run {
            self.settingsMessage = ""
            var body: JSON = ["action": "settings", "key": key, "on": on]
            if !on { body["password"] = password }
            let d = try await self.call(body)
            self.me["requirements"] = d["requirements"]
            self.settingsMessage = on ? "Turned on." : "Turned off."
        }
    }
    func startEmailChange(_ email: String, _ password: String) {
        run {
            _ = try await self.call(["action": "email-change-start", "email": email, "password": password])
            self.emailChangePending = true
            self.emailChangeMessage = "A verification code was sent to the new email address."
        }
    }
    func finishEmailChange(_ code: String) {
        run {
            _ = try await self.call(["action": "email-change-finish", "code": code])
            self.cancelEmailChange()
            self.signedOut()
            self.error = "Email changed. Sign in again using your new email address."
        }
    }
    func cancelEmailChange() { emailChangePending = false; emailChangeMessage = "" }

    func isConnected(_ id: String) -> Bool { connections.contains { $0.str("provider") == id } }
    func connect(_ id: String) {
        if id == "tiktok" { tiktok.connect(); return }
        run {
            let body: JSON
            if id == "apple" {
                let identity = try await self.keys.appleToken()
                body = ["provider": "apple", "identityToken": identity]
            } else {
                guard let r = try await self.web.run(path: "auth/hallie/\(id)") else { return }
                body = ["code": r.code, "verifier": r.verifier]
            }
            let reply = await SiteAPI.call("api/app/link", body: body)
            if let e = reply.error { throw SignInError(e) }
            await self.refresh()
        }
    }
    func disconnect(_ id: String) {
        run {
            let r = await SiteAPI.call("api/hallie/chats", body: ["action": "unlink", "provider": id])
            if let e = r.error { throw SignInError(e) }
            if id == "tiktok" { self.tiktok.forget() }
            await self.refresh()
        }
    }
    func addPasskey(_ name: String) {
        run {
            let start = try await self.call(["action": "passkey-options"])
            let answer = try await self.keys.create(start["options"] as? JSON ?? [:])
            _ = try await self.call(["action": "passkey-verify", "token": start.str("token") ?? "", "response": answer, "name": name])
            await self.refresh()
        }
    }
    func removePasskey(_ id: String) {
        run { _ = try await self.call(["action": "passkey-remove", "id": id]); await self.refresh() }
    }
    func restoreAccount() {
        run { _ = try await self.call(["action": "restore-account"]); await self.refresh() }
    }
    func logout() {
        run { _ = try await self.call(["action": "logout"]); self.signedOut() }
    }
    func deleteAccount(_ password: String) {
        run {
            _ = try await self.call(["action": "delete-account", "password": password])
            self.signedOut()
            self.error = "Your account is deactivated and will be deleted in 30 days. Log in again before then to restore it."
        }
    }
    private func signedOut() {
        Keychain.delete(AdminSession.appleAccount)
        me = [:]; passkeys = []; connections = []; settingsMessage = ""
        MailAccount.shared.disconnect()
        session.hasAccount = false
        tiktok.reload()
        mode = .login
    }
}
