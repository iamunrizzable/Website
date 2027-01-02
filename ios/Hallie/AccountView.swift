import CoreImage.CIFilterBuiltins
import AuthenticationServices
import SwiftUI

private let stageText: [String: String] = [
    "email": "Step 2: we emailed you a 6-digit code. Enter it here.",
    "totp": "Step 3: open your authenticator app (for example Oracle Mobile Authenticator) and enter the 6-digit code. It changes every 30 seconds.",
    "passkey": "Last step: use Face ID, Touch ID or your screen lock to unlock your passkey.",
    "enroll-passkey": "Create your passkey. Your phone will ask for Face ID, Touch ID or your screen lock, and keep the passkey safe in your Apple ID (iCloud Keychain).",
    "apple-username": "Pick a username to finish creating your TJB account.",
    "enroll-totp": "Add this account to your authenticator app, then enter the 6-digit code it shows.",
]
private let symbolNote = "Periods and underscores count: you'll need to type them exactly the same way every time you sign in."
private func hasSymbol(_ v: String) -> Bool { !v.contains("@") && v.contains { $0 == "." || $0 == "_" } }

/// A server date: milliseconds or ISO text.
func dateText(_ v: Any?) -> String {
    var date: Date?
    if let n = v as? NSNumber { date = Date(timeIntervalSince1970: n.doubleValue / 1000) }
    if let s = v as? String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        date = f.date(from: s) ?? ISO8601DateFormatter().date(from: s)
    }
    return date?.formatted(date: .numeric, time: .omitted) ?? ""
}

struct QRCodeView: View {
    let text: String
    private var image: UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        guard let out = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 8, y: 8)),
              let cg = CIContext().createCGImage(out, from: out.extent) else { return nil }
        return UIImage(cgImage: cg)
    }
    var body: some View {
        if let image {
            Image(uiImage: image).interpolation(.none).resizable().frame(width: 220, height: 220)
                .padding(8).background(.white, in: RoundedRectangle(cornerRadius: 8))
                .accessibilityLabel("Authenticator QR code")
        }
    }
}

/// One labelled input, the shape used on every account screen.
struct InputField: View {
    enum Kind { case plain, username, email, password, newPassword, code }
    let label: String
    let kind: Kind
    @Binding var text: String
    var placeholder = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if !label.isEmpty { Text(label).font(.footnote).foregroundStyle(Theme.lilac) }
            field
                .padding(12).foregroundStyle(Theme.title)
                .background(Theme.navy.opacity(0.7), in: RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.purple.opacity(0.35), lineWidth: 2))
                .accessibilityLabel(label.isEmpty ? placeholder : label)
        }
    }
    @ViewBuilder private var field: some View {
        switch kind {
        case .password: SecureField(placeholder, text: $text).textContentType(.password)
        case .newPassword: SecureField(placeholder, text: $text).textContentType(.newPassword)
        case .email: TextField(placeholder, text: $text).textContentType(.emailAddress).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
        case .username: TextField(placeholder, text: $text).textContentType(.username).textInputAutocapitalization(.never).autocorrectionDisabled()
        case .plain: TextField(placeholder, text: $text)
        case .code:
            TextField(placeholder, text: $text).textContentType(.oneTimeCode).keyboardType(.numberPad)
                .onChange(of: text) { _, new in
                    let digits = String(new.filter { $0.isASCII && $0.isNumber }.prefix(6))
                    if digits != new { text = digits }
                }
        }
    }
}

/// Apple's own button, "Continue with Apple".
struct AppleButton: UIViewRepresentable {
    let action: () -> Void
    func makeCoordinator() -> Tap { Tap() }
    func makeUIView(context: Context) -> ASAuthorizationAppleIDButton {
        let b = ASAuthorizationAppleIDButton(type: .continue, style: .white)
        b.cornerRadius = 12
        b.addTarget(context.coordinator, action: #selector(Tap.go), for: .touchUpInside)
        return b
    }
    func updateUIView(_ b: ASAuthorizationAppleIDButton, context: Context) { context.coordinator.action = action; b.isEnabled = context.environment.isEnabled }
    final class Tap: NSObject { var action: () -> Void = {}; @objc func go() { action() } }
}

struct BigButton: View {
    let title: String
    var disabled = false
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Text(title).font(Theme.font(17, .semibold)).foregroundStyle(Theme.title).frame(maxWidth: .infinity).padding(.vertical, 13)
                .background(Theme.hex(0x581c87).opacity(0.45), in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.purple, lineWidth: 2))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain).disabled(disabled).opacity(disabled ? 0.6 : 1)
    }
}

