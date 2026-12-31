import SwiftUI

/// The connected iCloud mailbox. Its login is an app password the user can take back at Apple any
/// time. It lives only in this device's Keychain and goes away with signing out.
@MainActor
final class MailAccount: ObservableObject {
    static let shared = MailAccount()
    nonisolated private static let item = "icloud_mail"
    nonisolated private static let flag = "icloud-mail-on"
    @Published private(set) var login: MailLogin?
    @Published var busy = false
    @Published var error = ""

    private init() {
        // The Keychain outlives a deleted app. A new install starts without the old mailbox.
        guard UserDefaults.standard.bool(forKey: Self.flag) else { Keychain.delete(Self.item); return }
        login = Keychain.read(Self.item).flatMap { try? JSONDecoder().decode(MailLogin.self, from: Data($0.utf8)) }
    }
    func connect(_ address: String, _ password: String) {
        let address = address.trimmingCharacters(in: .whitespacesAndNewlines)
        let password = password.filter { !$0.isWhitespace }.lowercased()
        guard MailText.isAddress(address) else { error = "Type your whole iCloud email address."; return }
        // Someone's real Apple password must never leave this field.
        guard password.wholeMatch(of: #/[a-z]{4}(-?[a-z]{4}){3}/#) != nil else { error = "That is not an app password. It has 16 letters, like abcd-efgh-ijkl-mnop. Don't use your normal Apple password here."; return }
        guard !busy else { return }
        busy = true; error = ""
        Task {
            defer { busy = false }
            var new = MailLogin(address: address, user: address, password: password)
            do {
                do { try await Mail.check(new) }
                catch is MailRefused {   // Apple takes some logins only without the @icloud.com
                    guard let r = address.lowercased().range(of: "@(icloud|me|mac)\\.com$", options: .regularExpression) else { throw MailRefused() }
                    new.user = String(address.lowercased()[..<r.lowerBound])
                    try await Mail.check(new)
                }
                Keychain.save(Self.item, String(decoding: try JSONEncoder().encode(new), as: UTF8.self))
                UserDefaults.standard.set(true, forKey: Self.flag)
                login = new
            } catch { self.error = error.localizedDescription }
        }
    }
    func disconnect() {
        Keychain.delete(Self.item)
        UserDefaults.standard.removeObject(forKey: Self.flag)
        login = nil; error = ""
    }
}

/// What the user is asked to confirm. Nothing here runs before that tap.
enum MailJob {
    case send(MailDraft), archive(MailItem), trash(MailItem)
    func summary(from: String) -> String {
        switch self {
        case .send(let d): return "Send this email from \(from)\n\nTo: \(d.to.joined(separator: ", "))\nSubject: \(d.subject)\n\n\(d.body)"
        case .archive(let m): return "Archive this email\n\nFrom: \(m.from)\nSubject: \(m.subject)"
        case .trash(let m): return "Move this email to Trash\n\nFrom: \(m.from)\nSubject: \(m.subject)"
        }
    }
    func run(_ login: MailLogin) async throws -> String {
        switch self {
        case .send(let d): try await Mail.send(d, login); return "Sent to \(d.to.joined(separator: ", "))."
        case .archive(let m): try await Mail.move(m, trash: false, login); return "Archived."
        case .trash(let m): try await Mail.move(m, trash: true, login); return "Moved to Trash. You can still get it back from there."
        }
    }
}

enum MailTools {
    enum Outcome { case text(String), ask(MailJob, note: String) }
    static let names: Set<String> = Set(list.map(\.name))

    private static func tool(_ name: String, _ about: String, _ fields: [(String, String)], needs: [String]) -> ToolInfo {
        var props: [String: any Sendable] = [:]
        for (key, text) in fields { props[key] = ["type": "string", "description": text] as [String: any Sendable] }
        return ToolInfo(name: name, description: about, parameters: ["type": "object", "properties": props, "required": needs as [any Sendable]])
    }
    static let list: [ToolInfo] = [
        tool("email_list", "The newest emails in the user's inbox, with how each one starts.", [("unread", "yes for only unread ones"), ("count", "How many, up to 15.")], needs: []),
        tool("email_search", "Find emails in the user's inbox.", [("from", "Who sent it, a name or address."), ("subject", "Words in the subject."), ("words", "Words anywhere in it."), ("days", "Only from the last so many days.")], needs: []),
        tool("email_read", "Open one whole email.", [("id", "The email's id from the list.")], needs: ["id"]),
        tool("email_reply", "Prepare a reply to one email. The user sees it and decides if it is sent.", [("id", "The email's id."), ("body", "The whole reply, ready to send.")], needs: ["id", "body"]),
        tool("email_send", "Prepare a new email. The user sees it and decides if it is sent.", [("to", "The address, exactly as the user gave it or as it is in an email."), ("subject", "The subject."), ("body", "The whole email, ready to send.")], needs: ["to", "subject", "body"]),
        tool("email_archive", "Archive one email, when the user asks for that.", [("id", "The email's id.")], needs: ["id"]),
        tool("email_delete", "Move one email to Trash, when the user asks for that.", [("id", "The email's id.")], needs: ["id"]),
    ]
    static func wants(_ text: String) -> Bool { text.range(of: "\\b(e-?mail(s|ed|ing)?|mail|inbox|mailbox|unread|icloud)\\b", options: [.regularExpression, .caseInsensitive]) != nil }
    /// "Any new emails?" needs no thinking about which tool to use.
    static func wantsList(_ text: String) -> MailQuery? {
        guard wants(text), text.range(of: "\\b(check|read|show|any|new|unread|latest|recent|summar\\w*|what('s| is| are)|go through|important|inbox)\\b", options: [.regularExpression, .caseInsensitive]) != nil,
              text.range(of: "\\b(from|about|write|draft|send|compose|delete|archive|reply|respond|find|search)\\b", options: [.regularExpression, .caseInsensitive]) == nil else { return nil }
        return MailQuery(unread: text.range(of: "\\b(new|unread)\\b", options: [.regularExpression, .caseInsensitive]) != nil, count: 8)
    }

