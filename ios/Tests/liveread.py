"""Runs the app's own LiveReader in an iPhone simulator on public LIVEs and says whether it finds the chat.
Prints counts and the names of page parts only: never a person's name or comment."""
import json, os, plistlib, re, subprocess, sys, tempfile, time
here = os.path.dirname(os.path.abspath(__file__))
code = """
import SwiftUI
import WebKit
func say(_ s: String) { print("PROBE " + s); fflush(stdout) }
@MainActor final class Run: NSObject, ObservableObject, WKNavigationDelegate {
    let reader = LiveReader()
    lazy var finder: WKWebView = { let c = WKWebViewConfiguration(); c.websiteDataStore = .nonPersistent(); c.defaultWebpagePreferences.preferredContentMode = .desktop; c.mediaTypesRequiringUserActionForPlayback = .all; return WKWebView(frame: CGRect(x: 0, y: 0, width: 1000, height: 800), configuration: c) }()
    func look(_ w: WKWebView, _ tag: String, _ other: String? = nil) async {
        let js = "JSON.stringify({host: location.host, ua: navigator.userAgent, platform: navigator.platform, touch: navigator.maxTouchPoints, screen: screen.width, hrefs: [...document.querySelectorAll('a[href*=\\"/live\\"]')].map(a => a.getAttribute('href').replace(/@[^/?]+/, '@…').slice(0, 60)).slice(0, 5), path: location.pathname.replace(/@[^/]+/, '@…'), ready: document.readyState, text: (document.body||{innerText:''}).innerText.length, messages: document.querySelectorAll('[data-e2e=chat-message]').length, joins: document.querySelectorAll('[data-e2e=enter-message]').length, nodes: document.querySelectorAll('*').length, width: innerWidth, video: document.querySelectorAll('video').length, captcha: document.querySelectorAll('[id*=captcha],[class*=captcha]').length, login: document.querySelectorAll('[data-e2e*=login],[id*=login]').length, lives: document.querySelectorAll('a[href*=\\"/live\\"]').length, says: ['Something went wrong','LIVE has ended','Log in','Verify','not available','Access Denied','Open TikTok'].filter(x => (document.body||{innerText:''}).innerText.includes(x)), parts: [...new Set([...document.querySelectorAll('[data-e2e]')].map(e => e.dataset.e2e))].slice(0, 50).join(' '), chat: [...new Set([...document.querySelectorAll('[class*=hat],[class*=omment]')].flatMap(e => [...e.classList]).filter(c => /chat|comment/i.test(c)))].slice(0, 40).join(' ')})"
        // A page that is stuck must not hold up the test.
        var done = false
        let out: String = await withCheckedContinuation { k in
            w.evaluateJavaScript(other ?? js) { v, e in if !done { done = true; k.resume(returning: v as? String ?? "page gave no answer") } }
            DispatchQueue.main.asyncAfter(deadline: .now() + 6) { if !done { done = true; k.resume(returning: "page is stuck") } }
        }
        say(tag + " " + out)
    }
    func go() async {
        var names: [String] = []
        for page in ["https://www.tiktok.com/@gbnews/live", "https://www.tiktok.com/@skynews/live"] {
            finder.load(URLRequest(url: URL(string: page)!))
            for _ in 0..<12 {
                try? await Task.sleep(for: .seconds(1))
                names = ((try? await finder.evaluateJavaScript("[...new Set([...document.querySelectorAll('a[href*=\\"/live\\"]')].map(a => (a.getAttribute('href').match(/@([A-Za-z0-9._]+)[/]live/)||[])[1]).filter(Boolean))]")) as? [String]) ?? []
                if names.count > 3 { break }
            }
            if names.count > 3 { break }
        }
        finder.loadHTMLString("", baseURL: nil)
        say("LIVES FOUND \\(names.count)")
        var good = 0, shapes = 0
        for (i, n) in names.prefix(4).enumerated() {
            var heard = 0, empty = 0
            var chat = LiveChat(), lengths: [Int] = []
            reader.heard = { heard += 1; chat.add($0, $1); lengths.append($1.count); if $0.isEmpty || $1.isEmpty { empty += 1 } }
            reader.open(n)
            for _ in 0..<30 { try? await Task.sleep(for: .seconds(1)); if heard > 11 || reader.state == .ended { break } }
            let state: String
            switch reader.state { case .loading: state = "loading"; case .ended: state = "ended"; case .reading: state = "reading"; case .failed(let w): state = "failed: " + w; case .noChat(let p): state = "noChat: " + p }
            say("READER \\(i) \\(state) | comments \\(heard) | empty \\(empty) | kept by LiveChat \\(chat.recent.count) | lengths \\(lengths.prefix(12)) | one to answer: \\(chat.next(onlyCalled: false) { Slurs.has($0.text) || LiveChat.says($0.text, LiveChat.personal) } != nil)")
            await look(reader.web, "WIDE \\(i)")
            if shapes < 0, reader.state != .ended { shapes += 1; await look(reader.web, "SHAPE \\(i)", SHAPE) }
            if heard > 2 { good += 1; if good == 3 { break } }
        }
        say("DONE"); exit(0)
    }
}
struct Web: UIViewRepresentable { let w: WKWebView; func makeUIView(context: Context) -> WKWebView { w }; func updateUIView(_ v: WKWebView, context: Context) {} }
@main struct Probe: App {
    @StateObject var r = Run()
    var body: some Scene { WindowGroup { VStack { Web(w: r.finder); LivePage(web: r.reader.web).frame(height: 420) }.padding().task { await r.go() } } }
}
"""
code = code.replace('SHAPE) }', json.dumps(open(os.path.join(here, 'liveshape.js')).read(), ensure_ascii=False) + ') }')
def run(*a, **k): return subprocess.run(a, capture_output=True, text=True, **k)
def must(*a, **k):
    r = run(*a, **k)
    if r.returncode: sys.exit(' '.join(a[:4]) + '\n' + r.stdout[-3000:] + r.stderr[-5000:])
    return r.stdout
