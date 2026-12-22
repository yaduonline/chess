// Guava Chess for iPhone and iPad.
//
// A thin shell, like Guava Merge: the whole game is the web/ folder from the
// repo, bundled into the app at build time and served to a WKWebView from a
// private "guava://" scheme so that localStorage and the web worker behave
// as they do on the website. Native code serves the bundled files, plays the
// haptics the page asks for, and does what a web view can't: passkeys, the
// clipboard and the share sheet (Bridge.swift). The game itself talks to
// guavachess.com for accounts, sync and, if the player agrees, technical logs.

import SwiftUI
import WebKit

@main
struct GuavaChessApp: App {
    var body: some Scene {
        WindowGroup {
            GameView()
                .ignoresSafeArea()
                .background(Color("Page", bundle: nil))
        }
    }
}

struct GameView: UIViewRepresentable {
    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundleSchemeHandler(), forURLScheme: BundleSchemeHandler.scheme)
        config.userContentController.add(context.coordinator, name: "haptic")
        for name in Bridge.names { config.userContentController.addScriptMessageHandler(context.coordinator.bridge, contentWorld: .page, name: name) }
        config.websiteDataStore = .default() // keeps localStorage (profiles, saved game)

        let web = WKWebView(frame: .zero, configuration: config)
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.isScrollEnabled = false
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsLinkPreview = false
        web.navigationDelegate = context.coordinator
        context.coordinator.bridge.webView = web
        #if DEBUG
        if #available(iOS 16.4, *) { web.isInspectable = true }
        #endif
        web.load(URLRequest(url: URL(string: "\(BundleSchemeHandler.scheme)://app/index.html?app=ios")!))
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        let bridge = Bridge()
        private let light = UIImpactFeedbackGenerator(style: .light)
        private let medium = UIImpactFeedbackGenerator(style: .medium)
        private let notify = UINotificationFeedbackGenerator()

        // Kinds sent by web/game.js haptic(): move, capture, win, end,
        // key (a key moment, D58), found (the player found it).
        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let kind = message.body as? String else { return }
            switch kind {
            case "move": light.impactOccurred()
            case "capture": medium.impactOccurred()
            case "win": notify.notificationOccurred(.success)
            case "end": notify.notificationOccurred(.warning)
            case "key": medium.impactOccurred()
            case "found": notify.notificationOccurred(.success)
            default: break
            }
        }

        // iOS may end the page's process while the app is in the background;
        // load it again (the game saves after every move) instead of showing
        // an empty screen.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

        // Stay inside the bundled game; anything else opens in Safari.
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { return decisionHandler(.cancel) }
            if url.scheme == BundleSchemeHandler.scheme { return decisionHandler(.allow) }
            if action.navigationType == .linkActivated { UIApplication.shared.open(url) }
            decisionHandler(.cancel)
        }
    }
}

/// Serves files from the app bundle's "web" folder at guava://app/<file>.
final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "guava"
    private let root = Bundle.main.resourceURL!.appendingPathComponent("web", isDirectory: true)

    private static let types: [String: String] = [
        "html": "text/html", "js": "text/javascript", "css": "text/css",
        "png": "image/png", "svg": "image/svg+xml", "json": "application/json",
    ]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return task.didFailWithError(URLError(.badURL)) }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }
        let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
        guard file.path.hasPrefix(root.standardizedFileURL.path),
              let data = try? Data(contentsOf: file) else {
            let resp = HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: [:])!
            task.didReceive(resp)
            task.didFinish()
            return
        }
        let type = Self.types[file.pathExtension.lowercased()] ?? "application/octet-stream"
        let resp = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: [
            "Content-Type": "\(type); charset=utf-8",
            "Content-Length": "\(data.count)",
            "Cache-Control": "no-cache",
        ])!
        task.didReceive(resp)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
