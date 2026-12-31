import Foundation

/// Keeps Hallie sounding like Hallie. A phone-sized model falls into help-desk talk on a few questions,
/// whatever it is told, so those get a note of their own and the machine talk is taken out.
enum Tone {
    static let robot = "process(?:es|ing)? (?:information|data|power|the usual)|\\b(?:my|on|the) (?:programming|algorithms?|hardware)\\b|\\bi(?:'m| am) programmed\\b|generate (?:responses|text)|\\boperational\\b|\\bfunctioning\\b|here to (?:assist|help)|capabilit|\\bjust (?:code|algorithms|a program)\\b|\\bsolid code\\b|\\bas an ai\\b|how (?:can|may) i (?:help|assist)"
    static let real = "\\bdo (?:you|u|ya)\\b.{0,20}\\b(?:have|got|feel|get)\\b.{0,20}\\b(?:feelings?|emotions?|things|pain|lonely)\\b|\\b(?:are|r) (?:you|u|ya)\\b.{0,20}\\b(?:real|human|alive|sentient|conscious|robot|bot|ai|person)\\b|\\b(?:you|u)(?:'re| are)? (?:just |only )?an? (?:ai|bot|robot|machine)\\b"
    static let roast = "\\broast\\b"
    static let realNote = "They want to know what you are. Admit you are an AI in a few words, then say something cheeky or a strong opinion of yours. Do not explain how AI works."
    static let roastNote = "They want a roast. Do it now: one sharp, funny line about the host's lighting, camera angle, talking too much, or staring at the viewer count. No warm-up, no asking for more."
    static let realLines = ["I'm an AI, so no heartbeat. Opinions, though? I've got loads.", "AI, all the way down. Still better company than most group chats.", "Nope, AI. No feelings to hurt, so go ahead and be honest with me."]
    static let otherLines = ["Just hanging out, waiting for something good. What's up?", "I'm good, a little bored. Bring me something fun.", "Can't complain. What are we getting into?"]

    static func says(_ s: String, _ p: String) -> Bool { s.replacingOccurrences(of: "’", with: "'").range(of: p, options: [.regularExpression, .caseInsensitive]) != nil }
    /// `host` is for a LIVE, where there is somebody to roast.
    static func note(for ask: String, host: Bool = false) -> String {
        if host, says(ask, roast) { return "\n\n" + roastNote }
        return says(ask, real) ? "\n\n" + realNote : ""
    }
    static func human(_ said: String, ask: String) -> String {
        guard says(said, robot) else { return said }
        let kept = said.replacingOccurrences(of: "(?<=[.!?])\\s+", with: "\u{1}", options: .regularExpression).components(separatedBy: "\u{1}").filter { !says($0, robot) }.joined(separator: " ")
        let asked = says(ask, real)
        // "I'm an AI, so I don't have feelings." alone is a dead end.
        if kept.count >= (asked ? 60 : 12) { return kept }
        return (asked ? realLines : otherLines).randomElement()!
    }
}
