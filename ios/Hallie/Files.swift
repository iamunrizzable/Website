import Compression
import CoreImage
import PDFKit
import SwiftUI
import UniformTypeIdentifiers
import Vision

/// Files and photos the user gives Hallie. All of it is read on this device and kept in memory for
/// the open chat only. Nothing here is uploaded or written down.
struct Attachment: Identifiable, Sendable {
    let id = UUID()
    let name: String
    let kind: String
    var text = ""
    var tables: [FileTable] = []
    var image: Data?          // a photo, made smaller, without its location or camera details
    var note = ""             // what could not be read

    static let partSize = 6000
    var parts: Int { max(1, (text.count + Self.partSize - 1) / Self.partSize) }
    func part(_ n: Int) -> String { String(text.dropFirst((n - 1) * Self.partSize).prefix(Self.partSize)) }
}
struct FileTable: Sendable {
    let name: String, head: [String], rows: [[String]]
}

enum FileReader {
    static let maxBytes = 50_000_000
    private static let maxText = 2_000_000
    private static let maxRows = 50_000
    private static let maxScans = 60

    static func read(_ url: URL) throws -> Attachment {
        let open = url.startAccessingSecurityScopedResource()
        defer { if open { url.stopAccessingSecurityScopedResource() } }
        if let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize, size > maxBytes { throw SignInError("\(url.lastPathComponent) is over 50 MB.") }
        return try read(Data(contentsOf: url), name: url.lastPathComponent)
    }

