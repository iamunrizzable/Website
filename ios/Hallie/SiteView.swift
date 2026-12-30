import SwiftUI
import WebKit

/// A live page of tjbmanagementinc.com, exactly as the website serves it (same code, same logins,
/// same tools). Nothing here re-implements the site. Links to other sites open outside the app.
struct SiteView: View {
    let path: String
    @State private var reloadToken = 0

    var body: some View {
        SiteWebView(url: AdminSession.base.appendingPathComponent(path), reloadToken: reloadToken)
            .ignoresSafeArea(edges: .bottom)
    }
}

private struct SiteWebView: UIViewRepresentable {
    let url: URL
    let reloadToken: Int

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()   // keeps the site's own logins between launches
        config.allowsInlineMediaPlayback = true
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.allowsBackForwardNavigationGestures = true
        web.isOpaque = false
        web.backgroundColor = .black
        let refresh = UIRefreshControl()
        refresh.addTarget(context.coordinator, action: #selector(Coordinator.pull(_:)), for: .valueChanged)
        web.scrollView.refreshControl = refresh
        context.coordinator.web = web
        web.load(URLRequest(url: url))
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        weak var web: WKWebView?

        @objc func pull(_ sender: UIRefreshControl) {
            web?.reload()
            sender.endRefreshing()
        }

        private static let ownHost = AdminSession.base.host!
        /// TikTok's sign-in pages must stay in the page so the login comes back to the site.
        private static let signInHosts = ["www.tiktok.com", "tiktok.com", "open-api.tiktok.com", "business-api.tiktok.com", "ads.tiktok.com",
                                          "appleid.apple.com", "accounts.google.com", "x.com", "api.x.com"]

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url, let host = url.host else { decisionHandler(.allow); return }
            let isSignIn = Self.signInHosts.contains(host) && (url.path.contains("auth") || url.path.contains("oauth") || url.path.contains("login") || url.path.contains("portal"))
            if host == Self.ownHost || host.hasSuffix(".\(Self.ownHost)") || isSignIn || url.scheme == "about" || url.scheme == "blob" || url.scheme == "data" {
                decisionHandler(.allow)
            } else {
                UIApplication.shared.open(url)   // other sites (including TikTok links) open outside the app
                decisionHandler(.cancel)
            }
        }

        // target="_blank" links: same rules, in this page or outside the app.
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = action.request.url {
                if url.host == Self.ownHost { webView.load(URLRequest(url: url)) } else { UIApplication.shared.open(url) }
            }
            return nil
        }

        // The site's confirm()/alert() dialogs.
        func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
            present(UIAlertController(title: nil, message: message, preferredStyle: .alert), actions: [("OK", .default, { completionHandler() })])
        }
        func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
            present(UIAlertController(title: nil, message: message, preferredStyle: .alert),
                    actions: [("Cancel", .cancel, { completionHandler(false) }), ("OK", .default, { completionHandler(true) })])
        }

        private func present(_ alert: UIAlertController, actions: [(String, UIAlertAction.Style, () -> Void)]) {
            for a in actions { let f = a.2; alert.addAction(UIAlertAction(title: a.0, style: a.1) { _ in f() }) }
            guard let root = web?.window?.rootViewController else { actions.first?.2(); return }
            var top = root
            while let p = top.presentedViewController { top = p }
            top.present(alert, animated: true)
        }
    }
}
