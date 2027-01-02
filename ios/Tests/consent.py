"""Checks the app's own consent code: nothing about the device is sent unless the person agreed."""
import os, subprocess, sys, tempfile
here = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(here, '../Hallie/DeviceGate.swift')).read()
site = open(os.path.join(here, '../Hallie/SiteAPI.swift')).read()
code = src[:src.index('struct DeviceGate<')] + 'typealias JSON = [String: Any]\n' + site[site.index('struct SiteReply {'):] + '''
enum Keychain { nonisolated(unsafe) static var kept: [String: String] = [:]
  static func read(_ k: String) -> String? { kept[k] }
  static func save(_ k: String, _ v: String) { kept[k] = v } }
enum SiteAPI { nonisolated(unsafe) static var sent = 0; nonisolated(unsafe) static var answer: JSON = ["verdict": "allowed"]
  static func call(_ p: String, body: JSON, timeout: Double) async -> SiteReply { sent += 1; return SiteReply(json: answer, status: 200) } }
@main struct T { @MainActor static func main() async {
  var bad = 0
  func ok(_ n: String, _ v: Bool) { if !v { bad += 1 }; print(v ? "ok  " : "FAIL", n) }
  for k in ["tjb.consent.v1", "tjb.consent.declined"] { UserDefaults.standard.removeObject(forKey: k) }
  var d = DeviceCheck(); await d.check()
  ok("first open asks, and sends nothing", d.status == .needsConsent && SiteAPI.sent == 0)
  d.decline(); await d.check()
  ok("declined: the app opens", d.status == .limited)
  ok("declined: nothing sent, no identifier made", SiteAPI.sent == 0 && DeviceCheck.marker == nil && DeviceCheck.sharedMarker == nil)
  d = DeviceCheck(); ok("declined: not asked again next time", d.status == .limited)
  let yes = await d.acceptHere()
  ok("agreeing later checks the device", yes && d.status == .allowed && SiteAPI.sent == 1 && DeviceCheck.sharedMarker != nil)
  d = DeviceCheck(); ok("agreed: next open checks first", d.status == .checking); await d.check(); ok("and then opens", d.status == .allowed && SiteAPI.sent == 2)
  d.decline(); ok("withdrawn: the app stays open, identifier no longer sent", d.status == .limited && DeviceCheck.sharedMarker == nil)
  SiteAPI.answer = ["verdict": "blocked", "reason": "manual"]
  let no = await d.acceptHere(); var blocked = false; if case .blocked = d.status { blocked = true }
  ok("a banned device that agrees is blocked", !no && blocked)
  d.accept(); await d.check(); blocked = false; if case .blocked = d.status { blocked = true }; ok("and stays blocked", blocked)
  print(bad == 0 ? "CONSENT ALL PASSED" : "FAILED \\(bad)"); exit(bad == 0 ? 0 : 1)
} }
'''
d = tempfile.mkdtemp(); f = os.path.join(d, 'consent.swift'); open(f, 'w').write(code)
subprocess.run(['xcrun', 'swiftc', '-swift-version', '5', '-parse-as-library', f, '-o', d + '/t'], check=True)
sys.exit(subprocess.run([d + '/t'], timeout=60).returncode)
