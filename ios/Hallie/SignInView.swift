import SwiftUI
import AuthenticationServices

struct SignInView: View {
    @ObservedObject var admin: AdminSession
    @State private var username = ""
    @State private var password = ""
    @State private var code = ""
    @State private var busy = false

    private var prompt: String {
        admin.awaiting == "email" ? "Code we emailed you" : "Authenticator code"
    }

    var body: some View {
        VStack(spacing: 14) {
            Text("Hallie").font(.largeTitle.bold())
            if admin.awaiting.isEmpty {
                SignInWithAppleButton(.signIn) { request in
                    request.requestedScopes = []
                } onCompletion: { result in
                    guard case .success(let auth) = result,
                          let cred = auth.credential as? ASAuthorizationAppleIDCredential,
                          let data = cred.identityToken,
                          let token = String(data: data, encoding: .utf8) else {
                        if case .failure(let err) = result, (err as? ASAuthorizationError)?.code == .canceled { return }
                        admin.error = "Apple sign-in did not finish."
                        return
                    }
                    busy = true
                    Task { await admin.signInWithApple(identityToken: token); busy = false }
                }
                .signInWithAppleButtonStyle(.white)
                .frame(height: 46)
                .disabled(busy)
                Text("Admin sign-in").foregroundStyle(.secondary).padding(.top, 8)
            } else {
                Text("Admin sign-in").foregroundStyle(.secondary)
            }
            if admin.awaiting.isEmpty {
                TextField("Username", text: $username).textInputAutocapitalization(.never).autocorrectionDisabled()
                    .textFieldStyle(.roundedBorder)
                SecureField("Password", text: $password).textFieldStyle(.roundedBorder)
            } else {
                TextField(prompt, text: $code).keyboardType(.numberPad).textContentType(.oneTimeCode)
                    .textFieldStyle(.roundedBorder)
            }
            if !admin.error.isEmpty { Text(admin.error).foregroundStyle(.red).font(.footnote) }
            Button(busy ? "Signing in…" : (admin.awaiting.isEmpty ? "Sign in" : "Continue")) {
                busy = true
                Task {
                    if admin.awaiting.isEmpty {
                        await admin.signIn(username: username, password: password)
                        password = ""
                    } else {
                        await admin.submit(code: code)
                        code = ""
                    }
                    busy = false
                }
            }
            .buttonStyle(.borderedProminent).tint(Color(red: 1.0, green: 0.18, blue: 0.58))
            .disabled(busy || (admin.awaiting.isEmpty ? (username.isEmpty || password.isEmpty) : code.count < 6))
            if !admin.awaiting.isEmpty {
                Button("Start over") { admin.startOver() }.font(.footnote)
            }
        }
        .padding(28).frame(maxWidth: 420)
    }
}
