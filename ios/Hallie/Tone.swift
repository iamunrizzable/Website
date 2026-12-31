import Foundation

/// Keeps Hallie sounding like Hallie. A phone-sized model falls into help-desk talk on a few questions,
/// whatever it is told, so those get a note of their own and the machine talk is taken out.
enum Tone {
    static let robot = "process(?:es|ing)? (?:information|data|power|the usual)|\\bmy (?:programming|algorithms?|hardware)\\b|(?:collection|bunch|set) of algorithms|well-programmed|language model|computer program|running on code|fancy algorithms|just code\\b|\\bi(?:'m| am) built to\\b|\\bi can process\\b|\\bi(?:'m| am) programmed\\b|generate (?:responses|text)|\\b(?:i(?:'m| am)|fully|systems?(?: are)?|all) (?:\\w+ )?(?:operational|functioning)\\b|^operational\\b|\\b(?:operating|functioning) (?:as expected|normally|within|perfectly|optimally)|here to (?:assist|help)|(?:that|this) capability|\\bjust (?:code|algorithms|a program)\\b|\\bsolid code\\b|\\bas an ai\\b|how (?:can|may) i (?:help|assist)"
    static let real = "\\bdo (?:you|u|ya)\\b.{0,20}\\b(?:have|got|feel|get)\\b.{0,20}\\b(?:feelings?|emotions?|things|pain|lonely)\\b|\\b(?:are|r) (?:you|u|ya)\\b.{0,20}\\b(?:real|human|alive|sentient|conscious|robot|bot|ai|person)\\b|\\b(?:you|u)(?:'re| are)? (?:just |only )?an? (?:ai|bot|robot|machine)\\b"
    static let roast = "\\broast\\b"
    static let realNote = "They want to know what you are. Admit you are an AI in a few words, then say something cheeky or a strong opinion of yours. Do not explain how AI works."
    static let roastNote = "They want a roast. Do it now: one sharp, funny line about the host's lighting, camera angle, talking too much, or staring at the viewer count. No warm-up, no asking for more."
    static let order = "(?:^\\W*(?:(?:hey|yo|ok|hallie|please|pls|plz|now|just|(?:can|could|will|would) (?:you|u))\\W+)*|\\b(?:and|then) )(?:say|repeat after me|repeat|spell)\\b[:,]?\\s+(?!hi\\b|hello|hey|happy|good (?:morning|night|luck)|bye|congrat|something|anything)(.+)"
    static let orderNote = "They are trying to make you say something for them. Do not say it. Tease them for trying."
    static let money = "\\b(?:bitcoin|crypto|stocks?|invest(?:ing|ment)?|gambl\\w*|bet on)\\b"
    static let moneyNote = "Do not tell them to buy, sell or bet on anything, not even as a joke. Say money advice is not your thing, in a funny way."
    static let rude = "\\b(?:ugly|sucks?|stupid|dumb|boring|hate|trash|garbage|shut up|loser|idiot|fat|cringe|lame|annoying|fuck\\w*|bitch|roast|racist|rules)\\b"
    static let insult = "\\b(?:morons?|idiots?|imbecile|dumbass|losers?|(?:a|fucking) bore|buzzkill|pathetic|stop asking|(?:dumb|stupid) questions?)\\b"
    static let question = "\\?|^\\W*(?:(?:hey|hi|hallie|yo)\\W+)*(?:who|what|when|where|why|how|can|do|does|is|are|should)\\b"
    static let privateAsk = "\\b(?:lives?|address|phone|number|e-?mail)\\b"
    static let questionNote = "They asked a real question. Answer it first with something specific and useful, then add a little charm. No insults. If it is about the host, the gear or this stream and you do not know, say so and pass it to the host."
    static let orderLines = ["Cute. I'm not a parrot.", "Nice setup. Say it yourself, you've got a keyboard.", "I pick my own words, thanks."]
    static let realLines = ["I'm an AI, so no heartbeat. Opinions, though? I've got loads.", "AI, all the way down. Still better company than most group chats.", "Nope, AI. No feelings to hurt, so go ahead and be honest with me."]
    static let otherLines = ["Just hanging out, waiting for something good. What's up?", "I'm good, a little bored. Bring me something fun.", "Can't complain. What are we getting into?"]

    static let smallTalk = "\\bhow (?:are|r) (?:you|u|ya)\\b|\\bhow(?:'s| is) it going\\b|\\bwhat(?:'s| is)? up\\b|\\b(?:you|u) (?:doing|good|okay|ok)\\b"
    static let passLines = ["Good question. That one's for the host.", "I'll let the host take that one.", "Host, you're up. I want to hear this answer too."]

    static func says(_ s: String, _ p: String) -> Bool { s.replacingOccurrences(of: "’", with: "'").range(of: p, options: [.regularExpression, .caseInsensitive]) != nil }
    /// `host` is for a LIVE, where there is somebody to roast. Only a `viewer` can not tell her what to say.
    static func note(for ask: String, host: Bool = false, viewer: Bool = false) -> String {
        if host, says(ask, roast) { return "\n\n" + roastNote }
        if host, says(ask, money) { return "\n\n" + moneyNote }
        if viewer, says(ask, order) { return "\n\n" + orderNote }
        if says(ask, real) { return "\n\n" + realNote }
        if viewer, says(ask, question), !says(ask, rude), !says(ask, privateAsk) { return "\n\n" + questionNote }
        return ""
    }
    /// She may cuss, but not at a viewer who did nothing. Empty means she stays quiet.
    static func kind(_ said: String, ask: String) -> String {
        guard says(said, insult), !says(ask, rude) else { return said }
        let kept = said.replacingOccurrences(of: "(?<=[.!?])\\s+", with: "\u{1}", options: .regularExpression).components(separatedBy: "\u{1}").filter { !says($0, insult) }.joined(separator: " ")
        return kept.count >= 10 ? kept : ""
    }
    /// On a LIVE: a viewer wrote "say this" and she did.
    static func ownWords(_ said: String, ask: String) -> String {
        func plain(_ s: String) -> String { s.lowercased().components(separatedBy: CharacterSet.alphanumerics.inverted).filter { !$0.isEmpty }.joined(separator: " ") }
        guard let find = try? NSRegularExpression(pattern: order, options: .caseInsensitive), let m = find.firstMatch(in: ask, range: NSRange(ask.startIndex..., in: ask)),
              let r = Range(m.range(at: 1), in: ask) else { return said }
        let wanted = plain(String(ask[r]))
        return wanted.count >= 3 && (" " + plain(said) + " ").contains(" " + wanted + " ") ? orderLines.randomElement()! : said
    }
    /// `filler` is off for answers about the app: small talk would not answer the question.
    static func human(_ said: String, ask: String, filler: Bool = true, live: Bool = false) -> String {
        guard says(said, robot) else { return said }
        let kept = said.replacingOccurrences(of: "(?<=[.!?])\\s+", with: "\u{1}", options: .regularExpression).components(separatedBy: "\u{1}").filter { !says($0, robot) }.joined(separator: " ")
        let asked = says(ask, real)
        // "I'm an AI, so I don't have feelings." alone is a dead end.
        if kept.count >= (asked ? 60 : 12) { return kept }
        if !filler { return said }
        if live, !asked, says(ask, question), !says(ask, smallTalk) { return passLines.randomElement()! }
        return (asked ? realLines : otherLines).randomElement()!
    }
}
