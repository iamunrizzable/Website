import SwiftUI

/// Where a website address lives in the app.
@MainActor
final class Router: ObservableObject {
    enum Tab: Hashable { case home, chat, moderation, account }
    @Published var tab: Tab = .home
    @Published var stack: [String] = []

    /// Opens a site path. Returns false when it is not one of the app's own screens.
    @discardableResult
    func open(_ raw: String) -> Bool {
        let bare = raw.split(separator: "#", maxSplits: 1).first.map(String.init) ?? "/"
        let path = bare.count > 1 && bare.hasSuffix("/") ? String(bare.dropLast()) : bare
        if path == "/hallie/chat" || path == "/hallie/local" { tab = .chat; return true }
        if path.hasPrefix("/hallie/tiktok/moderation") { tab = .moderation; return true }
        if path.hasPrefix("/hallie/account") || path.hasPrefix("/hallie/login") || path.hasPrefix("/admin") { tab = .account; return true }
        // Files, sign-in callbacks, the writer and the game are not pages of the app.
        if path.contains(".") || ["/api", "/auth", "/hallie/writer", "/costa-city"].contains(where: { path.hasPrefix($0) }) { return false }
        tab = .home
        if path == "/" { stack = [] } else { stack.append(raw) }
        return true
    }

    /// Site links open in the app; everything else goes to the phone (Safari, Mail, Messages, other apps).
    func handle(_ url: URL) -> OpenURLAction.Result {
        guard let host = url.host?.lowercased(), host == "tjbmanagementinc.com" || host == "www.tjbmanagementinc.com" else { return .systemAction }
        let path = url.path.isEmpty ? "/" : url.path
        return open(path + (url.fragment.map { "#" + $0 } ?? "")) ? .handled : .systemAction
    }
    nonisolated static func url(_ address: String) -> URL? { URL(string: address, relativeTo: AdminSession.base)?.absoluteURL }
}

struct SitePage {
    struct Run { let text: String; let bold: Bool; let italic: Bool; let link: String?; let color: String?; let gradient: String? }
    struct TableRow { let header: Bool; let cells: [[Run]] }
    struct Block: Identifiable {
        let id: Int
        let kind: String
        let json: JSON
        let runs: [Run]
        let rows: [TableRow]
        let inner: [Block]
        /// This block's id when it is, or holds, the place a link points to.
        func holds(_ anchor: String) -> Bool { (kind == "anchor" && json.str("id") == anchor) || inner.contains { $0.holds(anchor) } }
    }
    let title: String
    let notice: String?
    let redirect: String?
    let backdrop: Backdrop
    let blocks: [Block]

    private static func runs(_ v: Any?) -> [Run] {
        (v as? [JSON] ?? []).map { Run(text: $0.str("t") ?? "", bold: $0["b"] != nil, italic: $0["i"] != nil, link: $0.str("u"), color: $0.str("c"), gradient: $0.str("g")) }
    }
    init(_ j: JSON) {
        title = j.str("title") ?? ""
        notice = j.str("notice")
        redirect = j.str("redirect")
        let bg = j["bg"] as? JSON
        backdrop = bg.map { Backdrop(src: $0.str("src") ?? Backdrop.mark.src, opacity: $0.num("o") ?? 1, photo: $0["photo"] != nil) } ?? .mark
        blocks = Self.blocks(j["blocks"])
    }
    private static func blocks(_ v: Any?) -> [Block] {
        (v as? [JSON] ?? []).enumerated().map { i, b in
            let rows = (b["rows"] as? [JSON] ?? []).map { r in
                TableRow(header: r.num("h") == 1, cells: (r["c"] as? [Any] ?? []).map { Self.runs($0) })
            }
            return Block(id: i, kind: b.str("k") ?? "", json: b, runs: Self.runs(b["r"]), rows: rows, inner: blocks(b["blocks"]))
        }
    }

