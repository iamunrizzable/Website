import SwiftUI

/// The website's TikTok moderation system (app/hallie/tiktok/moderation/system/page.js) as native
/// screens: same panels, order and wording. TikTok requests go straight to TikTok (TikTokAPI.swift). Change the website panel and this one together.

enum Theme {
    static func hex(_ v: UInt32) -> Color {
        Color(red: Double((v >> 16) & 255) / 255, green: Double((v >> 8) & 255) / 255, blue: Double(v & 255) / 255)
    }
    static let card = hex(0x1e293b), field = hex(0x0f172a), line = hex(0x334155)
    static let pink = hex(0xf472b6), cyan = hex(0x06b6d4), heading = hex(0xd946ef), lilac = hex(0xc4b5fd)
    static let purple = hex(0xa855f7), title = hex(0xd4a5ff), dim = hex(0x94a3b8)
    static let good = hex(0x10b981), warn = hex(0xf59e0b), bad = hex(0xef4444)
}

struct Panel<Content: View>: View {
    let title: String
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title.uppercased()).font(.subheadline.weight(.semibold)).kerning(1).foregroundStyle(Theme.heading)
                .accessibilityAddTraits(.isHeader)
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(18)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.purple.opacity(0.25), lineWidth: 2))
    }
}

struct Note: View {
    let text: String
    var color: Color = Theme.cyan
    init(_ text: String, _ color: Color = Theme.cyan) { self.text = text; self.color = color }
    var body: some View { Text(text).font(.footnote).foregroundStyle(color).fixedSize(horizontal: false, vertical: true) }
}

private struct MessageLine: View {
    let text: String
    var body: some View { if !text.isEmpty { Note(text, text.hasPrefix("Error") ? Theme.warn : Theme.good) } }
}

private struct Pill: View {
    let hidden: Bool
    var flagged = false
    var body: some View {
        Text(hidden ? "Hidden" : flagged ? "Flagged" : "OK").font(.caption2.weight(.semibold))
            .padding(.horizontal, 8).padding(.vertical, 3)
            .foregroundStyle(hidden || flagged ? Theme.warn : Theme.good)
            .background((hidden || flagged ? Theme.warn : Theme.good).opacity(0.15), in: Capsule())
    }
}

private struct Field: View {
    let placeholder: String
    @Binding var text: String
    var body: some View {
        TextField(placeholder, text: $text)
            .textInputAutocapitalization(.never).autocorrectionDisabled()
            .padding(11).foregroundStyle(Theme.pink)
            .background(Theme.field, in: RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).stroke(Theme.line))
    }
}

private struct TabRow: View {
    let tabs: [(key: String, label: String)]
    @Binding var selected: String
    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(tabs, id: \.key) { t in
                    Button(t.label) { selected = t.key }
                        .font(.footnote.weight(selected == t.key ? .semibold : .regular))
                        .padding(.horizontal, 12).padding(.vertical, 8)
                        .foregroundStyle(selected == t.key ? .white : Theme.cyan)
                        .background(selected == t.key ? Theme.purple : .clear, in: RoundedRectangle(cornerRadius: 6))
                        .overlay(RoundedRectangle(cornerRadius: 6).stroke(Theme.purple))
                        .accessibilityAddTraits(selected == t.key ? .isSelected : [])
                }
            }
        }
    }
}

private struct Row<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 6) { content }
            .frame(maxWidth: .infinity, alignment: .leading)
        Divider().overlay(Theme.line)
    }
}

/// While TikTok is not connected, tools that need it show this and never call TikTok.
private struct NeedsTikTok: View {
    @ObservedObject var tiktok: TikTokSession
    var body: some View {
        Note("Tool is unavailable until you log in.")
        Button("Log in with TikTok") { tiktok.connect() }.buttonStyle(.borderedProminent).tint(Theme.purple).disabled(tiktok.busy)
    }
}

