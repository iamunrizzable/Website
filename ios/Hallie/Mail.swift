import Foundation

/// iCloud Mail, straight from this device to Apple: IMAP to read, SMTP to send. No mail and no mail
/// login ever goes to tjbmanagementinc.com.
struct MailLogin: Codable, Sendable { var address: String, user: String, password: String }

struct MailServer: Sendable {
    var imap = "imap.mail.me.com", imapPort = 993
    var smtp = "smtp.mail.me.com", smtpPort = 587
}

struct MailItem: Sendable {
    var id = 0                 // the message's UID, good together with `box`
    var box = 0                // UIDVALIDITY: if it changes, every id means something else
    var unread = false
    var date: Date?
    var from = "", replyTo = "", subject = "", messageID = "", references = "", text = ""
    var files: [String] = []
    var fromAddress: String { MailText.addresses(from).first ?? "" }
    var replyAddress: String { MailText.addresses(replyTo).first ?? fromAddress }
}

struct MailDraft: Sendable {
    var to: [String], subject: String, body: String
    var inReplyTo = "", references = ""
}

struct MailQuery: Sendable { var from = "", subject = "", words = "", days = 0, unread = false, count = 10 }

/// Sent off, but the answer never came back. It must not be sent twice without looking.
struct MailUnsure: LocalizedError { var errorDescription: String? { "The connection dropped while sending. It may have gone out. Check your Sent folder before trying again." } }

// MARK: The connection

/// Apple's stream task can answer one read twice, or never, when the safe connection fails. Here every
/// step ends exactly once: with its answer, with the end of the connection, or after its time is up.
private final class MailWatch: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    private let lock = NSLock()
    private var over: Error?
    private var waiting: [Int: (Error) -> Void] = [:]
    private var last = 0

    func step<T: Sendable>(_ seconds: Double, _ start: (@escaping @Sendable (Result<T, Error>) -> Void) -> Void) async throws -> T {
        try await withCheckedThrowingContinuation { (c: CheckedContinuation<T, Error>) in
            lock.lock()
            if let over { lock.unlock(); c.resume(throwing: over); return }
            last += 1
            let id = last
            waiting[id] = { c.resume(throwing: $0) }
            lock.unlock()
            DispatchQueue.global().asyncAfter(deadline: .now() + seconds) { [weak self] in self?.take(id)?(URLError(.timedOut)) }
            start { r in
                guard let fail = self.take(id) else { return }
                switch r {
                case .success(let v): c.resume(returning: v)
                case .failure(let e): fail(e)
                }
            }
        }
    }
    private func take(_ id: Int) -> ((Error) -> Void)? {
        lock.lock(); defer { lock.unlock() }
        return waiting.removeValue(forKey: id)
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        let e = error ?? URLError(.networkConnectionLost)
        lock.lock(); over = e; let all = waiting.values; waiting = [:]; lock.unlock()
        all.forEach { $0(e) }
    }
}

private final class MailWire {
    private let watch = MailWatch()
    private let session: URLSession
    private let task: URLSessionStreamTask
    private var buffer = Data()

    init(_ host: String, _ port: Int) {
        session = URLSession(configuration: .ephemeral, delegate: watch, delegateQueue: nil)
        task = session.streamTask(withHostName: host, port: port)
        task.resume()
    }
    deinit { task.cancel(); session.invalidateAndCancel() }