    /// The site's words in the site's own colors and gradients.
    static func text(_ runs: [Run], current: String) -> Text {
        var out = Text(verbatim: "")
        for r in runs {
            var piece = AttributedString(r.text)
            var intent: InlinePresentationIntent = []
            if r.bold { intent.insert(.stronglyEmphasized) }
            if r.italic { intent.insert(.emphasized) }
            if !intent.isEmpty { piece.inlinePresentationIntent = intent }
            let gradient = Theme.cssGradient(r.gradient)
            let color = Theme.css(r.color) ?? Theme.lilac
            if let l = r.link {
                piece.link = Router.url(l.hasPrefix("#") ? current + l : l)
                // A link cannot hold a gradient, so it takes the gradient's middle color.
                let stops = (r.gradient ?? "").split(separator: ",").map(String.init)
                piece.foregroundColor = stops.isEmpty ? color : Theme.css(stops[stops.count / 2])
                if gradient == nil { piece.underlineStyle = .single }
                out = out + Text(piece)
            } else if let gradient {
                out = out + Text(piece).foregroundStyle(gradient)
            } else {
                out = out + Text(piece).foregroundStyle(color)
            }
        }
        return out
    }
}

/// One website page, drawn with native views from the site's own content.
struct SitePageView: View {
    @Environment(\.resumes) private var resumes
    let address: String
    @EnvironmentObject private var router: Router
    @State private var page: SitePage?
    @State private var error = ""
    @State private var seen = 0

    private var path: String { address.split(separator: "#", maxSplits: 1).first.map(String.init) ?? "/" }
    private var fragment: String? { address.contains("#") ? address.split(separator: "#", maxSplits: 1).last.map(String.init) : nil }

    var body: some View {
        if path == "/system/status" { StatusView() } else { content }
    }

    private var content: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 14) {
                    if let page {
                        ForEach(page.blocks) { BlockView(block: $0, current: path) }
                    } else if !error.isEmpty {
                        Note(error, Theme.warn)
                        Button("Try again") { Task { await load() } }.buttonStyle(SiteButton())
                    } else { ProgressView().frame(maxWidth: .infinity).padding(.top, 80) }
                }
                .frame(maxWidth: 720, alignment: .leading).padding()
                .frame(maxWidth: .infinity)
            }
            .refreshable { await load() }
            .task(id: resumes) {
                if page == nil || seen != resumes { seen = resumes; await load() }
                if let fragment { jump(fragment, proxy) }
            }
            // A link to a section of this same page scrolls instead of opening it again.
            .environment(\.openURL, OpenURLAction { url in
                if let f = url.fragment, url.path == path, page?.blocks.contains(where: { $0.holds(f) }) == true { jump(f, proxy); return .handled }
                return router.handle(url)
            })
        }
        .background(SiteBackground(backdrop: page?.backdrop ?? .mark))
        .navigationTitle(page?.title ?? "").navigationBarTitleDisplayMode(.inline)
    }

    private func jump(_ id: String, _ proxy: ScrollViewProxy) {
        guard let block = page?.blocks.first(where: { $0.holds(id) }) else { return }
        withAnimation { proxy.scrollTo(block.id, anchor: .top) }
    }

    private func load() async {
        error = ""
        var target = path
        for _ in 0..<3 {
            let r = await SiteAPI.call("api/app/page", query: ["path": target])
            if let e = r.error { error = e; return }
            let p = SitePage(r.json)
            guard let to = p.redirect else { page = p; return }
            target = to
        }
        error = "This page could not be opened."
    }
}

private struct BlockView: View {
    let block: SitePage.Block
    let current: String
    @Environment(\.openURL) private var openURL

    private var centered: Bool { block.json["ce"] != nil }
    private func words(_ size: Double, _ weight: Font.Weight = .regular) -> some View {
        SitePage.text(block.runs, current: current)
            .font(Theme.font(block.json.num("z") ?? size, weight))
            .textCase(block.json["up"] == nil ? nil : .uppercase)
            .multilineTextAlignment(centered ? .center : .leading).lineSpacing(5)
            .fixedSize(horizontal: false, vertical: true)
    }

