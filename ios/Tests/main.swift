// Runs the app's file reader (Hallie/Files.swift) on a Mac against real files. See ios-build.yml.
import UIKit

setvbuf(stdout, nil, _IONBF, 0)   // a crash still shows what came before it
signal(SIGSEGV) { _ in
    var at = [UnsafeMutableRawPointer?](repeating: nil, count: 60)
    backtrace_symbols_fd(&at, backtrace(&at, 60), 1)
    signal(SIGSEGV, SIG_DFL); raise(SIGSEGV)
}

struct SignInError: LocalizedError { let text: String; init(_ t: String) { text = t }; var errorDescription: String? { text } }
struct ToolInfo: Sendable { let name: String, description: String; let parameters: [String: any Sendable] }

var failed = 0
func check(_ name: String, _ good: Bool, _ got: Any = "") {
    if !good { failed += 1 }
    print(good ? "ok   \(name)" : "error: FAIL \(name): \(String("\(got)".prefix(400)))")
}
func open(_ name: String) throws -> Attachment { try FileReader.read(URL(fileURLWithPath: CommandLine.arguments[1] + "/" + name)) }
func refuses(_ name: String, _ data: Data, _ file: String) {
    do { let a = try FileReader.read(data, name: file); check(name, false, a.text) } catch { check(name, true) }
}

let book = try open("sales.xlsx")
check("excel sheets", book.tables.map(\.name) == ["Sales", "Staff"], book.tables.map(\.name))
check("excel columns under a title row", book.tables[0].head == ["Date", "Region", "Item", "Total"], book.tables[0].head)
check("excel dates", book.tables[0].rows[1][0] == "2026-01-02", book.tables[0].rows[1])
func math(_ a: [String: Any]) -> String { FileTools.math([book], a) }
check("sum", math(["operation": "sum", "column": "Total"]).contains("56,062.5 (from 300 numbers, 1 cells were not numbers)"), math(["operation": "sum", "column": "Total"]))
check("average", math(["operation": "average", "column": "hours"]).contains("37.75"), math(["operation": "average", "column": "hours"]))
check("max", math(["operation": "max", "column": "Total"]).contains("373.75"))
check("filter", math(["operation": "count", "column": "Item", "where_column": "Region", "where_test": "is", "where_value": "west"]).hasSuffix(": 151"), math(["operation": "count", "column": "Item", "where_column": "Region", "where_test": "is", "where_value": "west"]))
check("over", math(["operation": "count", "column": "Item", "where_column": "Total", "where_test": "over", "where_value": "370"]).hasSuffix(": 3"), math(["operation": "count", "column": "Item", "where_column": "Total", "where_test": "over", "where_value": "370"]))
check("groups", math(["operation": "sum", "column": "Total", "group_by": "Region"]).contains("East: 27,937.5"), math(["operation": "sum", "column": "Total", "group_by": "Region"]))
check("wrong column says which exist", math(["operation": "sum", "column": "Profit"]).contains("Date, Region"))

let word = try open("contract.docx")
check("word", word.text.contains("The rent is $2,400 & due on the 1st.") && word.text.contains("Ana | 555"), word.text)
let deck = try open("deck.pptx")
check("powerpoint", deck.text.contains("[Slide 2]\nSecond idea"), deck.text)

let csv = try FileReader.read(Data("Name;Pay\n\"Lee; Jo\";\"$1,200.50\"\nKim;(200)\n".utf8), name: "pay.csv")
check("csv with ; and quotes", csv.tables[0].rows.first == ["Lee; Jo", "$1,200.50"], csv.tables)
check("money and negatives", FileTools.math([csv], ["operation": "sum", "column": "Pay"]).contains("1,000.5"), FileTools.math([csv], ["operation": "sum", "column": "Pay"]))
let page = try FileReader.read(Data("<html><head><title>x</title></head><script>bad()</script><p>Hello &amp; bye</p></html>".utf8), name: "a.html")
check("web page", page.text.contains("Hello & bye") && !page.text.contains("bad"), page.text)

// A PDF with one normal page and one that is only a picture of words.
let sheet = CGRect(x: 0, y: 0, width: 612, height: 792)
func write(_ s: String) { (s as NSString).draw(at: CGPoint(x: 60, y: 100), withAttributes: [.font: UIFont.systemFont(ofSize: 30), .foregroundColor: UIColor.black]) }
let scan = UIGraphicsImageRenderer(size: sheet.size).image { c in UIColor.white.setFill(); c.fill(sheet); write("Invoice number 48213") }
let pdf = UIGraphicsPDFRenderer(bounds: sheet).pdfData { c in
    c.beginPage(); write("This page has real words in it.")
    c.beginPage(); scan.draw(in: sheet)
}
let both = try FileReader.read(pdf, name: "a.pdf")
check("pdf words", both.text.contains("[Page 1]") && both.text.contains("real words"), both.text)
check("pdf scan", both.text.contains("[Page 2]") && both.text.contains("48213"), both.text)
let photo = try FileReader.read(scan.pngData()!, name: "Photo")
check("photo words", photo.text.contains("48213") && photo.image != nil, photo.text)

let long = Attachment(name: "long.txt", kind: "text", text: String(repeating: "a", count: 7000) + " The zebra is here.")
check("parts", long.parts == 2 && FileTools.read([long], ["part": 2]).contains("zebra") && FileTools.read([long], ["part": "99"]).contains("part 2 of 2"))
check("search says which part", FileTools.search([long], ["query": "ZEBRA"]).contains("part 2"), FileTools.search([long], ["query": "ZEBRA"]))

refuses("unknown binary", Data([1, 0, 2, 0, 3, 0, 9, 9]), "x.bin")
refuses("empty file", Data(), "x.txt")
refuses("old word file", Data([1, 2]), "x.doc")
let good = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1] + "/sales.xlsx"))
refuses("half a spreadsheet", good.prefix(good.count / 2), "x.xlsx")
for i in stride(from: 0, to: good.count, by: 37) { var b = good; b[i] = 0xFF; _ = try? FileReader.read(b, name: "x.xlsx") }   // damaged files must not crash
check("damaged files do not crash", true)
await mailTests()
print(failed == 0 ? "ALL PASSED" : "\(failed) FAILED")
exit(failed == 0 ? 0 : 1)