    /// Encrypts from here on, checking the server's certificate. Anything that came before it in the
    /// clear could have been put there by someone in between, so that ends the connection.
    func secure() throws {
        guard buffer.isEmpty else { throw SignInError("The mail connection was not safe, so it was closed.") }
        task.startSecureConnection()
    }
    func send(_ data: Data) async throws {
        let _: Bool = try await watch.step(35) { done in
            task.write(data, timeout: 30) { e in done(e.map { .failure($0) } ?? .success(true)) }
        }
    }
    func send(_ line: String) async throws { try await send(Data((line + "\r\n").utf8)) }
    private func more() async throws {
        let (data, end): (Data?, Bool) = try await watch.step(45) { done in
            task.readData(ofMinLength: 1, maxLength: 65_536, timeout: 40) { data, end, e in done(e.map { .failure($0) } ?? .success((data, end))) }
        }
        if let data, !data.isEmpty { buffer.append(data) } else if end || data == nil { throw SignInError("The mail server closed the connection. Try again.") }
    }
    func line() async throws -> String {
        while true {
            if let r = buffer.range(of: Data([13, 10])) {
                let line = String(decoding: buffer[buffer.startIndex..<r.lowerBound], as: UTF8.self)
                buffer = Data(buffer[r.upperBound...])
                return line
            }
            guard buffer.count < 1_000_000 else { throw SignInError("The mail server sent something unreadable.") }
            try await more()
        }
    }
    func bytes(_ n: Int) async throws -> Data {
        guard n <= 4_000_000 else { throw SignInError("That email is too big to open.") }
        while buffer.count < n { try await more() }
        let out = Data(buffer.prefix(n))
        buffer = Data(buffer.dropFirst(n))
        return out
    }
}

// MARK: Reading (IMAP)

private final class IMAP {
    struct Reply { var line = ""; var parts: [Data] = [] }
    enum Piece { case text(String), literal(Data) }
    private let wire: MailWire
    private var tag = 0
    private(set) var box = 0

    init(_ server: MailServer, _ login: MailLogin) async throws {
        wire = MailWire(server.imap, server.imapPort)
        try wire.secure()
        guard try await wire.line().hasPrefix("* OK") else { throw SignInError("iCloud Mail is not answering. Try again.") }
        do { try await run("LOGIN \(Self.quote(login.user)) \(Self.quote(login.password))") }
        catch let e as Refused { throw e.said.uppercased().contains("UNAVAILABLE") ? SignInError("iCloud Mail is not answering. Try again.") : MailRefused() }
    }
    struct Refused: LocalizedError { let said: String; var errorDescription: String? { "iCloud Mail would not do that. Try again." } }

