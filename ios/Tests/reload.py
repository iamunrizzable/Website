"""Checks the app's own "load again before an error" code: how often each kind of answer is asked for."""
import os, re, subprocess, sys, tempfile
here = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(here, '../Hallie/SiteAPI.swift')).read()
i = src.index('    private static func onlyLoads'); j = src.index('    private static func send(')
part = src[i:j].replace('private static', 'static').replace('.seconds(pause)', '.milliseconds(5)')
types = src[src.index('struct SiteReply {'):]
code = 'import Foundation\ntypealias JSON = [String: Any]\nenum SiteAPI {\n' + part + '}\n' + types + '''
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
  print(bad == 0 ? "RELOAD ALL PASSED" : "RELOAD FAILED"); exit(bad == 0 ? 0 : 1)
} }
'''
with tempfile.TemporaryDirectory() as d:
    open(d + '/t.swift', 'w').write(code)
    if subprocess.run(['xcrun', 'swiftc', '-parse-as-library', d + '/t.swift', '-o', d + '/t']).returncode: sys.exit(1)
    sys.exit(subprocess.run([d + '/t']).returncode)
