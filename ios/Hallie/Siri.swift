import AppIntents

/// "Hey Siri, talk to Hallie": opens the app on her chat, listening.
@MainActor
final class SiriAsk: ObservableObject {
    static let shared = SiriAsk()
    @Published var asked: Date?
    /// A request is only good for a short while, so the microphone never opens out of the blue.
    var waiting: Bool { asked.map { Date().timeIntervalSince($0) < 60 } ?? false }
}

struct TalkToHallie: AppIntent {
    static var title: LocalizedStringResource = "Talk to Hallie"
    static var description = IntentDescription("Opens Hallie, listening.")
    static var openAppWhenRun = true
    @MainActor func perform() async throws -> some IntentResult {
        SiriAsk.shared.asked = Date()
        return .result()
    }
}

/// "How's my page on Hallie?": answered by Siri, without opening the app.
struct HowsMyPage: AppIntent {
    static var title: LocalizedStringResource = "How's My Page"
    static var description = IntentDescription("Your followers, your views and one thing to do next, from your TikTok numbers.")
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
    @MainActor func perform() async throws -> some IntentResult & ProvidesDialog {
        let r = await Dashboard.load()
        return .result(dialog: "\(r.dashboard?.spoken ?? "I couldn't load your TikTok numbers. \(r.error ?? "")")")
    }
}

/// "Scan my TikTok with Hallie": asks first, because it hides comments.
struct ScanMyTikTok: AppIntent {
    static var title: LocalizedStringResource = "Scan My TikTok"
    static var description = IntentDescription("Checks the comments on your last 5 videos and hides the bad ones.")
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
    @MainActor func perform() async throws -> some IntentResult & ProvidesDialog {
        let look = Task { await TikTokAPI.flagged(last: 5) }
        // Siri only waits so long for an answer.
        let timer = Task { try await Task.sleep(for: .seconds(20)); look.cancel() }
        let found = await look.value
        timer.cancel()
        if look.isCancelled { return .result(dialog: "That is taking too long for Siri. Open the app and ask Hallie to scan your TikTok.") }
        if let e = found.error { return .result(dialog: "I couldn't check your comments. \(e)") }
        let part = found.missed > 0 ? " Some videos did not load." : ""
        guard found.bad > 0 else { return .result(dialog: "No bad comments in the \(found.checked) I checked on your last 5 videos.\(part)") }
        try await requestConfirmation(result: .result(dialog: "I found \(found.bad) bad comment\(found.bad == 1 ? "" : "s") on your last 5 videos. Hide \(found.bad == 1 ? "it" : "them")?"))
        let hidden = await TikTokAPI.hide(found.rows)
        return .result(dialog: "\(hidden) of \(found.bad) hidden.\(part)")
    }
}

struct HallieShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: TalkToHallie(), phrases: ["Talk to \(.applicationName)", "Ask \(.applicationName)"],
                    shortTitle: "Talk to Hallie", systemImageName: "mic.fill")
        AppShortcut(intent: HowsMyPage(), phrases: ["How's my page on \(.applicationName)", "How is my page doing on \(.applicationName)", "Check my page with \(.applicationName)"],
                    shortTitle: "How's My Page", systemImageName: "chart.bar.fill")
        AppShortcut(intent: ScanMyTikTok(), phrases: ["Scan my TikTok with \(.applicationName)", "Scan my comments with \(.applicationName)"],
                    shortTitle: "Scan My TikTok", systemImageName: "shield.fill")
    }
}
