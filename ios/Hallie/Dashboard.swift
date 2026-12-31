import SwiftUI

/// How the creator is doing, what works and what to do next, worked out from their own TikTok numbers.
struct Dashboard {
    struct Hit: Identifiable { let id: Int; let title: String; let views: Double; let times: Double?; let link: URL? }
    var followers: Double?, gained: Double?, lost: Double?
    var newer: Double?, older: Double?   // typical views on the newer and the older half of recent videos
    var typical: Double?
    var best: [Hit] = []
    var tips: [String] = []
    var net: Double? { gained.map { $0 - (lost ?? 0) } }

    init(account: JSON, followers history: JSON, videos: [JSON], now: Date = Date(), calendar: Calendar = .current) {
        followers = account.num("followers_count")
        let days = (history["metrics"] as? [JSON] ?? []).filter { $0.num("daily_new_followers") != nil || $0.num("daily_lost_followers") != nil }.suffix(7)
        if days.count == 7 {
            gained = days.reduce(0) { $0 + ($1.num("daily_new_followers") ?? 0) }
            lost = days.reduce(0) { $0 + ($1.num("daily_lost_followers") ?? 0) }
        }
        func views(_ v: JSON) -> Double { v.num("video_views") ?? 0 }
        func date(_ v: JSON) -> Date { Date(timeIntervalSince1970: v.num("create_time") ?? 0) }
        func middle(_ list: [JSON]) -> Double {
            let s = list.map(views).sorted()
            return s.isEmpty ? 0 : s.count % 2 == 1 ? s[s.count / 2] : ((s[s.count / 2 - 1] + s[s.count / 2]) / 2).rounded()
        }
        let recent = videos.filter { ($0.num("create_time") ?? 0) > 0 }.sorted { date($0) > date($1) }
        // A video from the last two days is still collecting views, so it is not compared with older ones.
        let settled = recent.filter { now.timeIntervalSince(date($0)) >= 2 * 86400 }
        let usual = middle(settled)
        if !settled.isEmpty { typical = usual }
        if settled.count >= 8 {
            newer = middle(Array(settled.prefix(settled.count / 2)))
            older = middle(Array(settled.dropFirst(settled.count / 2)))
        }
        best = recent.sorted { views($0) > views($1) }.prefix(3).enumerated().map { n, v in
            let words = (v.str("caption") ?? "").split(whereSeparator: \.isWhitespace).joined(separator: " ")
            return Hit(id: n, title: words.isEmpty ? "No caption" : words, views: views(v), times: usual > 0 && settled.count >= 5 ? views(v) / usual : nil,
                       link: v.str("share_url").flatMap(URL.init(string:)))
        }

        // MARK: What to do next. Each tip needs enough videos behind it, or it is left out.
        if let top = best.first, let times = top.times, times >= 3 {
            tips.append("“\(top.title.prefix(60))” got about \(Self.short(times)) times your usual views. Make a follow-up to it.")
        }
        /// The group that does clearly better than the rest, when both sides have at least four videos.
        func winner(_ name: (JSON) -> String) -> (name: String, its: Double, rest: Double)? {
            Dictionary(grouping: settled, by: name).compactMap { key, group -> (String, Double, Double)? in
                let others = settled.filter { name($0) != key }
                guard group.count >= 4, others.count >= 4 else { return nil }
                let a = middle(group), b = middle(others)
                return a >= 1.5 * max(b, 1) ? (key, a, b) : nil
            }.max { $0.1 / max($0.2, 1) < $1.1 / max($1.2, 1) }.map { (name: $0.0, its: $0.1, rest: $0.2) }
        }
        if let w = winner({ v in
            switch calendar.component(.hour, from: date(v)) { case 5..<12: return "morning"; case 12..<17: return "afternoon"; case 17..<22: return "evening"; default: return "late-night" }
        }) {
            tips.append("Your \(w.name) posts usually get \(countText(w.its)) views. The rest get \(countText(w.rest)). Try more \(w.name) posts.")
        }
        if let w = winner({ ($0.str("caption") ?? "").count <= 60 ? "short" : "long" }) {
            tips.append("Your videos with \(w.name) captions usually get \(countText(w.its)) views. The rest get \(countText(w.rest)). Try more \(w.name) captions.")
        }
        if let last = recent.first {
            let gap = calendar.dateComponents([.day], from: calendar.startOfDay(for: date(last)), to: calendar.startOfDay(for: now)).day ?? 0
            if gap >= 4 { tips.append("Your last video was \(gap) days ago. Time for a new one.") }
        }
        tips = Array(tips.prefix(3))
        if tips.isEmpty {
            tips = [settled.count < 8 ? "Keep posting. With a few more videos I can show you what works best." : "Nothing stands out yet. Your recent videos do about the same whenever and however you post them."]
        }
    }
    private static func short(_ n: Double) -> String { n >= 10 ? countText(n.rounded()) : String(format: "%.1f", n).replacingOccurrences(of: ".0", with: "") }
    static func times(_ n: Double) -> String { short(n) + "×" }
    /// Up or down in percent, when the change is big enough to mean something.
    var trend: Int? {
        guard let newer, let older, older > 0 else { return nil }
        let p = Int(((newer - older) / older * 100).rounded())
        return abs(p) >= 10 ? p : 0
    }
    /// For Siri.
    var spoken: String {
        var s: [String] = []
        if let followers { s.append("You have \(countText(followers)) followers" + (net.map { $0 == 0 ? ", the same as a week ago." : ", \($0 > 0 ? "up" : "down") \(countText(abs($0))) over the last 7 days." } ?? ".")) }
        if let newer, let older, let trend { s.append(trend == 0 ? "Your videos are holding steady at about \(countText(newer)) views." : "Your newer videos get about \(countText(newer)) views, \(trend > 0 ? "up" : "down") from \(countText(older)).") }
        if let tip = tips.first { s.append(tip) }
        return s.joined(separator: " ")
    }
}

