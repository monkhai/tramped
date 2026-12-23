import WebKit

final class NativeHome: NSObject, WKNavigationDelegate {
    let view: WKWebView
    private let play: () -> Void
    private let settings: () -> Void

    init(html: String, play: @escaping () -> Void, settings: @escaping () -> Void) {
        self.play = play
        self.settings = settings
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        view = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        view.navigationDelegate = self
        view.scrollView.isScrollEnabled = false
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.allowsLinkPreview = false
        view.underPageBackgroundColor = UIColor(red: 0.04, green: 0.21, blue: 0.58, alpha: 1)
        view.loadHTMLString(html, baseURL: nil)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url, navigationAction.targetFrame?.isMainFrame == true else {
            decisionHandler(.cancel)
            return
        }
        if url.absoluteString == "about:blank" {
            decisionHandler(.allow)
            return
        }
        decisionHandler(.cancel)
        guard url.scheme == "tramped-home" else { return }
        switch url.host {
        case "play": play()
        case "settings": settings()
        default: break
        }
    }
}
