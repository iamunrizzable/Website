"""Runs the app's own Voice.swift on a Mac, with a tone in place of her voice, to see that she always finishes."""
import os, subprocess, sys, tempfile
here = os.path.dirname(os.path.abspath(__file__))
code = open(os.path.join(here, '../Hallie/Voice.swift')).read().replace('private let out =', 'let out =') + '''
@MainActor final class PhoneModel {
  static let shared = PhoneModel()
  nonisolated static func pieces(of t: String) -> [String] { t.split(separator: "|").map(String.init) }
  func speech(_ t: String) async throws -> [Float] { t == "empty" ? [] : (0..<9600).map { sin(Float($0) / 20) * 0.1 } }
}
@main struct Talk { @MainActor static func main() async {
  let v = Voice(); var bad = 0
  func check(_ name: String, _ ok: Bool) { print(ok ? "ok  " : "FAIL", "talk:", name); if !ok { bad += 1 } }
  func until(_ seconds: Double = 12, _ done: () -> Bool) async -> Bool {
    let end = Date().addingTimeInterval(seconds)
    while !done() { if Date() > end { return false }; try? await Task.sleep(for: .milliseconds(20)) }
    return true
  }
  v.say("probe", of: "probe"); _ = await until(2) { v.out.isRunning }
  guard v.out.isRunning else { print("NO SOUND DEVICE on this Mac: the talking checks did not run"); exit(0) }
  check("finishes a message", await until { v.reading == nil })
  v.say("one|two", of: "a"); v.sayNext("three", of: "b"); v.sayNext("four", of: "c")
  check("a second answer waits", v.reading == "a")
  let b = await until { v.reading == "b" }, c = await until { v.reading == "c" }, end = await until { v.reading == nil }
  check("then each is read in turn", b && c && end)
  v.say("one|empty", of: "a"); check("ends when the last part has no sound", await until { v.reading == nil })
  v.say("one|two|three", of: "a"); try? await Task.sleep(for: .milliseconds(600))
  v.out.stop(); try? await Task.sleep(for: .milliseconds(300))
  check("a sound change does not count as finished", v.reading == "a")
  NotificationCenter.default.post(name: .AVAudioEngineConfigurationChange, object: v.out)
  check("starts again", await until { v.out.isRunning } && v.reading == "a")
  check("and finishes", await until { v.reading == nil })
  v.say("one|two", of: "a"); v.sayNext("three", of: "b"); v.hush(); try? await Task.sleep(for: .seconds(1))
  check("stop means stop, waiting answers too", v.reading == nil && !v.out.isRunning)
  print(bad == 0 ? "TALK ALL PASSED" : "TALK FAILED"); exit(bad == 0 ? 0 : 1)
} }
'''
d = tempfile.mkdtemp(); f = os.path.join(d, 'talk.swift'); open(f, 'w').write(code)
sdk = subprocess.check_output(['xcrun', '--sdk', 'macosx', '--show-sdk-path'], text=True).strip()
subprocess.run(['xcrun', 'swiftc', '-swift-version', '5', '-parse-as-library', '-target', 'arm64-apple-ios17.0-macabi', '-sdk', sdk, '-Fsystem', sdk + '/System/iOSSupport/System/Library/Frameworks',
                '-I', sdk + '/System/iOSSupport/usr/lib/swift', '-L', sdk + '/System/iOSSupport/usr/lib/swift', f, '-o', d + '/talk'], check=True)
sys.exit(subprocess.run([d + '/talk'], timeout=90).returncode)
