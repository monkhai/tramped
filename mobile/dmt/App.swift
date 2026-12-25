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

// The bundled offline player sends haptic cues and saves its arena progress.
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

private final class ArenaStorage: NSObject, WKScriptMessageHandler {
    private static let selection = "tramped.arena.v1"
    private static let leotard = "tramped.leotard.v1"
    private static let badgePrefix = "tramped.badges.v1."

    static func install(in controller: WKUserContentController) {
        let values = UserDefaults.standard.dictionaryRepresentation().filter {
            ($0.key == selection || $0.key == leotard || $0.key.hasPrefix(badgePrefix)) && $0.value is String
        }
        guard let data = try? JSONSerialization.data(withJSONObject: values),
              let json = String(data: data, encoding: .utf8) else { return }
        let script = """
            (() => {
              const values = Object.assign(Object.create(null), \(json));
              globalThis.trampedArenaStorage = {
                getItem(key) { return values[key] ?? null; },
                setItem(key, value) {
                  values[key] = value;
                  window.webkit.messageHandlers.arenaStorage.postMessage({ key, value });
                }
              };
            })();
            """
        controller.add(ArenaStorage(), name: "arenaStorage")
        controller.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.isFileURL == true,
              let entry = message.body as? [String: String],
              let key = entry["key"], let value = entry["value"] else { return }
        let preference = key == Self.selection || key == Self.leotard
        let id = preference ? value : String(key.dropFirst(Self.badgePrefix.count))
        guard id.range(of: #"^(gym|[a-z]+(?:-[a-z]+)*-[0-9]{4})$"#, options: .regularExpression) != nil,
              preference || key == Self.badgePrefix + id && value == "1" else { return }
        UserDefaults.standard.set(value, forKey: key)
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
        ArenaStorage.install(in: config.userContentController)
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
