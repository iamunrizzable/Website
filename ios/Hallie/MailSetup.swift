import Foundation

/// Asking to connect an email is answered by the app itself: only iCloud works, and she would promise more.
enum MailSetup {
    private static let box = "(e-?mails?|mailbox|inbox|gmail|outlook|hotmail|yahoo|icloud)"
    private static let connect = "\\b((connect|link|hook|set ?up|attach|sync|log (me )?in(to)?|sign (me )?in(to)?)( [\\w']+){0,6}|add( [\\w']+){0,3}) \(box)( (e-?mail|account|address|inbox|to you|with you|to hallie|to the app|here|now|please|for me|too))*[\\s.!?]*$"
    private static let other = "\\b(work|job|business|company|office|school|gmail|google|outlook|hotmail|microsoft|yahoo)\\b"
    private static let follow = "^\\W*(yes|yeah|yep|sure|ok(ay)?|please|do it|go ahead|let'?s (do|go))\\b|\\b(pull|bring|open|show|take me|start|launch|get)\\b.*\\b(that|it|this|there|up|tool|screen|page|setup)\\b"
    private static func says(_ text: String, _ p: String) -> Bool { text.replacingOccurrences(of: "’", with: "'").range(of: p, options: [.regularExpression, .caseInsensitive]) != nil }

    static let icloud = "Tap the button below to connect your iCloud email. It goes straight between this device and Apple."
    static let work = "Right now I can only connect iCloud email. If your work email isn't on iCloud, I can't read it yet, but you can paste an email here and I'll help you answer it. If it is on iCloud, tap the button below."
    static let opened = "Here it is. Follow the steps on the screen."

    static func wants(_ text: String) -> Bool { says(text, connect) && !says(text, "\\b(write|draft|send|compose|reply|tik ?tok)\\b") }
    static func reply(to text: String) -> String { says(text, other) ? work : icloud }
    static let already = "Your iCloud email is already connected. That's the only kind I can connect right now."
    /// Her own words may point there too.
    static func offered(_ text: String?) -> Bool { text.map { [icloud, work, opened].contains($0) || ($0.localizedCaseInsensitiveContains("connect") && $0.localizedCaseInsensitiveContains("icloud") && $0 != already) } ?? false }
    /// "Can you pull that up for me?" right after she offered it.
    static func goesOn(_ text: String, after said: String?) -> Bool { offered(said) && text.count < 80 && says(text, follow) }
}
