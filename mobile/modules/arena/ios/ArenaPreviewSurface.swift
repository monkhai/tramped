import SwiftUI
import WebKit

enum ArenaPreviewSport: String, Hashable {
    case trampoline
    case doubleMini = "dmt"
}

enum ArenaPreviewState { case loading, ready, unavailable }

@MainActor
final class ArenaPreviewPage: NSObject, WKNavigationDelegate {
    private struct Selection: Equatable {
        let arena: String
        let sport: ArenaPreviewSport
    }

    private let url: URL
    private let preloadInSettings: Bool
    private var view: WKWebView?
    private var navigation: WKNavigation?
    private var requested: Selection?
    private var state: Binding<ArenaPreviewState>?
    private var loaded = false
    private var failed = false
    private var revision = 0

    init(url: URL, preloadInSettings: Bool) {
        self.url = url
        self.preloadInSettings = preloadInSettings
    }

    // Loading the document alone does not create a renderer or an athlete.
    @discardableResult
    func prepare() -> WKWebView {
        if let view { return view }
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = self
        view.scrollView.isScrollEnabled = false
        view.scrollView.contentInsetAdjustmentBehavior = .never
        let backdrop = UIColor(red: 0.06, green: 0.12, blue: 0.21, alpha: 1)
        view.isOpaque = false
        view.backgroundColor = backdrop
        view.scrollView.backgroundColor = backdrop
        view.underPageBackgroundColor = backdrop
        self.view = view
        load(in: view)
        return view
    }

    func select(arena: String, sport: ArenaPreviewSport, state: Binding<ArenaPreviewState>) {
        self.state = state
        let selection = Selection(arena: arena, sport: sport)
        guard requested != selection else { return }
        requested = selection
        if failed {
            Task { @MainActor [weak self] in
                guard let self, self.failed else { return }
                self.state?.wrappedValue = .unavailable
            }
        } else {
            show()
        }
    }

    func disconnect() {
        guard let view else { return }
        requested = nil
        state = nil
        revision += 1
        navigation = nil
        view.stopLoading()
        if preloadInSettings {
            // A fresh document releases the live arena, GPU buffers and rig.
            load(in: view)
        } else {
            view.navigationDelegate = nil
            self.view = nil
        }
    }

    private func load(in view: WKWebView) {
        loaded = false
        failed = false
        if url.isFileURL {
            navigation = view.loadFileURL(url, allowingReadAccessTo: url)
        } else {
            navigation = view.load(URLRequest(url: url))
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard navigation === self.navigation else { return }
        loaded = true
        show()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        guard navigation === self.navigation else { return }
        fail(error)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard navigation === self.navigation else { return }
        fail(error)
    }

    private func fail(_ error: Error) {
        let error = error as NSError
        if error.domain == NSURLErrorDomain && error.code == NSURLErrorCancelled { return }
        failed = true
        state?.wrappedValue = .unavailable
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        revision += 1
        state?.wrappedValue = .loading
        load(in: webView)
    }

    private func show() {
        guard loaded, let requested, let view else { return }
        revision += 1
        let generation = revision
        Task { @MainActor [weak self, weak view] in
            let result = try? await view?.callAsyncJavaScript(
                "return await globalThis.showArena(arena, sport)",
                arguments: ["arena": requested.arena, "sport": requested.sport.rawValue],
                in: nil, contentWorld: .page)
            guard let self, self.revision == generation else { return }
            self.state?.wrappedValue = result as? Bool == true ? .ready : .unavailable
        }
    }
}

struct ArenaPreviewSurface: UIViewRepresentable {
    let page: ArenaPreviewPage
    let arena: String
    let sport: ArenaPreviewSport
    @Binding var state: ArenaPreviewState

    func makeCoordinator() -> ArenaPreviewPage { page }

    func makeUIView(context: Context) -> WKWebView { page.prepare() }

    func updateUIView(_ view: WKWebView, context: Context) {
        page.select(arena: arena, sport: sport, state: $state)
    }

    static func dismantleUIView(_ view: WKWebView, coordinator: ArenaPreviewPage) {
        coordinator.disconnect()
    }
}