    static func read(_ data: Data, name: String) throws -> Attachment {
        guard data.count <= maxBytes else { throw SignInError("\(name) is over 50 MB.") }
        let ext = (name as NSString).pathExtension.lowercased()
        var file: Attachment
        switch ext {
        case "pdf": file = try pdf(data, name)
        case "docx": file = try word(data, name)
        case "xlsx", "xlsm": file = try excel(data, name)
        case "pptx": file = try slides(data, name)
        case "csv", "tsv": file = Attachment(name: name, kind: "spreadsheet", tables: [table(name, csv(try plain(data, name)))])
        case "rtf":
            guard let words = try? NSAttributedString(data: data, options: [.documentType: NSAttributedString.DocumentType.rtf], documentAttributes: nil).string else { throw SignInError("\(name) could not be read.") }
            file = Attachment(name: name, kind: "document", text: words)
        case "doc", "xls", "ppt", "pages", "numbers", "key":
            throw SignInError("\(name) is in a format I can't open. Save it as a PDF and add that.")
        default:
            if UTType(filenameExtension: ext)?.conforms(to: .image) == true || CGImageSourceCreateWithData(data as CFData, nil).map({ CGImageSourceGetCount($0) > 0 }) == true { file = try photo(data, name) }
            else if ext == "html" || ext == "htm" { file = Attachment(name: name, kind: "web page", text: strip(try plain(data, name))) }
            else { file = Attachment(name: name, kind: "text", text: try plain(data, name)) }
        }
        if !file.tables.isEmpty { file.text = file.tables.map(written).joined(separator: "\n\n") }
        if file.text.count > maxText {
            file.text = String(file.text.prefix(maxText))
            file.note += " The end of this file was too long to read."
        }
        guard file.image != nil || !file.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw SignInError("\(name) has no words I can read.") }
        return file
    }

    // MARK: Photos and scans
    private static func photo(_ data: Data, _ name: String) throws -> Attachment {
        let options: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 2048]
        guard let source = CGImageSourceCreateWithData(data as CFData, nil), let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
              let small = UIImage(cgImage: image).jpegData(compressionQuality: 0.85) else { throw SignInError("\(name) could not be opened as a photo.") }
        return Attachment(name: name, kind: "photo", text: words(in: image), image: small)
    }
    /// The words in a picture, top to bottom.
    private static func words(in image: CGImage) -> String {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = true
        request.automaticallyDetectsLanguage = true
        try? VNImageRequestHandler(cgImage: image).perform([request])
        return (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
    }
    private static func pdf(_ data: Data, _ name: String) throws -> Attachment {
        guard let doc = PDFDocument(data: data) else { throw SignInError("\(name) could not be opened.") }
        guard !doc.isLocked else { throw SignInError("\(name) has a password. Save a copy without one and add that.") }
        var out = "", scans = 0, skipped = 0
        for i in 0..<doc.pageCount where out.count < maxText {
            try Task.checkCancellation()
            autoreleasepool {
                guard let page = doc.page(at: i) else { return }
                var text = (page.string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                if text.count < 20 {
                    if scans < maxScans {
                        scans += 1
                        let box = page.bounds(for: .mediaBox), scale = 2000 / max(box.width, box.height, 1)
                        if let image = page.thumbnail(of: CGSize(width: box.width * scale, height: box.height * scale), for: .mediaBox).cgImage { text = words(in: image) }
                    } else { skipped += 1 }
                }
                if !text.isEmpty { out += "[Page \(i + 1)]\n\(text)\n\n" }
            }
        }
        return Attachment(name: name, kind: "PDF, \(doc.pageCount) page\(doc.pageCount == 1 ? "" : "s")", text: out, note: skipped > 0 ? "\(skipped) scanned pages were not read." : "")
    }

    // MARK: Text
    private static func plain(_ data: Data, _ name: String) throws -> String {
        if data.starts(with: [0xFF, 0xFE]) || data.starts(with: [0xFE, 0xFF]), let s = String(data: data, encoding: .utf16) { return s }
        guard !data.prefix(8000).contains(0) else { throw SignInError("\(name) is a kind of file I can't read.") }
        guard let s = String(data: data, encoding: .utf8) ?? String(data: data, encoding: .windowsCP1252) else { throw SignInError("\(name) could not be read.") }
        return s.hasPrefix("\u{FEFF}") ? String(s.dropFirst()) : s
    }
    static func strip(_ html: String) -> String {
        var s = html
        for (find, put) in [("(?is)<(script|style|head)\\b.*?</\\1>", " "), ("(?i)<(br|/p|/div|/li|/tr|/h\\d)[^>]*>", "\n"), ("(?s)<[^>]*>", " "), ("&nbsp;", " "), ("&lt;", "<"), ("&gt;", ">"), ("&quot;", "\""), ("&#39;", "'"), ("&amp;", "&"), ("[ \\t]+", " "), ("\\s*\\n\\s*", "\n")] {
            s = s.replacingOccurrences(of: find, with: put, options: .regularExpression)
        }
        // &#8217; and &#x2019;
        for m in s.matches(of: #/&#(x?)([0-9A-Fa-f]{1,6});/#).reversed() {
            guard let n = UInt32(m.2, radix: m.1.isEmpty ? 10 : 16), let c = Unicode.Scalar(n) else { continue }
            s.replaceSubrange(m.range, with: String(Character(c)))
        }
        return s
    }

    // MARK: Spreadsheets
    static func csv(_ text: String) -> [[String]] {
        let first = text.prefix { $0 != "\n" && $0 != "\r\n" }
        let mark = ["\t", ";", ","].max { a, b in first.filter { String($0) == a }.count < first.filter { String($0) == b }.count }.map { Character($0) } ?? ","
        var rows: [[String]] = [], row: [String] = [], cell = "", quoted = false
        var it = text.makeIterator(), next = it.next()
        while let c = next {
            next = it.next()
            if quoted {
                if c != "\"" { cell.append(c) } else if next == "\"" { cell.append("\""); next = it.next() } else { quoted = false }
            } else if c == "\"", cell.isEmpty { quoted = true }
            else if c == mark { row.append(cell); cell = "" }
            else if c == "\n" || c == "\r\n" || c == "\r" { row.append(cell); rows.append(row); row = []; cell = ""; if rows.count > maxRows { break } }
            else { cell.append(c) }
        }
        if !cell.isEmpty || !row.isEmpty { row.append(cell); rows.append(row) }
        return rows
    }
    /// The first row with more than one filled cell holds the column names.
    private static func table(_ name: String, _ all: [[String]]) -> FileTable {
        let rows = all.map { $0.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) } }.filter { $0.contains { !$0.isEmpty } }
        let top = rows.firstIndex { $0.filter { !$0.isEmpty }.count > 1 } ?? 0
        guard rows.indices.contains(top) else { return FileTable(name: name, head: [], rows: []) }
        let width = rows.map(\.count).max() ?? 0
        let head = (0..<width).map { i in i < rows[top].count && !rows[top][i].isEmpty ? rows[top][i] : "Column \(i + 1)" }
        return FileTable(name: name, head: head, rows: Array(rows[(top + 1)...].prefix(maxRows)))
    }
    private static func written(_ t: FileTable) -> String {
        "[\(t.name): \(t.rows.count) rows]\n" + ([t.head] + t.rows).map { $0.joined(separator: " | ") }.joined(separator: "\n")
    }

    private static func excel(_ data: Data, _ name: String) throws -> Attachment {
        let zip = try Zip(data, name)
        var targets: [String: String] = [:], sheets: [(String, String)] = [], strings: [String] = []
        XML.walk(zip.file("xl/_rels/workbook.xml.rels")) { tag, a in if tag == "Relationship", let id = a["Id"] { targets[id] = a["Target"] } }
        XML.walk(zip.file("xl/workbook.xml")) { tag, a in if tag == "sheet", let id = a["r:id"], let t = targets[id] { sheets.append((a["name"] ?? "Sheet", t.hasPrefix("/") ? String(t.dropFirst()) : "xl/" + t)) } }
        var one = "", sound = false
        XML.walk(zip.file("xl/sharedStrings.xml"), start: { tag, _ in if tag == "si" { one = "" } else if tag == "rPh" { sound = true } },
                 end: { tag, text in if tag == "t", !sound { one += text } else if tag == "rPh" { sound = false } else if tag == "si" { strings.append(one) } })
        // Excel keeps a date as a number. Its style says that it is one.
        var custom: [String: String] = [:], dates: [Bool] = [], inCells = false
        XML.walk(zip.file("xl/styles.xml"), start: { tag, a in
            if tag == "numFmt", let id = a["numFmtId"] { custom[id] = a["formatCode"] }
            else if tag == "cellXfs" { inCells = true }
            else if tag == "xf", inCells {
                let id = a["numFmtId"] ?? "0"
                let code = (custom[id] ?? "").replacingOccurrences(of: "\"[^\"]*\"|\\[[^\\]]*\\]", with: "", options: .regularExpression)
                dates.append((14...22).contains(Int(id) ?? 0) || code.range(of: "[yd]", options: [.regularExpression, .caseInsensitive]) != nil)
            }
        }, end: { tag, _ in if tag == "cellXfs" { inCells = false } })

        let day = DateFormatter(); day.locale = Locale(identifier: "en_US_POSIX"); day.timeZone = TimeZone(identifier: "UTC"); day.dateFormat = "yyyy-MM-dd"
        var tables: [FileTable] = []
        for (title, path) in sheets {
            try Task.checkCancellation()
            var rows: [[String]] = [], row: [String] = [], column = 0, type = "", isDate = false, value = ""
            XML.walk(zip.file(path), start: { tag, a in
                if tag == "row" { row = []; column = 0 }
                else if tag == "c" {
                    let letters = (a["r"] ?? "").prefix { $0.isLetter }
                    if !letters.isEmpty { column = letters.unicodeScalars.reduce(0) { $0 * 26 + Int($1.value) - 64 } - 1 }
                    type = a["t"] ?? ""; value = ""
                    isDate = Int(a["s"] ?? "").map { dates.indices.contains($0) && dates[$0] } ?? false
                }
            }, end: { tag, text in
                if tag == "v" || (tag == "t" && type == "inlineStr") { value += text }
                else if tag == "c" {
                    if type == "s" { value = Int(value).flatMap { strings.indices.contains($0) ? strings[$0] : nil } ?? "" }
                    else if type == "b" { value = value == "1" ? "TRUE" : "FALSE" }
                    else if isDate, type.isEmpty || type == "n", let n = Double(value), n > 0, n < 3_000_000 { value = day.string(from: Date(timeIntervalSince1970: (n - 25569) * 86400)) }
                    if column >= 0, column < 500 {
                        while row.count < column { row.append("") }
                        row.append(value)
                    }
                    column += 1
                } else if tag == "row", rows.count <= maxRows { rows.append(row) }
            })
            let t = table(title, rows)
            if !t.head.isEmpty { tables.append(t) }
        }
        guard !tables.isEmpty else { throw SignInError("\(name) has nothing in it that I can read.") }
        return Attachment(name: name, kind: "spreadsheet", tables: tables)
    }

    // MARK: Word and PowerPoint
    private static func word(_ data: Data, _ name: String) throws -> Attachment {
        Attachment(name: name, kind: "document", text: paragraphs(try Zip(data, name).file("word/document.xml")))
    }
    private static func slides(_ data: Data, _ name: String) throws -> Attachment {
        let zip = try Zip(data, name)
        var out = "", n = 1
        while let slide = zip.file("ppt/slides/slide\(n).xml") { out += "[Slide \(n)]\n\(paragraphs(slide))\n\n"; n += 1 }
        return Attachment(name: name, kind: "presentation, \(n - 1) slides", text: out)
    }
    private static func paragraphs(_ xml: Data?) -> String {
        var out = ""
        XML.walk(xml, start: { tag, _ in if tag == "w:tab" { out += "\t" } else if tag == "w:br" || tag == "a:br" { out += "\n" } },
                 end: { tag, text in
            if tag == "w:t" || tag == "a:t" { out += text }
            else if tag == "w:p" || tag == "a:p" { out += "\n" }
            else if tag == "w:tc" || tag == "a:tc" { if out.hasSuffix("\n") { out.removeLast() }; out += " | " }
            else if tag == "w:tr" || tag == "a:tr" { out += "\n" }
        })
        return out
    }
}

