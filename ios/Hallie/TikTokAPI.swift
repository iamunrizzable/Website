import Foundation
import JavaScriptCore

/// The moderation tools' own line to TikTok: the same requests as the website's app/api/system routes,
/// sent from this device. The site only hands over the account's short-lived access token, which stays
/// in memory. Change a request here and in its website route together.
@MainActor
enum TikTokAPI {
    private struct Grant { let token: String; let business: String; let until: Date; let login: String }
    private static var grant: Grant?
    private static let base = "https://business-api.tiktok.com/open_api/v1.3/"
    private static let commentFields = ["comment_id", "text", "username", "create_time", "like_count", "status"]
    private static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.httpCookieStorage = nil
        c.httpShouldSetCookies = false
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        c.timeoutIntervalForRequest = 30
        return URLSession(configuration: c)
    }()

    static func forget() { grant = nil }

    private static func failed(_ message: String) -> SiteReply { SiteReply(json: ["error": message], status: 0) }

    /// The token for whoever is signed in now, asked for again shortly before it runs out.
    private static func access(renew: Bool) async -> (Grant?, SiteReply?) {
        let login = Keychain.read(AdminSession.appleAccount) ?? ""
        if !renew, let g = grant, g.login == login, g.until > Date() { return (g, nil) }
        grant = nil
        let r = await SiteAPI.call("api/app/tiktok-access", body: [:], timeout: 30)
        if r.error != nil { return (nil, r) }
        guard let token = r.json.str("access_token"), let business = r.json.str("business_id") else { return (nil, failed("TikTok sign-in could not be read.")) }
        let g = Grant(token: token, business: business, until: Date(timeIntervalSince1970: (r.json.num("expires_at") ?? 0) / 1000 - 300), login: login)
        grant = g
        return (g, nil)
    }

    /// Runs to the end even when the screen that asked goes away.
    private static func send(_ path: String, _ query: [String: String] = [:], body: JSON? = nil) async -> SiteReply {
        await Task {
            var first = await attempt(path, query, body, renew: false)
            // A dropped connection, or TikTok having a moment, usually works right after. Only reads are sent twice.
            if body == nil, passing(first) {
                try? await Task.sleep(for: .seconds(1.5))
                first = await attempt(path, query, body, renew: false)
            }
            // TikTok's codes for a token it no longer accepts: get a new one, once.
            let refused = first.status == 401 || [40102, 40104, 40105].contains(Int(first.json.num("code") ?? 0))
            return refused && grant != nil ? await attempt(path, query, body, renew: true) : first
        }.value
    }

    /// Trouble that is likely gone on a second try: no connection, TikTok's own server errors, and its
    /// "Something went wrong. Please try again later." (40002). Asking too often (40100, 429) is not: a retry adds to it.
    nonisolated private static func passing(_ r: SiteReply) -> Bool {
        let code = Int(r.json.num("code") ?? 0)
        if r.status == 429 || code == 40100 { return false }
        if r.status == 0 || r.status >= 500 || (50000..<60000).contains(code) { return true }
        return code != 0 && r.json.str("message")?.range(of: "something went wrong|try again later", options: [.regularExpression, .caseInsensitive]) != nil
    }

    private static func attempt(_ path: String, _ query: [String: String], _ body: JSON?, renew: Bool) async -> SiteReply {
        let (pass, problem) = await access(renew: renew)
        guard let pass else { return problem ?? failed("TikTok is not connected.") }
        var address = base + path
        if body == nil {
            var q = query
            q["business_id"] = pass.business
            address += "?" + q.map { "\(escape($0.key))=\(escape($0.value))" }.joined(separator: "&")
        }
        guard let url = URL(string: address) else { return failed("Bad address.") }
        var req = URLRequest(url: url)
        req.setValue(pass.token, forHTTPHeaderField: "Access-Token")
        if var full = body {
            full["business_id"] = pass.business
            req.httpMethod = "POST"
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try? JSONSerialization.data(withJSONObject: full)
        }
        do {
            let (data, resp) = try await session.data(for: req)
            let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
            if data.isEmpty, status == 200 { return SiteReply(json: ["code": 0], status: status) }
            guard let json = (try? JSONSerialization.jsonObject(with: data)) as? JSON else {
                return SiteReply(json: ["error": "Unreadable response from TikTok (\(status))."], status: status)
            }
            return SiteReply(json: json, status: status)
        } catch {
            return failed("Could not reach TikTok: \(error.localizedDescription)")
        }
    }

    private static let plain = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
    private static func escape(_ s: String) -> String { s.addingPercentEncoding(withAllowedCharacters: plain) ?? "" }
    private static func list(_ fields: [String]) -> String { "[" + fields.map { "\"\($0)\"" }.joined(separator: ",") + "]" }

    // MARK: Account
    static func account() async -> SiteReply {
        await send("business/get/", ["fields": list(["display_name", "profile_image", "followers_count", "likes", "videos_count", "username"])])
    }

    /// The last 60 days, ending yesterday (UTC), as the website asks for them.
    static func followers() async -> SiteReply {
        let day = DateFormatter()
        day.locale = Locale(identifier: "en_US_POSIX"); day.timeZone = TimeZone(identifier: "UTC"); day.dateFormat = "yyyy-MM-dd"
        let end = Date().addingTimeInterval(-86400)
        let r = await send("business/get/", [
            "fields": list(["username", "followers_count", "daily_new_followers", "daily_lost_followers", "daily_total_followers"]),
            "start_date": day.string(from: end.addingTimeInterval(-59 * 86400)), "end_date": day.string(from: end),
        ])
        guard r.error == nil else { return r }
        var out = r.data
        out["metrics"] = (out["metrics"] as? [JSON] ?? []).filter { $0.str("date") != nil }.sorted { ($0.str("date") ?? "") < ($1.str("date") ?? "") }
        return SiteReply(json: out, status: r.status)
    }

    // MARK: Videos and comments
    /// One page; `data` has the next `cursor` and `has_more`.
    static func videos(cursor: String = "0", size: Int = 20) async -> SiteReply {
        await send("business/video/list/", [
            "fields": list(["item_id", "caption", "share_url", "create_time", "thumbnail_url", "video_views", "likes", "comments", "shares"]),
            "cursor": cursor, "page_size": "\(size)",
        ])
    }

    /// Every comment on a video. A later page failing keeps what came before it.
    static func comments(_ video: String) async -> SiteReply {
        var all: [JSON] = [], cursor = "0"
        for page in 0..<50 {
            let r = await send("business/comment/list/", ["video_id": video, "fields": list(commentFields), "cursor": cursor, "page_size": "20"])
            if r.error != nil { if page == 0 { return r }; break }
            let batch = r.data["comments"] as? [JSON] ?? []
            all += batch
            guard more(r), !batch.isEmpty, let next = r.data.str("cursor"), next != cursor else { break }
            cursor = next
        }
        return SiteReply(json: ["code": 0, "data": ["comments": all] as JSON], status: 200)
    }
    nonisolated static func more(_ r: SiteReply) -> Bool { r.data["has_more"] as? Bool == true }

    static func hide(_ hide: Bool, comment: String, video: String) async -> SiteReply {
        await send("business/comment/hide/", body: ["comment_id": comment, "video_id": video, "action": hide ? "HIDE" : "UNHIDE"])
    }
    static func reply(_ text: String, comment: String, video: String) async -> SiteReply {
        await send("business/comment/reply/create/", body: ["comment_id": comment, "video_id": video, "text": text])
    }

    /// The post id behind a tiktok.com/t/… share link, read from where it points without going there.
    static func resolve(_ link: String) async -> (id: String?, error: String?) {
        guard let u = URL(string: link.contains("://") ? link : "https://" + link),
              ["tiktok.com", "www.tiktok.com", "m.tiktok.com"].contains(u.host?.lowercased() ?? ""),
              let m = u.path.wholeMatch(of: #//t/([A-Za-z0-9]+)/?/#), let target = URL(string: "https://www.tiktok.com/t/\(m.1)") else {
            return (nil, "Only TikTok share links (tiktok.com/t/…) can be resolved")
        }
        var req = URLRequest(url: target)
        req.setValue("Mozilla/5.0 (compatible; TJBBot/1.0)", forHTTPHeaderField: "User-Agent")
        do {
            let (_, resp) = try await session.data(for: req, delegate: StayPut())
            guard let to = (resp as? HTTPURLResponse)?.value(forHTTPHeaderField: "Location") else { return (nil, "Link did not resolve to a TikTok post") }
            guard let id = to.firstMatch(of: #//(?:video|photo)/(\d+)/#) else {
                return (nil, "Could not find a video or photo ID. Paste the full post link instead.")
            }
            return (String(id.1), nil)
        } catch { return (nil, error.localizedDescription) }
    }
    private final class StayPut: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                        completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
    }

    // MARK: Comment scanner
    /// Scores every comment with the website's own scorer and hides what it says to hide.
    static func sync(maxVideos: Int?) async -> SiteReply {
        guard let score = Scorer() else { return failed("The comment scorer could not start.") }
        var videos: [JSON] = [], cursor = "0", stopped: String?
        while true {
            let r = await Self.videos(cursor: cursor, size: maxVideos.map { min($0 - videos.count, 20) } ?? 20)
            if let e = r.error {
                if videos.isEmpty { return failed(e) }
                stopped = e; break
            }
            let batch = r.data["videos"] as? [JSON] ?? []
            videos += batch
            guard more(r), !batch.isEmpty, videos.count < maxVideos ?? .max, let next = r.data.str("cursor"), next != cursor else { break }
            cursor = next
        }
        var processed: [JSON] = [], hidden = 0, errors = 0, problem: String?
        for v in videos {
            let id = v.str("item_id") ?? ""
            let r = await comments(id)
            if let e = r.error { errors += 1; problem = problem ?? e; continue }
            let caption = (v.str("caption") ?? "").split(whereSeparator: \.isWhitespace).joined(separator: " ")
            let link = v.str("share_url").flatMap { URL(string: $0) }.flatMap { u -> String? in
                let host = u.host?.lowercased() ?? ""
                return u.scheme == "https" && (host == "tiktok.com" || host.hasSuffix(".tiktok.com")) ? u.absoluteString : nil
            }
            for c in r.data["comments"] as? [JSON] ?? [] {
                let text = c.str("text") ?? ""
                var gone = false
                if score.hides(text), c.str("status") != "HIDDEN" {
                    let h = await hide(true, comment: c.str("comment_id") ?? "", video: id)
                    // Counted only when TikTok says it worked.
                    if let e = h.error { errors += 1; problem = problem ?? e } else { gone = true; hidden += 1 }
                }
                var row: JSON = ["username": c.str("username") ?? "unknown", "text": text, "action": gone ? "hidden" : "ok", "video_id": id,
                                 "video_caption": caption.count > 90 ? String(caption.prefix(89)) + "…" : caption]
                if let link { row["video_url"] = link }
                processed.append(row)
            }
        }
        var out: JSON = ["synced": processed.count, "hidden": hidden, "videos": videos.count, "commentErrors": errors, "comments": processed]
        if let stopped { out["stoppedEarly"] = stopped }
        if let problem { out["commentError"] = problem }
        return SiteReply(json: out, status: 200)
    }

    /// lib/moderation/scorer.js itself, built into the app and run on this device, with this login's own
    /// rules and filters.
    private struct Scorer {
        private let score: JSValue
        private let rules: Any
        private let filters: Any
        init?() {
            guard let file = Bundle.main.url(forResource: "scorer", withExtension: "js"), let code = try? String(contentsOf: file, encoding: .utf8),
                  let js = JSContext() else { return nil }
            js.evaluateScript(code.replacingOccurrences(of: "export ", with: ""))
            guard js.exception == nil, let f = js.objectForKeyedSubscript("scoreContent"), !f.isUndefined else { return nil }
            score = f
            rules = Self.saved("custom_rules") ?? []
            if let chosen = Self.saved("category_filters") { filters = chosen } else { filters = NSNull() }
        }
        private static func saved(_ item: String) -> [Any]? {
            guard let raw = Keychain.read(item)?.removingPercentEncoding else { return nil }
            return (try? JSONSerialization.jsonObject(with: Data(raw.utf8))) as? [Any]
        }
        func hides(_ text: String) -> Bool {
            score.call(withArguments: [text, rules, filters])?.objectForKeyedSubscript("action")?.toString() == "hide"
        }
    }

    // MARK: Mentions
    static func mentions(_ type: String, username: String) async -> SiteReply {
        switch type {
        case "comments": return await send("business/mention/comment/list/")
        case "top_words": return await send("business/mention/top_word/list/")
        case "top_hashtags": return await send("business/mention/top_hashtag/list/")
        case "tracked_hashtags":
            if username.isEmpty { return failed("A TikTok username is required") }
            return await send("business/mention/hashtag/manage/list/", ["username": username])
        default: return await send("business/mention/video/list/")
        }
    }
    static func trackHashtag(_ add: Bool, _ tag: String, username: String) async -> SiteReply {
        if username.isEmpty { return failed("A TikTok username is required") }
        // TikTok takes a list to add and a single name to remove.
        return add ? await send("business/mention/hashtag/add/", body: ["username": username, "hashtags": [tag]])
                   : await send("business/mention/hashtag/remove/", body: ["username": username, "hashtag": tag])
    }

    // MARK: Trending
    static func trending(_ type: String, keyword: String, category: String) async -> SiteReply {
        let word = keyword.isEmpty ? [:] : ["keyword": keyword]
        switch type {
        case "keywords": return await send("discovery/trending/search/keyword/", ["query": keyword])
        case "hashtags": return await send("business/hashtag/suggestion/", word)
        case "benchmark": return await send("business/benchmark/", ["business_category": category])
        default: return await send("discovery/trending/search/", word)
        }
    }
}
