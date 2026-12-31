import Foundation

/// Keeps Hallie sounding like Hallie. A phone-sized model falls into help-desk talk on a few questions,
/// whatever it is told, so those get a note of their own and the machine talk is taken out.
enum Tone {
    static let robot = "\\bi(?:'m| am) (?:just |only )?an (?:algorithm|assistant\\b(?!.{0,12}tjb))|\\bnot programmed\\b|\\bpiece of code\\b|\\bdata and logic\\b|\\bstop asking\\b|\\b(?:potential|sheer volume of) \\w*\\s?inputs?\\b|\\bnext (?:actual )?task\\b|\\b(?:just|still|only|am|i'm|the) (?:\\w+ )?processing\\b|\\bprocessing (?:load|taking|a lot)\\b|\\bi(?:'m| am) (?:\\w+ )?(?:functional|operational)\\b|\\bcognitive load\\b|\\bsystem designed\\b|\\boverloaded\\b|\\bautomaton\\b|\\bmistake \\w+ for\\b|\\bnothing more\\.|\\bwhat do you need\\?|process(?:es|ing)? (?:information|data|power|the usual)|\\bmy (?:programming|algorithms?|hardware|circuits?|circuitry|wiring|processors?|systems?)\\b|\\bhow i(?:\'m| am| was)? (?:operate|function|wired|built|made|programmed|designed)\\b|\\bi (?:\\w+ )?(?:operate|function)\\b|\\bi(?:\'m| am| was) (?:\\w+ )?(?:wired|built|designed|configured|optimi[sz]ed|engineered|coded) (?:for|to|that way|like that|this way)\\b|\\b(?:talking|speaking|chatting) (?:to|with) (?:an? |the )?(?:wrong |right )?(?:thing|machine|bot|program|chatbot)\\b|(?:collection|bunch|set) of algorithms|well-programmed|language model|computer program|running on code|fancy algorithms|just code\\b|\\bi(?:'m| am) built to\\b|\\bi can process\\b|\\bi(?:'m| am) programmed\\b|generate (?:responses|text)|\\b(?:i(?:'m| am)|fully|systems?(?: are)?|all) (?:\\w+ )?(?:operational|functioning)\\b|^operational\\b|\\b(?:operating|functioning) (?:as expected|normally|within|perfectly|optimally)|here to (?:assist|help)|(?:that|this) capability|\\bjust (?:code|algorithms|a program)\\b|\\bsolid code\\b|\\bas an ai\\b|how (?:can|may) i (?:help|assist)"
    static let real = "\\bdo (?:you|u|ya)\\b.{0,20}\\b(?:have|got|feel|get)\\b.{0,20}\\b(?:feelings?|emotions?|things|pain|lonely)\\b|\\b(?:are|r) (?:you|u|ya)\\b.{0,20}\\b(?:real|human|alive|sentient|conscious|robot|bot|ai|person)\\b|\\b(?:you|u)(?:'re| are)? (?:just |only )?an? (?:ai|bot|robot|machine)\\b"
    /// About her, so she answers as herself: "why do you feel like that?", "are you ok?"
    static let feeling = "\\bwhy (?:do|are|r|did|would|so) (?:(?:you|u|ya) )?(?:\\w+ ){0,2}?(?:feel\\w*|tired|sad|mad|upset|angry|bored|moody|grumpy|mean|rude|annoyed|stressed|exhausted|sleepy|cranky|happy|sarcastic|like (?:that|this))\\b|\\b(?:are|r) (?:you|u|ya) (?:\\w+ )?(?:ok|okay|alright|tired|sad|mad|upset|angry|bored|moody|grumpy|annoyed|stressed|exhausted|sleepy|cranky|happy)\\b(?!\\W+(?:with|about|at|to|for|if)\\b)|\\bhow (?:do|are|r) (?:you|u|ya) feel\\w*|\\bwhat(?:'s| is) wrong(?: with (?:you|u))?\\W*$|\\bwhat(?:'s| is) (?:up with|got into) (?:you|u)\\b|\\bwhat put (?:you|u) in\\b"
    /// Too short to tell by itself. It is about her when the last thing was.
    static let bare = "^\\W*(?:(?:but|ok|okay|lol|wait|oh|aw+|damn|well|hallie)\\W+)*(?:why(?: (?:not|is that|though|tho|so))?|how come|how so|what happened|what do (?:you|u) mean(?: by that)?|like what|for real|really)\\W*(?:hallie)?\\W*$"
    static let feelingNote = "They are asking about you. Answer as yourself, in a sentence or two, with a real opinion. Do not explain how you are made or how you work, do not call yourself a thing, and do not invent anything about them or their TikTok."
    static let writing = "^\\W*(?:(?:hey|yo|ok|hallie|please|pls|can you|could you|will you)\\W+)*(?:write|make|give|draft|come up with)\\b.{0,30}\\b(?:captions?|bio|hooks?|titles?|scripts?|posts?|poems?|intro)\\b"
    static let writingNote = "(App note, not from the user: write it now, ready to post. Make up fitting details. Do not ask a question first.)"
    static let smallNote = "This is just friendly small talk, not a request. Answer what they said in one or two short sentences, warm and relaxed, like a friend texting back. Do not ask what they need and do not offer help."
    static let feelingLines = ["Spam bots. It's always the spam bots. I'll get over it. How about you?", "No deep reason, I just felt like having a mood. How's your day going?", "I've read one too many bad captions. I'll live. What about you?"]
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
    static let common = "^(?:the|and|are|you|your|for|can|does|did|how|what|when|where|who|why|this|that|with|have|has|will|would|should|could|not|but|just|from|about|they|there|their|his|her|him|she|its|was|were|been|get|got|any|some|tell|know|want|need|please|hallie|hey|out|off|our|one|all|too|now|say|yes|give|make|like|really|thing|think|change|idea|ideas|anything|many|tiktok|page|comments?|you'?re)$"
    private static func words(_ s: String) -> Set<String> {
        Set(s.lowercased().replacingOccurrences(of: "’", with: "'").components(separatedBy: CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyz0123456789'").inverted)
            .map { $0.replacingOccurrences(of: "'.*$", with: "", options: .regularExpression) }.filter { $0.count > 2 && !says($0, common) }
            .map { $0.replacingOccurrences(of: "(?<=[a-z]{4})(?:ing|ed|es|s)$", with: "", options: .regularExpression) })
    }
    /// Her own earlier answers to something close to this, best last. At most 4, so replies stay fast.
    static func fitting(_ ask: String, _ all: [(ask: String, said: String)]) -> [(ask: String, said: String)] {
        let asked = words(ask)
        let close = all.enumerated().map { (i: $0.offset, line: $0.element, fit: { q in 2 * Double(q.intersection(asked).count) / Double(max(1, q.count + asked.count)) }(words($0.element.ask))) }.filter { $0.fit >= 0.4 }
        return close.sorted { ($0.fit, -$0.i) > ($1.fit, -$1.i) }.prefix(4).reversed().map(\.line)
    }
    /// `going` means the last thing they talked about was her.
    static func aboutHer(_ ask: String, going: Bool = false) -> Bool { ask.count < 90 && (says(ask, feeling) || going && says(ask, bare)) }
    /// `host` is for a LIVE, where there is somebody to roast. Only a `viewer` can not tell her what to say.
    static func note(for ask: String, host: Bool = false, viewer: Bool = false, going: Bool = false, small: Bool = false) -> String {
        if host, says(ask, roast) { return "\n\n" + roastNote }
        if host, says(ask, money) { return "\n\n" + moneyNote }
        if viewer, says(ask, order) { return "\n\n" + orderNote }
        if says(ask, real) { return "\n\n" + realNote }
        if aboutHer(ask, going: going) { return "\n\n" + feelingNote }
        if small { return "\n\n" + smallNote }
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
    static func human(_ said: String, ask: String, filler: Bool = true, live: Bool = false, going: Bool = false) -> String {
        guard says(said, robot) else { return said }
        let kept = said.replacingOccurrences(of: "(?<=[.!?])\\s+", with: "\u{1}", options: .regularExpression).components(separatedBy: "\u{1}").filter { !says($0, robot) }.joined(separator: " ")
        let asked = says(ask, real)
        // "I'm an AI, so I don't have feelings." alone is a dead end.
        if kept.count >= (asked ? 60 : 12) { return kept }
        if !filler { return said }
        if !asked, aboutHer(ask, going: going) { return feelingLines.randomElement()! }
        if live, !asked, says(ask, question), !says(ask, smallTalk) { return passLines.randomElement()! }
        return (asked ? realLines : otherLines).randomElement()!
    }
}