/// Word, Excel and PowerPoint files are ZIP folders of XML. This opens one file of it at a time.
private struct Zip {
    private var entries: [String: (offset: Int, packed: Int, size: Int, method: Int)] = [:]
    private let bytes: [UInt8]
    private static let maxFile = 80_000_000   // a tiny file can unpack into something enormous

    init(_ data: Data, _ name: String) throws {
        bytes = [UInt8](data)
        let broken = SignInError("\(name) could not be opened. It may be damaged or have a password.")
        guard bytes.count > 22, let end = stride(from: bytes.count - 22, through: max(0, bytes.count - 65_557), by: -1).first(where: { n32($0) == 0x06054b50 }) else { throw broken }
        var at = n32(end + 16)
        for _ in 0..<n16(end + 10) {
            guard at + 46 <= bytes.count, n32(at) == 0x02014b50 else { throw broken }
            let nameLength = n16(at + 28), next = at + 46 + nameLength + n16(at + 30) + n16(at + 32)
            guard next <= bytes.count else { throw broken }
            entries[String(decoding: bytes[(at + 46)..<(at + 46 + nameLength)], as: UTF8.self)] = (n32(at + 42), n32(at + 20), n32(at + 24), n16(at + 10))
            at = next
        }
    }
    private func n16(_ i: Int) -> Int { i >= 0 && i + 2 <= bytes.count ? Int(bytes[i]) | Int(bytes[i + 1]) << 8 : 0 }
    private func n32(_ i: Int) -> Int { n16(i) | n16(i + 2) << 16 }