    static func quote(_ s: String) -> String {
        "\"" + s.filter { $0 != "\r" && $0 != "\n" && $0 != "\r\n" && $0 != "\0" }.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"") + "\""
    }
    static func value(_ s: String) -> Piece { s.allSatisfy(\.isASCII) ? .text(quote(s)) : .literal(Data(s.utf8)) }

    private func reply() async throws -> Reply {
        var r = Reply()
        while true {
            let line = try await wire.line()
            r.line += line
            guard let m = line.firstMatch(of: #/\{(\d+)\}$/#), let n = Int(m.1) else { return r }
            r.parts.append(try await wire.bytes(n))
        }
    }
    @discardableResult func run(_ command: String) async throws -> [Reply] { try await run([.text(command)]) }
    @discardableResult func run(_ pieces: [Piece]) async throws -> [Reply] {
        tag += 1
        let name = "h\(tag)"
        var line = name, out: [Reply] = []
        for p in pieces {
            switch p {
            case .text(let t): line += " " + t
            case .literal(let d):
                try await wire.send(line + " {\(d.count)}")
                while true {
                    let r = try await reply()
                    if r.line.hasPrefix("+") { break }
                    if r.line.hasPrefix(name + " ") { throw Refused(said: r.line) }
                }
                try await wire.send(d)
                line = ""
            }
        }
        try await wire.send(line)
        while true {
            let r = try await reply()
            guard r.line.hasPrefix(name + " ") else { out.append(r); continue }
            guard r.line.dropFirst(name.count + 1).uppercased().hasPrefix("OK") else { throw Refused(said: r.line) }
            return out
        }
    }
    func open(_ folder: String = "INBOX", change: Bool = false) async throws {
        for r in try await run("\(change ? "SELECT" : "EXAMINE") \(Self.quote(folder))") {
            if let m = r.line.firstMatch(of: #/UIDVALIDITY (\d+)/#) { box = Int(m.1) ?? 0 }
        }
    }
    func search(_ pieces: [Piece]) async throws -> [Int] {
        let wide = pieces.contains { if case .literal = $0 { true } else { false } }
        return try await run([.text("UID SEARCH" + (wide ? " CHARSET UTF-8" : ""))] + pieces)
            .filter { $0.line.uppercased().hasPrefix("* SEARCH") }.flatMap { $0.line.split(separator: " ").compactMap { Int($0) } }.sorted()
    }
    func fetch(_ ids: [Int], bytes: Int) async throws -> [MailItem] {
        guard !ids.isEmpty else { return [] }
        let day = DateFormatter(); day.locale = Locale(identifier: "en_US_POSIX"); day.dateFormat = "d-MMM-yyyy HH:mm:ss Z"
        return try await run("UID FETCH \(ids.map(String.init).joined(separator: ",")) (UID FLAGS INTERNALDATE BODY.PEEK[]<0.\(bytes)>)").compactMap { r in
            guard let raw = r.parts.first, let m = r.line.firstMatch(of: #/\bUID (\d+)/#), let id = Int(m.1) else { return nil }
            var item = MailText.read(raw)
            item.id = id; item.box = box
            item.unread = !r.line.contains("\\Seen")
            if let d = r.line.firstMatch(of: #/INTERNALDATE "\s*([^"]+)"/#) { item.date = day.date(from: String(d.1)) }
            return item
        }.sorted { $0.id > $1.id }
    }
    /// Trash, Archive or Sent, by what the server says each folder is for.
    func folder(_ role: String, _ names: [String]) async throws -> String? {
        let all = try await run("LIST \"\" \"*\"").compactMap { r -> (marks: String, name: String)? in
            guard let m = r.line.firstMatch(of: #/^\* LIST \(([^)]*)\) (?:"[^"]*"|NIL) (.+)$/#) else { return nil }
            var name = String(m.2)
            if name.hasPrefix("\""), name.hasSuffix("\""), name.count > 1 { name = String(name.dropFirst().dropLast()).replacingOccurrences(of: "\\\"", with: "\"").replacingOccurrences(of: "\\\\", with: "\\") }
            return (String(m.1), name)
        }
        return (all.first { $0.marks.localizedCaseInsensitiveContains("\\" + role) } ?? all.first { a in names.contains { $0.caseInsensitiveCompare(a.name) == .orderedSame } })?.name
    }
    /// Moves, and never erases: with a server that cannot do it safely, nothing happens.
    func move(_ id: Int, to folder: String) async throws {
        let can = try await run("CAPABILITY").map { $0.line.uppercased() }.joined(separator: " ").split(separator: " ")
        if can.contains("MOVE") { try await run("UID MOVE \(id) \(Self.quote(folder))"); return }
        guard can.contains("UIDPLUS") else { throw SignInError("iCloud Mail would not move that email.") }
        try await run("UID COPY \(id) \(Self.quote(folder))")
        try await run("UID STORE \(id) +FLAGS.SILENT (\\Deleted)")
        try await run("UID EXPUNGE \(id)")
    }
    func keepInSent(_ message: Data, _ id: String) async {
        guard let sent = try? await folder("Sent", ["Sent Messages", "Sent"]) else { return }
        try? await open(sent)
        if let there = try? await search([.text("HEADER Message-ID \(Self.quote(id))")]), !there.isEmpty { return }
        _ = try? await run([.text("APPEND \(Self.quote(sent)) (\\Seen)"), .literal(message)])
    }
    func bye() async { _ = try? await run("LOGOUT") }
}

struct MailRefused: LocalizedError { var errorDescription: String? { "Apple did not accept that address and app password. If your address does not end in @icloud.com, try your @icloud.com one." } }

// MARK: What Hallie can do with it

enum Mail {
    private static func with<T>(_ login: MailLogin, _ server: MailServer, _ work: (IMAP) async throws -> T) async throws -> T {
        do {
            let box = try await IMAP(server, login)
            let out = try await work(box)
            await box.bye()
            return out
        } catch let e as URLError {
            if e.code == .cancelled { throw CancellationError() }
            throw SignInError(e.code == .notConnectedToInternet ? "You're offline." : "Could not reach iCloud Mail. Try again.")
        } catch {
            if error is SignInError || error is LocalizedError || error is CancellationError { throw error }
            throw SignInError("Could not reach iCloud Mail. Try again.")
        }
    }
    static func check(_ login: MailLogin, _ server: MailServer = .init()) async throws { try await with(login, server) { try await $0.open() } }

    /// The newest that match, newest first. Opening an email here does not mark it as read.
    static func find(_ q: MailQuery, _ login: MailLogin, _ server: MailServer = .init()) async throws -> [MailItem] {
        try await with(login, server) { box in
            try await box.open()
            var want: [IMAP.Piece] = []
            if q.unread { want.append(.text("UNSEEN")) }
            for (key, v) in [("FROM", q.from), ("SUBJECT", q.subject), ("TEXT", q.words)] where !v.isEmpty { want += [.text(key), IMAP.value(v)] }
            if q.days > 0 {
                let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "d-MMM-yyyy"
                want.append(.text("SINCE " + f.string(from: Date().addingTimeInterval(-Double(min(q.days, 3650)) * 86_400))))
            }
            let ids = try await box.search(want.isEmpty ? [.text("ALL")] : want)
            return try await box.fetch(Array(ids.suffix(min(max(1, q.count), 15))), bytes: 40_000)
        }
    }
    static func open(_ id: Int, _ login: MailLogin, _ server: MailServer = .init()) async throws -> MailItem? {
        try await with(login, server) { box in try await box.open(); return try await box.fetch([id], bytes: 600_000).first }
    }
    static func move(_ item: MailItem, trash: Bool, _ login: MailLogin, _ server: MailServer = .init()) async throws {
        try await with(login, server) { box in
            guard let folder = try await box.folder(trash ? "Trash" : "Archive", trash ? ["Deleted Messages", "Trash"] : ["Archive"]) else { throw SignInError("There is no \(trash ? "Trash" : "Archive") folder in this mailbox.") }
            try await box.open(change: true)
            guard box.box == item.box, try await box.search([.text("UID \(item.id)")]).contains(item.id) else { throw SignInError("That email is not in your inbox anymore.") }
            try await box.move(item.id, to: folder)
        }
    }

    static func send(_ d: MailDraft, _ login: MailLogin, _ server: MailServer = .init()) async throws {
        guard !d.to.isEmpty, d.to.count <= 10, d.to.allSatisfy(MailText.isAddress), MailText.isAddress(login.address) else { throw SignInError("That is not a working email address.") }
        let id = "<\(UUID().uuidString)@\(login.address.split(separator: "@").last ?? "icloud.com")>"
        let message = MailText.write(d, from: login.address, id: id)
        var handedOver = false
        do {
            let wire = MailWire(server.smtp, server.smtpPort)
            func say(_ line: String?, _ want: Character, _ failed: String) async throws {
                if let line { try await wire.send(line) }
                while true {
                    let r = try await wire.line()
                    guard r.count > 3, r[r.index(r.startIndex, offsetBy: 3)] == "-" else {
                        guard r.first == want else { throw SignInError(failed) }
                        return
                    }
                }
            }
            let busy = "iCloud Mail would not send it. Try again."
            try await say(nil, "2", busy)
            try await say("EHLO localhost", "2", busy)
            try await say("STARTTLS", "2", "iCloud Mail would not open a safe connection, so nothing was sent.")
            try wire.secure()
            try await say("EHLO localhost", "2", busy)
            try await say("AUTH PLAIN " + Data("\0\(login.user)\0\(login.password)".utf8).base64EncodedString(), "2", MailRefused().errorDescription!)
            try await say("MAIL FROM:<\(login.address)>", "2", "iCloud Mail would not send from \(login.address).")
            for to in d.to { try await say("RCPT TO:<\(to)>", "2", "iCloud Mail would not send to \(to).") }
            try await say("DATA", "3", busy)
            handedOver = true
            try await wire.send(message)
            do { try await say(".", "2", busy) } catch let e as SignInError where e.localizedDescription == busy { handedOver = false; throw e }
            try? await wire.send("QUIT")
        } catch {
            if handedOver { throw MailUnsure() }
            throw error is SignInError ? error : SignInError("Could not reach iCloud Mail. Nothing was sent.")
        }
        // Mail apps put their own copy in Sent. If that fails the email still went out.
        try? await with(login, server) { await $0.keepInSent(message, id) }
    }
}

// MARK: The text of an email

enum MailText {
    static func isAddress(_ s: String) -> Bool { s.count < 255 && s.wholeMatch(of: #/[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+/#) != nil }
    /// A name can be written to look like an address, so what is between < and > wins.
    static func addresses(_ header: String) -> [String] {
        let real = header.matches(of: #/<([^<>\s]+)>/#).map { String($0.1) }.filter(isAddress)
        return real.isEmpty ? header.split { " ,;\"()<>\t".contains($0) }.map(String.init).filter(isAddress) : real
    }

    static func read(_ raw: Data) -> MailItem {
        // Latin 1 keeps every byte as one letter, so parts can be cut out before their own encoding is known.
        let all = String(data: raw, encoding: .isoLatin1)!.replacingOccurrences(of: "\r\n", with: "\n")
        let (h, body) = split(all)
        var item = MailItem(), plain = "", html = ""
        item.from = words(h["from"]); item.replyTo = words(h["reply-to"]); item.subject = words(h["subject"])
        item.messageID = h["message-id"] ?? ""; item.references = h["references"] ?? ""
        walk(h, body, 0, &plain, &html, &item.files)
        let text = plain.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? FileReader.strip(html) : plain
        item.text = text.replacingOccurrences(of: "[\\u200B-\\u200F\\u00AD\\u034F\\uFEFF]", with: "", options: .regularExpression)
            .replacingOccurrences(of: "\n\\s*\n\\s*\n+", with: "\n\n", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
        return item
    }
    private static func split(_ s: String) -> ([String: String], String) {
        let s = s.hasPrefix("\n") ? "\n" + s : s
        let cut = s.range(of: "\n\n")
        var out: [String: String] = [:], key = ""
        for line in s[..<(cut?.lowerBound ?? s.endIndex)].split(separator: "\n") {
            if line.first == " " || line.first == "\t" { if !key.isEmpty { out[key]! += " " + line.trimmingCharacters(in: .whitespaces) }; continue }
            guard let colon = line.firstIndex(of: ":") else { key = ""; continue }
            let name = line[..<colon].lowercased()
            key = out[name] == nil ? name : ""
            if !key.isEmpty { out[key] = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces) }
        }
        return (out, cut.map { String(s[$0.upperBound...]) } ?? "")
    }
    private static func setting(_ name: String, _ header: String?) -> String? {
        guard let header, let r = header.range(of: "(?i)\\b\(name)\\*?=(\"[^\"]*\"|[^;\\s]+)", options: .regularExpression) else { return nil }
        return header[r].drop { $0 != "=" }.dropFirst().trimmingCharacters(in: CharacterSet(charactersIn: "\""))
    }
    private static func walk(_ h: [String: String], _ body: String, _ depth: Int, _ plain: inout String, _ html: inout String, _ files: inout [String]) {
        guard depth < 10 else { return }
        let type = (h["content-type"] ?? "text/plain").lowercased()
        if type.hasPrefix("multipart/"), let edge = setting("boundary", h["content-type"]), !edge.isEmpty {
            for part in ("\n" + body).components(separatedBy: "\n--" + edge).dropFirst() {
                if part.hasPrefix("--") { break }
                let (ph, pb) = split(String(part.drop { $0 != "\n" }.dropFirst()))
                walk(ph, pb, depth + 1, &plain, &html, &files)
            }
            return
        }
        let name = setting("filename", h["content-disposition"]) ?? setting("name", h["content-type"])
        if name != nil || (h["content-disposition"] ?? "").lowercased().hasPrefix("attachment") || !type.hasPrefix("text/") {
            files.append(words(name ?? "a file without a name")); return
        }
        let bytes: Data
        switch (h["content-transfer-encoding"] ?? "").lowercased().trimmingCharacters(in: .whitespaces) {
        case "base64": bytes = base64(body)
        case "quoted-printable": bytes = quoted(body)
        default: bytes = body.data(using: .isoLatin1) ?? Data()
        }
        let text = string(bytes, setting("charset", h["content-type"])) + "\n"
        if type.hasPrefix("text/html") { html += text } else if type.hasPrefix("text/plain") { plain += text }
    }
    private static func base64(_ s: String) -> Data {
        let letters = s.filter { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "+" || $0 == "/") }
        return Data(base64Encoded: letters.prefix(letters.count - (letters.count % 4 == 1 ? 1 : 0)) + String(repeating: "=", count: [0, 0, 2, 1][letters.count % 4])) ?? Data()
    }
    private static func quoted(_ s: String, header: Bool = false) -> Data {
        let b = Array((s.data(using: .isoLatin1) ?? Data())); var out = Data(), i = 0
        while i < b.count {
            if b[i] == 61, i + 1 < b.count, b[i + 1] == 10 { i += 2; continue }
            if b[i] == 61, i + 2 < b.count, let v = UInt8(String(decoding: b[(i + 1)...(i + 2)], as: UTF8.self), radix: 16) { out.append(v); i += 3; continue }
            out.append(header && b[i] == 95 ? 32 : b[i]); i += 1
        }
        return out
    }
    private static func string(_ d: Data, _ charset: String?) -> String {
        if let charset {
            let e = CFStringConvertIANACharSetNameToEncoding(charset as CFString)
            if e != kCFStringEncodingInvalidId, let s = String(data: d, encoding: .init(rawValue: CFStringConvertEncodingToNSStringEncoding(e))) { return s }
        }
        return String(data: d, encoding: .utf8) ?? String(decoding: d, as: UTF8.self)
    }
    /// =?UTF-8?B?…?= in names and subjects. Parts next to each other are one text cut anywhere, even inside a letter.
    private static func words(_ header: String?) -> String {
        guard let header else { return "" }
        var out = "", at = header.startIndex, held = Data(), heldSet = ""
        func flush() { if !held.isEmpty { out += string(held, heldSet); held = Data() } }
        for m in header.matches(of: #/=\?([^?\s]+)\?([BbQq])\?([^?]*)\?=/#) {
            let between = header[at..<m.range.lowerBound]
            if !(at != header.startIndex && between.allSatisfy(\.isWhitespace)) { flush(); out += plainHeader(between) }
            let set = String(m.1).lowercased()
            if set != heldSet { flush(); heldSet = set }
            held += m.2.lowercased() == "b" ? base64(String(m.3)) : quoted(String(m.3), header: true)
            at = m.range.upperBound
        }
        flush()
        return (out + plainHeader(header[at...])).trimmingCharacters(in: .whitespaces)
    }
    private static func plainHeader(_ s: Substring) -> String { s.data(using: .isoLatin1).flatMap { String(data: $0, encoding: .utf8) } ?? String(s) }

    static func oneLine(_ s: String) -> String { s.split(whereSeparator: \.isNewline).joined(separator: " ").filter { $0 != "\0" } }
    static func write(_ d: MailDraft, from: String, id: String) -> Data {
        var subject: [String] = [], piece = ""
        for c in oneLine(d.subject) {
            if (piece + String(c)).utf8.count > 42 { subject.append(piece); piece = "" }
            piece.append(c)
        }
        subject.append(piece)
        let day = DateFormatter(); day.locale = Locale(identifier: "en_US_POSIX"); day.dateFormat = "EEE, d MMM yyyy HH:mm:ss Z"
        func ids(_ s: String) -> String { s.matches(of: #/<[^<>\s]{1,300}>/#).suffix(20).map { String($0.0) }.joined(separator: "\r\n ") }
        var head = ["From: <\(from)>", "To: " + d.to.map { "<\($0)>" }.joined(separator: ",\r\n "),
                    "Subject: " + subject.map { "=?UTF-8?B?\(Data($0.utf8).base64EncodedString())?=" }.joined(separator: "\r\n "),
                    "Date: " + day.string(from: Date()), "Message-ID: " + id]
        if !ids(d.inReplyTo).isEmpty { head += ["In-Reply-To: " + ids(d.inReplyTo), "References: " + ids(d.references + " " + d.inReplyTo)] }
        head += ["MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64"]
        let body = d.body.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\n", with: "\r\n")
        return Data((head.joined(separator: "\r\n") + "\r\n\r\n" + Data(body.utf8).base64EncodedString(options: [.lineLength76Characters, .endLineWithCarriageReturn, .endLineWithLineFeed]) + "\r\n").utf8)
    }
}
