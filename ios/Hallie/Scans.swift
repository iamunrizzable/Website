import Foundation

/// The comment scan Hallie runs from the chat, and what it found, so she can answer questions about it.
/// The comments stay on this device and are gone when the app closes.
struct Scans {
    struct Hit: Equatable { let who: String, text: String, video: String }
    private(set) var checked = 0, videos = 0, hidden: [Hit] = [], already = 0, failed = 0, why = ""

    init(_ j: JSON) {
        func n(_ k: String) -> Int { (j[k] as? NSNumber)?.intValue ?? 0 }
        checked = n("synced"); videos = n("videos"); failed = n("commentErrors")
        why = j["commentError"] as? String ?? j["stoppedEarly"] as? String ?? ""
        if j["stoppedEarly"] is String { failed += 1 }
        for c in j["comments"] as? [JSON] ?? [] {
            if c["action"] as? String == "hidden" { hidden.append(Hit(who: c["username"] as? String ?? "unknown", text: c["text"] as? String ?? "", video: c["video_caption"] as? String ?? "")) }
            else if c["already"] as? Bool == true { already += 1 }
        }
    }
    private static func count(_ n: Int, _ word: String) -> String { "\(n) \(word)\(n == 1 ? "" : "s")" }
    private var rest: String {
        (already > 0 ? " \(Self.count(already, "other")) had been hidden before." : "")
            + (failed > 0 ? " TikTok refused \(Self.count(failed, "request")), so I may have missed some\(why.isEmpty ? "." : ": \(why)")" : "")
    }
    static let start = "Done. I checked "
    var done: String {
        Self.start + "\(Self.count(checked, "comment")) on \(Self.count(videos, "video"))"
            + (hidden.isEmpty ? " and nothing new needed hiding." : " and hid \(hidden.count). Ask me which ones if you want to see them.") + rest
    }
    var answer: String {
        guard !hidden.isEmpty else { return "No, nothing new got flagged. I checked \(Self.count(checked, "comment")) on \(Self.count(videos, "video"))." + rest }
        let list = hidden.prefix(8).map { "@\($0.who): “\($0.text.prefix(140))”" + ($0.video.isEmpty ? "" : " on “\($0.video.prefix(50))”") }.joined(separator: "\n")
        return "Yes, I flagged and hid \(hidden.count) out of \(Self.count(checked, "comment")):\n" + list + (hidden.count > 8 ? "\nand \(hidden.count - 8) more. The Comment Scanner in Moderation can show every one." : "") + rest
    }

    static let none = "I don't have a scan to look back at right now. Say “scan my comments” and I'll run one, then I can tell you exactly what I flagged."
    private static let order = "^\\W*(?:(?:hey|hi|ok|okay|yes|yeah|yep|please|hall?(?:ie|e|ey)|now|just|go ahead and|go|(?:can|could|will|would) you)\\W+)*(?:re-?scan|scan|run|do|start|redo)\\b"
    private static let past = "\\b(?:last|latest|previous|recent|this|that|the|your|my|first) (?:[a-z]+ )?scan\\b"
    private static let found = "\\b(?:flag\\w*|hid|hidden|hide|caught|catch|found|find|results?|anything|how many|what|which|did)\\b"
    private static let result = "\\b(?:did|was|were|how many|what|which|who|any)\\b.*\\b(?:flagged|got hidden|were hidden|was hidden|get hidden|did you (?:flag|hide|catch|find))\\b|\\bdid you (?:flag|hide|catch|find)\\b"
    /// A question about a scan that already ran, not a wish for a new one.
    static func asks(_ s: String, ran: Bool) -> Bool {
        func says(_ p: String) -> Bool { s.range(of: p, options: [.regularExpression, .caseInsensitive]) != nil }
        guard !says(order) else { return false }
        return says(past) && says(found) || ran && says(result)
    }
    /// "my last 5 videos"
    static func most(_ s: String) -> Int? {
        guard let r = s.range(of: "(?:last|latest|newest|recent) \\d{1,3} (?:tiktok )?(?:videos?|posts?|tiktoks?)", options: [.regularExpression, .caseInsensitive]),
              let n = Int(s[r].filter(\.isNumber)), n > 0 else { return nil }
        return n
    }
    static func summary(_ most: Int?) -> String { "Scan comments and auto-hide flagged ones on " + (most.map { "your last \(count($0, "video"))" } ?? "all your videos") }
}