struct ModerationView: View {
    @ObservedObject var admin: AdminSession
    @ObservedObject var tiktok: TikTokSession

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Hallie™").siteTitle(28)
                    Note("TikTok Account Automation · Powered by TJB Management Inc.")
                }
                if !tiktok.connected {
                    VStack(spacing: 12) {
                        Text("Connect Your TikTok Account").font(.title3.bold()).foregroundStyle(Theme.title)
                        Text("Sign in with TikTok to use every tool — your account, videos, comments, sync, mentions and trending. Or use the tools below that don't need it.")
                            .font(.footnote).foregroundStyle(Theme.cyan).multilineTextAlignment(.center)
                        Button("Connect with TikTok") { tiktok.connect() }
                            .buttonStyle(.borderedProminent).tint(Theme.purple).disabled(tiktok.busy)
                        if !tiktok.error.isEmpty { Note(tiktok.error, Theme.warn) }
                    }
                    .frame(maxWidth: .infinity).padding(24)
                    .background(Theme.card, in: RoundedRectangle(cornerRadius: 12))
                }
                AccountPanel(admin: admin, tiktok: tiktok)
                if tiktok.connected {
                    DashboardPanel(tiktok: tiktok)
                    #if LIVE_MODE
                    LivePanel(tiktok: tiktok)
                    #endif
                    FollowerPanel()
                }
                VideosPanel(tiktok: tiktok)
                FiltersPanel()
                RulesPanel()
                ScannerPanel(tiktok: tiktok)
                CommentsPanel(tiktok: tiktok)
                TestPanel()
                // Only the admin teaches her.
                if admin.isAdmin {
                    Panel(title: "Teach Hallie") {
                        Note("Train a small model on this device's own GPU to spot the comments you would hide.")
                        NavigationLink("Open") { TrainingView() }.buttonStyle(.borderedProminent).tint(Theme.purple)
                    }
                }
                MentionsPanel(tiktok: tiktok)
                TrendingPanel(tiktok: tiktok)
                if admin.isAdmin {
                    Panel(title: "Admin Panel") {
                        Note("Everything you're signed in for, in one place.")
                        NavigationLink("Open") { AdminToolsView(session: admin) }.buttonStyle(.borderedProminent).tint(Theme.purple)
                    }
                }
            }
            .padding()
            // A new login reloads every panel, like the page reload on the website.
            .id("\(tiktok.connected)-\(admin.signedIn)")
        }
        .background(SiteBackground())
        .toolbar { SiteMenuItem() }
        .scrollDismissesKeyboard(.interactively)
    }
}

// MARK: Account

private struct AccountPanel: View {
    @ObservedObject var admin: AdminSession
    @ObservedObject var tiktok: TikTokSession
    @State private var account: JSON?
    @State private var error = ""
    @Environment(\.resumes) private var resumes
    @State private var asking = false
    @State private var disconnecting = false
    @State private var loading = false
    @State private var problem = ""   // Disconnect did not go through

    var body: some View {
        Panel(title: "Account") {
            if !tiktok.connected { NeedsTikTok(tiktok: tiktok) }
            else if !error.isEmpty {
                Note("You're still connected. This card just didn't load. \(error)", Theme.warn)
                Button(loading ? "Loading…" : "Try again") { Task { await load() } }.buttonStyle(SiteButton()).disabled(loading)
            }
            else if let a = account {
                HStack(spacing: 14) {
                    if let s = a.str("profile_image"), let u = URL(string: s) {
                        AsyncImage(url: u) { $0.resizable().scaledToFill() } placeholder: { Theme.field }
                            .frame(width: 48, height: 48).clipShape(Circle()).accessibilityHidden(true)
                    }
                    VStack(alignment: .leading, spacing: 4) {
                        Text(a.str("display_name") ?? "—").font(.headline).foregroundStyle(Theme.pink)
                        if let u = a.str("username") { Note("@\(u)") }
                        Note([("followers_count", "followers"), ("likes", "likes"), ("videos_count", "videos")]
                            .compactMap { k, l in a.num(k).map { "\(countText($0)) \(l)" } }.joined(separator: " · "))
                    }
                }
            } else { Note("Loading…", Theme.dim) }
            if tiktok.connected {
                // No reconnect button: the login renews itself, and once TikTok ends it `connected` turns false.
                Button(disconnecting ? "Disconnecting…" : "Disconnect", role: .destructive) { asking = true }
                    .buttonStyle(.bordered).disabled(disconnecting)
                if !problem.isEmpty { Note("Could not disconnect. \(problem)", Theme.warn) }
            }
        }
        .task(id: "\(tiktok.connected) \(tiktok.busy) \(resumes)") { if !tiktok.busy { await load() } }
        .confirmationDialog("Disconnect your TikTok account and delete all session data? You can reconnect at any time.", isPresented: $asking, titleVisibility: .visible) {
            Button("Disconnect", role: .destructive) {
                disconnecting = true
                Task {
                    let r = await SiteAPI.call("api/system/disconnect", body: [:])
                    disconnecting = false
                    if let e = r.error { problem = e; return }
                    problem = ""
                    tiktok.forget()
                    await admin.restore()   // the site also ends the TJB session here
                }
            }
        }
    }

    private func load() async {
        guard tiktok.connected, !loading else { return }
        loading = true
        let r = await TikTokAPI.account()
        loading = false
        // One missed answer must not stay on screen after a good one, or hide what is already there.
        if let e = r.error { if account == nil { error = e } } else { account = r.data; error = "" }
    }
}

// MARK: Follower tracking

private struct FollowerPanel: View {
    @Environment(\.resumes) private var resumes
    @State private var data: JSON?
    @State private var error = ""
    @State private var loading = false

    private var metrics: [JSON] { data?["metrics"] as? [JSON] ?? [] }
    private func total(_ k: String) -> Double { metrics.reduce(0) { $0 + ($1.num(k) ?? 0) } }
    private func signed(_ v: Double?) -> String { v.map { ($0 > 0 ? "+" : "") + countText($0) } ?? "—" }

