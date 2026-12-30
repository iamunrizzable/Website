import WebKit

/// Opens a web page out of sight in this device's own browser engine and gives back its words, so
/// reading costs nothing and works on pages that need a real browser. Each page gets a fresh private
/// browser: no cookies or logins go in, and nothing is kept.
@MainActor
final class PageReader: NSObject, WKNavigationDelegate {
    private var done: CheckedContinuation<Bool, Never>?
    private static let limit = 8000

    static func read(_ address: String) async -> String {
        guard let url = open(address) else { return "Error: That is not a public web address." }
        return await PageReader().load(url)
    }

    /// Public websites only, as in lib/web-search.js.
    private static func open(_ address: String) -> URL? {
        guard var c = URLComponents(string: address), let scheme = c.scheme?.lowercased(), ["http", "https"].contains(scheme),
              c.user == nil, c.password == nil, c.port == nil, let host = c.host?.lowercased(),
              host.range(of: "\\.[a-z]{2,}$", options: .regularExpression) != nil,
              host.range(of: "\\.(local|internal|localhost|home|lan)$", options: .regularExpression) == nil else { return nil }
        c.scheme = "https"   // iOS refuses plain http
        return c.url
    }

    private func load(_ url: URL) async -> String {
        let setup = WKWebViewConfiguration()
        setup.websiteDataStore = .nonPersistent()
        setup.mediaTypesRequiringUserActionForPlayback = .all
        setup.preferences.javaScriptCanOpenWindowsAutomatically = false
        let web = WKWebView(frame: CGRect(x: 0, y: 0, width: 430, height: 932), configuration: setup)
        web.navigationDelegate = self
        defer { web.navigationDelegate = nil; web.stopLoading() }

        let timer = Task { try? await Task.sleep(for: .seconds(15)); if !Task.isCancelled { self.finish(true) } }
        let loaded = await withCheckedContinuation { c in
            done = c
            web.load(URLRequest(url: url))
        }
        timer.cancel()
        guard loaded else { return "Error: That page could not be opened. Try another one." }
        var text = ""
        // Many pages write their words a moment after they load.
        for _ in 0..<4 {
            text = await words(web)
            if text.count > 600 || Task.isCancelled { break }
            try? await Task.sleep(for: .milliseconds(700))
        }
        return text.isEmpty ? "Error: That page could not be read. Try another one." : text
    }

    private func words(_ web: WKWebView) async -> String {
        let script = """
        (() => {
          const best = [...document.querySelectorAll('article, main, [role=main]')].sort((a, b) => b.innerText.length - a.innerText.length)[0];
          const from = best && best.innerText.length > 400 ? best : document.body;
          if (!from) return '';
          const text = from.innerText.replace(/\\n{3,}/g, '\\n\\n').trim();
          if (!text) return '';
          const links = [...new Set([...from.querySelectorAll('a[href^="http"]')].filter(a => a.innerText.trim().length > 12 && a.href.length < 200).map(a => a.innerText.trim().replace(/\\s+/g, ' ').slice(0, 80) + ': ' + a.href))].slice(0, 12);
          return document.title + '\\n' + location.href + '\\n\\n' + text.slice(0, \(Self.limit)) + (links.length ? '\\n\\nLinks on this page:\\n' + links.join('\\n') : '');
        })()
        """
        return (try? await web.evaluateJavaScript(script)) as? String ?? ""
    }

    private func finish(_ ok: Bool) { done?.resume(returning: ok); done = nil }

    func webView(_ w: WKWebView, didFinish _: WKNavigation!) { finish(true) }
    func webView(_ w: WKWebView, didFail _: WKNavigation!, withError _: Error) { finish(false) }
    func webView(_ w: WKWebView, didFailProvisionalNavigation _: WKNavigation!, withError _: Error) { finish(false) }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { finish(false) }
    func webView(_ w: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        // A page may not send her to another app or into the home network.
        guard action.targetFrame?.isMainFrame ?? true else { decisionHandler(.allow); return }
        decisionHandler(action.request.url.flatMap { Self.open($0.absoluteString) } == nil ? .cancel : .allow)
    }
    func webView(_ w: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        // Files are not pages, and an error page is not an answer.
        let bad = response.isForMainFrame && (!response.canShowMIMEType || ((response.response as? HTTPURLResponse)?.statusCode ?? 200) >= 400)
        decisionHandler(bad ? .cancel : .allow)
    }
}