    var body: some View {
        switch block.kind {
        case "h": heading
        case "p": paragraph
        case "li":
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(block.json.num("n").map { "\(Int($0))." } ?? "•").foregroundStyle(marker)
                words(16).textSelection(.enabled)
            }.frame(maxWidth: .infinity, alignment: .leading)
        case "card": card
        case "box":
            VStack(alignment: .leading, spacing: 14) { ForEach(block.inner) { BlockView(block: $0, current: current) } }
                .padding(20).frame(maxWidth: .infinity)
                .modifier(CssBox(box: block.json["box"] as? JSON))
        case "grid":
            LazyVGrid(columns: [GridItem(.adaptive(minimum: block.json.num("min") ?? 260), spacing: 20, alignment: .top)], spacing: 20) {
                ForEach(block.inner) { BlockView(block: $0, current: current) }
            }.padding(.vertical, 8)
        case "img": picture(block.json.str("src"), alt: block.json.str("alt") ?? "", width: block.json.num("w"))
        case "media":
            if let u = block.json.str("u").flatMap({ Router.url($0) }) { Link(block.json.str("title") ?? "Open", destination: u).buttonStyle(SiteButton()) }
        case "table":
            VStack(alignment: .leading, spacing: 8) {
                ForEach(block.rows.indices, id: \.self) { i in
                    let row = block.rows[i]
                    HStack(alignment: .top, spacing: 10) {
                        ForEach(row.cells.indices, id: \.self) { c in
                            SitePage.text(row.cells[c], current: current).fontWeight(row.header ? .bold : .regular)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                    Divider().overlay(Theme.line)
                }
            }.font(.footnote)
        case "hr": Divider().overlay(Theme.line)
        default: Color.clear.frame(height: 0)   // an anchor: a place links scroll to
        }
    }

    /// The site's list dots: pink, orange, gold, teal, and again.
    private var marker: Color {
        let i = Int(block.json.num("n") ?? block.json.num("m") ?? 1)
        return [Theme.hex(0x14e0c4), Theme.hex(0xff2e93), Theme.hex(0xff8a3d), Theme.hex(0xffb347)][i % 4]
    }
    private var heading: some View {
        let level = Int(block.json.num("l") ?? 2)
        let sizes: [Double] = [32, 24, 19, 16, 13, 11]
        return words(sizes[min(max(level, 1), 6) - 1], .bold)
            .kerning(level == 1 ? 1.3 : 0)
            .shadow(color: Theme.hex(0xff2e93).opacity(level == 1 ? 0.55 : level == 2 ? 0.35 : 0), radius: 7)
            .frame(maxWidth: .infinity, alignment: centered ? .center : .leading)
            .padding(.top, level == 1 ? 16 : 12).accessibilityAddTraits(.isHeader)
    }
    @ViewBuilder private var paragraph: some View {
        if let box = block.json["box"] as? JSON {
            words(16, .bold).padding(.horizontal, 16).padding(.vertical, 6)
                .modifier(CssBox(box: box))
                .frame(maxWidth: .infinity, alignment: centered ? .center : .leading)
        } else {
            words(16).textSelection(.enabled).frame(maxWidth: .infinity, alignment: centered ? .center : .leading)
        }
    }

    // MARK: Cards and buttons
    private func label(_ key: String, _ style: String, _ size: Double, _ weight: Font.Weight) -> some View {
        let s = block.json[style] as? JSON ?? [:]
        let fill = Theme.cssGradient(s.str("g")).map { AnyShapeStyle($0) } ?? AnyShapeStyle(Theme.css(s.str("c")) ?? Theme.lilac)
        return Text(block.json.str(key) ?? "").font(Theme.font(s.num("z") ?? size, weight))
            .textCase(s["up"] == nil ? nil : .uppercase)
            .multilineTextAlignment(s["ce"] == nil ? .leading : .center).lineSpacing(3)
            .foregroundStyle(fill).fixedSize(horizontal: false, vertical: true)
    }
    private func filled(_ key: String) -> Bool { !(block.json.str(key) ?? "").isEmpty }
    private var card: some View {
        let mid = (block.json["ts"] as? JSON)?["ce"] != nil
        return Button {
            if let u = block.json.str("u").flatMap({ Router.url($0.hasPrefix("#") ? current + $0 : $0) }) { openURL(u) }
        } label: {
            Group {
                if block.json["row"] != nil {
                    HStack(spacing: 10) {
                        if filled("icon") { Text(block.json.str("icon") ?? "").font(Theme.font(18)).accessibilityHidden(true) }
                        label("title", "ts", 16, .bold)
                    }.padding(.vertical, 6)
                } else {
                    VStack(alignment: mid ? .center : .leading, spacing: 10) {
                        if let src = block.json.str("src") { picture(src, alt: block.json.str("title") ?? "", width: nil) }
                        if filled("icon") { Text(block.json.str("icon") ?? "").font(Theme.font(32)).accessibilityHidden(true) }
                        label("title", "ts", 16, .bold)
                        if filled("desc") { label("desc", "descs", 13, .regular) }
                        if filled("link") { label("link", "links", 12, .semibold).kerning(0.5) }
                    }
                    .padding(.horizontal, 24).padding(.vertical, filled("desc") ? 28 : 20)
                }
            }
            .frame(maxWidth: .infinity, alignment: mid ? .center : .leading)
            .modifier(CssBox(box: block.json["box"] as? JSON, glow: true))
            .contentShape(Rectangle())
        }.buttonStyle(.plain)
    }

    @ViewBuilder private func picture(_ src: String?, alt: String, width: Double?) -> some View {
        if let src {
            SiteImage(src: src) { image, failed in
                if let image { image.resizable().scaledToFit() }
                else if failed { Text(alt).font(.footnote).foregroundStyle(Theme.dim) }
                else { ProgressView() }
            }
            .frame(maxWidth: width ?? .infinity, maxHeight: 480)
            .clipShape(RoundedRectangle(cornerRadius: width == nil ? 12 : 0))
            .frame(maxWidth: .infinity)
            .accessibilityLabel(alt)
        }
    }
}

/// A background, border and corners as the site's CSS gives them, with the cards' purple glow.
private struct CssBox: ViewModifier {
    let box: JSON?
    var glow = false
    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: box?.num("rad") ?? 0)
        let fill = Theme.cssGradient(box?.str("bgg"), diagonal: true).map { AnyShapeStyle($0) } ?? AnyShapeStyle(Theme.css(box?.str("bg")) ?? .clear)
        return content
            .background(fill, in: shape)
            .overlay(shape.stroke(Theme.css(box?.str("bd")) ?? .clear, lineWidth: box?.num("bw") ?? 0))
            .background { if glow, box != nil { shape.stroke(Theme.purple.opacity(0.35), lineWidth: 3).blur(radius: 9) } }
    }
}

