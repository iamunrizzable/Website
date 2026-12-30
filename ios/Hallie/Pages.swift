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
    static func url(_ address: String) -> URL? { URL(string: address, relativeTo: AdminSession.base)?.absoluteURL }
}

struct SitePage {
    struct Run { let text: String; let bold: Bool; let italic: Bool; let link: String? }
    struct TableRow { let header: Bool; let cells: [[Run]] }
    struct Block: Identifiable {
        let id: Int
        let kind: String
        let json: JSON
        let runs: [Run]
        let rows: [TableRow]
    }
    let title: String
    let notice: String?
    let redirect: String?
    let blocks: [Block]

    private static func runs(_ v: Any?) -> [Run] {
        (v as? [JSON] ?? []).map { Run(text: $0.str("t") ?? "", bold: $0["b"] != nil, italic: $0["i"] != nil, link: $0.str("u")) }
    }
    init(_ j: JSON) {
        title = j.str("title") ?? ""
        notice = j.str("notice")
        redirect = j.str("redirect")
        blocks = (j["blocks"] as? [JSON] ?? []).enumerated().map { i, b in
            let rows = (b["rows"] as? [JSON] ?? []).map { r in
                TableRow(header: r.num("h") == 1, cells: (r["c"] as? [Any] ?? []).map { Self.runs($0) })
            }
            return Block(id: i, kind: b.str("k") ?? "", json: b, runs: Self.runs(b["r"]), rows: rows)
        }
    }

    static func attributed(_ runs: [Run], current: String) -> AttributedString {
        var out = AttributedString()
        for r in runs {
            var piece = AttributedString(r.text)
            var intent: InlinePresentationIntent = []
            if r.bold { intent.insert(.stronglyEmphasized) }
            if r.italic { intent.insert(.emphasized) }
            if !intent.isEmpty { piece.inlinePresentationIntent = intent }
            if let l = r.link {
                piece.link = Router.url(l.hasPrefix("#") ? current + l : l)
                piece.foregroundColor = Theme.pink
            }
            out += piece
        }
        return out
    }
}

