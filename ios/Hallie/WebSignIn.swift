import AuthenticationServices
import CryptoKit
import UIKit

struct SignInError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

@MainActor
func keyWindow() -> ASPresentationAnchor {
    UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }.first { $0.isKeyWindow } ?? ASPresentationAnchor()
}

/// A sign-in on another service's own page (TikTok, Google, X), in a private browser sheet. The site
/// hands back a one-time code that only works together with a secret this app made.
@MainActor
final class WebSignIn: NSObject, ASWebAuthenticationPresentationContextProviding {
    private var session: ASWebAuthenticationSession?

    /// Returns nil when the person closed the sheet.
    func run(path: String) async throws -> (code: String, verifier: String)? {
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { throw SignInError("The sign-in could not start.") }
        let verifier = Data(bytes).base64URL
        let challenge = SHA256.hash(data: Data(verifier.utf8)).map { String(format: "%02x", $0) }.joined()
        var parts = URLComponents(url: AdminSession.base.appendingPathComponent(path), resolvingAgainstBaseURL: false)!
        parts.queryItems = [URLQueryItem(name: "app_challenge", value: challenge)]
        let start = parts.url!
        let back: URL? = try await withCheckedThrowingContinuation { c in
            // A sheet that cannot open may also report an error: answer only once.
            var answered = false
            let answer: (Result<URL?, Error>) -> Void = { result in
                guard !answered else { return }
                answered = true
                c.resume(with: result)
            }
            let s = ASWebAuthenticationSession(url: start, callbackURLScheme: "hallie") { url, err in
                if let err {
                    if (err as? ASWebAuthenticationSessionError)?.code == .canceledLogin { answer(.success(nil)) }
                    else { answer(.failure(SignInError("The sign-in did not finish."))) }
                } else { answer(.success(url)) }
            }
            s.presentationContextProvider = self
            s.prefersEphemeralWebBrowserSession = true
            session = s
            if !s.start() { answer(.failure(SignInError("Could not open the sign-in."))) }
        }
        session = nil
        guard let back else { return nil }
        let items = URLComponents(url: back, resolvingAgainstBaseURL: false)?.queryItems ?? []
        if let e = items.first(where: { $0.name == "error" })?.value { throw SignInError(e.replacingOccurrences(of: "+", with: " ")) }
        guard let code = items.first(where: { $0.name == "code" })?.value, code.count == 32 else {
            throw SignInError("The sign-in did not return a code. Try again.")
        }
        return (code, verifier)
    }

    nonisolated func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        MainActor.assumeIsolated { keyWindow() }
    }
}

extension Data {
    var base64URL: String {
        base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
    init?(base64URL s: String) {
        var t = s.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while t.count % 4 != 0 { t += "=" }
        self.init(base64Encoded: t)
    }
}

/// The site's passkeys, used natively (Face ID / Touch ID). Options come from the site and the
/// answer goes back in the same JSON shape a browser sends.
@MainActor
final class Passkeys: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    private var continuation: CheckedContinuation<ASAuthorization, Error>?
    private var controller: ASAuthorizationController?

    /// Throws SignInError("Cancelled.") when the person closes the sheet, like the website.
    func use(_ options: JSON) async throws -> JSON {
        guard let challenge = (options["challenge"] as? String).flatMap({ Data(base64URL: $0) }) else { throw SignInError("That passkey request was not readable.") }
        let provider = ASAuthorizationPlatformPublicKeyCredentialProvider(relyingPartyIdentifier: options.str("rpId") ?? "tjbmanagementinc.com")
        let request = provider.createCredentialAssertionRequest(challenge: challenge)
        request.userVerificationPreference = .required
        request.allowedCredentials = (options["allowCredentials"] as? [JSON] ?? []).compactMap { $0.str("id") }.compactMap { Data(base64URL: $0) }
            .map { ASAuthorizationPlatformPublicKeyCredentialDescriptor(credentialID: $0) }
        guard let c = try await perform(request).credential as? ASAuthorizationPlatformPublicKeyCredentialAssertion else { throw SignInError("That passkey could not be used.") }
        let id = c.credentialID.base64URL
        let response: JSON = ["clientDataJSON": c.rawClientDataJSON.base64URL, "authenticatorData": c.rawAuthenticatorData.base64URL,
                              "signature": c.signature.base64URL, "userHandle": c.userID.base64URL]
        return ["id": id, "rawId": id, "type": "public-key", "authenticatorAttachment": "platform", "clientExtensionResults": JSON(), "response": response]
    }

    func create(_ options: JSON) async throws -> JSON {
        guard let challenge = (options["challenge"] as? String).flatMap({ Data(base64URL: $0) }),
              let user = options["user"] as? JSON, let userID = user.str("id").flatMap({ Data(base64URL: $0) }) else { throw SignInError("That passkey request was not readable.") }
        let rp = (options["rp"] as? JSON)?.str("id") ?? "tjbmanagementinc.com"
        let provider = ASAuthorizationPlatformPublicKeyCredentialProvider(relyingPartyIdentifier: rp)
        let request = provider.createCredentialRegistrationRequest(challenge: challenge, name: user.str("name") ?? "TJB account", userID: userID)
        request.userVerificationPreference = .required
        guard let c = try await perform(request).credential as? ASAuthorizationPlatformPublicKeyCredentialRegistration,
              let attestation = c.rawAttestationObject else { throw SignInError("That passkey could not be created.") }
        let id = c.credentialID.base64URL
        let response: JSON = ["clientDataJSON": c.rawClientDataJSON.base64URL, "attestationObject": attestation.base64URL, "transports": ["internal", "hybrid"]]
        return ["id": id, "rawId": id, "type": "public-key", "authenticatorAttachment": "platform", "clientExtensionResults": JSON(), "response": response]
    }

    /// Apple's own sign-in sheet; returns the token the site checks.
    func appleToken() async throws -> String {
        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.requestedScopes = [.email]
        guard let c = try await perform(request).credential as? ASAuthorizationAppleIDCredential, let data = c.identityToken,
              let token = String(data: data, encoding: .utf8) else { throw SignInError("Apple sign-in did not finish.") }
        return token
    }

    private func perform(_ request: ASAuthorizationRequest) async throws -> ASAuthorization {
        guard continuation == nil else { throw SignInError("Finish the sign-in that is already open.") }
        return try await withCheckedThrowingContinuation { c in
            continuation = c
            let ctl = ASAuthorizationController(authorizationRequests: [request])
            ctl.delegate = self
            ctl.presentationContextProvider = self
            controller = ctl
            ctl.performRequests()
        }
    }
    private func finish(_ result: Result<ASAuthorization, Error>) {
        continuation?.resume(with: result)
        continuation = nil; controller = nil
    }

    nonisolated func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        MainActor.assumeIsolated { finish(.success(authorization)) }
    }
    nonisolated func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        let cancelled = (error as? ASAuthorizationError)?.code == .canceled
        MainActor.assumeIsolated { finish(.failure(SignInError(cancelled ? "Cancelled." : error.localizedDescription))) }
    }
    nonisolated func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        MainActor.assumeIsolated { keyWindow() }
    }
}
