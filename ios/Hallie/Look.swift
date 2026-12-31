import SwiftUI

/// The website's look: its gradients, backgrounds, menu and headings (app/globals.css and each page.css).
extension Theme {
    static let navy = hex(0x0f172a)
    static let ice = hex(0xa5f3fc)
    static let sunset = LinearGradient(colors: [hex(0xff2e93), hex(0xff8a3d), hex(0xffb347)], startPoint: .leading, endPoint: .trailing)
    static let toggle = LinearGradient(colors: [hex(0xa855f7), hex(0xec4899)], startPoint: .topLeading, endPoint: .bottomTrailing)

    /// rrggbbaa, as sent by the site.
    static func css(_ s: String?) -> Color? {
        guard let s, s.count == 8, let v = UInt32(s, radix: 16) else { return nil }
        return hex(v >> 8).opacity(Double(v & 255) / 255)
    }
    static func cssGradient(_ s: String?, diagonal: Bool = false) -> LinearGradient? {
        let colors = (s ?? "").split(separator: ",").compactMap { css(String($0)) }
        guard colors.count > 1 else { return nil }
        return LinearGradient(colors: colors, startPoint: diagonal ? .topLeading : .leading, endPoint: diagonal ? .bottomTrailing : .trailing)
    }
    /// The site's pixel size, growing with the phone's text size setting.
    @MainActor static func font(_ size: Double, _ weight: Font.Weight = .regular) -> Font {
        .system(size: UIFontMetrics.default.scaledValue(for: size), weight: weight)
    }
}

extension View {
    /// The site's h1: capitals in the sunset gradient, with the pink glow.
    func siteTitle(_ size: Double = 32) -> some View {
        self.font(Theme.font(size, .bold)).textCase(.uppercase).kerning(size * 0.04)
            .foregroundStyle(Theme.sunset)
            .shadow(color: Theme.hex(0xff2e93).opacity(0.55), radius: 7)
            .accessibilityAddTraits(.isHeader)
    }
}

/// A picture from the site. The ones built into the app show at once, the rest are loaded.
struct SiteImage<Content: View>: View {
    let src: String
    @ViewBuilder let content: (Image?, Bool) -> Content   // the picture, and whether it failed
    var body: some View {
        if let file = src.split(separator: "/").last.map(String.init), let built = UIImage(named: file) {
            content(Image(uiImage: built), false)
        } else {
            AsyncImage(url: Router.url(src)) { phase in content(phase.image, phase.error != nil) }
        }
    }
}

struct Backdrop: Equatable {
    var src: String
    var opacity: Double
    var photo: Bool
    static let mark = Backdrop(src: "/bg-main.jpeg", opacity: 0.2, photo: false)
    static let hallie = Backdrop(src: "/bg-hallie.png", opacity: 1, photo: true)
}

/// Navy canvas, the page's picture, and the sunset glow.
struct SiteBackground: View {
    var backdrop: Backdrop = .mark
    var body: some View {
        ZStack {
            Theme.navy
            picture
            if backdrop.photo {
                LinearGradient(stops: [.init(color: Theme.navy, location: 0), .init(color: Theme.navy, location: 0.08),
                                       .init(color: Theme.navy.opacity(0.55), location: 0.2), .init(color: Theme.navy.opacity(0.55), location: 0.8),
                                       .init(color: Theme.navy, location: 0.92), .init(color: Theme.navy, location: 1)],
                               startPoint: .top, endPoint: .bottom)
            }
            GeometryReader { g in
                glow(0xff8a3d, 0.38, g.size, 1.2, 0.45, 0.5, 0.98)
                glow(0xff2e93, 0.30, g.size, 0.9, 0.40, 0.2, 0.96)
                glow(0x7b2ff7, 0.30, g.size, 1.0, 0.40, 0.5, -0.05)
            }
        }
        .compositingGroup().ignoresSafeArea().allowsHitTesting(false).accessibilityHidden(true)
    }
    private var picture: some View {
        Color.clear
            .overlay(alignment: backdrop.photo ? .top : .center) {
                SiteImage(src: backdrop.src) { image, _ in
                    if let image { image.resizable().scaledToFill() }
                }
            }
            .clipped()
            .opacity(backdrop.opacity)
            .blendMode(backdrop.photo ? .normal : .lighten)
    }
    /// CSS radial-gradient(ellipse w h at x y, color, transparent 70%).
    private func glow(_ color: UInt32, _ opacity: Double, _ size: CGSize, _ w: Double, _ h: Double, _ x: Double, _ y: Double) -> some View {
        EllipticalGradient(colors: [Theme.hex(color).opacity(opacity), Theme.hex(color).opacity(0)], center: .center, startRadiusFraction: 0, endRadiusFraction: 0.35)
            .frame(width: size.width * w * 2, height: size.height * h * 2)
            .position(x: size.width * x, y: size.height * y)
    }
}