    static func written(_ items: [MailItem]) -> String {
        guard !items.isEmpty else { return "No emails match." }
        return items.map { m in
            "[id \(m.id)]\(m.unread ? " unread" : "") from \(m.from), \(m.date?.formatted(date: .abbreviated, time: .shortened) ?? ""), subject: \(m.subject)\nStarts: \(m.text.prefix(350).replacingOccurrences(of: "\n", with: " "))"
        }.joined(separator: "\n\n")
    }
    static func run(_ name: String, _ args: [String: Any], _ login: MailLogin) async throws -> Outcome {
        func arg(_ key: String) -> String { args[key].map { "\($0)".trimmingCharacters(in: .whitespacesAndNewlines) } ?? "" }
        func one() async throws -> MailItem {
            guard let id = Int(arg("id").filter(\.isNumber)), let m = try await Mail.open(id, login) else { throw SignInError("There is no email with that id. List or search first.") }
            return m
        }
        switch name {
        case "email_list":
            return .text(written(try await Mail.find(MailQuery(unread: ["yes", "true", "1"].contains(arg("unread").lowercased()), count: Int(arg("count")) ?? 10), login)))
        case "email_search":
            return .text(written(try await Mail.find(MailQuery(from: arg("from"), subject: arg("subject"), words: arg("words"), days: Int(arg("days")) ?? 0), login)))
        case "email_read":
            let m = try await one()
            return .text("From: \(m.from)\nDate: \(m.date?.formatted() ?? "")\nSubject: \(m.subject)\(m.files.isEmpty ? "" : "\nAttached, not opened: \(m.files.joined(separator: ", "))")\n\n\(m.text.prefix(9000))\(m.text.count > 9000 ? "\n…the rest is too long to show." : "")")
        case "email_reply":
            let m = try await one(), to = m.replyAddress
            guard MailText.isAddress(to) else { throw SignInError("That email has no address to answer.") }
            guard !arg("body").isEmpty else { throw SignInError("Write the reply first.") }
            let subject = m.subject.lowercased().hasPrefix("re:") ? m.subject : "Re: " + m.subject
            let other = to.lowercased() != m.fromAddress.lowercased()
            return .ask(.send(MailDraft(to: [to], subject: MailText.oneLine(subject), body: arg("body"), inReplyTo: m.messageID, references: m.references)),
                        note: other ? "Look at the address: this reply goes to \(to), but the email came from \(m.fromAddress)." : "Here's the reply. It is sent only if you tap Confirm.")
        case "email_send":
            let to = MailText.addresses(arg("to"))
            guard !to.isEmpty else { throw SignInError("That is not an email address. Ask the user for it.") }
            guard !arg("body").isEmpty else { throw SignInError("Write the email first.") }
            return .ask(.send(MailDraft(to: to, subject: MailText.oneLine(arg("subject")), body: arg("body"))), note: "Here's the email. It is sent only if you tap Confirm.")
        case "email_archive": return .ask(.archive(try await one()), note: "Please confirm this:")
        default: return .ask(.trash(try await one()), note: "Please confirm this:")
        }
    }
}

/// The mailbox part of the Account tab.
struct MailSettings: View {
    @ObservedObject private var mail = MailAccount.shared
    @State private var address = ""
    @State private var password = ""
    @State private var steps: Bool
    init(steps: Bool = false) { _steps = State(initialValue: steps) }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("iCloud email").font(.title3.bold()).foregroundStyle(Theme.title).padding(.top, 8)
            if let login = mail.login {
                Note("Hallie can read \(login.address) on this device and write replies. She never sends or deletes anything until you tap Confirm.", Theme.good)
                Button("Disconnect iCloud email", role: .destructive) { mail.disconnect() }.buttonStyle(SiteButton(wide: true))
            } else if steps {
                Note("1. Tap the button below and sign in to Apple.\n2. Open App-Specific Passwords, tap +, and name it The TJB app.\n3. Copy the password Apple shows you and paste it here.")
                if let url = URL(string: "https://account.apple.com/account/manage") { Link("Get an app password from Apple", destination: url).buttonStyle(SiteButton(wide: true)) }
                InputField(label: "iCloud email address", kind: .email, text: $address)
                InputField(label: "App password (not your Apple password)", kind: .password, text: $password)
                if !mail.error.isEmpty { Note(mail.error, Theme.warn) }
                BigButton(title: mail.busy ? "Connecting…" : "Connect", disabled: mail.busy || address.isEmpty || password.isEmpty) { mail.connect(address, password) }
                Button("Cancel") { steps = false; password = ""; mail.error = "" }.buttonStyle(SiteButton(wide: true)).disabled(mail.busy)
            } else {
                Note("Let Hallie read your iCloud email and write replies. It goes straight between this device and Apple, never through TJB.")
                Button("Connect iCloud email") { steps = true }.buttonStyle(SiteButton(wide: true))
            }
        }
        .onChange(of: mail.login == nil) { _, _ in password = ""; steps = false }
    }
}