    func file(_ name: String) -> Data? {
        guard let e = entries[name], e.size > 0, e.size <= Self.maxFile, n32(e.offset) == 0x04034b50 else { return nil }
        let start = e.offset + 30 + n16(e.offset + 26) + n16(e.offset + 28)
        guard e.packed > 0, start + e.packed <= bytes.count else { return nil }
        if e.method == 0 { return Data(bytes[start..<(start + e.packed)]) }
        guard e.method == 8 else { return nil }
        var out = [UInt8](repeating: 0, count: e.size)
        let wrote = bytes.withUnsafeBufferPointer { compression_decode_buffer(&out, e.size, $0.baseAddress! + start, e.packed, nil, COMPRESSION_ZLIB) }
        return wrote > 0 ? Data(out[0..<wrote]) : nil
    }
}

private final class XML: NSObject, XMLParserDelegate {
    private let start: (String, [String: String]) -> Void
    private let end: (String, String) -> Void
    private var text = ""
    private init(_ start: @escaping (String, [String: String]) -> Void, _ end: @escaping (String, String) -> Void) { self.start = start; self.end = end }

    static func walk(_ data: Data?, start: @escaping (String, [String: String]) -> Void, end: @escaping (String, String) -> Void = { _, _ in }) {
        guard let data else { return }
        let me = XML(start, end), parser = XMLParser(data: data)
        parser.shouldResolveExternalEntities = false
        parser.delegate = me
        parser.parse()
    }
    func parser(_: XMLParser, didStartElement name: String, namespaceURI _: String?, qualifiedName _: String?, attributes a: [String: String]) { text = ""; start(name, a) }
    func parser(_: XMLParser, foundCharacters s: String) { text += s }
    func parser(_: XMLParser, didEndElement name: String, namespaceURI _: String?, qualifiedName _: String?) { end(name, text); text = "" }
}

// MARK: Hallie's tools for them

