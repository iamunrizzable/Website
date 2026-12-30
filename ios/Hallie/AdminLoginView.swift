import SwiftUI

/// The website's admin sign-in (app/admin/login): password, emailed code, authenticator, passkey.
@MainActor
final class AdminLoginModel: ObservableObject {
    @Published var stage: JSON = [:]
    @Published var error = ""
    @Published var busy = false
    private let keys = Passkeys()
    var next: String { stage.str("next") ?? "" }

    private func post(_ body: JSON) async throws -> JSON {
        let r = await SiteAPI.call("api/admin/login", body: body)
        if let e = r.error { throw SignInError(e) }
        return r.json
    }
    private func step(_ extra: JSON) async throws -> JSON {
        var body: JSON = ["stageToken": stage.str("stageToken") ?? "", "stage": next]
        body.merge(extra) { _, new in new }
        return try await post(body)
    }
    private func run(_ session: AdminSession, _ work: @escaping @MainActor () async throws -> JSON) {
        guard !busy else { return }
        busy = true; error = ""
        Task {
            do {
                let d = try await work()
                if d["complete"] as? Bool == true { stage = [:]; await session.restore() } else { stage = d }
            } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
    func signIn(_ s: AdminSession, _ username: String, _ password: String) { run(s) { try await self.post(["username": username, "password": password]) } }
    func submit(_ s: AdminSession, _ code: String) { run(s) { try await self.step(["code": code]) } }
    func usePasskey(_ s: AdminSession) {
        run(s) {
            let answer = try await self.keys.use(self.stage["options"] as? JSON ?? [:])
            return try await self.step(["token": self.stage.str("token") ?? "", "response": answer])
        }
    }
    func enrollPasskey(_ s: AdminSession) {
        run(s) {
            let start = try await self.step(["phase": "options"])
            let answer = try await self.keys.create(start["options"] as? JSON ?? [:])
            return try await self.step(["phase": "verify", "token": start.str("token") ?? "", "response": answer, "name": "Admin passkey"])
        }
    }
}

struct AdminLoginView: View {
    @ObservedObject var session: AdminSession
    @StateObject private var m = AdminLoginModel()
    @State private var username = ""
    @State private var password = ""
    @State private var code = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if !m.error.isEmpty { Text(m.error).font(.footnote).foregroundStyle(Theme.warn) }
                if session.isAdmin {
                    Note("Signed in as a TJB Administrator.", Theme.good)
                    Button("Sign out", role: .destructive) { Task { await session.signOutAdmin() } }.buttonStyle(SiteButton(wide: true))
                } else { steps }
            }
            .frame(maxWidth: 420, alignment: .leading).padding().frame(maxWidth: .infinity)
        }
        .background(SiteBackground())
        .navigationTitle("Admin").navigationBarTitleDisplayMode(.inline)
        .onChange(of: m.next) { _, _ in code = "" }
    }

    @ViewBuilder private var steps: some View {
        switch m.next {
        case "":
            InputField(label: "Username", kind: .username, text: $username)
            InputField(label: "Password", kind: .password, text: $password)
            BigButton(title: m.busy ? "Signing in…" : "Sign In", disabled: m.busy || username.isEmpty || password.isEmpty) { m.signIn(session, username, password); password = "" }
        case "passkey":
            Note("Last step: use Face ID, Touch ID or your screen lock to unlock your passkey")
            BigButton(title: m.busy ? "Waiting…" : "Use passkey", disabled: m.busy) { m.usePasskey(session) }
        case "enroll-passkey":
            Note("Create your passkey. Your phone will ask for Face ID, Touch ID or your screen lock.")
            BigButton(title: m.busy ? "Waiting…" : "Create passkey", disabled: m.busy) { m.enrollPasskey(session) }
        default:
            if m.next == "enroll-totp" { TotpSetupView(secret: m.stage.str("secret") ?? "", uri: m.stage.str("uri") ?? "") }
            InputField(label: m.next == "email" ? "Code we emailed you" : "Authenticator code", kind: .code, text: $code)
            BigButton(title: m.busy ? "Signing in…" : "Continue", disabled: m.busy || code.count != 6) { m.submit(session, code) }
        }
        if !m.next.isEmpty { Button("Start over") { m.stage = [:]; m.error = "" }.buttonStyle(SiteButton(wide: true)) }
    }
}