struct DashboardCard: View {
    let d: Dashboard
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .top, spacing: 10) {
                tile("Followers", countText(d.followers), d.net.map { ($0 > 0 ? "+" : "") + countText($0) + " in 7 days" }, d.net)
                tile("Usual views", countText(d.typical), d.trend.map { $0 == 0 ? "Steady lately" : ($0 > 0 ? "Up " : "Down ") + "\(abs($0))% lately" }, d.trend.map(Double.init))
            }
            if !d.best.isEmpty {
                VStack(alignment: .leading, spacing: 10) {
                    heading("What's working", "chart.bar.fill")
                    ForEach(d.best) { hit in bar(hit) }
                }
            }
            VStack(alignment: .leading, spacing: 10) {
                heading("What to do next", "lightbulb.fill")
                ForEach(d.tips, id: \.self) { tip in
                    Text(tip).font(.subheadline).foregroundStyle(Theme.pink).fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading).padding(12)
                        .background(Theme.purple.opacity(0.18), in: RoundedRectangle(cornerRadius: 10))
                }
            }
        }
    }
    private func heading(_ text: String, _ symbol: String) -> some View {
        Label(text, systemImage: symbol).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.title).accessibilityAddTraits(.isHeader)
    }
    private func tile(_ name: String, _ value: String, _ note: String?, _ change: Double?) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(name).font(.caption).foregroundStyle(Theme.cyan)
            Text(value).font(.title2.bold()).foregroundStyle(Theme.pink).minimumScaleFactor(0.6).lineLimit(1)
            if let note { Text(note).font(.caption.weight(.semibold)).foregroundStyle((change ?? 0) > 0 ? Theme.good : (change ?? 0) < 0 ? Theme.warn : Theme.dim) }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(12)
        .background(Theme.field, in: RoundedRectangle(cornerRadius: 10))
        .accessibilityElement(children: .combine)
    }
    private func bar(_ hit: Dashboard.Hit) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack(alignment: .firstTextBaseline) {
                Text(hit.title).font(.footnote).foregroundStyle(Theme.pink).lineLimit(1)
                Spacer(minLength: 8)
                Text(countText(hit.views) + " views" + (hit.times.map { $0 >= 1.5 ? " · " + Dashboard.times($0) : "" } ?? "")).font(.caption.weight(.semibold)).foregroundStyle(Theme.cyan).fixedSize()
            }
            GeometryReader { g in
                Capsule().fill(Theme.field)
                Capsule().fill(Theme.toggle).frame(width: max(8, g.size.width * hit.views / max(d.best.first?.views ?? 1, 1)))
            }.frame(height: 8)
        }
        .accessibilityElement(children: .combine)
    }
}