/// Reading, searching and counting are done by code, so a number she gives is worked out, not guessed.
enum FileTools {
    private static func tool(_ name: String, _ about: String, _ fields: [(String, String)], needs: [String]) -> ToolInfo {
        var props: [String: any Sendable] = ["file": ["type": "string", "description": "The file's name. Leave out when there is only one."] as [String: any Sendable]]
        for (key, text) in fields { props[key] = ["type": "string", "description": text] as [String: any Sendable] }
        return ToolInfo(name: name, description: about, parameters: ["type": "object", "properties": props, "required": needs as [any Sendable]])
    }
    static func list(_ files: [Attachment]) -> [ToolInfo] {
        var out: [ToolInfo] = []
        if files.contains(where: { $0.text.count > 0 }) {
            out.append(tool("read_file", "Read one part of a file the user added.", [("part", "Which part, starting at 1.")], needs: ["part"]))
            out.append(tool("search_file", "Find words in the files the user added.", [("query", "The words to look for.")], needs: ["query"]))
        }
        if files.contains(where: { $0.parts > 1 }) {
            out.append(tool("summarize_file", "Read a whole long file and get notes on every part. Use for a summary or a question about all of it.", [], needs: []))
        }
        if files.contains(where: { !$0.tables.isEmpty }) {
            out.append(tool("table_math", "Exact math on a spreadsheet the user added. Always use it for totals, averages, counts, highest and lowest. Never add numbers up yourself.", [
                ("operation", "sum, average, median, min, max or count"), ("column", "The column to work on."), ("sheet", "The sheet's name, if there are several."),
                ("group_by", "Optional. A column to give one answer per value of."), ("where_column", "Optional. Only rows where this column…"),
                ("where_test", "is, contains, over or under"), ("where_value", "…this value."),
            ], needs: ["operation", "column"]))
        }
        if files.contains(where: { $0.image != nil }) {
            out.append(tool("look_at_photo", "Look again at a photo the user added earlier.", [("question", "What to find out from the photo.")], needs: ["question"]))
        }
        return out
    }
    static func pick(_ files: [Attachment], _ args: [String: Any], where fits: (Attachment) -> Bool = { _ in true }) -> Attachment? {
        let name = (args["file"] as? String ?? "").lowercased()
        let usable = files.filter(fits)
        return usable.last { $0.name.lowercased() == name } ?? usable.last { !name.isEmpty && $0.name.lowercased().contains(name) } ?? usable.last
    }
    static func read(_ files: [Attachment], _ args: [String: Any]) -> String {
        guard let f = pick(files, args, where: { !$0.text.isEmpty }) else { return "There is no file to read." }
        let n = min(max(1, Int("\(args["part"] ?? 1)") ?? 1), f.parts)
        return "\(f.name), part \(n) of \(f.parts):\n\(f.part(n))"
    }
    static func search(_ files: [Attachment], _ args: [String: Any]) -> String {
        let query = "\(args["query"] ?? "")".trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return "Say what to look for." }
        let one = args["file"] == nil ? files : pick(files, args).map { [$0] } ?? files
        var hits: [String] = [], total = 0
        for f in one {
            var from = f.text.startIndex
            while let r = f.text.range(of: query, options: [.caseInsensitive, .diacriticInsensitive], range: from..<f.text.endIndex) {
                total += 1
                if hits.count < 10 {
                    let a = f.text.index(r.lowerBound, offsetBy: -160, limitedBy: f.text.startIndex) ?? f.text.startIndex
                    let b = f.text.index(r.upperBound, offsetBy: 240, limitedBy: f.text.endIndex) ?? f.text.endIndex
                    let part = f.text.distance(from: f.text.startIndex, to: r.lowerBound) / Attachment.partSize + 1
                    hits.append("\(f.name), part \(part): …\(f.text[a..<b].replacingOccurrences(of: "\n", with: " "))…")
                }
                from = r.upperBound
            }
        }
        return hits.isEmpty ? "Those exact words are not in the files. Try fewer or different words." : "Found \(total) times.\n" + hits.joined(separator: "\n")
    }

    /// $1,200.50, (45) and 12% are numbers too.
    static func number(_ raw: String) -> Double? {
        var s = raw.trimmingCharacters(in: .whitespaces)
        let below = s.hasPrefix("(") && s.hasSuffix(")")
        s.removeAll { "$€£,%() \u{00A0}".contains($0) }
        guard let n = Double(s), n.isFinite else { return nil }
        return below ? -n : n
    }
    private static func column(_ t: FileTable, _ name: String) -> Int? {
        let n = name.trimmingCharacters(in: .whitespaces).lowercased()
        guard !n.isEmpty else { return nil }
        return t.head.firstIndex { $0.lowercased() == n } ?? t.head.firstIndex { $0.lowercased().contains(n) }
    }
    static func math(_ files: [Attachment], _ args: [String: Any]) -> String {
        func arg(_ key: String) -> String { args[key].map { "\($0)" } ?? "" }
        guard let f = pick(files, args, where: { !$0.tables.isEmpty }) else { return "There is no spreadsheet." }
        let sheet = arg("sheet").lowercased()
        guard let t = f.tables.first(where: { !sheet.isEmpty && $0.name.lowercased() == sheet }) ?? f.tables.first(where: { column($0, arg("column")) != nil }) ?? f.tables.first else { return "There is no spreadsheet." }
        func missing(_ name: String) -> String { "There is no column called \(name) in \(t.name). The columns are: \(t.head.joined(separator: ", "))." }
        guard let c = column(t, arg("column")) else { return missing(arg("column")) }
        let op = arg("operation").lowercased()
        guard ["sum", "average", "median", "min", "max", "count"].contains(op) else { return "The operation must be sum, average, median, min, max or count." }
        func cell(_ row: [String], _ i: Int) -> String { i < row.count ? row[i] : "" }

        var rows = t.rows, limits = ""
        if !arg("where_column").isEmpty {
            guard let w = column(t, arg("where_column")) else { return missing(arg("where_column")) }
            let want = arg("where_value"), test = arg("where_test").lowercased(), limit = number(want)
            if ["over", "under"].contains(test), limit == nil { return "\(want) is not a number." }
            rows = rows.filter { row in
                let v = cell(row, w)
                switch test {
                case "contains": return v.localizedCaseInsensitiveContains(want)
                case "over": return number(v).map { $0 > limit! } ?? false
                case "under": return number(v).map { $0 < limit! } ?? false
                default: return v.caseInsensitiveCompare(want) == .orderedSame || (limit != nil && number(v) == limit)
                }
            }
            limits = " where \(t.head[w]) \(test.isEmpty ? "is" : test) \(want)"
        }
        func work(_ rows: [[String]]) -> String {
            let filled = rows.map { cell($0, c) }.filter { !$0.isEmpty }
            if op == "count" { return "\(filled.count)" }
            let n = filled.compactMap(number).sorted()
            guard !n.isEmpty else { return "no numbers" }
            let sum = n.reduce(0, +)
            let answer: Double = switch op {
            case "sum": sum
            case "average": sum / Double(n.count)
            case "min": n[0]
            case "max": n[n.count - 1]
            default: n.count % 2 == 1 ? n[n.count / 2] : (n[n.count / 2 - 1] + n[n.count / 2]) / 2
            }
            let skipped = filled.count - n.count
            return answer.formatted(.number.precision(.fractionLength(0...4)).locale(Locale(identifier: "en_US"))) + " (from \(n.count) numbers\(skipped > 0 ? ", \(skipped) cells were not numbers" : ""))"
        }
        let title = "\(op) of \(t.head[c])\(limits), \(f.name), \(t.name)"
        guard !arg("group_by").isEmpty else { return "\(title): \(work(rows))" }
        guard let g = column(t, arg("group_by")) else { return missing(arg("group_by")) }
        let groups = Dictionary(grouping: rows) { cell($0, g) }.sorted { $0.value.count > $1.value.count }
        return "\(title), for each \(t.head[g]):\n" + groups.prefix(60).map { "\($0.key.isEmpty ? "(empty)" : $0.key): \(work($0.value))" }.joined(separator: "\n") + (groups.count > 60 ? "\n…and \(groups.count - 60) more" : "")
    }
}

/// The phone's camera.
struct CameraView: UIViewControllerRepresentable {
    let done: (Data?) -> Void
    func makeCoordinator() -> Coordinator { Coordinator(done) }
    func makeUIViewController(context: Context) -> UIImagePickerController {
        let c = UIImagePickerController()
        c.sourceType = .camera
        c.delegate = context.coordinator
        return c
    }
    func updateUIViewController(_: UIImagePickerController, context _: Context) {}

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        private let done: (Data?) -> Void
        init(_ done: @escaping (Data?) -> Void) { self.done = done }
        func imagePickerController(_: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            done((info[.originalImage] as? UIImage)?.jpegData(compressionQuality: 0.9))
        }
        func imagePickerControllerDidCancel(_: UIImagePickerController) { done(nil) }
    }
}
