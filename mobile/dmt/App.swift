import UIKit
import WebKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {}

final class PracticeScene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = PracticeController()
        self.window = window
        window.makeKeyAndVisible()
    }
}

// Keep the review player separate from the installed Metal game. The only
// native message accepted from the bundled offline player is a haptic cue.
private final class Feedback: NSObject, WKScriptMessageHandler {
    private let selection = UISelectionFeedbackGenerator()
    private let contact = UIImpactFeedbackGenerator(style: .medium)
    private let result = UINotificationFeedbackGenerator()

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let cue = message.body as? String else { return }
        switch cue {
        case "press":
            selection.selectionChanged()
            contact.prepare()
        case "green", "flip":
            contact.impactOccurred()
        case "land": result.notificationOccurred(.success)
        case "miss": result.notificationOccurred(.warning)
        default: return
        }
    }
}

final class PracticeController: UIViewController, WKNavigationDelegate {
    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { [.bottom, .left, .right] }

    override func loadView() {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.add(Feedback(), name: "feedback")
        let player = WKWebView(frame: .zero, configuration: config)
        player.navigationDelegate = self
        player.isOpaque = false
        player.backgroundColor = UIColor(red: 0.051, green: 0.098, blue: 0.165, alpha: 1)
        player.scrollView.isScrollEnabled = false
        player.scrollView.contentInsetAdjustmentBehavior = .never
        player.scrollView.bounces = false
        player.isMultipleTouchEnabled = true
        player.allowsLinkPreview = false
        player.allowsBackForwardNavigationGestures = false
        view = player

        guard let url = Bundle.main.url(forResource: "DoubleMini", withExtension: "html") else {
            preconditionFailure("Build the Double Mini page before generating the project.")
        }
        player.loadFileURL(url, allowingReadAccessTo: url)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(navigationAction.request.url?.isFileURL == true ? .allow : .cancel)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }
}