/// The website's System Status page, live from the same address.
struct StatusView: View {
    @Environment(\.resumes) private var resumes
    @State private var data: JSON?
    @State private var error = ""

    private func color(_ s: String) -> Color {
        ["operational": Theme.good, "degraded": Theme.warn, "down": Theme.bad][s] ?? Theme.dim
    }
    private func label(_ s: String) -> String { ["operational": "Available", "degraded": "Degraded", "down": "Down"][s] ?? s }
    private var checked: String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let n = data?["checkedAt"] as? NSNumber { return Date(timeIntervalSince1970: n.doubleValue / 1000).formatted() }
        return (data?.str("checkedAt")).flatMap { f.date(from: $0) }?.formatted() ?? ""
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text("System Status").siteTitle()
                Note("Live status for TJB Management Inc.'s tools and services.")
                if !error.isEmpty { Note("Couldn't load status: \(error)", Theme.warn) }
                else if data == nil { Note("Checking…", Theme.dim) }
                else {
                    Note("Last checked \(checked)", Theme.dim)
                    let services = data?["services"] as? [JSON] ?? []
                    ForEach(services.indices, id: \.self) { i in
                        let s = services[i]
                        let state = s.str("status") ?? ""
                        HStack(alignment: .top) {
                            Text(s.str("name") ?? "").foregroundStyle(Theme.pink)
                            Spacer()
                            VStack(alignment: .trailing, spacing: 4) {
                                Text(s.str("label") ?? label(state)).font(.caption.bold()).foregroundStyle(color(state))
                                    .padding(.horizontal, 12).padding(.vertical, 4)
                                    .background(color(state).opacity(0.13), in: Capsule())
                                    .overlay(Capsule().stroke(color(state)))
                                if let d = s.str("detail"), !d.isEmpty { Text(d).font(.caption).foregroundStyle(Theme.dim) }
                            }
                        }
                        Divider().overlay(Theme.line)
                    }
                }
                Text("© 2026 TJB Management Inc. All rights reserved.").font(.caption).foregroundStyle(Theme.dim)
            }
            .frame(maxWidth: 720, alignment: .leading).padding().frame(maxWidth: .infinity)
        }
        .background(SiteBackground())
        .refreshable { await load() }
        .task(id: resumes) { await load() }
    }
    private func load() async {
        let r = await SiteAPI.call("api/status", timeout: 30)
        if let e = r.error { error = e } else { error = ""; data = r.json }
    }
}

struct HomeView: View {
    @EnvironmentObject private var router: Router
    var body: some View {
        NavigationStack(path: $router.stack) {
            SitePageView(address: "/").toolbar { SiteMenuItem() }
                .navigationDestination(for: String.self) { SitePageView(address: $0).toolbar { SiteMenuItem() } }
        }
        .environment(\.openURL, OpenURLAction { router.handle($0) })
    }
}
