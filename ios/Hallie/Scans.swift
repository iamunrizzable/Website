import Foundation

/// Comments the user took off a list, so no later scan flags them again. Only TikTok's comment numbers are
/// kept, on this device, never the words or the names. Hiding one by hand still works.
enum LeftUp {
    static let key = "comments_left_up", most = 5000
    static func add(_ ids: [String], to store: UserDefaults = .standard) {
        let old = store.stringArray(forKey: key) ?? [], new = ids.filter { !$0.isEmpty && !old.contains($0) }
        if !new.isEmpty { store.set(Array((old + new).suffix(most)), forKey: key) }
    }
    static func all(in store: UserDefaults = .standard) -> Set<String> { Set(store.stringArray(forKey: key) ?? []) }
}

/// The comment scan Hallie runs from the chat. It only looks: she shows what she wants to hide, and hides
/// exactly those after the Confirm tap. She keeps the result, so she can answer questions about it.
/// The comments stay on this device and are gone when the app closes.
struct Scans {
    struct Hit: Equatable { let id: String, videoId: String, who: String, text: String, video: String }
    enum Step { case shown, hidden, left }
    static let most = 20   // in one card, so everything on it can be read
    private(set) var checked = 0, videos = 0, flagged: [Hit] = [], already = 0, spared = 0, missed = 0, why = ""
    private(set) var step = Step.shown, gone: [Hit] = [], kept: [Hit] = []

    init(_ j: JSON) {
        func n(_ k: String) -> Int { (j[k] as? NSNumber)?.intValue ?? 0 }
        checked = n("synced"); videos = n("videos"); missed = n("commentErrors")
        why = j["commentError"] as? String ?? j["stoppedEarly"] as? String ?? ""
        if j["stoppedEarly"] is String { missed += 1 }
        for c in j["comments"] as? [JSON] ?? [] {
            func s(_ k: String) -> String { c[k] as? String ?? "" }
            if s("action") == "flagged" { flagged.append(Hit(id: s("comment_id"), videoId: s("video_id"), who: s("username"), text: s("text"), video: s("video_caption"))) }
            else if c["already"] as? Bool == true { already += 1 }
            else if c["left"] as? Bool == true { spared += 1 }
        }
    }
    private static func count(_ n: Int, _ word: String) -> String { "\(n) \(word)\(n == 1 ? "" : "s")" }
    private static func list(_ hits: [Hit]) -> String {
        hits.enumerated().map { "\($0.offset + 1). @\($0.element.who): “\($0.element.text.prefix(200))”" + ($0.element.video.isEmpty ? "" : " on “\($0.element.video.prefix(50))”") }.joined(separator: "\n")
    }
    private var rest: String {
        (already > 0 ? " \(Self.count(already, "other")) had been hidden before." : "")
            + (spared > 0 ? " I skipped \(Self.count(spared, "comment")) you told me to leave up." : "")
            + (missed > 0 ? " TikTok refused \(Self.count(missed, "request")), so I may have missed some\(why.isEmpty ? "." : ": \(why)")" : "")
    }
    /// What the card shows and Confirm hides: nothing else.
    var batch: [Hit] { shown.filter { !kept.contains($0) } }
    private var shown: [Hit] { Array(flagged.prefix(Self.most)) }
    /// The user took this one off the list, so it stays up. No other comment takes its place on the card.
    mutating func keep(_ hit: Hit) {
        if batch.contains(hit) { kept.append(hit) }
        if batch.isEmpty { step = .left }
    }
    static func line(_ h: Hit) -> String { Slurs.bleep("@\(h.who): “\(h.text.prefix(200))”" + (h.video.isEmpty ? "" : " on “\(h.video.prefix(50))”")) }
    static let allKept = "Okay, nothing left on the list, so I didn't hide anything."
    static let start = "I checked "
    var found: String {
        Self.start + "\(Self.count(checked, "comment")) on \(Self.count(videos, "video"))"
            + (flagged.isEmpty ? " and nothing new needed hiding."
               : ". \(flagged.count == 1 ? "This one breaks" : "These \(batch.count) break") your filters. Take a look before I hide \(flagged.count == 1 ? "it" : "them")."
                 + (flagged.count > batch.count ? " There are \(flagged.count - batch.count) more after this." : "")) + rest
    }
    var card: String { Slurs.bleep("Hide \(Self.count(batch.count, "comment")):\n" + Self.list(batch)) }

    mutating func hid(_ hits: [Hit], why: String) -> String {
        step = .hidden; gone = hits
        let left = flagged.count - shown.count
        return (hits.count == batch.count ? "Done. I hid \(Self.count(hits.count, "comment"))."
                : "I hid \(hits.count) of \(Self.count(batch.count, "comment")). TikTok refused the rest\(why.isEmpty ? "." : ": \(why)")")
            + (kept.isEmpty ? "" : " I left \(kept.count) up, like you wanted.")
            + (left > 0 ? " Ask me to scan again for the other \(left)." : "")
    }
    mutating func cancel() { step = .left }
    var answer: String {
        guard !flagged.isEmpty else { return "No, nothing new got flagged. I checked \(Self.count(checked, "comment")) on \(Self.count(videos, "video"))." + rest }
        switch step {
        case .shown: return "Yes, I flagged \(flagged.count) out of \(Self.count(checked, "comment")). Nothing is hidden until you tap Confirm:\n" + Self.list(batch) + rest
        case .left: return "Yes, I flagged \(flagged.count) out of \(Self.count(checked, "comment")), and you told me to leave them up:\n" + Self.list(shown) + rest
        case .hidden: return "Yes, I flagged \(flagged.count) out of \(Self.count(checked, "comment")) and hid \(gone.count):\n" + Self.list(gone) + (kept.isEmpty ? "" : "\nYou kept \(kept.count) up:\n" + Self.list(kept)) + rest
        }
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
    static func newest(_ s: String) -> Int? {
        guard let r = s.range(of: "(?:last|latest|newest|recent) \\d{1,3} (?:tiktok )?(?:videos?|posts?|tiktoks?)", options: [.regularExpression, .caseInsensitive]),
              let n = Int(s[r].filter(\.isNumber)), n > 0 else { return nil }
        return n
    }
}
