import UIKit

// Release boots directly into the same native view hosted by Expo in development.
@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ app: UIApplication, configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: nil, sessionRole: session.role)
        config.delegateClass = GameScene.self
        return config
    }
}

final class GameScene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = GameController()
        self.window = window
        window.makeKeyAndVisible()
    }
}

private final class GameController: UIViewController {
    override var prefersStatusBarHidden: Bool { true }

    override func loadView() {
        let arena = ArenaView(frame: .zero)
        view = arena
        arena.onStatus = { [weak self] event in
            guard let error = event["error"] as? String else { return }
            let alert = UIAlertController(title: "Could not load the gym", message: error, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "OK", style: .default))
            self?.present(alert, animated: true)
        }
        arena.load([:])
    }
}
