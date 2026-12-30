// The app's mail code (Hallie/Mail.swift) against the stand-in server in mailserver.py.
import Foundation

@MainActor func mailTests() async {
    let me = MailLogin(address: "me@icloud.com", user: "me@icloud.com", password: "abcd-efgh-ijkl-mnop")
    let good = MailServer(imap: "localhost", imapPort: 1993, smtp: "localhost", smtpPort: 1587)
    let bad = MailServer(imap: "localhost", imapPort: 2993, smtp: "localhost", smtpPort: 2587)
    func log(_ n: String) -> String { (try? String(contentsOfFile: n + ".log", encoding: .utf8)) ?? "" }
    func fails(_ name: String, _ want: String, _ work: () async throws -> Void) async {
        do { try await work(); check(name, false, "it worked") } catch { check(name, error.localizedDescription.contains(want), error.localizedDescription) }
    }
    do {
        try await Mail.check(me, good)
        check("mail: connects", true)
        let all = try await Mail.find(MailQuery(), me, good)
        check("mail: newest first", all.map(\.id) == [13, 12, 11], all.map(\.id))
        let unread = try await Mail.find(MailQuery(unread: true), me, good)
        check("mail: unread", unread.map(\.id) == [13, 12] && unread.allSatisfy(\.unread), unread)
        let ana = try await Mail.find(MailQuery(from: "ana"), me, good)
        check("mail: search by sender", ana.map(\.id) == [11], ana)
        let accent = try await Mail.find(MailQuery(words: "café"), me, good)
        check("mail: search with accents", accent.map(\.id) == [11], accent)
        if let m = try await Mail.open(11, me, good) {
            check("mail: subject cut inside a letter", m.subject == "Café plans", m.subject)
            check("mail: body", m.text == "See you at 5 at the café. This line is wrapped.", m.text)
            check("mail: attachment name", m.files == ["menu.pdf"], m.files)
            check("mail: sender and time", m.fromAddress == "ana@example.com" && m.date?.timeIntervalSince1970 == 1798639500, "\(m.from) \(String(describing: m.date))")
            try await Mail.send(MailDraft(to: [m.replyAddress], subject: "Re: \(m.subject)\r\nBcc: spy@evil.example", body: "Yes, see you at 5 😀\n.\nTyler", inReplyTo: m.messageID), me, good)
        } else { check("mail: open", false) }
        if let m = try await Mail.open(12, me, good) {
            check("mail: web email as text", m.text.contains("Rent is $900 & due") && m.text.contains("It’s late") && !m.text.contains("p{}"), m.text)
            check("mail: real address behind a false name", m.fromAddress == "thief@evil.example" && m.replyAddress == "other@evil.example", m.from)
            try await Mail.move(m, trash: true, me, good)
            await fails("mail: a moved email cannot move again", "not in your inbox") { try await Mail.move(m, trash: false, me, good) }
            var old = all[0]; old.box = 1
            await fails("mail: ids from an older mailbox are refused", "not in your inbox") { try await Mail.move(old, trash: true, me, good) }
        } else { check("mail: open", false) }
    } catch { check("mail", false, error.localizedDescription) }

    try? await Task.sleep(for: .milliseconds(300))
    let l = log("good")
    let sent = l.components(separatedBy: "SENT ").last?.components(separatedBy: "\nEND").first ?? ""
    let parts = sent.components(separatedBy: "\n\n")
    check("mail: headers", sent.contains("To: <ana@example.com>") && sent.contains("In-Reply-To: <a1@example.com>") && !parts[0].contains("\nBcc:"), sent)
    check("mail: sent words", parts.count > 1 && Data(base64Encoded: parts[1].replacingOccurrences(of: "\n", with: "")).map { String(decoding: $0, as: UTF8.self) } == "Yes, see you at 5 😀\r\n.\r\nTyler", sent)
    check("mail: one recipient", l.components(separatedBy: "RCPT TO:").count == 2 && l.contains("RCPT TO:<ana@example.com>"))
    check("mail: copy kept in Sent", l.contains("APPEND \"Sent Messages\""))
    check("mail: trash is a move, nothing erased", l.contains("UID MOVE 12 \"Deleted Messages\"") && !l.contains("EXPUNGE") && !l.contains("STORE"))
    check("mail: reading opens the inbox read-only", l.contains("EXAMINE \"INBOX\""))

    await fails("mail: wrong password", "did not accept") { try await Mail.check(MailLogin(address: me.address, user: me.user, password: "no\"no"), good) }
    await fails("mail: refused address", "would not send to nobody@example.com") { try await Mail.send(MailDraft(to: ["nobody@example.com"], subject: "x", body: "x"), me, good) }
    await fails("mail: bad address never sent", "not a working") { try await Mail.send(MailDraft(to: ["a@b.co>\r\nRCPT TO:<c@d.co"], subject: "x", body: "x"), me, good) }
    await fails("mail: dropped while sending says so", "may have gone out") { try await Mail.send(MailDraft(to: ["drop@example.com"], subject: "x", body: "x"), me, good) }

    // Someone in between with their own certificate gets nothing.
    let start = Date()
    await fails("mail: false server, reading", "iCloud Mail") { try await Mail.check(me, bad) }
    await fails("mail: false server, sending", "Nothing was sent") { try await Mail.send(MailDraft(to: ["a@b.co"], subject: "x", body: "x"), me, bad) }
    check("mail: false server gives up in time", Date().timeIntervalSince(start) < 90, Date().timeIntervalSince(start))
    print("mail: false server took \(Int(Date().timeIntervalSince(start))) seconds")
    try? await Task.sleep(for: .milliseconds(300))
    check("mail: false server never sees the password", !log("bad").contains("LOGIN") && !log("bad").contains("AUTH") && log("bad").contains("STARTTLS"), log("bad"))
}
