import Foundation

typealias JSON = [String: Any]

/// The website's own API, called from the app with the same logins the website keeps in cookies.
/// Every cookie the site sets for the app is kept in the Keychain, never in a shared cookie store.
enum SiteAPI {
    /// Site cookie name -> Keychain item. Only these are ever kept or sent.
    private static let jar: [(cookie: String, item: String)] = [
        ("admin_session", "admin_session"),
        ("hallie_session", AdminSession.appleAccount),
        ("hallie_dev", AdminSession.deviceAccount),
        ("acct_token", "acct_token"),
        ("custom_rules", "custom_rules"),
        ("category_filters", "category_filters"),
    ]

    private static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.httpCookieStorage = nil
        c.httpShouldSetCookies = false
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        return URLSession(configuration: c)
    }()

    /// Runs to the end even when the screen that asked goes away: a request cut off by scrolling used to
    /// come back as "Could not reach the site."
    static func call(_ path: String, query: [String: String] = [:], body: JSON? = nil, method: String? = nil, timeout: TimeInterval = 60) async -> SiteReply {
        await Task {
            let ask = { await send(path, query, body, method, timeout) }
            return path != "api/maintenance" && onlyLoads(path, body, method) ? await reloading(ask) : await ask()
        }.value
    }

    /// Nothing changes on the site when one of these is asked for again. A change is never sent twice.
    private static func onlyLoads(_ path: String, _ body: JSON?, _ method: String?) -> Bool {
        guard method == nil else { return false }
        guard let body else { return true }
        return ["api/app/tool", "api/app/tiktok-access"].contains(path) || (path == "api/hallie/account" && body.str("action") == "me")
    }

    /// Before an error is shown, loads again up to twice. Not when the answer cannot change (signed out,
    /// not allowed, not there), when asking again adds to the trouble (too many requests), or after a long wait.
    static func reloading(isolation: isolated (any Actor)? = #isolation, _ ask: () async -> SiteReply) async -> SiteReply {
        let start = Date()
        var r = await ask()
        for pause in [1.0, 2.0] {
            guard r.error != nil, r.json["suspended"] as? Bool != true, Date().timeIntervalSince(start) < 25,
                  ![401, 403, 404, 410, 429].contains(r.status), ![40100, 40102, 40104, 40105].contains(Int(r.json.num("code") ?? 0)) else { break }
            try? await Task.sleep(for: .seconds(pause))
            r = await ask()
        }
        return r
    }

    private static func send(_ path: String, _ query: [String: String], _ body: JSON?, _ method: String?, _ timeout: TimeInterval) async -> SiteReply {
        guard var parts = URLComponents(url: AdminSession.base.appendingPathComponent(path), resolvingAgainstBaseURL: false) else {
            return SiteReply(json: ["error": "Bad address."], status: 0)
        }
        if !query.isEmpty {
            parts.queryItems = query.map { URLQueryItem(name: $0.key, value: $0.value) }
            // URLQueryItem leaves "+" alone, which a server reads as a space.
            parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        }
        guard let url = parts.url else { return SiteReply(json: ["error": "Bad address."], status: 0) }
        var req = URLRequest(url: url)
        req.timeoutInterval = timeout
        let cookies = jar.compactMap { c in Keychain.read(c.item).map { "\(c.cookie)=\($0)" } }
        if !cookies.isEmpty { req.setValue(cookies.joined(separator: "; "), forHTTPHeaderField: "Cookie") }
        req.setValue("1", forHTTPHeaderField: "x-hallie-app")
        if let body {
            req.httpMethod = "POST"
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try? JSONSerialization.data(withJSONObject: body)
        }
        if let method { req.httpMethod = method }
        do {
            let (data, resp) = try await session.data(for: req)
            guard let http = resp as? HTTPURLResponse else { return SiteReply(json: ["error": "No response."], status: 0) }
            keepCookies(http)
            let json = (try? JSONSerialization.jsonObject(with: data)) as? JSON
            return SiteReply(json: json ?? ["error": "Unreadable response (\(http.statusCode))."], status: http.statusCode)
        } catch {
            return SiteReply(json: ["error": "Could not reach the site."], status: 0)
        }
    }

    private static func keepCookies(_ http: HTTPURLResponse) {
        guard let headers = http.allHeaderFields as? [String: String] else { return }
        for c in HTTPCookie.cookies(withResponseHeaderFields: headers, for: AdminSession.base) {
            guard let slot = jar.first(where: { $0.cookie == c.name }) else { continue }
            let expired = c.expiresDate.map { $0 <= Date() } ?? false
            if c.value.isEmpty || expired { Keychain.delete(slot.item) } else { Keychain.save(slot.item, c.value) }
        }
    }
}

struct SiteReply {
    let json: JSON
    let status: Int

    /// The website's own error test: a TikTok code that is not 0, an error object, or an error string.
    var error: String? {
        if let code = json.num("code"), code != 0 {
            return "API error \(Int(code)): \(json.str("message") ?? "unknown")"
        }
        if let e = json["error"] as? JSON {
            let code = e.str("code") ?? ""
            if !code.isEmpty, code != "ok", code != "success", code != "0" {
                return "API error \(code): \(e.str("message") ?? "unknown")"
            }
        }
        if let e = json["error"] as? String, !e.isEmpty { return e }
        return status >= 400 || status == 0 ? "Error \(status)" : nil
    }
    var data: JSON { json["data"] as? JSON ?? json }

    /// A known list, or the first array found (field names vary per TikTok endpoint).
    func list(_ keys: [String]) -> [Any] {
        guard let d = json["data"] as? JSON else { return [] }
        for k in keys { if let a = d[k] as? [Any] { return a } }
        for k in d.keys.sorted() { if let a = d[k] as? [Any] { return a } }
        return []
    }
}

extension Dictionary where Key == String, Value == Any {
    func str(_ k: String) -> String? {
        if let s = self[k] as? String { return s }
        if let n = self[k] as? NSNumber { return n.stringValue }
        return nil
    }
    func num(_ k: String) -> Double? {
        if let n = self[k] as? NSNumber { return n.doubleValue }
        if let s = self[k] as? String { return Double(s) }
        return nil
    }
}

func countText(_ v: Double?) -> String {
    guard let v else { return "—" }
    return Int(v).formatted()
}

func dayText(_ unix: Double?) -> String {
    guard let unix, unix > 0 else { return "" }
    return Date(timeIntervalSince1970: unix).formatted(date: .numeric, time: .omitted)
}

func jsonText(_ v: Any, pretty: Bool = false) -> String {
    guard JSONSerialization.isValidJSONObject(v),
          let d = try? JSONSerialization.data(withJSONObject: v, options: pretty ? [.prettyPrinted, .sortedKeys] : [.sortedKeys]) else { return "\(v)" }
    return String(decoding: d, as: UTF8.self)
}
