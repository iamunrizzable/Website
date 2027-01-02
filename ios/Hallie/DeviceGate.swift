import SwiftUI

/// The website's DeviceGate for the app: consent first, then the site's device check. Anything that
/// cannot be checked stays closed, exactly like the website.
@MainActor
final class DeviceCheck: ObservableObject {
    enum Status: Equatable { case needsConsent, declined, checking, allowed, unverified(String), blocked(String?) }
    static let markerItem = "device_marker"
    private static let consentKey = "tjb.consent.v1"
    @Published var status: Status = .checking

    init() { if !UserDefaults.standard.bool(forKey: Self.consentKey) { status = .needsConsent } }

    static var marker: String? { Keychain.read(markerItem) }

    func accept() { withdrew = false; UserDefaults.standard.set(true, forKey: Self.consentKey); status = .checking }

    /// Taking it back: the app stops here, and asks the site for nothing until they agree again.
    @Published private(set) var withdrew = false
    func withdraw() { UserDefaults.standard.removeObject(forKey: Self.consentKey); withdrew = true; status = .declined }

    func check() async {
        guard UserDefaults.standard.bool(forKey: Self.consentKey), status != .allowed else { return }
        status = .checking
        var marker = Self.marker ?? ""
        if marker.isEmpty {
            var bytes = [UInt8](repeating: 0, count: 8)
            guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { status = .unverified("fingerprint-error"); return }
            marker = bytes.map { String(format: "%02x", $0) }.joined()
            Keychain.save(Self.markerItem, marker)
        }
        let r = await SiteAPI.call("api/fingerprint/check", body: ["persistentMarker": marker], timeout: 15)
        if let renamed = r.json.str("reassignMarker"), !renamed.isEmpty { Keychain.save(Self.markerItem, renamed) }
        switch r.json.str("verdict") {
        case "allowed": status = .allowed
        case "blocked": status = .blocked(r.json.str("reason") == "manual" ? "Your device was manually blocked by an administrator." : nil)
        case "unverified": status = .unverified(r.json.str("reason") ?? "check-api-error")
        default: status = .unverified(r.status == 0 ? "network-error" : "check-api-error")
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
        case .allowed: content
        case .checking: ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity).task { await device.check() }
        case .needsConsent:
            card {
                Text("Before you continue").font(.title2.bold()).foregroundStyle(Theme.title)
                Text("TJB Management Inc. collects and uses the following data when you use this app:")
                Text("•  Your IP address and approximate location (city, region, country).")
                Text("•  A random identifier this app creates and keeps on your device, and your device type.")
                Text("•  A network and risk assessment (your network provider, and whether you appear to be using a VPN, Tor or a datacenter).")
                Text("•  Your device's visit history (first visit, most recent visit, and number of visits).")
                Text("This data is used to operate and secure our systems and to block devices that violate our policies.")
                Link("Read the full Privacy Policy", destination: AdminSession.base.appendingPathComponent("legal/privacy/policy")).buttonStyle(SiteButton(wide: true))
                BigButton(title: "I Consent") { device.accept() }
                Button("Decline") { device.status = .declined }.buttonStyle(SiteButton(wide: true))
            }
        case .declined:
            card {
                Text("Consent required").font(.title2.bold()).foregroundStyle(Theme.title)
                if device.withdrew {
                    Text("You withdrew your consent, so the app has stopped. To have the data we already hold deleted, email us.")
                } else {
                    Text("You cannot use this without agreeing to the data collection described on the previous screen. No data has been collected from you.")
                }
                BigButton(title: "Review again") { device.status = .needsConsent }
                support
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
