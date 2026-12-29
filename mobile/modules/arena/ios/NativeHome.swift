import UIKit

enum Gymnast: String, CaseIterable {
    case male, female

    static let key = "tramped.athlete.v1"
    static var current: Self {
        Self(rawValue: UserDefaults.standard.string(forKey: key) ?? "") ?? .male
    }
}

enum TrampedArtwork {
    private static let bundle = Bundle.main.url(forResource: "TrampedArtwork", withExtension: "bundle")
        .flatMap(Bundle.init(url:)) ?? Bundle.main

    static func image(_ name: String, type: String = "jpg") -> UIImage? {
        guard let path = bundle.path(forResource: name, ofType: type) else { return nil }
        return UIImage(contentsOfFile: path)
    }

    static func posterName(_ screen: String, size: CGSize, athlete: Gymnast) -> String {
        let shape = max(size.width, size.height) > 2 * min(size.width, size.height) ? "tall" : "compact"
        let prefix = athlete == .female ? screen + "-female" : screen
        return "\(prefix)-\(shape)-\(size.width > size.height ? "landscape" : "portrait")"
    }
}

// The poster and its controls appear in the same native frame. There is no
// web process or page navigation between a tap and the Settings transition.
final class NativeHome: UIView {
    private let poster = UIImageView()
    private let trampoline = PosterButton()
    private let mini = UIButton()
    private let settings = UIButton(type: .system)
    private let trophy = UIButton(type: .system)
    private var artwork: String?
    var leaderboardEnabled = false {
        didSet { updateLeaderboard() }
    }
    var athlete = Gymnast.current {
        didSet { setNeedsLayout() }
    }

    init(play: @escaping () -> Void, openSettings: @escaping () -> Void, leaderboard: @escaping () -> Void) {
        super.init(frame: .zero)
        backgroundColor = UIColor(red: 0.04, green: 0.21, blue: 0.58, alpha: 1)
        addSubview(poster)

        mini.accessibilityLabel = "Double Mini, unavailable"
        mini.isEnabled = false
        mini.alpha = 0.58
        addSubview(mini)
        trampoline.accessibilityLabel = "Play Trampoline"
        trampoline.addAction(UIAction { _ in play() }, for: .touchUpInside)
        addSubview(trampoline)
        settings.setImage(UIImage(systemName: "gearshape"), for: .normal)
        settings.accessibilityLabel = "Settings"
        settings.tintColor = .white
        settings.addAction(UIAction { _ in openSettings() }, for: .touchUpInside)
        addSubview(settings)
        trophy.setImage(UIImage(systemName: "trophy.fill"), for: .normal)
        trophy.accessibilityLabel = "Leaderboard"
        trophy.tintColor = UIColor(red: 1, green: 0.74, blue: 0.32, alpha: 1)
        trophy.addAction(UIAction { _ in leaderboard() }, for: .touchUpInside)
        addSubview(trophy)
        updateLeaderboard()
    }

    required init?(coder: NSCoder) { fatalError("Use init(play:openSettings:)") }

    private func updateLeaderboard() {
        trophy.isHidden = !leaderboardEnabled
        accessibilityElements = leaderboardEnabled ? [trophy, settings, trampoline, mini] : [settings, trampoline, mini]
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let w = bounds.width, h = bounds.height
        guard w > 0, h > 0 else { return }
        let wide = w > h
        let name = TrampedArtwork.posterName("home", size: bounds.size, athlete: athlete)
        if name != artwork {
            poster.image = TrampedArtwork.image(name)
            artwork = name
        }
        poster.frame = bounds

        // Match the printed captions and diagonal panel boundaries in web/home.
        let edge = wide ? 0.08 * w : 0.0625 * w
        let right = max(edge, safeAreaInsets.right + 6)
        let unit = wide ? min(w * 0.00465, h * 0.01) : min(w * 0.01, h * 0.0054)
        let size = max(44, unit * (wide ? 10.8 : 12))
        let width = wide ? 0.5475 * w : w
        let height = wide ? h : 0.494 * h
        trampoline.frame = CGRect(x: 0, y: 0, width: width, height: wide ? h : 0.56 * h)
        trampoline.wide = wide
        mini.frame = CGRect(x: w - width, y: h - height, width: width, height: height)
        let chalk = UIColor(red: 1, green: 0.976, blue: 0.92, alpha: 1)
        func configure(_ button: UIButton, icon: String, color: UIColor, trailing: CGFloat, bottom: CGFloat) {
            var style = UIButton.Configuration.plain()
            let symbol = UIImage.SymbolConfiguration(pointSize: size * 0.91, weight: .regular)
                .applying(UIImage.SymbolConfiguration(paletteColors: [color, chalk]))
            style.image = UIImage(systemName: icon, withConfiguration: symbol)
            style.contentInsets = .init(top: 0, leading: 0, bottom: bottom, trailing: trailing)
            button.contentHorizontalAlignment = .trailing
            button.contentVerticalAlignment = .bottom
            button.configuration = style
        }
        configure(trampoline, icon: "play.circle.fill", color: .init(red: 0.06, green: 0.23, blue: 0.59, alpha: 1),
                  trailing: wide ? width * 0.23 : right, bottom: trampoline.bounds.height * (wide ? 0.11 : 0.135))
        configure(mini, icon: "lock.circle.fill", color: .init(red: 0.89, green: 0.25, blue: 0.07, alpha: 1),
                  trailing: right, bottom: height * (wide ? 0.11 : 0.12))
        let tool = max(44, 10.5 * unit)
        settings.frame = CGRect(x: w - right - tool, y: max(safeAreaInsets.top + 6, h * (wide ? 0.06 : 0.078)),
                                width: tool, height: tool)
        settings.layer.cornerRadius = tool / 2
        settings.backgroundColor = UIColor.black.withAlphaComponent(wide ? 0.35 : 0.22)
        trophy.frame = settings.frame.offsetBy(dx: -tool - 8, dy: 0)
        trophy.layer.cornerRadius = tool / 2
        trophy.backgroundColor = settings.backgroundColor
    }
}

private final class PosterButton: UIButton {
    var wide = false

    override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
        guard super.point(inside: point, with: event) else { return false }
        let x = point.x / bounds.width, y = point.y / bounds.height
        return wide ? x < 1 - 0.18 * y : y < 1 - 0.105 * x
    }
}
