import SwiftUI

/// Consent first, then the site's device check. Someone who declines still gets in, without the check
/// and without the device's identifier ever being sent; only making a new account needs their consent.
/// For someone who agreed, anything that cannot be checked stays closed, exactly like the website.
@MainActor
final class DeviceCheck: ObservableObject {
    enum Status: Equatable { case needsConsent, limited, checking, allowed, unverified(String), blocked(String?) }
    static let markerItem = "device_marker"
    private static let consentKey = "tjb.consent.v1", declinedKey = "tjb.consent.declined"
    @Published var status: Status = .checking

    init() { if !Self.consented { status = UserDefaults.standard.bool(forKey: Self.declinedKey) ? .limited : .needsConsent } }

    static var consented: Bool { UserDefaults.standard.bool(forKey: consentKey) }

    static var marker: String? { Keychain.read(markerItem) }

    /// What may be sent to the site: nothing unless they agreed.
    static var sharedMarker: String? { consented ? marker : nil }

    private func save(_ yes: Bool) {
        UserDefaults.standard.set(yes, forKey: Self.consentKey)
        UserDefaults.standard.set(!yes, forKey: Self.declinedKey)
    }
    func accept() { save(true); status = .checking }
    /// Saying no, or taking a yes back.
    func decline() { save(false); status = .limited }
    /// Agreeing from inside the app: checked behind the open page, so a half-filled form is not lost.
    func acceptHere() async -> Bool { save(true); status = await verdict(); return status == .allowed }

    func check() async {
        guard Self.consented, status != .allowed else { return }
        status = .checking
        status = await verdict()
    }

    private func verdict() async -> Status {
        var marker = Self.marker ?? ""
        if marker.isEmpty {
            var bytes = [UInt8](repeating: 0, count: 8)
            guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { return .unverified("fingerprint-error") }
            marker = bytes.map { String(format: "%02x", $0) }.joined()
            Keychain.save(Self.markerItem, marker)
        }
        let r = await SiteAPI.call("api/fingerprint/check", body: ["persistentMarker": marker], timeout: 15)
        if let renamed = r.json.str("reassignMarker"), !renamed.isEmpty { Keychain.save(Self.markerItem, renamed) }
        switch r.json.str("verdict") {
        case "allowed": return .allowed
        case "blocked": return .blocked(r.json.str("reason") == "manual" ? "Your device was manually blocked by an administrator." : nil)
        case "unverified": return .unverified(r.json.str("reason") ?? "check-api-error")
        default: return .unverified(r.status == 0 ? "network-error" : "check-api-error")
        }
    }

    static func unverifiedText(_ code: String) -> String {
        ["fingerprint-error": "We couldn't compute a device identifier in your browser.",
         "check-api-error": "Our verification service returned an error.",
         "network-error": "We couldn't reach our verification service.",
         "device-blocklist-check-error": "We couldn't confirm your device's status.",
         "no-marker": "Verification data was missing from your request."][code] ?? "We were unable to complete verification."
    }
}

struct DeviceGate<Content: View>: View {
    @ObservedObject var device: DeviceCheck
    @ViewBuilder var content: Content

    var body: some View {
        switch device.status {
        case .allowed, .limited: content
        case .checking: ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity).task { await device.check() }
        case .needsConsent:
            card {
                ConsentText()
                Text("You can decline and still use the app. Making a new TJB account needs your consent, because that is how we keep banned people from coming back.")
                BigButton(title: "I Consent") { device.accept() }
                Button("Decline") { device.decline() }.buttonStyle(SiteButton(wide: true))
            }
        case .unverified(let code):
            card {
                Text("We are unable to verify you.").font(.title2.bold()).foregroundStyle(Theme.warn)
                Text("Reason: " + DeviceCheck.unverifiedText(code))
                BigButton(title: "Try again") { device.status = .checking }
                support
            }
        case .blocked(let why):
            card {
                Text("Access Denied").font(.title.bold()).foregroundStyle(Theme.bad)
                Text("You have been permanently banned from accessing TJB Management Inc.'s social media accounts and systems.")
                if let why { Text("Reason: " + why) }
                Text("If you believe this was done in error, email support@tjbmanagementinc.com for assistance.")
                if let id = DeviceCheck.marker {
                    Text("Your ID: \(id)").font(.footnote.monospaced()).textSelection(.enabled)
                    Text("(make sure to include this in your email, otherwise we won't be able to identify you)").font(.footnote)
                }
                support
            }
        }
    }

    private var support: some View {
        Link("support@tjbmanagementinc.com", destination: URL(string: "mailto:support@tjbmanagementinc.com")!).font(.footnote)
    }
    private func card<C: View>(@ViewBuilder _ inner: () -> C) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14, content: inner)
                .foregroundStyle(Theme.pink).frame(maxWidth: 520, alignment: .leading).padding(22)
                .background(Theme.card, in: RoundedRectangle(cornerRadius: 14)).padding()
                .frame(maxWidth: .infinity)
        }
    }
}

/// What we collect, in the same words everywhere we ask.
struct ConsentText: View {
    var body: some View {
        Text("Before you continue").font(.title2.bold()).foregroundStyle(Theme.title)
        Text("TJB Management Inc. collects and uses the following data when you use this app:")
        Text("•  Your IP address and approximate location (city, region, country).")
        Text("•  A random identifier this app creates and keeps on your device, and your device type.")
        Text("•  A network and risk assessment (your network provider, and whether you appear to be using a VPN, Tor or a datacenter).")
        Text("•  Your device's visit history (first visit, most recent visit, and number of visits).")
        Text("This data is used to operate and secure our systems and to block devices that violate our policies.")
        Link("Read the full Privacy Policy", destination: AdminSession.base.appendingPathComponent("legal/privacy/policy")).buttonStyle(SiteButton(wide: true))
    }
}

/// The same question for someone who declined and now wants a new account, or changed their mind.
struct ConsentSheet: View {
    @ObservedObject var device: DeviceCheck
    let forAccount: Bool
    let agreed: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var busy = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                ConsentText()
                if forAccount { Text("Making a new TJB account needs your consent, because that is how we keep banned people from coming back.") }
                BigButton(title: busy ? "Checking…" : "I Consent", disabled: busy) {
                    busy = true
                    Task { let ok = await device.acceptHere(); dismiss(); if ok { agreed() } }
                }
                Button("Decline") { dismiss() }.buttonStyle(SiteButton(wide: true)).disabled(busy)
            }
            .foregroundStyle(Theme.pink).frame(maxWidth: 520, alignment: .leading).padding(22).frame(maxWidth: .infinity)
        }
        .background(Theme.card).interactiveDismissDisabled(busy)
    }
}