    var body: some View {
        Panel(title: "Follower Tracking") {
            Button(loading ? "Refreshing…" : "Refresh data") { Task { await refresh(.new) } }.buttonStyle(.bordered).disabled(loading)
            Note((data?.str("username").map { "@\($0) · " } ?? "") + "TikTok Business Analytics · daily figures may be delayed 24–48 hours.")
            if !error.isEmpty { Note(error, Theme.warn) }
            else if data == nil { Note("Loading follower analytics…") }
            else {
                LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                    tile("Current followers", countText(data?.num("followers_count")), Theme.title)
                    tile("Lost · 60 days", countText(total("daily_lost_followers")), Theme.bad)
                    tile("Gained · 60 days", countText(total("daily_new_followers")), Theme.good)
                    tile("Net change · 60 days", signed(total("daily_total_followers")), Theme.title)
                }
                Text("Daily follower activity").font(.footnote.weight(.semibold)).foregroundStyle(Theme.heading)
                if metrics.isEmpty { Note("TikTok has not returned daily follower metrics for this account yet.") }
                else {
                    ScrollView {
                        Grid(alignment: .trailing, horizontalSpacing: 10, verticalSpacing: 9) {
                            GridRow {
                                Text("Date (UTC)").frame(maxWidth: .infinity, alignment: .leading)
                                Text("Gained"); Text("Lost"); Text("Net")
                            }.foregroundStyle(Theme.dim)
                            ForEach(Array(metrics.reversed().enumerated()), id: \.offset) { _, m in
                                GridRow {
                                    Text(m.str("date") ?? "").frame(maxWidth: .infinity, alignment: .leading)
                                    Text(countText(m.num("daily_new_followers"))).foregroundStyle(Theme.good)
                                    Text(countText(m.num("daily_lost_followers"))).foregroundStyle(Theme.bad)
                                    Text(signed(m.num("daily_total_followers"))).foregroundStyle(Theme.title)
                                }
                            }
                        }.font(.caption.monospacedDigit())
                    }.frame(maxHeight: 300)
                }
                Note("TikTok's Business API returns daily follower totals and gains/losses, not the usernames of individual unfollowers. This panel reports the exact aggregate loss count; individual identity tracking requires a separate approved follower-list data source.")
            }
        }
        .task(id: resumes) { await refresh() }
    }

    private func tile(_ label: String, _ value: String, _ color: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Note(label)
            Text(value).font(.title2.bold().monospacedDigit()).foregroundStyle(color).lineLimit(1).minimumScaleFactor(0.6)
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(12)
        .background(Theme.field, in: RoundedRectangle(cornerRadius: 8))
        .accessibilityElement(children: .combine)
    }

    private func refresh(_ use: TikTokAPI.Use = .kept) async {
        guard !loading else { return }
        loading = true; error = ""
        let r = await TikTokAPI.followers(use: use)
        if let e = r.error { error = e } else { data = r.json }
        loading = false
    }
}

// MARK: Videos

private struct VideosPanel: View {
    @Environment(\.resumes) private var resumes
    @ObservedObject var tiktok: TikTokSession
    @State private var videos: [JSON]?
    @State private var next: String?   // where TikTok's next page starts
    @State private var loading = false
    @State private var error = ""
    @State private var collapsed = false

    var body: some View {
        Panel(title: "Videos") {
            Button(collapsed ? "Show" : "Hide") { collapsed.toggle() }.buttonStyle(SiteButton())
            if !collapsed {
                if !tiktok.connected { NeedsTikTok(tiktok: tiktok) }
                else if let videos {
                    if videos.isEmpty { Note("No videos found.", Theme.dim) }
                    ForEach(Array(videos.enumerated()), id: \.offset) { _, v in
                        Row {
                            HStack(spacing: 12) {
                                if let s = v.str("thumbnail_url"), let u = URL(string: s) {
                                    AsyncImage(url: u) { $0.resizable().scaledToFill() } placeholder: { Theme.field }
                                        .frame(width: 54, height: 72).clipShape(RoundedRectangle(cornerRadius: 6)).accessibilityHidden(true)
                                }
                                VStack(alignment: .leading, spacing: 4) {
                                    let caption = v.str("caption") ?? ""
                                    Text(caption.isEmpty ? "Untitled" : caption).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.pink).lineLimit(2)
                                    Note(([dayText(v.num("create_time"))] + [("video_views", "views"), ("likes", "likes"), ("comments", "comments")]
                                        .compactMap { k, l in v.num(k).map { "\(countText($0)) \(l)" } }).filter { !$0.isEmpty }.joined(separator: " · "))
                                }
                            }
                        }
                    }
                    if next != nil {
                        Button(loading ? "Loading…" : "Load more") { Task { await load() } }.buttonStyle(SiteButton(wide: true)).disabled(loading)
                    }
                } else if loading { Note("Loading…", Theme.dim) }
                if !error.isEmpty {
                    Note(error, Theme.warn)
                    if videos == nil { Button("Try again") { Task { await load() } }.buttonStyle(SiteButton()).disabled(loading) }
                }
            }
        }
        .task(id: "\(tiktok.connected) \(resumes)") {
            if tiktok.connected, videos == nil || !error.isEmpty { await load() }
        }
    }

    private func load() async {
        guard !loading else { return }
        loading = true; error = ""
        let r = await TikTokAPI.videos(cursor: next ?? "0", use: .kept)
        loading = false
        if let e = r.error { error = e; return }
        let page = r.data["videos"] as? [JSON] ?? []
        videos = (videos ?? []) + page
        next = TikTokAPI.more(r) && !page.isEmpty ? r.data.str("cursor") : nil
    }
}

