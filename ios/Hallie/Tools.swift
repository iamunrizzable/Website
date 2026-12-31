import Foundation

/// Hallie's tools in the app. The model runs on the phone; the site does the work with the same
/// tools as the website chat (app/api/app/tool). It needs a TJB account or the admin login, and a change is never made without a Confirm tap.
struct ToolInfo: Sendable {
    let name: String, description: String
    let parameters: [String: any Sendable]   // JSON schema, as the site wrote it
}
struct PendingAction: Equatable { let id: String; let tool: String; let summary: String }
struct ToolPlan {
    var prefetched: [(tool: String, result: String)] = []
    var tools: [ToolInfo] = []
    var can: [String] = []   // everything she can do on the site, one line each
}
enum ToolOutcome {
    case result(String)
    case pending(PendingAction)
    case error(String)
}
enum ToolAPIError: Error { case adminLogin, offline(String), failed(String) }

let tiktokExpired = "Your TikTok connection is missing or expired. Connect TikTok again in the Account tab."

enum ToolAPI {
    private static func post(_ body: [String: Any]) async throws -> [String: Any] {
        let r = await SiteAPI.call("api/app/tool", body: body, timeout: 45)
        let json = r.json
        if r.status == 401 { throw ToolAPIError.adminLogin }
        // Hallie's own off switch: she says so instead of answering.
        if json["suspended"] as? Bool == true { throw ToolAPIError.offline(json.str("reply") ?? "") }
        if r.status == 0 || r.status >= 400 { throw ToolAPIError.failed(json.str("reply") ?? json.str("error") ?? "Error \(r.status)") }
        return json
    }

    /// Live data the site can fetch outright, plus the few tools that best match the message.
    static func plan(_ message: String, recent: [String]) async throws -> ToolPlan {
        let json = try await post(["action": "plan", "message": message, "recent": recent])
        var plan = ToolPlan()
        for item in (json["prefetched"] as? [[String: Any]]) ?? [] {
            if let tool = item["tool"] as? String, let result = item["result"] as? String {
                plan.prefetched.append((tool: tool, result: result))
            }
        }
        plan.tools = read(json)
        plan.can = json["can"] as? [String] ?? []
        return plan
    }
    /// More tools, when the ones she was given do not do what is needed.
    static func find(_ query: String) async throws -> [ToolInfo] { read(try await post(["action": "find", "query": query])) }
    private static func read(_ json: [String: Any]) -> [ToolInfo] {
        ((json["tools"] as? [[String: Any]]) ?? []).compactMap { item in
            guard let name = item["name"] as? String else { return nil }
            return ToolInfo(name: name, description: (item["description"] as? String) ?? "", parameters: plain(item["parameters"] as? [String: Any] ?? [:]))
        }
    }
    nonisolated static func plain(_ d: [String: Any]) -> [String: any Sendable] { d.mapValues { plainValue($0) } }
    nonisolated private static func plainValue(_ v: Any) -> any Sendable {
        switch v {
        case let s as String: return s
        case let n as NSNumber:
            if CFGetTypeID(n) == CFBooleanGetTypeID() { return n.boolValue }
            if n.stringValue.contains(".") { return n.doubleValue }
            return n.intValue
        case let a as [Any]: return a.map { plainValue($0) }
        case let d as [String: Any]: return plain(d)
        default: return ""
        }
    }

    /// A read runs now. A change only comes back as a pending action to confirm.
    static func run(tool: String, args: [String: Any]) async throws -> ToolOutcome {
        let json = try await post(["action": "run", "tool": tool, "args": args])
        if let p = json["pending"] as? [String: Any],
           let id = p["id"] as? String, let name = p["tool"] as? String {
            return .pending(PendingAction(id: id, tool: name, summary: (p["summary"] as? String) ?? "Confirm this change."))
        }
        if let err = json["error"] as? String { return .error(err) }
        if json["adminLogin"] as? Bool == true { throw ToolAPIError.adminLogin }
        if json["tiktokLogin"] as? Bool == true { return .error(tiktokExpired) }
        return .result((json["result"] as? String) ?? "")
    }
}
