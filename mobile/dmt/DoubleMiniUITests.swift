import XCTest

final class DoubleMiniUITests: XCTestCase {
    private let app = XCUIApplication()

    override func setUpWithError() throws {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
        app.launch()
    }

    override func tearDownWithError() throws {
        XCUIDevice.shared.orientation = .portrait
    }

    private func control(_ text: String, timeout: TimeInterval = 8) -> XCUIElement {
        let element = app.webViews.firstMatch.descendants(matching: .any)
            .matching(NSPredicate(format: "label == %@ OR identifier == %@", text, text)).firstMatch
        XCTAssertTrue(element.waitForExistence(timeout: timeout), "Missing \(text)")
        return element
    }

    func testTwoTapsAndRetry() {
        let run = control("Run", timeout: 25)
        let first = run.frame
        run.tap()
        let jump = control("Jump")
        XCTAssertEqual(first.midX, jump.frame.midX, accuracy: 1)
        XCTAssertEqual(first.midY, jump.frame.midY, accuracy: 1)
        // Deliberately jump early. Releasing Run must never do this.
        jump.tap()
        control("Try again").tap()
        XCTAssertTrue(control("Run").isHittable)
    }

    func testLandscapeReplay() {
        _ = control("Run", timeout: 25)
        XCUIDevice.shared.orientation = .landscapeLeft
        control("Watch pass").tap()
        control("Pause").tap()
        control("Play").tap()
        control("Exit replay").tap()
        XCTAssertTrue(control("Run").isHittable)
    }

    func testSaveMiss() {
        control("Run", timeout: 25).tap()
        control("Jump").tap()
        control("Save run").tap()
        let name = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS[c] 'double-mini-'")).firstMatch
        XCTAssertTrue(name.waitForExistence(timeout: 8), "Missing saved run in the share sheet")
    }
}
