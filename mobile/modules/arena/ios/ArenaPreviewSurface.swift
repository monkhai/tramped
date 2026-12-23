import SwiftUI
import WebKit

enum ArenaPreviewSport: String, Hashable {
    case trampoline
    case doubleMini = "dmt"
}

enum ArenaPreviewState { case loading, ready, unavailable }

struct ArenaPreviewSurface: UIViewRepresentable {
    let url: URL
    let arena: String
    let sport: ArenaPreviewSport
    @Binding var state: ArenaPreviewState

    func makeCoordinator() -> Coordinator { Coordinator(state: $state) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        view.scrollView.isScrollEnabled = false
        view.scrollView.contentInsetAdjustmentBehavior = .never
        let backdrop = UIColor(red: 0.06, green: 0.12, blue: 0.21, alpha: 1)
        view.isOpaque = false
        view.backgroundColor = backdrop
        view.scrollView.backgroundColor = backdrop
        view.underPageBackgroundColor = backdrop
        if url.isFileURL {
            view.loadFileURL(url, allowingReadAccessTo: url)
        } else {
            view.load(URLRequest(url: url))
        }
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        context.coordinator.select(arena: arena, sport: sport, in: view)
    }

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        view.navigationDelegate = nil
        view.stopLoading()
    }

    final class Coordinator: NSObject, WKNavigationDelegate {
        private struct Selection: Equatable {
            let arena: String
            let sport: ArenaPreviewSport
        }

        @Binding private var state: ArenaPreviewState
        private var requested: Selection?
        private var loaded = false
        private var revision = 0

        init(state: Binding<ArenaPreviewState>) { _state = state }

        func select(arena: String, sport: ArenaPreviewSport, in view: WKWebView) {
            let selection = Selection(arena: arena, sport: sport)
            guard requested != selection else { return }
            requested = selection
            show(in: view)
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            loaded = true
            show(in: webView)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            state = .unavailable
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            state = .unavailable
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            loaded = false
            revision += 1
            state = .loading
            webView.reload()
        }

        private func show(in view: WKWebView) {
            guard loaded, let requested else { return }
            revision += 1
            let generation = revision
            Task { @MainActor [weak self, weak view] in
                let result = try? await view?.callAsyncJavaScript(
                    "return await globalThis.showArena(arena, sport)",
                    arguments: ["arena": requested.arena, "sport": requested.sport.rawValue],
                    in: nil, contentWorld: .page)
                guard let self, self.revision == generation else { return }
                self.state = result as? Bool == true ? .ready : .unavailable
            }
        }
    }
}
