import AVFoundation
import SwiftUI

/// Plays a song's sample from TikTok, one at a time.
@MainActor
final class SongPreview: ObservableObject {
    @Published private(set) var playing: URL?
    private var player: AVPlayer?
    private var ended: NSObjectProtocol?

    func toggle(_ url: URL) {
        if playing == url { stop(); return }
        stop()
        try? AVAudioSession.sharedInstance().setCategory(.playback)
        let p = AVPlayer(url: url)
        ended = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: p.currentItem, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.stop() }
        }
        player = p; playing = url
        p.play()
    }
    func stop() {
        guard playing != nil else { return }
        player?.pause(); player = nil; playing = nil
        if let ended { NotificationCenter.default.removeObserver(ended) }
        ended = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}

/// One line of a chart: a song to listen to, or a hashtag to open in TikTok.
struct TrendRow: View {
    let d: JSON
    let song: Bool
    @ObservedObject var preview: SongPreview

    var body: some View {
        HStack(spacing: 12) {
            Text(d.num(song ? "rank_position" : "rank").map { "\(Int($0))" } ?? "–").font(.headline.monospacedDigit()).foregroundStyle(Theme.pink).frame(minWidth: 28)
            VStack(alignment: .leading, spacing: 3) {
                Text(song ? d.str("commercial_music_name") ?? "Untitled" : "#" + (d.str("name") ?? "")).font(.body.weight(.semibold)).foregroundStyle(Theme.title)
                if !detail.isEmpty { Text(detail).font(.caption).foregroundStyle(Theme.dim) }
            }
            Spacer(minLength: 4)
            if song, let url = sample {
                Button { preview.toggle(url) } label: { Image(systemName: preview.playing == url ? "stop.fill" : "play.fill") }
                    .buttonStyle(SiteButton()).accessibilityLabel(preview.playing == url ? "Stop" : "Play a sample")
            } else if !song, let url = page {
                Link("Open", destination: url).buttonStyle(SiteButton()).accessibilityLabel("Open #\(d.str("name") ?? "") in TikTok")
            }
        }
    }

    private var sample: URL? { d.str("preview_url").flatMap(URL.init).flatMap { $0.scheme == "https" ? $0 : nil } }
    private var page: URL? { d.str("name").flatMap { $0.addingPercentEncoding(withAllowedCharacters: .alphanumerics) }.flatMap { URL(string: "https://www.tiktok.com/tag/\($0)") } }
    private var detail: String {
        if song {
            let length = d.num("duration").flatMap { $0 > 0 ? String(format: "%d:%02d", Int($0) / 60, Int($0) % 60) : nil }
            return [d.str("artist"), length].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
        }
        var parts: [String] = []
        if let v = d.num("views") { parts.append("\(Int(v).formatted(.number.notation(.compactName))) views") }
        if let p = d.num("posts") { parts.append("\(Int(p).formatted(.number.notation(.compactName))) posts") }
        if d.str("rank_change") == "NEW" { parts.append("new") }
        else if let c = d.num("rank_change"), c != 0 { parts.append(c > 0 ? "up \(Int(c))" : "down \(Int(-c))") }
        return parts.joined(separator: " · ")
    }
}