// MARK: Comment filters

private struct FiltersPanel: View {
    @Environment(\.resumes) private var resumes
    @State private var categories: [JSON]?
    @State private var selected: Set<String> = []
    @State private var saved: Set<String> = []   // what the site has, to tell unsaved choices apart
    @State private var error = ""
    @State private var msg = ""
    @State private var saving = false

    var body: some View {
        Panel(title: "Comment Filters") {
            if !error.isEmpty { Note(error, Theme.warn) }
            else if let categories {
                Note("Choose which kinds of comments get automatically hidden during Comment Sync. Unchecked categories are left alone even if they'd otherwise score high enough to hide.")
                MessageLine(text: msg)
                ForEach(Array(categories.enumerated()), id: \.offset) { _, c in
                    let key = c.str("key") ?? ""
                    Toggle(isOn: Binding(get: { selected.contains(key) }, set: { if $0 { selected.insert(key) } else { selected.remove(key) } })) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(c.str("label") ?? key).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.pink)
                            Note(c.str("description") ?? "")
                        }
                    }.tint(Theme.purple)
                    Divider().overlay(Theme.line)
                }
                Button(saving ? "Saving…" : "Save Filters") { Task { await save() } }
                    .buttonStyle(.borderedProminent).tint(Theme.purple).disabled(saving)
            } else { Note("Loading filters…", Theme.dim) }
        }
        .task(id: resumes) {
            let r = await SiteAPI.call("api/system/category-filters")
            if let e = r.error { error = e; return }
            error = ""
            categories = r.json["categories"] as? [JSON] ?? []
            let onSite = Set(r.json["enabled"] as? [String] ?? [])
            if selected == saved { selected = onSite }
            saved = onSite
        }
    }

    private func save() async {
        saving = true; msg = ""
        let r = await SiteAPI.call("api/system/category-filters", body: ["enabled": selected.sorted()])
        if let e = r.error { msg = "Error: \(e)" }
        else { msg = "Filters saved."; selected = Set(r.json["enabled"] as? [String] ?? []); saved = selected }
        saving = false
    }
}

// MARK: Automated rules

private struct RulesPanel: View {
    @Environment(\.resumes) private var resumes
    @State private var rules: [JSON]?
    @State private var name = ""
    @State private var keywords = ""
    @State private var error = ""
    @State private var msg = ""
    @State private var saving = false

    var body: some View {
        Panel(title: "Automated Comment Rules") {
            Note("Comments matching any rule's keywords are automatically hidden the next time Comment Sync runs — not in real time.")
            MessageLine(text: msg)
            Field(placeholder: "Rule name", text: $name)
            Field(placeholder: "Keywords, comma separated", text: $keywords)
            Button(saving ? "Saving…" : "Add Rule") { Task { await add() } }
                .buttonStyle(.borderedProminent).tint(Theme.purple).disabled(saving)
            if !error.isEmpty { Note(error, Theme.warn) }
            else if let rules {
                if rules.isEmpty { Note("No rules yet.", Theme.dim) }
                ForEach(Array(rules.enumerated()), id: \.offset) { _, r in
                    Row {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(r.str("name") ?? "").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.pink)
                                Note((r["keywords"] as? [String] ?? []).joined(separator: ", "))
                            }
                            Spacer()
                            Button("Delete", role: .destructive) { Task { await remove(r.str("id") ?? "") } }.buttonStyle(.bordered)
                        }
                    }
                }
            } else { Note("Loading rules…", Theme.dim) }
        }
        .task(id: resumes) {
            let r = await SiteAPI.call("api/system/rules")
            if let e = r.error { error = e } else { rules = r.json["rules"] as? [JSON] ?? []; error = "" }
        }
    }

    private func add() async {
        let n = name.trimmingCharacters(in: .whitespaces)
        let kws = keywords.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        guard !n.isEmpty, !kws.isEmpty else { return }
        saving = true; msg = ""
        let r = await SiteAPI.call("api/system/rules", body: ["name": n, "keywords": kws])
        if let e = r.error { msg = "Error: \(e)" }
        else { msg = "Rule created."; name = ""; keywords = ""; rules = r.json["rules"] as? [JSON] ?? [] }
        saving = false
    }

    private func remove(_ id: String) async {
        let r = await SiteAPI.call("api/system/rules", body: ["action": "delete", "rule_id": id])
        if let e = r.error { msg = "Error: \(e)" } else { rules = r.json["rules"] as? [JSON] ?? [] }
    }
}

// MARK: Comment scanner

private struct ScannerPanel: View {
    @ObservedObject var tiktok: TikTokSession
    @State private var mode = "all"
    @State private var count = "20"
    @State private var loading = false
    @State private var hiding = false
    @State private var result: SiteReply?

