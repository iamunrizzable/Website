import SwiftUI

/// The first thing on the Moderation page. It uses what the other panels load, so it asks TikTok for nothing extra.
struct DashboardPanel: View {
    @ObservedObject var tiktok: TikTokSession
    @Environment(\.resumes) private var resumes
    @State private var d: Dashboard?
    @State private var error = ""
    @State private var loading = false
    @State private var checking = false
    @State private var bad: Int?
    @State private var said = ""
    @State private var warn = false
    private static let last = 5

    var body: some View {
        Panel(title: "Your Dashboard") {
            if let d { DashboardCard(d: d) }
            else if !error.isEmpty {
                Note(error, Theme.warn)
                Button(loading ? "Loading…" : "Try again") { Task { await load() } }.buttonStyle(SiteButton()).disabled(loading)
            } else { Note("Loading…", Theme.dim) }
            Label("Needs attention", systemImage: "exclamationmark.bubble.fill").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.title).accessibilityAddTraits(.isHeader)
            if !said.isEmpty { Note(said, warn ? Theme.warn : Theme.good) }
            if let bad, bad > 0 {
                Button(checking ? "Hiding…" : "Hide \(bad == 1 ? "it" : "them")") { Task { await hide() } }.buttonStyle(SiteButton(wide: true)).disabled(checking)
            } else {
                Button(checking ? "Checking…" : "Check for bad comments") { Task { await check() } }.buttonStyle(SiteButton(wide: true)).disabled(checking)
            }
        }
        .task(id: "\(tiktok.busy) \(resumes)") { if !tiktok.busy { await load() } }
    }

    private func load() async {
        guard tiktok.connected, !loading else { return }
        loading = true
        let r = await Dashboard.load()
        loading = false
        if let new = r.dashboard { d = new; error = "" } else if d == nil { error = r.error ?? "Your numbers did not load." }
    }
    private func check() async {
        checking = true; said = ""
        let r = await TikTokAPI.flagged(last: Self.last)
        checking = false
        if let e = r.error { said = "Couldn't check: \(e)"; warn = true; return }
        bad = r.bad; warn = r.bad > 0 || r.missed > 0
        said = (r.bad == 0 ? "No bad comments found" : "Found \(r.bad) bad comment\(r.bad == 1 ? "" : "s")") + " in \(r.checked) on your last \(Self.last) videos."
            + (r.missed > 0 ? " \(r.missed) video\(r.missed == 1 ? "" : "s") did not load." : "")
    }
    private func hide() async {
        checking = true
        let r = await TikTokAPI.sync(maxVideos: Self.last)
        checking = false
        if let e = r.error { said = "Couldn't hide them: \(e)"; warn = true; return }
        let hidden = Int(r.json.num("hidden") ?? 0), failed = Int(r.json.num("commentErrors") ?? 0)
        bad = nil; warn = failed > 0
        said = "\(hidden) comment\(hidden == 1 ? "" : "s") hidden." + (failed > 0 ? " \(failed) did not go through. Check again to retry." : "")
    }
}

extension Dashboard {
    @MainActor static func load() async -> (dashboard: Dashboard?, error: String?) {
        let a = await TikTokAPI.account(), f = await TikTokAPI.followers(), v = await TikTokAPI.videos(use: .kept)
        // Without the videos there is nothing to say about what works.
        if let e = v.error { return (nil, e) }
        return (Dashboard(account: a.error == nil ? a.data : [:], followers: f.error == nil ? f.json : [:], videos: v.data["videos"] as? [JSON] ?? []), nil)
    }
}
