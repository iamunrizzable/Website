"""Draws the dashboard with made-up numbers, from the app's own code, so it can be looked at without an iPhone."""
import os, subprocess, sys, tempfile
app = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../Hallie/')
read = lambda n: open(app + n).read()
site, look, mod = read('SiteAPI.swift'), read('Look.swift'), read('ModerationView.swift')
acct, gate = read('AccountView.swift'), read('DeviceGate.swift')
row = acct[acct.index('    private func row('):acct.index('    @ViewBuilder private var profile')].replace('private func', 'static func')
ask = gate[gate.index('                ConsentText()'):gate.index('            }\n        case .unverified(let code):')].replace('device.accept()', '').replace('device.decline()', '')
big = acct[acct.index('struct BigButton: View {'):acct.index('struct AccountView: View {')]
code = 'import SwiftUI\nimport UIKit\nimport AVFoundation\ntypealias JSON = [String: Any]\n' + site[site.index('struct SiteReply {'):] + mod[mod.index('enum Theme {'):mod.index('private struct MessageLine')]
code += look[look.index('extension Theme {'):look.index('extension View {')] + look[look.index('struct SiteButton: ButtonStyle {'):].split('\n}\n')[0] + '\n}\n' + read('Dashboard.swift').replace('import SwiftUI', '') + read('Trends.swift').replace('import SwiftUI', '').replace('import AVFoundation', '') + big + gate[gate.index('struct ConsentText: View {'):gate.index('/// The same question')].replace('AdminSession.base.appendingPathComponent("legal/privacy/policy")', 'URL(string: "https://example.com")!') + 'enum Rows {\n' + row + '}\nstruct Ask: View { var body: some View { VStack(alignment: .leading, spacing: 14) {\n' + ask + '}.foregroundStyle(Theme.pink).padding(22).background(Theme.card, in: RoundedRectangle(cornerRadius: 14)) } }\n' + '''
@main struct Draw { @MainActor static func main() {
  let now = Date()
  func vid(_ ago: Int, _ hour: Int, _ views: Int, _ cap: String) -> JSON { ["caption": cap, "create_time": "\\(Int(Calendar.current.date(bySettingHour: hour, minute: 0, second: 0, of: now.addingTimeInterval(Double(-ago) * 86400))!.timeIntervalSince1970))", "video_views": views] }
  let vids = [vid(22, 19, 4310, "How I signed my first creator"), vid(17, 20, 1905, "Agency red flags"), vid(1, 9, 41, "Big things coming")] + (3..<14).map { vid($0, $0 % 2 == 0 ? 19 : 9, $0 % 2 == 0 ? 305 : 118, "Day \\($0) at the agency") }
  let days: [JSON] = (0..<7).map { _ in ["daily_new_followers": 5, "daily_lost_followers": 2] }
  let d = Dashboard(account: ["followers_count": 2140], followers: ["metrics": days], videos: vids, now: now)
  let view = Panel(title: "Your Dashboard") {
    DashboardCard(d: d)
    Label("Needs attention", systemImage: "exclamationmark.bubble.fill").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.title)
    Button("Check for bad comments") {}.buttonStyle(SiteButton(wide: true))
  }.padding().frame(width: 402).background(Theme.navy).environment(\\.colorScheme, .dark)
  let r = ImageRenderer(content: view); r.scale = 2
  guard let png = r.uiImage?.jpegData(compressionQuality: 0.8) else { print("no picture"); exit(1) }
  print("PICTURE " + png.base64EncodedString())
  let acct = VStack(spacing: 16) {
    Ask()
    Panel(title: "Connected accounts") {
      Rows.row("Google", "Connected", "Disconnect", on: true, disabled: false) {}
      Rows.row("X", "Not connected", "Connect", on: false, disabled: false) {}
    }
    Panel(title: "Passkeys") { Rows.row("My iPhone", "Added 11/30/2026", "Remove", role: .destructive, disabled: false) {} }
    Panel(title: "Trending & Discovery") {
      TrendRow(d: ["rank": 1, "name": "newyear", "views": 81234567, "posts": 41200, "rank_change": 3], song: false, preview: SongPreview())
      TrendRow(d: ["rank_position": 2, "commercial_music_name": "Example Song", "artist": "Example Artist", "duration": 60, "preview_url": "https://example.com/a.mp3"], song: true, preview: SongPreview())
    }
  }.padding().frame(width: 402).background(Theme.navy).environment(\\.colorScheme, .dark)
  let r2 = ImageRenderer(content: acct); r2.scale = 2
  if let p2 = r2.uiImage?.jpegData(compressionQuality: 0.8) { print("PICTURE2 " + p2.base64EncodedString()) }
} }
'''
d = tempfile.mkdtemp(); f = os.path.join(d, 'draw.swift'); open(f, 'w').write(code)
sdk = subprocess.check_output(['xcrun', '--sdk', 'macosx', '--show-sdk-path'], text=True).strip()
subprocess.run(['xcrun', 'swiftc', '-swift-version', '5', '-parse-as-library', '-target', 'arm64-apple-ios17.0-macabi', '-sdk', sdk, '-Fsystem', sdk + '/System/iOSSupport/System/Library/Frameworks',
                '-I', sdk + '/System/iOSSupport/usr/lib/swift', '-L', sdk + '/System/iOSSupport/usr/lib/swift', f, '-o', d + '/draw'], check=True)
sys.exit(subprocess.run([d + '/draw']).returncode)
