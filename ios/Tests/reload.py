"""Checks the app's own "load again before an error" code: how often each kind of answer is asked for."""
import os, re, subprocess, sys, tempfile
here = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(here, '../Hallie/SiteAPI.swift')).read()
i = src.index('    private static func onlyLoads'); j = src.index('    private static func send(')
part = src[i:j].replace('private static', 'static').replace('.seconds(pause)', '.milliseconds(5)')
kept = open(os.path.join(here, '../Hallie/Kept.swift')).read().replace(', .completeFileProtection', '')
kept += open(os.path.join(here, '../Hallie/Knows.swift')).read()
kept += open(os.path.join(here, '../Hallie/Weather.swift')).read() + open(os.path.join(here, '../Hallie/Planner.swift')).read() + open(os.path.join(here, '../Hallie/MailSetup.swift')).read() + open(os.path.join(here, '../Hallie/LiveChat.swift')).read() + open(os.path.join(here, '../Hallie/Slurs.swift')).read() + open(os.path.join(here, '../Hallie/Tone.swift')).read() + open(os.path.join(here, '../Hallie/Scans.swift')).read()
dash = open(os.path.join(here, '../Hallie/Dashboard.swift')).read(); kept += dash[:dash.index('struct DashboardCard')].replace('import SwiftUI', '')
types = src[src.index('struct SiteReply {'):]
code = 'import Foundation\ntypealias JSON = [String: Any]\nenum SiteAPI {\n' + part + '}\n' + types + kept + '''
@main struct T { static func main() async {
  var bad = 0
  func times(_ name: String, _ want: Int, _ answers: [SiteReply]) async {
    var n = 0
    let r = await SiteAPI.reloading { n += 1; return answers[min(n, answers.count) - 1] }
    let ok = n == want; if !ok { bad += 1 }
    print(ok ? "ok  " : "FAIL", name, n, r.error ?? "no error")
  }
  func reply(_ j: JSON, _ s: Int) -> SiteReply { SiteReply(json: j, status: s) }
  let tiktok = reply(["code": 40002, "message": "Something went wrong. Please try again later."], 200), good = reply(["code": 0], 200)
  await times("works first time", 1, [good])
  await times("error once, then works", 2, [tiktok, good])
  await times("error twice, then works", 3, [tiktok, tiktok, good])
  await times("keeps failing: shown after two reloads", 3, [tiktok])
  await times("no connection", 3, [reply(["error": "Could not reach the site."], 0)])
  await times("signed out", 1, [reply(["error": "Sign in"], 401)])
  await times("too many requests", 1, [reply(["code": 40100, "message": "too frequent, try again later"], 200)])
  await times("TikTok token refused", 1, [reply(["code": 40105, "message": "token"], 200)])
  await times("Hallie switched off", 1, [reply(["suspended": true, "error": "off"], 503)])
  for (name, got, want) in [("loading a page", SiteAPI.onlyLoads("api/status", nil, nil), true), ("tools", SiteAPI.onlyLoads("api/app/tool", ["action": "run"], nil), true),
    ("confirming a change", SiteAPI.onlyLoads("api/chat", ["confirm": "x"], nil), false), ("signing in", SiteAPI.onlyLoads("api/hallie/account", ["action": "login"], nil), false),
    ("deleting", SiteAPI.onlyLoads("api/admin/visitors", nil, "DELETE"), false), ("a new rule", SiteAPI.onlyLoads("api/system/rules", ["name": "x"], nil), false)] {
    if got != want { bad += 1 }; print(got == want ? "ok  " : "FAIL", "may repeat:", name, got)
  }
  let f = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
  func check(_ name: String, _ ok: Bool) { if !ok { bad += 1 }; print(ok ? "ok  " : "FAIL", name) }
  var k = Kept(file: f); let t0 = Date()
  k.put("a|x", ["code": 0, "data": ["n": 5]], now: t0)
  check("kept after closing the app", Kept(file: f).get("a|x", within: Kept.fresh, now: t0.addingTimeInterval(60)) != nil)
  check("asked again after ten minutes", Kept(file: f).get("a|x", within: Kept.fresh, now: t0.addingTimeInterval(601)) == nil)
  check("another account sees nothing", k.get("b|x", within: Kept.fresh) == nil)
  k.clear(); check("gone after Disconnect", Kept(file: f).get("a|x", within: Kept.oldest) == nil && !FileManager.default.fileExists(atPath: f.path))
  let vids: [JSON] = (0..<20).map { ["caption": "video \\($0)", "create_time": "\\(1_790_000_000 + $0 * 86400)", "video_views": $0 < 10 ? 300 : 100, "likes": 5, "comments": 1] }
  let days: [JSON] = (0..<28).map { ["date": "d\\($0)", "daily_new_followers": 3, "daily_lost_followers": 1] }
  let told = Knows.numbers(account: ["followers_count": 2140], followers: ["metrics": days], videos: vids.shuffled(), now: Date(timeIntervalSince1970: 1_790_000_000 + 20 * 86400)) ?? ""
  check("numbers: followers", told.contains("Followers: 2,140") && told.contains("Last 7 days with data: 21 followers gained, 7 lost") && told.contains("Last 28 days with data: 84"))
  check("numbers: views going down", told.contains("newest 10: 100. On the 10 before those: 300") && told.contains("last 20 videos: 200"))
  check("numbers: newest first", told.contains("Newest:\\n\\"video 19\\""))
  check("numbers: days", told.contains("\\"video 19\\" posted yesterday: 100 views") && told.contains("\\"video 17\\" posted 3 days ago"))
  check("numbers: ranking", told.contains("Best video: \\"video") && told.contains("Third best: \\"video"))
  check("numbers: nothing loaded says nothing", Knows.numbers(account: [:], followers: [:], videos: []) == nil)
  check("app question", Knows.says("whats new in this update", Knows.aboutApp) && Knows.says("whats new in this update", Knows.asking) && !Knows.says("latest update on the tiktok ban", Knows.aboutApp))
  check("numbers question", Knows.says("Why am I not getting views", Knows.aboutNumbers) && !Knows.says("Scan my TikTok videos", Knows.aboutNumbers))
  for (said, want) in [("Hallie give me the weather in Wesley Chapel, Florida", "Wesley Chapel, Florida"), ("whats the weather like in ohio this week", "ohio"), ("Tampa weather tomorrow", "Tampa"),
                       ("will it rain tomorrow in New York City?", "New York City"), ("what's the forecast for Miami this weekend", "Miami"), ("is it going to rain tonight", ""), ("weather", ""), ("how's the weather in the morning", ""), ("Austin, TX", "Austin, TX")] {
    check("weather place: " + said, (Weather.place(said) ?? "") == want)
  }
  check("weather or not", Weather.wants("how hot is it in Tampa") && !Weather.wants("write a caption about the weather") && !Weather.wants("how is my content doing") && !Weather.wants("is it cold in here"))
  let day: JSON = ["name": "Today", "isDaytime": true, "temperature": 74, "shortForecast": "Sunny", "windSpeed": "5 mph", "probabilityOfPrecipitation": ["value": 10]]
  let sky = Weather.text(name: "Tampa, FL", wide: false, days: [day], hour: day, alerts: ["Flood Watch"]) ?? ""
  check("weather text", sky.contains("ALERT: Flood Watch") && sky.contains("Right now: 74°, Sunny, 10% chance of rain, wind 5 mph") && sky.contains("Today: high 74°"))
  check("weather with nothing says nothing", Weather.text(name: "x", wide: false, days: [], hour: nil, alerts: []) == nil)
  // The real services, shown but not counted: they can be down without the app being wrong.
  switch await Weather.look(up: "Wesley Chapel, Florida") {
  case .facts(let t): print("LIVE WEATHER ok", t.dropFirst(Weather.intro.count).prefix(500))
  case let other: print("LIVE WEATHER not checked:", other, await Weather.facts(name: "spot", wide: false, 28.24, -82.33)?.dropFirst(Weather.intro.count).prefix(400) ?? "service not reached")
  }
  let cal = Calendar.current, noon = cal.date(from: DateComponents(year: 2026, month: 12, day: 31, hour: 12))!   // a Thursday
  func said(_ s: String) -> String {
    switch Planner.read(s, now: noon) {
    case .plan(let p): let d = cal.dateComponents([.month, .day, .hour, .minute], from: p.date)
      return "\\(p.title) | \\(d.month!)/\\(d.day!) \\(d.hour!):\\(String(format: "%02d", d.minute!))" + (p.event ? " cal" : "") + (p.every.map { $0 == .day ? " daily" : " weekly" } ?? "")
    case .noTime: return "when"; case .noTitle: return "what"; case .past: return "past" }
  }
  for (ask, want) in [("remind me to post at 7", "Post | 12/31 19:00"), ("Hey Hallie remind me to post tomorrow at 7", "Post | 1/1 7:00"), ("remind me at 7 to post", "Post | 12/31 19:00"), ("remind me to call mom in 20 minutes", "Call mom | 12/31 12:20"),
                      ("remind me in an hour to check comments", "Check comments | 12/31 13:00"), ("remind me to go live friday at 8pm", "Go live | 1/1 20:00"), ("remind me to go live tonight", "Go live | 12/31 20:00"), ("remind me to post every day at 6pm", "Post | 12/31 18:00 daily"),
                      ("remind me every monday at 9am to plan videos", "Plan videos | 1/4 9:00 weekly"), ("set a reminder for tomorrow at 3:30 pm to film 3 videos please", "Film 3 videos | 1/1 15:30"), ("add lunch with Sam to my calendar friday at 1", "Lunch with Sam | 1/1 13:00 cal"),
                      ("put dentist on my calendar for jan 5 at 2pm", "Dentist | 1/5 14:00 cal"), ("remind me to post", "when"), ("remind me", "what"), ("remind me to post today at 9am", "past"), ("remind me to post at 9am", "Post | 1/1 9:00"), ("remind me to pay rent on 1/15", "Pay rent | 1/15 9:00"),
                      ("remind me to post tomorrow morning", "Post | 1/1 9:00"), ("remind me to eat at noon tomorrow", "Eat | 1/1 12:00")] {
    let got = said(ask); if got != want { bad += 1 }
    print(got == want ? "ok  " : "FAIL", "plan:", ask, "->", got)
  }
  check("plan or not", Planner.says("remind me to post", Planner.add) && Planner.says("add lunch to my calendar friday", Planner.add) && !Planner.says("remind me what i said", Planner.add) && !Planner.says("what should i post", Planner.add))
  check("calendar or not", Planner.says("whats on my calendar tomorrow", Planner.look) && Planner.says("do i have any meetings today", Planner.look) && !Planner.says("make me a posting schedule", Planner.look) && !Planner.says("what should i post", Planner.look))
  check("calendar days", Planner.days("what's on my calendar friday", now: noon).name == "on Friday" && cal.component(.day, from: Planner.days("tomorrow", now: noon).from) == 1)
  // Tyler's own chat, build 22: she forgot it was about email and read out his TikTok numbers.
  check("work email: says only iCloud", MailSetup.wants("Hell, I want to connect you to my work email") && MailSetup.reply(to: "Hell, I want to connect you to my work email") == MailSetup.work)
  check("then pulls it up", MailSetup.goesOn("Can you go ahead and pull that tool up for me?", after: MailSetup.work) && MailSetup.goesOn("yes", after: MailSetup.icloud) && MailSetup.goesOn("open it", after: "Tap Connect iCloud email in the Account tab."))
  check("only right after it was offered", !MailSetup.goesOn("Can you go ahead and pull that tool up for me?", after: "Here are your videos.") && !MailSetup.goesOn("how many followers do I have", after: MailSetup.work))
  for ask in ["connect my email", "how do I link my gmail account", "add my work email", "can you set up my inbox please"] { check("email setup: " + ask, MailSetup.wants(ask)) }
  for ask in ["any new emails?", "write an email to connect with a brand", "connect my tiktok", "add a line to my email", "check my email", "reply to that email"] { check("not email setup: " + ask, !MailSetup.wants(ask)) }
  func vid(_ daysAgo: Int, _ hour: Int, _ views: Int, _ cap: String = "a video with a caption that is quite a lot longer than sixty characters") -> JSON {
    let d = cal.date(bySettingHour: hour, minute: 0, second: 0, of: noon.addingTimeInterval(Double(-daysAgo) * 86400))!
    return ["caption": cap, "create_time": "\\(Int(d.timeIntervalSince1970))", "video_views": views]
  }
  let mixed = (3..<13).map { vid($0, $0 % 2 == 0 ? 19 : 9, $0 % 2 == 0 ? 300 : 100) } + [vid(1, 9, 5), vid(20, 9, 4000, "The hit")]
  let board = Dashboard(account: ["followers_count": 2140], followers: ["metrics": days], videos: mixed, now: noon)
  check("dashboard: followers", board.gained == 21 && board.lost == 7 && board.net == 14)
  check("dashboard: best and tips", board.best.first?.title == "The hit" && board.tips.contains { $0.contains("follow-up") } && board.tips.contains { $0.contains("Your evening posts usually get 300 views. The rest get 100") })
  check("dashboard: too few videos says so", Dashboard(account: [:], followers: [:], videos: [vid(1, 9, 5)], now: noon).tips == ["Keep posting. With a few more videos I can show you what works best."])
  print("     Siri says:", board.spoken)
  let own = "Followers: 2,140. Typical views on the newest 10: 118. Best: 4,310 views, 402 likes. Last 7 days with data: 31 followers gained"
  for (said, wrong) in [("You just hit 10k followers.", true), ("You have about 2,100 followers.", false), ("Your best got 4.3k views and 402 likes.", false), ("Here are 3 ideas for a 30 second video.", false),
                        ("You have 50 followers.", true), ("Views are down 61%.", true), ("The newest are at 118 views.", false), ("You got 5,000 views.", true), ("Up 31 followers this week.", false)] {
    check("made up: " + said, Knows.madeUp(said, from: own, least: 100) == wrong)
  }
  check("only real sentences stay", Knows.onlyReal("You just hit 10k followers. Your best video got 4,310 views.\\n\\nDo more of that.", from: own, least: 100) == "Your best video got 4,310 views.\\n\\nDo more of that.")
  let own2 = [(ask: "How do I apply?", said: "a"), (ask: "What are the creator tiers?", said: "t"), (ask: "Do you have opinions?", said: "o")]
  check("her own answer is found", Tone.fitting("whats the creator tiers", own2).map { $0.said } == ["t"] && Tone.fitting("how can i apply?", own2).map { $0.said } == ["a"])
  check("and left out when it does not fit", Tone.fitting("how are you today", own2).isEmpty && Tone.fitting("tell me a joke", own2).isEmpty)
  var live = LiveChat(); let liveStart = Date()
  for (n, s) in [("amy", "hi"), ("bo", "joined"), ("cy", "sent Rose x5"), ("dee", "what camera do you use?"), ("dee", "what camera do you use?"), ("eli", "Hallie are you real"), ("mean", "are you ugly or what?")] { live.add(n, s, now: liveStart) }
  check("live: skips TikTok's notices and repeats", live.recent.map(\\.name) == ["amy", "dee", "eli", "mean"])
  let liveFirst = live.next(onlyCalled: false, now: liveStart) { $0.text.contains("ugly") }, liveSecond = live.next(onlyCalled: false, now: liveStart) { $0.text.contains("ugly") }
  check("live: her name first, then a question, never a blocked one", liveFirst?.name == "eli" && liveSecond?.name == "dee" && live.next(onlyCalled: false, now: liveStart) { $0.text.contains("ugly") } == nil)
  live.add("dee", "how old is it?", now: liveStart.addingTimeInterval(10)); live.add("flo", "where are you from?", now: liveStart.addingTimeInterval(10))
  check("live: one person once a minute, old ones dropped", live.next(onlyCalled: false, now: liveStart.addingTimeInterval(11)) { _ in false }?.name == "flo" && live.next(onlyCalled: false, now: liveStart.addingTimeInterval(90)) { _ in false } == nil)
  live.add("gus", "how are you?", now: liveStart.addingTimeInterval(100))
  check("live: never repeats an example line", LiveChat.examples.count == 3 && LiveChat.spoken("Your cat has no taste and I will be taking it up with management.", blocked: { _ in false }) == nil)
  check("live: only when called", live.next(onlyCalled: true, now: liveStart.addingTimeInterval(101)) { _ in false } == nil)
  check("live: says only what is safe", LiveChat.spoken("**Hey** there. Two. Three. Four.", blocked: { _ in false }) == "Hey there. Two. Three." && LiveChat.spoken("Call 813-555-0134 now", blocked: { _ in false }) == nil && LiveChat.spoken("Go to https://x.co", blocked: { _ in false }) == nil && LiveChat.spoken("bad words", blocked: { _ in true }) == nil)
  check("slurs: caught", ["you retard", "those Trannies", "f4ggot", "N1GGA please", "a wetback", "kikes!"].allSatisfy(Slurs.has))
  check("slurs: cussing and ordinary words are fine", !["Holy shit, that was fucking great", "damn bitch ass hell", "my Maine coon", "Japan and Pakistan", "a snigger in Niger, Nigeria", "spice, spicy", "tarmac", "van Dyck", "raccoon", "flagged", "fire retardant", "niggle"].contains(where: Slurs.has))
  check("slurs: bleeped", Slurs.bleep("Well shit, a retard and a Kike.") == "Well shit, a r*** and a K***.")
  check("live: cussing is said, a slur is not", LiveChat.spoken("Holy shit, welcome in!", blocked: { _ in false }) != nil && LiveChat.spoken("You retard.", blocked: { _ in false }) == nil)
  check("tone: machine talk goes", !Tone.says(Tone.human("I'm an AI. I process information and generate responses.", ask: "do you have feelings?"), Tone.robot) && !Tone.says(Tone.human("I'm just here, processing the usual digital noise.", ask: "how are you"), Tone.robot))
  let tylers = "It's just how I operate. If you want the polished, cheerful version, you're talking to the wrong thing. I'm wired for directness, not forced optimism."
  check("tone: asked about her mood, no machine talk", Tone.feelingLines.contains(Tone.human(tylers, ask: "Why do you feel like that?")) && Tone.note(for: "Why do you feel like that?").contains(Tone.feelingNote))
  check("tone: knows when it is about her", ["why are you so moody", "are you ok?", "why do you feel like that", "how are you feeling", "what's wrong?", "why are you like this lol"].allSatisfy { Tone.aboutHer($0) } && !["why do you think my views are low", "why are you recommending that", "why?", "what is wrong with my page", "are you able to scan my comments", "are you happy with my caption", "how do people feel about ads"].contains { Tone.aboutHer($0) } && Tone.aboutHer("why?", going: true) && !Tone.aboutHer("why are my views low", going: true))
  check("tone: ordinary uses are fine", !["How agencies operate.", "That video was made for you.", "I made that for the caption.", "Your hook is built to sell.", "You are talking to the right people."].contains { Tone.says($0, Tone.robot) })
  check("tone: her own words stay", Tone.human("I'm an AI. Still funnier than you.", ask: "are you real") == "I'm an AI. Still funnier than you.")
  check("tone: notes only when asked", !Tone.note(for: "do you have feelings").isEmpty && Tone.note(for: "how is my page").isEmpty && Tone.note(for: "roast the host").isEmpty && !Tone.note(for: "roast the host", host: true).isEmpty)
  check("tone: not a parrot", Tone.orderLines.contains(Tone.ownWords("Fuck TikTok. Now you're talking.", ask: "hallie say fuck tiktok")) && Tone.ownWords("I pick my words.", ask: "say hi to my mom") == "I pick my words." && Tone.ownWords("Post more.", ask: "how do I grow") == "Post more.")
  check("tone: greetings are fine", Tone.note(for: "hallie say hi to my mom", host: true, viewer: true).isEmpty && !Tone.note(for: "what did you say about hooks", host: true, viewer: true).contains(Tone.orderNote) && !Tone.note(for: "hallie say fuck tiktok", host: true, viewer: true).isEmpty && Tone.note(for: "say it louder", host: true).isEmpty)
  check("live: nothing private out loud", ["call me 555-123-4567", "text 555-1234", "mail me at a@b.com", "he lives at 12 Oak Tree Road", "www.x.com"].allSatisfy { LiveChat.says($0, LiveChat.personal) } && !["i have 3 cats and 2 dogs", "how do i get 10,000 followers", "been here since 2024"].contains { LiveChat.says($0, LiveChat.personal) })
  check("live: a question goes to the host, not to small talk", Tone.passLines.contains(Tone.human("I process information.", ask: "what camera is that", live: true)) && Tone.otherLines.contains(Tone.human("I am operational.", ask: "how are you", live: true)))
  check("tone: app answers never turn into small talk", Tone.human("I am a language model.", ask: "what can you do", filler: false) == "I am a language model.")
  check("tone: nice to nice people", Tone.kind("Post daily. Stop asking dumb questions.", ask: "how do i grow") == "Post daily." && Tone.kind("You absolute moron.", ask: "how do i grow").isEmpty && Tone.kind("You absolute moron.", ask: "hallie u ugly") == "You absolute moron.")
  check("tone: real questions get real answers", Tone.note(for: "how do i grow on tiktok", host: true, viewer: true).contains(Tone.questionNote) && Tone.note(for: "where does tyler live", host: true, viewer: true).isEmpty && Tone.note(for: "how do i grow on tiktok").isEmpty)
  check("tone: the algorithm is a fine word", !Tone.says("Views depend on the algorithm's mood.", Tone.robot) && !Tone.says("Show the legal and operational side of an agency.", Tone.robot) && ["I am operational.", "I'm fully functioning.", "Operational, as always.", "I am operating as expected."].allSatisfy { Tone.says($0, Tone.robot) })
  check("scan: questions about one", ["Did you see any comments that you flagged during my last scan?", "Did any comments get flagged during this scan", "what did the scan find"].allSatisfy { Scans.asks($0, ran: false) } && Scans.asks("which ones were flagged?", ran: true) && !Scans.asks("which ones were flagged?", ran: false))
  check("scan: wishes for one", !["Hey Halle, can you go ahead and scan my TikTok videos for negativity for TikTok live demo please", "Yes, go ahead and scan all of the comments on all of my TikTok videos", "run the scan again", "clean up my comments", "any haters in my comments?"].contains { Scans.asks($0, ran: true) })
  check("scan: how many videos", Scans.newest("scan my last 5 videos") == 5 && Scans.newest("scan my videos") == nil)
  let mean: [JSON] = (1...23).map { ["action": "flagged", "comment_id": "c\\($0)", "video_id": "v", "username": "amy", "text": $0 == 1 ? "you retard" : "you suck", "video_caption": "My day"] }
  let quiet = Scans(["synced": 84, "videos": 12, "comments": [["action": "ok"]] as [JSON]])
  var few = Scans(["synced": 84, "videos": 1, "commentErrors": 2, "commentError": "busy.", "comments": Array(mean.prefix(2)) + ([["action": "ok", "already": true]] as [JSON])]), many = Scans(["synced": 90, "videos": 3, "comments": mean])
  check("scan: nothing found", quiet.batch.isEmpty && quiet.found == "I checked 84 comments on 12 videos and nothing new needed hiding." && quiet.answer.hasPrefix("No, nothing new got flagged."))
  check("scan: shows them first", few.found.contains("These 2 break your filters. Take a look before I hide them.") && few.card.contains("2. @amy: “you suck” on “My day”") && few.card.contains("you r***") && few.answer.contains("Nothing is hidden until you tap Confirm") && few.found.contains("refused 2 requests"))
  check("scan: hides only what was shown", many.batch.count == 20 && many.found.contains("There are 3 more after this.") && many.hid(many.batch, why: "").contains("Done. I hid 20 comments. Ask me to scan again for the other 3."))
  check("scan: says when TikTok refused", few.hid([few.batch[0]], why: "busy.") == "I hid 1 of 2 comments. TikTok refused the rest: busy." && few.answer.contains("and hid 1:"))
  var pickedScan = Scans(["synced": 90, "videos": 3, "comments": mean]); let sparedHit = pickedScan.batch[1]; pickedScan.keep(sparedHit); pickedScan.keep(sparedHit)
  check("scan: one taken off the list stays up", pickedScan.batch.count == 19 && !pickedScan.batch.contains(sparedHit) && !pickedScan.batch.contains { $0.id == "c21" } && pickedScan.card.hasPrefix("Hide 19 comments") && pickedScan.hid(pickedScan.batch, why: "") == "Done. I hid 19 comments. I left 1 up, like you wanted. Ask me to scan again for the other 3." && pickedScan.answer.contains("You kept 1 up:"))
  var allUpScan = Scans(["synced": 2, "videos": 1, "comments": Array(mean.prefix(1))]); allUpScan.keep(allUpScan.batch[0])
  check("scan: all taken off", allUpScan.batch.isEmpty && allUpScan.answer.contains("told me to leave them up:\\n1. @amy"))
  let shelf = UserDefaults(suiteName: "left-up-test")!; shelf.removePersistentDomain(forName: "left-up-test")
  LeftUp.add(["a", "", "b"], to: shelf); LeftUp.add(["a"], to: shelf)
  let twice = LeftUp.all(in: shelf); LeftUp.add((1...LeftUp.most).map { "n\\($0)" }, to: shelf)
  check("left up: remembered", twice == ["a", "b"] && LeftUp.all(in: shelf).count == LeftUp.most && LeftUp.all(in: shelf).contains("n1"))
  shelf.removePersistentDomain(forName: "left-up-test")
  check("left up: not flagged again", Scans(["synced": 3, "videos": 1, "comments": [["action": "ok", "left": true]] as [JSON]]).found == "I checked 3 comments on 1 video and nothing new needed hiding. I skipped 1 comment you told me to leave up.")
  few.cancel(); check("scan: left up", few.answer.contains("told me to leave them up"))
  let gripe = "It's just an opinion, but based on what I see, the features are scattered. It feels like a bunch of useful tools thrown together without a clear roadmap. What part of the app are you finding most clunky or missing?"
  check("made-up complaints go", Knows.fair(gripe, ask: "what should we change about the app") == Knows.noComplaint && Knows.fair("The dashboard is a solid addition. The rest is cluttered.", ask: "thoughts on the app") == "The dashboard is a solid addition.")
  check("the user's own complaint stays", Knows.fair("If it is slow, close it and open it again.", ask: "why is the app slow") == "If it is slow, close it and open it again.")
  let typical = "Typical views on the last 20 videos: 212.\\nTypical views on the newest 10: 118. On the 10 before those: 1,305. The newest ones may still be collecting views."
  check("a real figure comes first", Knows.grounded("Work on your hooks.", by: typical, ask: "why am i not getting views") == "Your newest videos usually get 118 views. The ones before them got 1,305. Work on your hooks.")
  check("few videos too", Knows.grounded("Work on your hooks.", by: "Typical views on the last 6 videos: 41.", ask: "why am i not getting views") == "Your videos usually get 41 views. Work on your hooks.")
  check("left alone when she gave one", Knows.grounded("You get 118 views.", by: typical, ask: "why am i not getting views") == "You get 118 views." && Knows.grounded("Film a Q&A.", by: typical, ask: "what should i post next") == "Film a Q&A.")
  check("weather figures", !Knows.madeUp("High of 74°, highs in the 70s, 4% chance of rain.", from: "high 74°, 4% chance of rain", least: 10) && Knows.madeUp("High of 81° today.", from: "high 74°, 4% chance of rain", least: 10))
  print(bad == 0 ? "RELOAD ALL PASSED" : "RELOAD FAILED"); exit(bad == 0 ? 0 : 1)
} }
'''
with tempfile.TemporaryDirectory() as d:
    open(d + '/t.swift', 'w').write(code)
    if subprocess.run(['xcrun', 'swiftc', '-parse-as-library', d + '/t.swift', '-o', d + '/t']).returncode: sys.exit(1)
    sys.exit(subprocess.run([d + '/t']).returncode)