    private var comments: [JSON] {
        let all = result?.json["comments"] as? [JSON] ?? []
        let first = ["flagged", "hidden"]
        return first.flatMap { a in all.filter { $0.str("action") == a } } + all.filter { !first.contains($0.str("action") ?? "") }
    }
    private var flagged: Int { comments.filter { $0.str("action") == "flagged" }.count }
    private var skipped: Int { comments.filter { $0["left"] as? Bool == true }.count }
    private var kept: Int { Int(result?.json.num("kept") ?? 0) }
    private func plural(_ n: Int, _ word: String) -> String { "\(n) \(word)\(n == 1 ? "" : "s")" }

    var body: some View {
        Panel(title: "Comment Scanner") {
            Note("Checks your comments and shows you the ones that break your filters. Nothing is hidden until you say so.")
            if !tiktok.connected { NeedsTikTok(tiktok: tiktok) }
            else {
                TabRow(tabs: [("all", "All videos"), ("custom", "Last N videos")], selected: $mode)
                if mode == "custom" { Field(placeholder: "# of videos", text: $count).keyboardType(.numberPad).frame(width: 140) }
                Button(loading ? "Checking…" : "Auto Moderate Your Comments") { Task { await run() } }
                    .buttonStyle(.borderedProminent).tint(Theme.purple).disabled(loading || hiding)
                if let r = result {
                    if let e = r.error { Note("Error: \(e)", Theme.warn) }
                    else {
                        let hidden = Int(r.json.num("hidden") ?? 0)
                        Note("Checked \(plural(Int(r.json.num("synced") ?? 0), "comment"))"
                             + (r.json.num("videos").map { " on \(plural(Int($0), "video"))" } ?? "")
                             + (hidden > 0 ? ". \(hidden) hidden." : flagged == 0 && kept == 0 ? ". Nothing new needs hiding." : ".")
                             + (kept > 0 ? " You left \(kept) up." : "")
                             + (skipped > 0 ? " Skipped \(plural(skipped, "comment")) you left up before." : ""), Theme.good)
                        if flagged > 0 {
                            Note(flagged == 1 ? "1 comment breaks your filters. Hide it, or tap the X to leave it up." : "\(flagged) comments break your filters. Tap the X to leave one up.", Theme.warn)
                            Button(hiding ? "Hiding…" : flagged == 1 ? "Hide this comment" : "Hide these \(flagged) comments") { Task { await hide() } }
                                .buttonStyle(.borderedProminent).tint(Theme.purple).disabled(hiding || loading)
                            Button(flagged == 1 ? "Leave it up" : "Leave them all up") {
                                LeftUp.add(comments.filter { $0.str("action") == "flagged" }.compactMap { $0.str("comment_id") })
                                result = nil
                            }.buttonStyle(SiteButton()).disabled(hiding)
                        }
                    }
                    if let s = r.json.str("stoppedEarly") { Note("Stopped early, TikTok said: \(s)", Theme.warn) }
                    if let n = r.json.num("commentErrors"), n > 0 {
                        Note("\(plural(Int(n), "request")) to TikTok failed. TikTok said: \(r.json.str("commentError") ?? "unknown")", Theme.warn)
                    }
                }
                if !comments.isEmpty {
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 10) {
                            ForEach(Array(comments.enumerated()), id: \.offset) { _, c in
                                Row {
                                    HStack {
                                        Text("@\(c.str("username") ?? "unknown")").font(.footnote.weight(.semibold)).foregroundStyle(Theme.heading)
                                        Spacer()
                                        Pill(hidden: c.str("action") == "hidden", flagged: c.str("action") == "flagged")
                                        if c.str("action") == "flagged" { RemoveButton(who: c.str("username") ?? "unknown") { keep(c) }.disabled(hiding || loading) }
                                    }
                                    let caption = c.str("video_caption") ?? ""
                                    let label = caption.isEmpty ? "Video \(c.str("video_id") ?? "")" : caption
                                    if let s = c.str("video_url"), let u = URL(string: s) { Link("On \(label)", destination: u).lineLimit(2).buttonStyle(SiteButton()) }
                                    else { Note("On \(label)") }
                                    let text = c.str("text") ?? ""
                                    Text(text.isEmpty ? "(no text)" : text).font(.footnote).foregroundStyle(Theme.pink)
                                }
                            }
                        }.padding(10)
                    }
                    .frame(maxHeight: 340)
                    .background(Theme.field, in: RoundedRectangle(cornerRadius: 8))
                }
            }
        }
    }

    private func run() async {
        loading = true; result = nil
        let max = mode == "custom" ? (Int(count).flatMap { $0 > 0 ? $0 : nil } ?? 20) : nil
        result = await TikTokAPI.sync(maxVideos: max, hide: false)
        loading = false
    }
    /// Takes one comment off the list, so it stays up.
    private func keep(_ c: JSON) {
        guard !hiding, let id = c.str("comment_id"), var json = result?.json, let rows = json["comments"] as? [JSON] else { return }
        json["comments"] = rows.filter { $0.str("comment_id") != id }
        json["kept"] = kept + 1
        LeftUp.add([id])
        result = SiteReply(json: json, status: 200)
    }
    /// Hides exactly the comments marked on the screen.
    private func hide() async {
        guard var json = result?.json, var rows = json["comments"] as? [JSON] else { return }
        hiding = true
        var done = Int(json.num("hidden") ?? 0), errors = 0, why: String?
        for i in rows.indices where rows[i].str("action") == "flagged" {
            let r = await TikTokAPI.hide(true, comment: rows[i].str("comment_id") ?? "", video: rows[i].str("video_id") ?? "")
            if let e = r.error { errors += 1; why = e } else { rows[i]["action"] = "hidden"; done += 1 }
        }
        json["comments"] = rows; json["hidden"] = done
        json["commentErrors"] = errors; json["commentError"] = why
        result = SiteReply(json: json, status: 200)
        hiding = false
    }
}

