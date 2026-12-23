import UIKit
import XCTest

final class ArenaChecks: XCTestCase {
    private let app = XCUIApplication(bundleIdentifier: "com.monkhai.tramped.metal")
    private var choose: XCUIElement { app.buttons["chooseArenaSetting"] }
    private var use: XCUIElement { app.buttons["useArena"] }

    override func setUp() {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
        app.launchArguments = ["-tramped.arena.v1", "gym"]
        app.terminate()
        XCTAssertTrue(app.wait(for: .notRunning, timeout: 5))
        app.launch()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10))
        let gear = app.buttons["Settings"]
        let ready = NSPredicate(format: "hittable == true")
        let visible = XCTNSPredicateExpectation(predicate: ready, object: gear)
        XCTAssertEqual(XCTWaiter.wait(for: [visible], timeout: 10), .completed)
        XCTAssertTrue(app.buttons["Double Mini, unavailable"].exists)
        XCTAssertFalse(app.buttons["Double Mini, unavailable"].isEnabled)
    }

    private func openPicker() {
        app.buttons["Settings"].tap()
        XCTAssertTrue(choose.waitForExistence(timeout: 5))
        choose.tap()
        assertVenue("Training gym")
    }

    override func tearDown() {
        XCUIDevice.shared.orientation = .portrait
    }

    private func assertVenue(_ title: String) {
        let expected = NSPredicate(format: "label == %@", "Use " + title)
        let button = app.buttons.matching(expected).firstMatch
        XCTAssertTrue(button.waitForExistence(timeout: 3), "Expected \(title)")
        XCTAssertFalse(app.progressIndicators.firstMatch.exists)
    }

    private func capture(_ name: String) {
        // Let rotation and the pressed state finish before saving a still.
        Thread.sleep(forTimeInterval: 0.55)
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testGymnastSelection() throws {
        let gear = app.buttons["Settings"]
        let female = app.buttons["gymnast-female"], male = app.buttons["gymnast-male"]
        gear.tap()
        XCTAssertTrue(female.waitForExistence(timeout: 5))
        let original = female.isSelected ? female : male
        male.tap()
        XCTAssertTrue(male.isSelected)
        choose.tap()
        assertVenue("Training gym")
        let first = try court()
        app.buttons["closeArenaBrowser"].tap()
        female.tap()
        XCTAssertTrue(female.isSelected)
        XCTAssertFalse(male.isSelected)
        capture("Settings")
        choose.tap()
        assertVenue("Training gym")
        XCTAssertNotEqual(try court(), first)
        capture("Arena")
        app.buttons["Double Mini"].tap()
        capture("Double Mini preview")
        app.buttons["closeArenaBrowser"].tap()
        XCUIDevice.shared.orientation = .landscapeLeft
        XCTAssertTrue(female.isSelected && male.isHittable && choose.isHittable)
        capture("Landscape settings")
        app.buttons["Done"].tap()
        XCTAssertTrue(gear.waitForExistence(timeout: 3))
        capture("Landscape home")

        XCUIDevice.shared.orientation = .portrait
        app.terminate()
        app.launch()
        XCTAssertTrue(gear.waitForExistence(timeout: 10))
        capture("Home")
        gear.tap()
        XCTAssertTrue(female.waitForExistence(timeout: 5) && female.isSelected)
        app.buttons["Done"].tap()
        app.buttons["Play Trampoline"].tap()
        let current = app.buttons["chooseArena"]
        XCTAssertTrue(current.waitForExistence(timeout: 15))
        capture("Trampoline")
        current.tap()
        assertVenue("Training gym")
        XCTAssertNotEqual(try court(), first)
        app.buttons["closeArenaBrowser"].tap()
        app.buttons["Home"].tap()
        gear.tap()
        male.tap()
        app.buttons["Done"].tap()
        app.buttons["Play Trampoline"].tap()
        XCTAssertTrue(current.waitForExistence(timeout: 10))
        capture("Resumed with male gymnast")
        app.buttons["Home"].tap()
        gear.tap()
        original.tap()
    }

    func testHomeTapAreas() {
        // These taps land just across the diagonal in the disabled panel.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.87, dy: 0.54)).tap()
        XCUIDevice.shared.orientation = .landscapeLeft
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.53, dy: 0.81)).tap()
        XCTAssertTrue(app.buttons["Play Trampoline"].exists)
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.49, dy: 0.18)).tap()
        XCTAssertTrue(app.buttons["chooseArena"].waitForExistence(timeout: 10))
        app.buttons["Home"].tap()
        XCTAssertTrue(app.buttons["Settings"].waitForExistence(timeout: 3))
    }

    // Sample the court and gymnast, excluding labels and the device clock.
    private func court() throws -> Data {
        let image = try XCTUnwrap(XCUIScreen.main.screenshot().image.cgImage)
        let size = CGSize(width: image.width, height: image.height)
        let area = CGRect(x: 0, y: size.height * 0.35, width: size.width, height: size.height * 0.45)
        let crop = try XCTUnwrap(image.cropping(to: area))
        return try XCTUnwrap(UIImage(cgImage: crop).pngData())
    }

    func testPictureIsStillAndFollowsSelection() throws {
        openPicker()
        let gym = try court()
        Thread.sleep(forTimeInterval: 0.35)
        XCTAssertEqual(try court(), gym)
        app.swipeLeft()
        assertVenue("Pamplona 2025")
        let trampoline = try court()
        XCTAssertNotEqual(trampoline, gym)
        app.buttons["Double Mini"].tap()
        let mini = try court()
        XCTAssertNotEqual(mini, trampoline)
        Thread.sleep(forTimeInterval: 0.35)
        XCTAssertEqual(try court(), mini)
        app.buttons["Trampoline"].tap()
        XCTAssertEqual(try court(), trampoline)
    }

    func testWrapAndCancel() {
        openPicker()
        app.swipeRight()
        assertVenue("Valladolid 2016")
        app.buttons["Double Mini"].tap()
        XCTAssertTrue(app.buttons["Double Mini"].isSelected)
        XCUIDevice.shared.orientation = .landscapeLeft
        assertVenue("Valladolid 2016")
        app.swipeLeft()
        assertVenue("Training gym")
        app.swipeLeft()
        assertVenue("Pamplona 2025")
        app.buttons["closeArenaBrowser"].tap()
        XCTAssertTrue(choose.waitForExistence(timeout: 3))
        XCTAssertEqual(choose.label, "Choose arena, current arena Training gym")
        choose.tap()
        assertVenue("Training gym")
        XCTAssertTrue(app.buttons["Trampoline"].isSelected)
    }

    func testLandscapeSettingsAndPageButtons() {
        app.buttons["Settings"].tap()
        XCTAssertTrue(choose.waitForExistence(timeout: 5))
        XCUIDevice.shared.orientation = .landscapeLeft
        XCTAssertTrue(choose.isHittable)
        XCTAssertTrue(app.buttons["Done"].isHittable)
        choose.tap()
        assertVenue("Training gym")
        app.buttons["Previous arena"].tap()
        assertVenue("Valladolid 2016")
        app.buttons["Next arena"].tap()
        assertVenue("Training gym")
        app.buttons["Next arena"].tap()
        assertVenue("Pamplona 2025")
        use.tap()
        XCTAssertTrue(choose.waitForExistence(timeout: 3))
        XCTAssertEqual(choose.label, "Choose arena, current arena Pamplona 2025")
        app.buttons["Done"].tap()
        XCTAssertTrue(app.buttons["Play Trampoline"].waitForExistence(timeout: 3))
    }

    func testUseAndReopenFromGame() {
        openPicker()
        app.swipeLeft()
        assertVenue("Pamplona 2025")
        use.tap()
        XCTAssertTrue(choose.waitForExistence(timeout: 3))
        XCTAssertEqual(choose.label, "Choose arena, current arena Pamplona 2025")
        app.buttons["Done"].tap()
        let play = app.buttons["Play Trampoline"]
        XCTAssertTrue(play.waitForExistence(timeout: 3))
        play.tap()
        let current = app.buttons["chooseArena"]
        XCTAssertTrue(current.waitForExistence(timeout: 10))
        XCTAssertEqual(current.label, "Choose arena, current arena Pamplona 2025")
        current.tap()
        assertVenue("Pamplona 2025")
    }
}
