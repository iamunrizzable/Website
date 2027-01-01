"""Opens the app's own LivePanel in an iPhone simulator and checks which username LIVE mode gets.
Also opens the way it was written before, which got an empty name ("That is not a TikTok username.")."""
import json, os, plistlib, re, subprocess, sys, tempfile
here = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(here, '../Hallie/LiveView.swift')).read()
panel = src[src.index('struct LivePanel: View {'):]
button = 'Button("Open LIVE mode") {'
assert panel.count(button) == 1
panel = panel.replace(button, 'Color.clear.onAppear {')   # pressed as soon as it shows
address = re.search(r'    static func address\(.*?\n    \}\n', open(os.path.join(here, '../Hallie/LiveReader.swift')).read(), re.S).group(0)
code = """
import SwiftUI
typealias JSON = [String: Any]
extension Dictionary where Key == String, Value == Any { func str(_ k: String) -> String? { self[k] as? String } }
struct Reply { let data: JSON; let error: String? }
enum TikTokAPI { static func account() async -> Reply { try? await Task.sleep(for: .milliseconds(600)); return Reply(data: ["username": "some.creator"], error: nil) } }
enum LiveReader {
""" + address + """}
final class TikTokSession: ObservableObject {}
enum Theme { static let warn = Color.orange }
struct Note: View { let s: String; init(_ s: String, _ c: Color = .blue) { self.s = s }; var body: some View { Text(s) } }
struct Panel<C: View>: View { let title: String; @ViewBuilder let content: C; var body: some View { VStack { Text(title); content } } }
struct SiteButton: ButtonStyle { var wide = false; func makeBody(configuration: Configuration) -> some View { configuration.label } }
let old = CommandLine.arguments.contains("old")
struct LiveView: View { let username: String; var body: some View { Text("LIVE " + username).onAppear { print("OPENED WITH [" + username + "]"); fflush(stdout); exit(0) } } }
struct OldPanel: View {
    @State private var username = ""
    @State private var open = false
    var body: some View {
        Panel(title: "Before") { Color.clear.onAppear { Task { let r = await TikTokAPI.account(); if let u = r.data.str("username") { username = u; open = true } } } }
            .fullScreenCover(isPresented: $open) { NavigationStack { LiveView(username: username) } }
    }
}
@main struct Probe: App {
    @StateObject var t = TikTokSession()
    var body: some Scene { WindowGroup { if old { OldPanel() } else { LivePanel(tiktok: t) } } }
}
""" + panel
def run(*a, **k): return subprocess.run(a, capture_output=True, text=True, **k)
def must(*a, **k):
    r = run(*a, **k)
    if r.returncode: sys.exit(' '.join(a[:4]) + '\n' + r.stdout[-3000:] + r.stderr[-5000:])
    return r.stdout
d = tempfile.mkdtemp(); app = os.path.join(d, 'Probe.app'); os.mkdir(app)
open(os.path.join(d, 'probe.swift'), 'w').write(code)
arch = os.uname().machine
must('xcrun', '--sdk', 'iphonesimulator', 'swiftc', '-swift-version', '5', '-parse-as-library', '-target', arch + '-apple-ios17.0-simulator', os.path.join(d, 'probe.swift'), '-o', os.path.join(app, 'Probe'))
plistlib.dump({'CFBundleIdentifier': 'test.probe', 'CFBundleExecutable': 'Probe', 'CFBundleName': 'Probe', 'CFBundlePackageType': 'APPL', 'CFBundleVersion': '1', 'CFBundleShortVersionString': '1', 'LSRequiresIPhoneOS': True, 'UILaunchScreen': {}, 'UIDeviceFamily': [1], 'MinimumOSVersion': '17.0'}, open(os.path.join(app, 'Info.plist'), 'wb'))
must('codesign', '--force', '--sign', '-', app)
phones = [p for v in json.loads(must('xcrun', 'simctl', 'list', 'devices', 'available', '-j'))['devices'].values() for p in v if 'iPhone' in p['name']]
phone = phones[-1]; print('on', phone['name'])
run('xcrun', 'simctl', 'boot', phone['udid']); must('xcrun', 'simctl', 'bootstatus', phone['udid'], '-b', timeout=420)
must('xcrun', 'simctl', 'install', phone['udid'], app)
def opened(*args):
    try: out = run('xcrun', 'simctl', 'launch', '--console', '--terminate-running-process', phone['udid'], 'test.probe', *args, timeout=60)
    except subprocess.TimeoutExpired as e: return 'nothing opened: ' + str(e.stdout)[-300:]
    m = re.search(r'OPENED WITH \[(.*?)\]', out.stdout + out.stderr)
    return m.group(1) if m else 'nothing opened: ' + (out.stdout + out.stderr)[-300:]
opened()   # the first launch on a fresh simulator can lose what it prints
before, now = [], []
for _ in range(3): before.append(opened('old')); now.append(opened())
print('before the fix, LIVE mode got:', before)
print('now, LIVE mode gets:', now)
if now != ['some.creator'] * 3: sys.exit('FAIL LIVE mode did not get the username')
print('LIVE OPENS ALL PASSED')
