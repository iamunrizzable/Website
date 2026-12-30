import Foundation

/// Hallie's tools in the app. The model runs on the phone; the site does the work with the same
/// admin tools as the website chat (app/api/app/tool). Admin sign-in only: the session cookie
/// comes from the Keychain, and a change is never made without a Confirm tap.
struct ToolInfo { let name: String; let description: String; let changes: Bool; let args: String }
struct PendingAction: Equatable { let id: String; let tool: String; let summary: String }
struct ToolPlan {
    var prefetched: [(tool: String, result: String)] = []
    var tools: [ToolInfo] = []
    var actionLike = false
}
enum ToolOutcome {
    case result(String)
    case pending(PendingAction)
    case error(String)
}
enum ToolAPIError: Error { case adminLogin, failed(String) }

private let tiktokExpired = "Your TikTok connection is missing or expired. Connect TikTok again in the Account tab."

enum ToolAPI {
    private static func post(_ body: [String: Any]) async throws -> [String: Any] {
        // Admin tools need the admin login, TikTok tools need the TikTok login: send whichever the app has.
        let admin = Keychain.read("admin_session")
        let tiktok = Keychain.read(TikTokSession.account)
        guard admin != nil || tiktok != nil else { throw ToolAPIError.adminLogin }
        var cookies: [String] = []
        if let admin { cookies.append("admin_session=\(admin)") }
        // A TJB account signed in with Apple: the moderation tools need that account login too.
        if let session = Keychain.read(AdminSession.appleAccount), let device = Keychain.read(AdminSession.deviceAccount) {
            cookies.append("hallie_session=\(session)")
            cookies.append("hallie_dev=\(device)")
        }
        if let tiktok { cookies.append("\(TikTokSession.account)=\(tiktok)") }
        var req = URLRequest(url: AdminSession.base.appendingPathComponent("api/app/tool"))
        req.httpMethod = "POST"
        req.timeoutInterval = 45
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("1", forHTTPHeaderField: "x-hallie-app")
        req.setValue(cookies.joined(separator: "; "), forHTTPHeaderField: "Cookie")
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, resp) = try await URLSession.shared.data(for: req)
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        let json = (try? JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
        if code == 401 { throw ToolAPIError.adminLogin }
        if code >= 400 {
            throw ToolAPIError.failed((json["reply"] as? String) ?? (json["error"] as? String) ?? "Error \(code)")
        }
        return json
    }

    /// Live data the site can fetch outright, plus the few tools that best match the message.
    static func plan(_ message: String) async throws -> ToolPlan {
        let json = try await post(["action": "plan", "message": message])
        var plan = ToolPlan()
        for item in (json["prefetched"] as? [[String: Any]]) ?? [] {
            if let tool = item["tool"] as? String, let result = item["result"] as? String {
                plan.prefetched.append((tool: tool, result: result))
            }
        }
        for item in (json["tools"] as? [[String: Any]]) ?? [] {
            guard let name = item["name"] as? String else { continue }
            plan.tools.append(ToolInfo(
                name: name,
                description: (item["description"] as? String) ?? "",
                changes: (item["changes"] as? Bool) ?? false,
                args: (item["args"] as? String) ?? "none"))
        }
        plan.actionLike = (json["actionLike"] as? Bool) ?? false
        return plan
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

    static func confirm(_ id: String) async throws -> String {
        let json = try await post(["action": "confirm", "confirm": id])
        if json["adminLogin"] as? Bool == true { throw ToolAPIError.adminLogin }
        // TikTok refreshed the login while doing this: keep the new one.
        if let refreshed = json["acctToken"] as? String, !refreshed.isEmpty { Keychain.save(TikTokSession.account, refreshed) }
        if json["tiktokLogin"] as? Bool == true { return tiktokExpired }
        return (json["reply"] as? String) ?? "Done."
    }
}