/// One website page, drawn with native views from the site's own content.
struct SitePageView: View {
    let address: String
    @EnvironmentObject private var router: Router
    @State private var page: SitePage?
    @State private var error = ""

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
                        Button("Try again") { Task { await load() } }
                    } else { ProgressView().frame(maxWidth: .infinity).padding(.top, 80) }
                }
                .frame(maxWidth: 720, alignment: .leading).padding()
                .frame(maxWidth: .infinity)
            }
            .refreshable { await load() }
            .task { if page == nil { await load() }; if let fragment { jump(fragment, proxy) } }
            // A link to a section of this same page scrolls instead of opening it again.
            .environment(\.openURL, OpenURLAction { url in
                if let f = url.fragment, url.path == path, page?.blocks.contains(where: { $0.json.str("id") == f }) == true { jump(f, proxy); return .handled }
                return router.handle(url)
            })
        }
        .navigationTitle(page?.title ?? "").navigationBarTitleDisplayMode(.inline)
    }

    private func jump(_ id: String, _ proxy: ScrollViewProxy) {
        guard let block = page?.blocks.first(where: { $0.kind == "anchor" && $0.json.str("id") == id }) else { return }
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

    private var text: Text { Text(SitePage.attributed(block.runs, current: current)) }

    var body: some View {
        switch block.kind {
        case "h":
            let level = Int(block.json.num("l") ?? 2)
            text.font(level == 1 ? .largeTitle.bold() : level == 2 ? .title2.bold() : .headline)
                .foregroundStyle(level == 1 ? Theme.title : Theme.heading)
                .padding(.top, level == 1 ? 0 : 10).accessibilityAddTraits(.isHeader)
        case "p": text.foregroundStyle(Theme.cyan).textSelection(.enabled)
        case "li":
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(block.json.num("n").map { "\(Int($0))." } ?? "•").foregroundStyle(Theme.purple)
                text.foregroundStyle(Theme.cyan).textSelection(.enabled)
            }
        case "card": card
        case "img": picture(block.json.str("src"), alt: block.json.str("alt") ?? "")
        case "media":
            if let u = block.json.str("u").flatMap({ Router.url($0) }) { Link(block.json.str("title") ?? "Open", destination: u) }
        case "table":
            VStack(alignment: .leading, spacing: 8) {
                ForEach(block.rows.indices, id: \.self) { i in
                    let row = block.rows[i]
                    HStack(alignment: .top, spacing: 10) {
                        ForEach(row.cells.indices, id: \.self) { c in
                            Text(SitePage.attributed(row.cells[c], current: current)).fontWeight(row.header ? .bold : .regular)
                                .foregroundStyle(row.header ? Theme.title : Theme.cyan).frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                    Divider().overlay(Theme.line)
                }
            }.font(.footnote)
        case "hr": Divider().overlay(Theme.line)
        default: Color.clear.frame(height: 0)   // an anchor: a place links scroll to
        }
    }

    private var card: some View {
        Button {
            if let u = block.json.str("u").flatMap({ Router.url($0.hasPrefix("#") ? current + $0 : $0) }) { openURL(u) }
        } label: {
            VStack(alignment: .leading, spacing: 8) {
                if let src = block.json.str("src") { picture(src, alt: block.json.str("title") ?? "") }
                HStack(alignment: .top, spacing: 10) {
                    if let icon = block.json.str("icon"), !icon.isEmpty { Text(icon).accessibilityHidden(true) }
                    VStack(alignment: .leading, spacing: 4) {
                        Text(block.json.str("title") ?? "").fontWeight(.semibold).foregroundStyle(Theme.pink)
                        if let d = block.json.str("desc"), !d.isEmpty { Text(d).font(.footnote).foregroundStyle(Theme.cyan) }
                        if let l = block.json.str("link"), !l.isEmpty { Text(l).font(.footnote.weight(.semibold)).foregroundStyle(Theme.title) }
                    }
                    Spacer(minLength: 0)
                }
            }
            .multilineTextAlignment(.leading).padding(16).frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.purple.opacity(0.3)))
        }.buttonStyle(.plain)
    }

    @ViewBuilder private func picture(_ src: String?, alt: String) -> some View {
        if let url = src.flatMap({ Router.url($0) }) {
            AsyncImage(url: url) { phase in
                if let image = phase.image { image.resizable().scaledToFit() }
                else if phase.error != nil { Text(alt).font(.footnote).foregroundStyle(Theme.dim) }
                else { ProgressView() }
            }
            .frame(maxWidth: .infinity, maxHeight: 420)
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .accessibilityLabel(alt)
        }
    }
}

/// The website's System Status page, live from the same address.
struct StatusView: View {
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
                Text("System Status").font(.largeTitle.bold()).foregroundStyle(Theme.title)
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
        .refreshable { await load() }
        .task { await load() }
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
            SitePageView(address: "/")
                .toolbar { menu }
                .navigationDestination(for: String.self) { SitePageView(address: $0).toolbar { menu } }
        }
        .environment(\.openURL, OpenURLAction { router.handle($0) })
    }
    private var menu: some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            Menu {
                ForEach([("Home", "/"), ("Tyler", "/tyler"), ("Hallie™", "/hallie"), ("Newsletters", "/news"), ("Creator Networks", "/agencies"),
                         ("System Status", "/system/status"), ("Legal", "/legal"), ("TJB ACCOUNT USER LOGIN", "/hallie/account"),
                         ("Log in as a TJB Administrator", "/admin/login")], id: \.1) { name, path in
                    Button(name) { router.open(path) }
                }
            } label: { Label("Menu", systemImage: "line.3.horizontal") }
        }
    }
}