struct AccountView: View {
    @ObservedObject var session: AdminSession
    @ObservedObject var tiktok: TikTokSession
    @ObservedObject var m: AccountModel
    @EnvironmentObject private var router: Router
    @Environment(\.resumes) private var resumes

    @State private var identifier = ""
    @State private var username = ""
    @State private var email = ""
    @State private var password = ""
    @State private var code = ""
    @State private var keyName = ""
    @State private var settingsPassword = ""
    @State private var firstPassword = ""
    @State private var newEmail = ""
    @State private var emailPassword = ""
    @State private var emailCode = ""
    @State private var deletePassword = ""
    @State private var askDelete = false
    @State private var askWithdraw = false
    @State private var askConsent = false
    @State private var afterConsent: (() -> Void)?
    @EnvironmentObject private var device: DeviceCheck
    @State private var form = AccountModel.ResetForm()

    /// A new account needs the device check, so that a ban holds.
    private func withConsent(_ go: @escaping () -> Void) {
        if DeviceCheck.consented { go() } else { afterConsent = go; askConsent = true }
    }

    private var working: String? { m.busy ? "Working…" : nil }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("TJB account").siteTitle(30)
                if !m.error.isEmpty { Text(m.error).font(.footnote).foregroundStyle(Theme.warn) }
                switch m.mode {
                case .login: login
                case .signup: signup
                case .verify: verify
                case .chain: chain
                case .forgot: forgot
                case .reset: reset
                case .profile: profile
                }
                if session.signedIn { MailSettings() }
                Divider().overlay(Theme.line)
                NavigationLink(session.isAdmin ? "Admin Panel" : "Log in as a TJB Administrator") {
                    if session.isAdmin { AdminToolsView(session: session) } else { AdminLoginView(session: session) }
                }.buttonStyle(SiteButton(wide: true))
                if device.status == .limited {
                    Button("Review data consent") { afterConsent = nil; askConsent = true }.buttonStyle(SiteButton(wide: true))
                } else { Button("Withdraw data consent") { askWithdraw = true }.buttonStyle(SiteButton(wide: true))
                    .confirmationDialog("Withdraw your consent to the data collection you agreed to? The app keeps working, but stops checking this device and stops sending its identifier. To have the data we already hold deleted, delete your account or email support@tjbmanagementinc.com.", isPresented: $askWithdraw, titleVisibility: .visible) {
                        Button("Withdraw consent", role: .destructive) { device.decline() }
                    }
                }
                Button("TJB ACCOUNTS") { router.open("/legal/policies/and/procedures/tjb/accounts") }.buttonStyle(SiteButton(wide: true))
                Text("© 2026 TJB Management Inc. All rights reserved.").font(.caption).foregroundStyle(Theme.dim)
            }
            .font(.callout)
            .frame(maxWidth: 520, alignment: .leading).padding()
            .frame(maxWidth: .infinity)
        }
        .sheet(isPresented: $askConsent) { ConsentSheet(device: device, forAccount: afterConsent != nil) { afterConsent?(); afterConsent = nil } }
        .background(SiteBackground(backdrop: .hallie))
        .toolbar { SiteMenuItem() }
        .scrollDismissesKeyboard(.interactively)
        .task { await m.refresh() }
        // Not during a sign-in step: you may have left to copy a code.
        .onChange(of: resumes) { _, _ in if m.stage.isEmpty { Task { await m.refresh() } } }
        // Typed passwords and codes never outlive their step.
        .onChange(of: m.mode) { _, new in
            password = ""; code = ""
            if new != .reset { form = AccountModel.ResetForm() }
            if new != .profile { settingsPassword = ""; firstPassword = ""; emailPassword = ""; emailCode = ""; deletePassword = "" }
        }
        .onChange(of: m.next) { _, _ in code = "" }
        .onChange(of: tiktok.connected) { _, _ in Task { await m.refresh() } }
    }

    @ViewBuilder private var login: some View {
        InputField(label: "Username or email", kind: .username, text: $identifier)
        if hasSymbol(identifier) { Note(symbolNote) }
        InputField(label: "Password", kind: .password, text: $password)
        BigButton(title: working ?? "Continue", disabled: m.busy || identifier.isEmpty || password.isEmpty) { m.login(identifier, password) }
        appleButton
        Button("Create an account") { m.show(.signup) }.buttonStyle(SiteButton(wide: true))
        Button("Reset something") { m.openReset() }.buttonStyle(SiteButton(wide: true))
        Button("Forgot username?") { m.show(.forgot) }.buttonStyle(SiteButton(wide: true))
    }

    /// One button for both: it signs in, or makes the account. Apple allows only its own words on it.
    private var appleButton: some View { AppleButton { m.loginWithApple() }.frame(height: 50).disabled(m.busy).opacity(m.busy ? 0.6 : 1) }

    @ViewBuilder private var signup: some View {
        Note("Pick a username and password. We email a code to confirm it is you. Then you set up an authenticator app and a passkey. Every account needs both.")
        InputField(label: "Username", kind: .username, text: $username)
        if hasSymbol(username) { Note(symbolNote) }
        InputField(label: "Email", kind: .email, text: $email)
        InputField(label: "Password (10 or more characters)", kind: .newPassword, text: $password)
        BigButton(title: working ?? "Create account", disabled: m.busy || username.isEmpty || email.isEmpty || password.count < 10) { withConsent { m.signup(username, email, password) } }
        appleButton
        Button("I already have an account") { m.show(.login) }.buttonStyle(SiteButton(wide: true))
    }

    @ViewBuilder private var verify: some View {
        Note("We sent a 6-digit code to your email. Enter it here. It works for 15 minutes.")
        InputField(label: "Code", kind: .code, text: $code)
        BigButton(title: working ?? "Confirm", disabled: m.busy || code.count != 6) { m.verify(code) }
        Button("Start over") { m.startOver() }.buttonStyle(SiteButton(wide: true))
    }

    @ViewBuilder private var chain: some View {
        Note(stageText[m.next] ?? "")
        if m.next == "apple-username" {
            InputField(label: "Username", kind: .username, text: $username)
            if hasSymbol(username) { Note(symbolNote) }
            BigButton(title: working ?? "Create account", disabled: m.busy || username.isEmpty) { withConsent { m.appleSignup(username) } }
        }
        if m.next == "passkey" { BigButton(title: "Use Face ID / Touch ID", disabled: m.busy) { m.usePasskey() } }
        if m.next == "enroll-passkey" {
            InputField(label: "", kind: .plain, text: $keyName, placeholder: "Name, for example iPhone")
            BigButton(title: "Create passkey", disabled: m.busy) { m.enrollPasskey(String(keyName.prefix(40))) }
        }
        if m.next == "enroll-totp", let t = m.totpSetup { TotpSetupView(secret: t.secret, uri: t.uri) }
        if ["email", "totp", "enroll-totp"].contains(m.next) {
            InputField(label: "", kind: .code, text: $code, placeholder: "6-digit code")
            BigButton(title: working ?? "Continue", disabled: m.busy || code.count != 6) { m.submitCode(code) }
        }
        if m.next.hasPrefix("enroll") { Button("Skip for now (turn on later in account settings)") { m.skip() }.buttonStyle(SiteButton(wide: true)).disabled(m.busy) }
        Button("Start over") { m.startOver() }.buttonStyle(SiteButton(wide: true))
    }

    @ViewBuilder private var forgot: some View {
        Note("Enter your account email and we will send you your username.")
        if !m.resetMessage.isEmpty { Note(m.resetMessage, Theme.good) }
        InputField(label: "Email address", kind: .email, text: $email)
        BigButton(title: working ?? "Email my username", disabled: m.busy || email.isEmpty) { m.forgotUsername(email) }
        Button("Back to log in") { m.show(.login) }.buttonStyle(SiteButton(wide: true))
    }

    @ViewBuilder private var reset: some View {
        if !m.resetMessage.isEmpty { Note(m.resetMessage, Theme.good) }
        resetField
        if m.resetStep != "done" {
            let last = m.needsPasskey ? "Use passkey and reset" : "Reset"
            BigButton(title: working ?? (m.resetStep == "confirm" ? last : "Continue"), disabled: m.busy || !resetReady) { m.resetNext(form) }
        }
        Button(["target", "done", "new-email-code"].contains(m.resetStep) ? "Back to log in" : "Back") { m.resetBack() }.buttonStyle(SiteButton(wide: true))
    }
    private var resetReady: Bool {
        switch m.resetStep {
        case "who": return !form.identifier.isEmpty
        case "password": return !form.password.isEmpty
        case "email-code": return form.emailCode.count == 6
        case "authenticator": return form.totp.count == 6
        case "new-password": return form.newPassword.count >= 10
        case "new-email": return form.newEmail.contains("@")
        case "new-email-code": return form.newEmailCode.count == 6
        default: return true
        }
    }
    @ViewBuilder private var resetField: some View {
        switch m.resetStep {
        case "target":
            Text("What do you want to reset?").font(.footnote).foregroundStyle(Theme.lilac)
            Picker("What do you want to reset?", selection: $m.resetTarget) {
                Text("My password").tag("password")
                Text("My authenticator app").tag("authenticator")
                Text("My passkey").tag("passkey")
                Text("My email address").tag("email")
            }.pickerStyle(.inline).labelsHidden()
        case "who":
            InputField(label: "Username or email", kind: .username, text: $form.identifier)
            if hasSymbol(form.identifier) { Note(symbolNote) }
        case "password": InputField(label: "Password", kind: .password, text: $form.password)
        case "email-code":
            InputField(label: "Emailed code", kind: .code, text: $form.emailCode)
            Button("Email me a code") { m.resetSendEmail(form.identifier.trimmingCharacters(in: .whitespaces)) }.buttonStyle(SiteButton(wide: true)).disabled(m.busy)
        case "authenticator": InputField(label: "Authenticator code", kind: .code, text: $form.totp)
        case "new-password": InputField(label: "New password (10 or more characters)", kind: .newPassword, text: $form.newPassword)
        case "new-email": InputField(label: "New email address", kind: .email, text: $form.newEmail)
        case "new-email-code": InputField(label: "Code sent to your new email", kind: .code, text: $form.newEmailCode)
        case "confirm": Note(m.needsPasskey ? "Last step: use Face ID, Touch ID or your screen lock to unlock your passkey." : "Last step: confirm the reset.")
        default: EmptyView()
        }
    }

    private func row(_ name: String, _ detail: String, _ button: String, on: Bool? = nil, role: ButtonRole? = nil, disabled: Bool, action: @escaping () -> Void) -> some View {
        HStack {
            VStack(alignment: .leading) {
                Text(name).font(.body.weight(.semibold)).foregroundStyle(Theme.title)
                if let on {
                    Label(detail, systemImage: on ? "checkmark.circle.fill" : "circle.dashed").font(.caption.weight(.semibold))
                        .foregroundStyle(on ? Theme.good : Theme.dim)
                        .padding(.horizontal, 9).padding(.vertical, 4).background((on ? Theme.good : Theme.dim).opacity(0.15), in: Capsule())
                } else { Text(detail).font(.caption).foregroundStyle(Theme.dim) }
            }
            Spacer()
            Button(button, role: role, action: action).buttonStyle(SiteButton()).fixedSize().disabled(disabled).accessibilityLabel("\(button) \(name)")
        }
        .padding(12).background(Theme.field, in: RoundedRectangle(cornerRadius: 10))
    }

    @ViewBuilder private var profile: some View {
        Text("Signed in as **\(m.me.str("username") ?? "")** (\(m.me.str("email") ?? "")).").foregroundStyle(Theme.cyan)
        if let gone = m.me["deactivated"] as? JSON {
            Text("This account is deactivated and will be deleted for good on \(dateText(gone["deleteAfter"])).").foregroundStyle(Theme.warn)
            BigButton(title: "Restore my account", disabled: m.busy) { m.restoreAccount() }
        }
        settings
        emailChange
        Panel(title: "Connected accounts") {
            ForEach([("google", "Google"), ("apple", "Apple"), ("x", "X"), ("tiktok", "TikTok")], id: \.0) { id, name in
                // TikTok counts as connected only when its tools really work.
                let on = id == "tiktok" ? tiktok.connected : m.isConnected(id)
                row(name, on ? "Connected" : "Not connected", on ? "Disconnect" : "Connect", on: on, disabled: m.busy || tiktok.busy) {
                    if on { m.disconnect(id) } else { m.connect(id) }
                }
            }
            if !tiktok.error.isEmpty { Note(tiktok.error, Theme.warn) }
        }
        Panel(title: "Passkeys") {
            ForEach(m.passkeys.indices, id: \.self) { i in
                let k = m.passkeys[i]
                row(k.str("name") ?? "Passkey", "Added \(dateText(k["createdAt"]))", "Remove", role: .destructive, disabled: m.busy) { m.removePasskey(k.str("id") ?? "") }
            }
            InputField(label: "", kind: .plain, text: $keyName, placeholder: "Name, for example iPad")
            BigButton(title: "Add another passkey", disabled: m.busy) { m.addPasskey(String(keyName.prefix(40))) }
        }
        BigButton(title: "Go to Hallie chat") { router.tab = .chat }
        Button("Log out") { m.logout() }.buttonStyle(SiteButton(wide: true)).disabled(m.busy)
        if !(m.me["deactivated"] is JSON) { deletion }
    }

    @ViewBuilder private var settings: some View {
        if m.noPassword {
            Panel(title: "Add a password") {
                Note("You sign in with Apple, so this account has no password. Add one to also sign in with your username, change your email address or turn off a sign-in step.")
                InputField(label: "", kind: .newPassword, text: $firstPassword, placeholder: "New password (10 or more characters)")
                BigButton(title: "Add password", disabled: m.busy || firstPassword.count < 10) { m.addPassword(firstPassword); firstPassword = "" }
            }
        }
        Panel(title: "Account settings") {
            Note("Your password and the email check at sign-up always stay. Each step below is an extra check when you sign in without Apple. Turning one off asks for your password.")
            if !m.settingsMessage.isEmpty { Note(m.settingsMessage, Theme.good) }
            ForEach([("email", "Emailed code at sign-in"), ("totp", "Authenticator code"), ("passkey", "Passkey")], id: \.0) { key, label in
                let off = m.isOff(key)
                row(label, off ? "Off" : "On", off ? "Turn on" : "Turn off", on: !off, disabled: m.busy || (!off && settingsPassword.isEmpty)) {
                    m.setRequirement(key, on: off, password: settingsPassword)
                    settingsPassword = ""
                }
            }
            InputField(label: "", kind: .password, text: $settingsPassword, placeholder: "Your password (needed to turn a step off)")
        }
    }

    @ViewBuilder private var emailChange: some View {
        Panel(title: "Change email address") {
            Note("We will send a verification code to the new address. Your current email stays on the account until the new address is verified.")
            if !m.emailChangeMessage.isEmpty { Note(m.emailChangeMessage, Theme.good) }
            if m.emailChangePending {
                InputField(label: "", kind: .code, text: $emailCode, placeholder: "6-digit email verification code")
                BigButton(title: "Verify and change email", disabled: m.busy || emailCode.count != 6) { m.finishEmailChange(emailCode) }
                Button("Cancel") { m.cancelEmailChange(); emailCode = "" }.buttonStyle(SiteButton(wide: true)).disabled(m.busy)
            } else {
                InputField(label: "", kind: .email, text: $newEmail, placeholder: "New email address")
                InputField(label: "", kind: .password, text: $emailPassword, placeholder: "Your current password")
                BigButton(title: "Send verification code", disabled: m.busy || newEmail.isEmpty || emailPassword.isEmpty) {
                    m.startEmailChange(newEmail, emailPassword)
                    emailPassword = ""
                }
            }
        }
    }

    @ViewBuilder private var deletion: some View {
        Panel(title: "Delete account") {
            Note("Your account will be deactivated and you will be signed out. You have 30 days to change your mind by logging back in. After that it is deleted for good.")
            if !m.noPassword { InputField(label: "", kind: .password, text: $deletePassword, placeholder: "Your password") }
            BigButton(title: "Delete my account", disabled: m.busy || (!m.noPassword && deletePassword.isEmpty)) { askDelete = true }
                .confirmationDialog("Delete your TJB account? It will be deactivated and you will be signed out. You have 30 days to change your mind by logging back in. After that it is deleted for good.", isPresented: $askDelete, titleVisibility: .visible) {
                    Button("Delete my account", role: .destructive) { m.deleteAccount(deletePassword); deletePassword = "" }
                }
        }
    }
}

struct TotpSetupView: View {
    let secret: String
    let uri: String
    var body: some View {
        QRCodeView(text: uri)
        Note("Or add it by hand. Key:")
        Text(secret).font(.footnote.monospaced()).textSelection(.enabled)
        if let url = URL(string: uri) { Link("Open in my authenticator app", destination: url).buttonStyle(SiteButton(wide: true)) }
    }
}

/// Shown where the website sends people to sign in.
struct NeedsAccount: View {
    let text: String
    @EnvironmentObject private var router: Router
    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: "person.crop.circle.badge.exclamationmark").font(.system(size: 44)).foregroundStyle(Theme.purple)
            Text(text).multilineTextAlignment(.center).foregroundStyle(Theme.pink)
            BigButton(title: "TJB ACCOUNT USER LOGIN") { router.tab = .account }
        }
        .frame(maxWidth: 420).padding(28).frame(maxWidth: .infinity, maxHeight: .infinity).background(SiteBackground(backdrop: .hallie))
    }
}
