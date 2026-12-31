"""Checks the app's own "load again before an error" code: how often each kind of answer is asked for."""
import os, re, subprocess, sys, tempfile
here = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(here, '../Hallie/SiteAPI.swift')).read()
i = src.index('    private static func onlyLoads'); j = src.index('    private static func send(')
part = src[i:j].replace('private static', 'static').replace('.seconds(pause)', '.milliseconds(5)')
kept = open(os.path.join(here, '../Hallie/Kept.swift')).read().replace(', .completeFileProtection', '')
kept += open(os.path.join(here, '../Hallie/Knows.swift')).read()
kept += open(os.path.join(here, '../Hallie/Weather.swift')).read()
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
  let own = "Followers: 2,140. Typical views on the newest 10: 118. Best: 4,310 views, 402 likes. Last 7 days with data: 31 followers gained"
  for (said, wrong) in [("You just hit 10k followers.", true), ("You have about 2,100 followers.", false), ("Your best got 4.3k views and 402 likes.", false), ("Here are 3 ideas for a 30 second video.", false),
                        ("You have 50 followers.", true), ("Views are down 61%.", true), ("The newest are at 118 views.", false), ("You got 5,000 views.", true), ("Up 31 followers this week.", false)] {
    check("made up: " + said, Knows.madeUp(said, from: own, least: 100) == wrong)
  }
  check("only real sentences stay", Knows.onlyReal("You just hit 10k followers. Your best video got 4,310 views.\\n\\nDo more of that.", from: own, least: 100) == "Your best video got 4,310 views.\\n\\nDo more of that.")
  check("weather figures", !Knows.madeUp("High of 74°, highs in the 70s, 4% chance of rain.", from: "high 74°, 4% chance of rain", least: 10) && Knows.madeUp("High of 81° today.", from: "high 74°, 4% chance of rain", least: 10))
  print(bad == 0 ? "RELOAD ALL PASSED" : "RELOAD FAILED"); exit(bad == 0 ? 0 : 1)
} }
'''
with tempfile.TemporaryDirectory() as d:
    open(d + '/t.swift', 'w').write(code)
    if subprocess.run(['xcrun', 'swiftc', '-parse-as-library', d + '/t.swift', '-o', d + '/t']).returncode: sys.exit(1)
    sys.exit(subprocess.run([d + '/t']).returncode)
