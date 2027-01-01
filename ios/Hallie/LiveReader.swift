import SwiftUI
import WebKit

/// Reads the chat off TikTok's own LIVE page, opened on this device. No TJB server and no other company is
/// in between, and nothing is sent to TikTok but what the page itself sends.
@MainActor
final class LiveReader: NSObject, ObservableObject, WKScriptMessageHandler, WKNavigationDelegate {
    enum State: Equatable { case loading, noChat(String), ended, reading, failed(String) }
    /// The page with the chat is made for a computer, so it is this wide and drawn smaller.
    nonisolated static let wide: CGFloat = 1280
    @Published private(set) var state = State.loading
    var heard: (String, String) -> Void = { _, _ in }
    private(set) var web: WKWebView!

    static let script = #"""
    (() => {
      const post = m => window.webkit.messageHandlers.live.postMessage(m);
      const rooms = ['[data-e2e="live-chat-container"]', '[data-e2e="chat-room"]', '[class*="DivChatRoom"]', '[class*="ChatRoom"]', '[class*="chat-room"]'];
      const names = '[data-e2e="message-owner-name"], [data-e2e*="user"], [class*="UserName"], [class*="Nickname"], [class*="user"], [class*="User"]';
      const told = new WeakMap();
      let room = null, found = 0, started = Date.now(), reported = false, ended = false;
      const words = e => (e.innerText || e.textContent || '').trim();
      const lines = () => {
        const out = [];
        for (const n of room.querySelectorAll(names)) {
          if (n.closest('[data-e2e="enter-message"]')) continue;   // "joined"
          const name = words(n);
          if (!name || name.length > 60 || [...n.querySelectorAll(names)].some(x => words(x))) continue;
          // Up from the name to the first box that also holds what they wrote, but never into the next person's.
          const after = e => { const all = words(e); return all.slice(all.indexOf(name) + name.length).replace(/^[\s:]+/, ''); };
          let row = n;
          while (!after(row) && row.parentElement && row.parentElement !== room) row = row.parentElement;
          const text = after(row);
          if (new Set([...row.querySelectorAll(names)].filter(x => words(x) && ![...x.querySelectorAll(names)].some(y => words(y)))).size > 1) continue;
          if (text && text.length < 600) out.push([row, name.replace(/[\s:]+$/, ''), text]);
        }
        return out;
      };
      const look = () => {
        if (!room && !ended && Date.now() - started > 5000 && /LIVE has ended/i.test(document.body.innerText)) { ended = true; post({ ended: true }); }
        // Only the chat is needed: no sound, or viewers would hear the LIVE twice.
        for (const v of document.querySelectorAll('video, audio')) { v.muted = true; if (!v.paused) v.pause(); }
        if (!room || !room.isConnected) {
          room = rooms.map(r => document.querySelector(r)).find(Boolean) || null;
          if (room) { for (const [row, name, text] of lines()) told.set(row, name + '\n' + text); post({ room: true }); }
        }
        if (room) for (const [row, name, text] of lines()) {
          const key = name + '\n' + text;
          if (told.get(row) === key) continue;
          told.set(row, key); found++; post({ name, text });
        }
        // The names of the page's parts, never what anyone wrote.
        if (!room && !reported && Date.now() - started > 20000) {
          reported = true;
          const parts = new Set();
          for (const e of document.querySelectorAll('[data-e2e], [class*="hat"], [class*="essage"], [class*="omment"]')) {
            if (e.dataset.e2e) parts.add('e2e:' + e.dataset.e2e);
            for (const c of e.classList) if (/chat|message|comment/i.test(c)) parts.add(c);
          }
          post({ parts: [...parts].slice(0, 60).join(' ') });
        }
      };
      setInterval(look, 700);
    })();
    """#

    override init() {
        super.init()
        let setup = WKWebViewConfiguration()
        setup.websiteDataStore = .nonPersistent()
        setup.allowsInlineMediaPlayback = true
        setup.mediaTypesRequiringUserActionForPlayback = .all
        setup.defaultWebpagePreferences.preferredContentMode = .desktop   // the phone page has no chat next to the video
        setup.userContentController.addUserScript(WKUserScript(source: Self.script, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        setup.userContentController.add(Weak(self), name: "live")
        web = WKWebView(frame: CGRect(x: 0, y: 0, width: Self.wide, height: 900), configuration: setup)
        // TikTok sends an iPhone a page without the chat. This is what Safari says when asked for the desktop website.
        web.customUserAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15"
        web.navigationDelegate = self
    }
    static func address(_ username: String) -> URL? {
        let name = username.trimmingCharacters(in: CharacterSet(charactersIn: "@ \n"))
        guard name.range(of: "^[A-Za-z0-9._]{2,30}$", options: .regularExpression) != nil else { return nil }
        return URL(string: "https://www.tiktok.com/@\(name)/live")
    }
    func open(_ username: String) {
        guard let url = Self.address(username) else { state = .failed("That is not a TikTok username."); return }
        state = .loading
        web.load(URLRequest(url: url))
    }
    func close() {
        web.stopLoading()
        web.configuration.userContentController.removeAllScriptMessageHandlers()
        web.loadHTMLString("", baseURL: nil)
    }

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard m.frameInfo.isMainFrame, m.frameInfo.securityOrigin.host == "www.tiktok.com", let d = m.body as? [String: Any] else { return }
        if d["room"] != nil { state = .reading }
        else if d["ended"] != nil { if state == .loading { state = .ended } }
        else if let parts = d["parts"] as? String { if state == .loading { state = .noChat(parts) } }
        else if let name = d["name"] as? String, let text = d["text"] as? String { state = .reading; heard(name, text) }
    }
    func webView(_ w: WKWebView, didFailProvisionalNavigation _: WKNavigation!, withError e: Error) { state = .failed(e.localizedDescription) }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { state = .loading; w.reload() }

    /// The page would otherwise keep this object alive.
    private final class Weak: NSObject, WKScriptMessageHandler {
        weak var to: LiveReader?
        init(_ to: LiveReader) { self.to = to }
        func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { to?.userContentController(c, didReceive: m) }
    }
}

/// TikTok's page at full width, drawn small enough to fit the screen. Taps and scrolling still land where they should.
struct LivePage: UIViewRepresentable {
    let web: WKWebView
    final class Box: UIView {
        override func layoutSubviews() {
            super.layoutSubviews()
            guard let web = subviews.first, bounds.width > 0 else { return }
            let scale = bounds.width / LiveReader.wide
            web.transform = .identity
            web.bounds = CGRect(x: 0, y: 0, width: LiveReader.wide, height: bounds.height / scale)
            web.center = CGPoint(x: bounds.midX, y: bounds.midY)
            web.transform = CGAffineTransform(scaleX: scale, y: scale)
        }
    }
    func makeUIView(context: Context) -> Box { let b = Box(); b.clipsToBounds = true; b.addSubview(web); return b }
    func updateUIView(_ b: Box, context: Context) { b.setNeedsLayout() }
}