// MARK: Comment management

private struct CommentsPanel: View {
    @ObservedObject var tiktok: TikTokSession
    @State private var input = ""
    @State private var active = ""
    @State private var comments: [JSON]?
    @State private var error = ""
    @State private var msg = ""
    @State private var loading = false
    @State private var working = false
    @State private var replyTo = ""
    @State private var reply = ""

    var body: some View {
        Panel(title: "Comment Management") {
            Note("Paste a TikTok video or photo link, a share link (tiktok.com/t/…), or a numeric ID to load its comments.")
            if !tiktok.connected { NeedsTikTok(tiktok: tiktok) }
            else {
                HStack {
                    Field(placeholder: "Video ID or TikTok URL…", text: $input)
                    Button(loading ? "Loading…" : "Load") { Task { msg = ""; await load(input) } }
                        .buttonStyle(.borderedProminent).tint(Theme.purple)
                        .disabled(loading || input.trimmingCharacters(in: .whitespaces).isEmpty)
                }
                MessageLine(text: msg)
                if !error.isEmpty { Note(error, Theme.warn) }
                else if let comments {
                    if comments.isEmpty { Note("No comments found.", Theme.dim) }
                    ForEach(Array(comments.enumerated()), id: \.offset) { _, c in comment(c) }
                }
            }
        }
    }