/// The ☰ Menu every page of the site has.
struct SiteMenu: View {
    @EnvironmentObject private var router: Router
    private let items = [("Home", "/"), ("Tyler", "/tyler"), ("Hallie™", "/hallie"), ("Newsletters", "/news"), ("Creator Networks", "/agencies"),
                         ("System Status", "/system/status"), ("Legal", "/legal"), ("TJB ACCOUNT USER LOGIN", "/hallie/account"),
                         ("Log in as a TJB Administrator", "/admin/login")]
    var body: some View {
        Menu {
            ForEach(items, id: \.1) { item in Button(item.0) { router.open(item.1) } }
        } label: {
            Text("☰ Menu").font(.system(size: 16, weight: .bold)).foregroundStyle(Theme.ice)
                .padding(.horizontal, 14).padding(.vertical, 8)
                .background(Theme.purple, in: RoundedRectangle(cornerRadius: 8))
        }
        .accessibilityLabel("Menu")
    }
}

/// The menu in the top bar. iOS 26 draws its own glass bubble around bar buttons, which put a second
/// shape around ours, so it is turned off here.
struct SiteMenuItem: ToolbarContent {
    var body: some ToolbarContent {
        if #available(iOS 26.0, *) {
            ToolbarItem(placement: .topBarTrailing) { SiteMenu() }.sharedBackgroundVisibility(.hidden)
        } else {
            ToolbarItem(placement: .topBarTrailing) { SiteMenu() }
        }
    }
}

/// Takes one comment off a list of comments to hide.
struct RemoveButton: View {
    let who: String
    let tap: () -> Void
    @Environment(\.isEnabled) private var enabled
    var body: some View {
        Button(action: tap) {
            Image(systemName: "xmark").font(.system(size: 15, weight: .heavy)).foregroundStyle(Theme.title).frame(width: 44, height: 44)
                .background(Theme.purple.opacity(0.3), in: RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).stroke(Theme.purple.opacity(0.5)))
        }.buttonStyle(.plain).opacity(enabled ? 1 : 0.5).accessibilityLabel("Leave the comment from \(who) up")
    }
}

/// Every smaller action in the app, so none of them shows as plain text. Red when it removes something.
struct SiteButton: ButtonStyle {
    var wide = false
    func makeBody(configuration: Configuration) -> some View { Face(configuration: configuration, wide: wide) }

    private struct Face: View {
        let configuration: Configuration
        let wide: Bool
        @Environment(\.isEnabled) private var enabled
        var body: some View {
            let color = configuration.role == .destructive ? Theme.bad : Theme.purple
            configuration.label.font(Theme.font(wide ? 16 : 15, .semibold)).foregroundStyle(Theme.title)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 14).padding(.vertical, 8)
                .frame(maxWidth: wide ? .infinity : nil, minHeight: 44)
                .background(color.opacity(0.3), in: RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(color.opacity(0.8), lineWidth: 1.5))
                .contentShape(Rectangle())
                .opacity(!enabled ? 0.5 : configuration.isPressed ? 0.7 : 1)
        }
    }
}
