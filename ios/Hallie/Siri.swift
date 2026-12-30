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

struct HallieShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: TalkToHallie(), phrases: ["Talk to \(.applicationName)", "Ask \(.applicationName)"],
                    shortTitle: "Talk to Hallie", systemImageName: "mic.fill")
    }
}