    @ViewBuilder private func comment(_ c: JSON) -> some View {
        let id = c.str("comment_id") ?? ""
        let hidden = c.str("status") == "HIDDEN"
        Row {
            HStack {
                Text("@\(c.str("username") ?? "unknown")").font(.footnote.weight(.semibold)).foregroundStyle(Theme.pink)
                Note(dayText(c.num("create_time")) + ((c.num("like_count") ?? 0) > 0 ? " · ♥ \(countText(c.num("like_count")))" : ""), Theme.dim)
                Spacer()
                Pill(hidden: hidden)
            }
            Text(c.str("text") ?? "").font(.footnote).foregroundStyle(Theme.lilac)
            HStack {
                Button(hidden ? "Show" : "Hide") { let video = active; Task { await act { await TikTokAPI.hide(!hidden, comment: id, video: video) } } }
                Button(replyTo == id ? "Cancel" : "↩ Reply") { replyTo = replyTo == id ? "" : id; reply = "" }
            }.buttonStyle(.bordered).font(.footnote).disabled(working)
            if replyTo == id {
                HStack {
                    Field(placeholder: "Write a reply…", text: $reply)
                    Button("Send") {
                        let text = reply, video = active
                        Task { if await act({ await TikTokAPI.reply(text, comment: id, video: video) }) { reply = ""; replyTo = "" } }
                    }
                    .buttonStyle(.borderedProminent).tint(Theme.purple)
                    .disabled(working || reply.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }

    private func videoID(_ raw: String) -> String? {
        if let m = raw.firstMatch(of: #//(?:video|photo)/(\d+)/#) { return String(m.1) }
        return raw.wholeMatch(of: #/[0-9]+/#) != nil ? raw : nil
    }

    private func load(_ value: String) async {
        let raw = value.trimmingCharacters(in: .whitespacesAndNewlines)
        loading = true; error = ""; comments = nil
        defer { loading = false }
        var id = videoID(raw)
        if id == nil, raw.lowercased().contains("tiktok.com/t/") {
            let r = await TikTokAPI.resolve(raw)
            if let e = r.error { error = "Could not resolve link: \(e)"; return }
            id = r.id
        }
        guard let id else { error = "Paste a TikTok video URL, a short share link (tiktok.com/t/…), or a numeric video ID."; return }
        active = id; replyTo = ""; reply = ""
        let r = await TikTokAPI.comments(id)
        if let e = r.error { error = e } else { comments = r.data["comments"] as? [JSON] ?? [] }
    }

    @discardableResult private func act(_ work: @escaping @MainActor () async -> SiteReply) async -> Bool {
        working = true; msg = ""
        defer { working = false }
        let r = await work()
        if let e = r.error { msg = "Error: \(e)"; return false }
        msg = "Done."
        await load(active)
        return true
    }
}

// MARK: Test moderation

private struct TestPanel: View {
    @State private var text = ""
    @State private var result = ""
    @State private var busy = false

    var body: some View {
        Panel(title: "Test Moderation") {
            TextField("Paste a comment to score it…", text: $text, axis: .vertical).lineLimit(3...8)
                .padding(11).foregroundStyle(Theme.pink).background(Theme.field, in: RoundedRectangle(cornerRadius: 8))
            Button("Score It") {
                busy = true
                Task {
                    let r = await SiteAPI.call("api/moderate", body: ["text": text, "type": "test", "send_alert": false])
                    result = jsonText(r.json, pretty: true); busy = false
                }
            }
            .buttonStyle(.borderedProminent).tint(Theme.purple)
            .disabled(busy || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            if !result.isEmpty {
                Text(result).font(.caption.monospaced()).foregroundStyle(Theme.heading).textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(12)
                    .background(Theme.field, in: RoundedRectangle(cornerRadius: 8))
            }
        }
    }
}

// MARK: Mentions

private struct MentionsPanel: View {
    @Environment(\.resumes) private var resumes
    @ObservedObject var tiktok: TikTokSession
    @State private var tab = "videos"
    @State private var items: [Any]?
    @State private var error = ""
    @State private var msg = ""
    @State private var hashtag = ""
    @State private var username = ""

    private static let lists = ["videos": ["videos"], "comments": ["comments"], "top_words": ["words", "top_words"],
                                "top_hashtags": ["hashtags", "top_hashtags"], "tracked_hashtags": ["hashtags"]]

    var body: some View {
        Panel(title: "Mentions") {
            if !tiktok.connected { NeedsTikTok(tiktok: tiktok) }
            else {
                TabRow(tabs: [("videos", "Videos"), ("comments", "Comments"), ("top_words", "Top Words"),
                              ("top_hashtags", "Top Hashtags"), ("tracked_hashtags", "Tracked Hashtags")], selected: $tab)
                if tab == "tracked_hashtags" {
                    HStack {
                        Field(placeholder: "Add hashtag to track (without #)…", text: $hashtag)
                        Button("Add") { Task { await change("add_hashtag", hashtag.trimmingCharacters(in: .whitespaces)) } }
                            .buttonStyle(.borderedProminent).tint(Theme.purple)
                            .disabled(hashtag.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }
                MessageLine(text: msg)
                if !error.isEmpty { Note(error, Theme.warn) }
                else if let items {
                    if items.isEmpty { Note("No data found.", Theme.dim) }
                    ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                        Row {
                            HStack {
                                Text(line(item)).font(.footnote).foregroundStyle(Theme.lilac)
                                if tab == "tracked_hashtags" {
                                    Spacer()
                                    Button("Remove", role: .destructive) { Task { await change("remove_hashtag", tag(item)) } }.buttonStyle(.bordered)
                                }
                            }
                        }
                    }
                } else { Note("Loading…", Theme.dim) }
            }
        }
        .task(id: "\(tab) \(resumes)") { msg = ""; await load() }
    }

    private func tag(_ item: Any) -> String { (item as? String) ?? (item as? JSON)?.str("hashtag") ?? "" }

    private func line(_ item: Any) -> String {
        if let s = item as? String { return tab == "tracked_hashtags" ? "#\(s)" : s }
        guard let d = item as? JSON else { return "\(item)" }
        let n = d.num("count").map { " · \(countText($0))" } ?? ""
        switch tab {
        case "videos": return (d.str("caption") ?? d.str("title") ?? d.str("item_id") ?? d.str("video_id") ?? "") + " " + dayText(d.num("create_time"))
        case "comments": return "@\(d.str("username") ?? "unknown"): \(d.str("text") ?? "")"
        case "top_words": return d.str("word").map { $0 + n } ?? jsonText(d)
        case "top_hashtags": return d.str("hashtag").map { "#\($0)\(n)" } ?? jsonText(d)
        default: return "#\(d.str("hashtag") ?? jsonText(d))"
        }
    }

    private func load() async {
        guard tiktok.connected else { return }
        let wanted = tab
        items = nil; error = ""
        if wanted == "tracked_hashtags" {
            // TikTok needs the account's own username here; it comes from the account, never typed in.
            if username.isEmpty { username = await TikTokAPI.account().data.str("username") ?? "" }
        }
        let r = await TikTokAPI.mentions(wanted, username: username)
        guard wanted == tab, !Task.isCancelled else { return }
        if let e = r.error { error = e } else { items = r.list(Self.lists[wanted] ?? []) }
    }

    private func change(_ action: String, _ value: String) async {
        guard !value.isEmpty else { return }
        msg = ""
        let r = await TikTokAPI.trackHashtag(action == "add_hashtag", value, username: username)
        if let e = r.error { msg = "Error: \(e)"; return }
        msg = action == "add_hashtag" ? "Hashtag added." : "Hashtag removed."
        if action == "add_hashtag" { hashtag = "" }
        await load()
    }
}

// MARK: Trending

private struct TrendingPanel: View {
    @Environment(\.resumes) private var resumes
    @ObservedObject var tiktok: TikTokSession
    @State private var tab = "top_hashtags"
    @State private var period = "week"
    @StateObject private var preview = SongPreview()
    @State private var keyword = ""
    @State private var category = ""
    @State private var items: [Any]?
    @State private var error = ""
    @State private var loading = false

    private static let categories = [
        "PERSONAL_BLOG", "MACHINERY_AND_EQUIPMENT", "HEALTH_AND_WELLNESS", "PETS", "AUTOMOTIVE_AND_TRANSPORTATION",
        "EDUCATION_AND_TRAINING", "FOOD_AND_BEVERAGE", "REAL_ESTATE", "ELECTRONICS", "SHOPPING_AND_RETAIL",
        "PUBLIC_ADMINISTRATION", "ART_AND_CRAFTS", "BABY", "GAMING", "RESTAURANTS_AND_BARS", "HOME_FURNITURE_AND_APPLIANCES",
        "PROFESSIONAL_SERVICES", "SOFTWARE_AND_APPS", "MEDIA_AND_ENTERTAINMENT", "BEAUTY", "SPORTS_FITNESS_AND_OUTDOORS",
        "CLOTHING_AND_ACCESSORIES", "TRAVEL_AND_TOURISM", "OTHERS", "FINANCE_AND_INVESTING",
    ]
    private static let lists = ["trending": ["list", "trending_list", "videos"], "keywords": ["search_keywords", "keywords"], "hashtags": ["hashtags"]]
    private static func label(_ code: String) -> String {
        code.split(separator: "_").map { $0 == "AND" ? "&" : $0.prefix(1) + $0.dropFirst().lowercased() }.joined(separator: " ")
    }

    var body: some View {
        Panel(title: "Trending & Discovery") {
            if !tiktok.connected { NeedsTikTok(tiktok: tiktok) }
            else {
                TabRow(tabs: [("top_hashtags", "Top Hashtags"), ("songs", "Top Songs"), ("trending", "Trending Searches"), ("keywords", "Keywords"), ("hashtags", "Hashtag Suggestions"), ("benchmark", "Benchmark")], selected: $tab)
                if charts {
                    TabRow(tabs: [("day", "Today"), ("week", "7 days"), ("month", "30 days")], selected: $period)
                    Note(tab == "songs" ? "The most popular songs in the US that TikTok clears for anyone to use, businesses too." : "The most popular hashtags in the US.", Theme.dim)
                } else if tab == "benchmark" {
                    Picker("Business category", selection: $category) {
                        Text("Select a business category…").tag("")
                        ForEach(Self.categories, id: \.self) { Text(Self.label($0)).tag($0) }
                    }.tint(Theme.pink)
                } else {
                    HStack {
                        Field(placeholder: tab == "trending" ? "Keyword (optional)…" : "Keyword (required)…", text: $keyword)
                        Button("Search") { Task { await load() } }.buttonStyle(.borderedProminent).tint(Theme.purple).disabled(loading || !ready)
                    }
                }
                if !error.isEmpty { Note(error, Theme.warn) }
                else if loading { Note("Loading…", Theme.dim) }
                else if let items {
                    if items.isEmpty { Note("No data found.", Theme.dim) }
                    ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                        Row {
                            if charts, let d = item as? JSON { TrendRow(d: d, song: tab == "songs", preview: preview) }
                            else { Text(line(item)).font(.footnote).foregroundStyle(Theme.lilac) }
                        }
                    }
                } else if !charts { Note(tab == "benchmark" ? "Enter a business category and hit Search." : "Type a keyword and hit Search.", Theme.dim) }
            }
        }
        .task(id: "\(tab)|\(period)|\(category)|\(resumes)") { items = nil; error = ""; preview.stop(); if ready { await load() } }
        .onDisappear { preview.stop() }
    }

    private var charts: Bool { tab == "songs" || tab == "top_hashtags" }
    private var ready: Bool {
        switch tab {
        case "trending", "songs", "top_hashtags": return true
        case "benchmark": return !category.isEmpty
        default: return !keyword.trimmingCharacters(in: .whitespaces).isEmpty
        }
    }

    private func line(_ item: Any) -> String {
        if let s = item as? String { return s }
        guard let d = item as? JSON else { return "\(item)" }
        if tab == "hashtags", let n = d.str("name") { return "#\(n)" + (d.num("view_count").map { " · \(countText($0)) views" } ?? "") }
        return jsonText(d)
    }

    private func load() async {
        guard tiktok.connected else { return }
        let wanted = tab, span = period
        loading = true; error = ""
        let r = await TikTokAPI.trending(wanted, keyword: keyword.trimmingCharacters(in: .whitespaces), category: category, period: span)
        guard wanted == tab, span == period, !Task.isCancelled else { return }
        loading = false
        if let e = r.error { error = e }
        else if wanted == "benchmark", let b = (r.json["data"] as? JSON)?["benchmark"] as? JSON { items = [b] }
        else { items = r.list(Self.lists[wanted] ?? []) }
    }
}