d = tempfile.mkdtemp(); app = os.path.join(d, 'Probe.app'); os.mkdir(app)
open(os.path.join(d, 'probe.swift'), 'w').write(code)
src = open(os.path.join(here, '../Hallie/LiveReader.swift')).read(); open(os.path.join(d, 'reader.swift'), 'w').write(src)
must('xcrun', '--sdk', 'iphonesimulator', 'swiftc', '-swift-version', '5', '-parse-as-library', '-target', os.uname().machine + '-apple-ios17.0-simulator', d + '/probe.swift', d + '/reader.swift', os.path.join(here, '../Hallie/LiveChat.swift'), os.path.join(here, '../Hallie/Slurs.swift'), '-o', app + '/Probe')
plistlib.dump({'CFBundleIdentifier': 'test.liveread', 'CFBundleExecutable': 'Probe', 'CFBundleName': 'Probe', 'CFBundlePackageType': 'APPL', 'CFBundleVersion': '1', 'CFBundleShortVersionString': '1', 'LSRequiresIPhoneOS': True, 'UILaunchScreen': {}, 'UIDeviceFamily': [1], 'MinimumOSVersion': '17.0'}, open(app + '/Info.plist', 'wb'))
must('codesign', '--force', '--sign', '-', app)
phones = [p for v in json.loads(must('xcrun', 'simctl', 'list', 'devices', 'available', '-j'))['devices'].values() for p in v if 'iPhone' in p['name']]
phone = phones[-1]['udid']
run('xcrun', 'simctl', 'boot', phone); must('xcrun', 'simctl', 'bootstatus', phone, '-b', timeout=420)
must('xcrun', 'simctl', 'install', phone, app)
for n in range(2):
    try: out = run('xcrun', 'simctl', 'launch', '--console', '--terminate-running-process', phone, 'test.liveread', timeout=230); text = out.stdout + out.stderr
    except subprocess.TimeoutExpired as e: text = (e.stdout or b'').decode(errors='replace')
    lines = [l for l in text.splitlines() if 'PROBE' in l]
    print('\n'.join(lines) or 'nothing printed')
    if lines: break
