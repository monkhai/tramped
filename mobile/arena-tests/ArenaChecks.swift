import UIKit
import XCTest

final class ArenaChecks: XCTestCase {
    private let app = XCUIApplication(bundleIdentifier: "com.monkhai.tramped.metal")
    // The iPhone app can run in a centred window on iPad. Element frames
    // are in screen coordinates, but the app's reported origin stays zero.
    private var gameWindow: XCUIElement { app.windows.firstMatch }
    private var choose: XCUIElement { app.buttons["chooseArenaSetting"] }
    private var use: XCUIElement { app.buttons["useArena"] }

    override func setUp() {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
        app.launchArguments = ["-tramped.arena.v1", "gym", "-tramped.leotard.v1", "gym"]
        if ProcessInfo.processInfo.environment["TRAMPED_LOCAL_BOARD"] == "1" {
            app.launchArguments.append("--local-leaderboard")
        }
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
        func defaultKit(_ name: String) throws -> Data {
            app.buttons["chooseLeotardSetting"].tap()
            let apply = app.buttons["useLeotard"]
            XCTAssertTrue(apply.waitForExistence(timeout: 3))
            XCTAssertEqual(apply.label, "Use Tramped leotard")
            capture(name)
            let sample = try court()
            app.buttons["closeLeotards"].tap()
            XCTAssertTrue(choose.waitForExistence(timeout: 3))
            return sample
        }
        male.tap()
        XCTAssertTrue(male.isSelected)
        let singlet = try defaultKit("Original kit")
        choose.tap()
        assertVenue("Training gym")
        let first = try court()
        app.buttons["closeArenaBrowser"].tap()
        female.tap()
        XCTAssertTrue(female.isSelected)
        XCTAssertFalse(male.isSelected)
        capture("Settings")
        XCTAssertNotEqual(try defaultKit("Competition kit"), singlet)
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

    func testRoutineFromStandings() throws {
        try XCTSkipUnless(app.launchArguments.contains("--local-leaderboard"), "Requires the local standings service")
        let trophy = app.buttons["Leaderboard"]
        XCTAssertTrue(trophy.waitForExistence(timeout: 5))
        trophy.tap()
        let start = app.buttons["Practice routine"]
        XCTAssertTrue(start.waitForExistence(timeout: 15))
        start.tap()
        let end = app.buttons["End routine"]
        XCTAssertTrue(end.waitForExistence(timeout: 15))
        XCTAssertTrue(end.isHittable)
        XCTAssertFalse(app.buttons["Close leaderboard"].exists)
        XCTAssertFalse(app.buttons["Play Trampoline"].exists)
        XCTAssertEqual(end.value as? String, "Practice · 0/10")
        capture("Routine started from standings")
        end.tap()
        XCTAssertTrue(start.waitForExistence(timeout: 5))
    }

    func testRoutineOutBounce() throws {
        try XCTSkipUnless(app.launchArguments.contains("--local-leaderboard"), "Requires the local standings service")
        app.buttons["Play Trampoline"].tap()
        let start = app.buttons["Practice routine"]
        XCTAssertTrue(start.waitForExistence(timeout: 15))
        start.tap()
        let end = app.buttons["End routine"]
        XCTAssertTrue(end.waitForExistence(timeout: 6))
        XCTAssertEqual(end.frame.midX, gameWindow.frame.midX, accuracy: 1)
        XCTAssertFalse(end.frame.intersects(app.buttons["Home"].frame))
        XCTAssertFalse(end.frame.intersects(app.buttons.matching(NSPredicate(format:"label BEGINSWITH 'Camera zoom,'")).firstMatch.frame))
        let twist = app.staticTexts["½ Twist"]
        // Tap once in each flight. Follow the actual landing counter rather
        // than accumulating the simulator's rendering and input delays.
        for i in 1...10 {
            twist.tap()
            if i < 10 {
                let count = NSPredicate(format: "value == %@", "Practice · \(i)/10")
                let landed = XCTNSPredicateExpectation(predicate: count, object: end)
                XCTAssertEqual(XCTWaiter.wait(for: [landed], timeout: 5), .completed)
                Thread.sleep(forTimeInterval: 0.25)
            }
        }
        let finish = app.descendants(matching: .any)["Routine finished"]
        XCTAssertTrue(finish.waitForExistence(timeout: 5))
        XCTAssertEqual(finish.frame.midX, gameWindow.frame.midX, accuracy: 1)
        XCTAssertFalse(end.exists)
        XCTAssertEqual(finish.value as? String, "Practice · 10/10")
        XCTAssertFalse(app.staticTexts["PRACTICE SCORE"].exists)
        twist.tap()
        capture("Straight out-bounce after ten skills")
        XCTAssertTrue(app.staticTexts["PRACTICE SCORE"].waitForExistence(timeout: 6))
        XCTAssertTrue(app.staticTexts["29.51"].exists)
        XCTAssertFalse(app.buttons["Post score"].exists)
        app.buttons["Try again"].tap()
        XCTAssertTrue(end.waitForExistence(timeout: 6))
        XCTAssertTrue(end.isEnabled)
        XCTAssertEqual(end.value as? String, "Practice · 0/10")
    }

    func testLeaderboard() throws {
        try XCTSkipUnless(app.launchArguments.contains("--local-leaderboard"), "Requires the local standings service")
        let trophy = app.buttons["Leaderboard"]
        let gear = app.buttons["Settings"]
        XCTAssertTrue(trophy.waitForExistence(timeout: 5))
        XCTAssertTrue(trophy.isHittable)
        XCTAssertFalse(trophy.frame.intersects(gear.frame))
        capture("Leaderboard on Home")
        trophy.tap()
        let close = app.buttons["Close leaderboard"]
        XCTAssertTrue(close.waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["LEADERBOARD"].waitForExistence(timeout: 5))
        if app.launchArguments.contains("--local-leaderboard") {
            XCTAssertTrue(app.staticTexts["iOS posting is paused. You can still practice."].waitForExistence(timeout: 15))
            XCTAssertTrue(app.buttons["Practice routine"].exists)
        }
        XCTAssertFalse(app.buttons["View private score"].exists)
        XCTAssertFalse(app.buttons["Sign in"].exists)
        capture("iOS trampoline standings")
        close.tap()
        XCUIDevice.shared.orientation = .landscapeLeft
        XCTAssertTrue(trophy.waitForExistence(timeout: 5))
        XCTAssertFalse(trophy.frame.intersects(gear.frame))
        app.buttons["Play Trampoline"].tap()
        let start = app.buttons["Practice routine"]
        XCTAssertTrue(start.waitForExistence(timeout: 15))
        XCTAssertTrue(start.isHittable)
        XCTAssertFalse(start.frame.intersects(app.buttons["chooseArena"].frame))
        capture("Practice routine in the gym")
        start.tap()
        let end = app.buttons["End routine"]
        XCTAssertTrue(end.waitForExistence(timeout: 6))
        XCTAssertEqual(end.value as? String, "Practice · 0/10")
        XCTAssertEqual(end.frame.midX, gameWindow.frame.midX, accuracy: 1)
        end.tap()
        XCTAssertTrue(start.waitForExistence(timeout: 5))
        start.tap()
        // Eight straight jumps with no skill must close even a practice attempt.
        XCTAssertTrue(app.buttons["Free play"].waitForExistence(timeout: 38))
        let retry = app.buttons["Try again"]
        XCTAssertTrue(retry.isHittable)
        XCTAssertTrue(app.buttons["Home"].isHittable)
        XCTAssertTrue(app.buttons["View leaderboard"].isHittable)
        XCTAssertFalse(app.scrollViews.containing(.button, identifier: "Try again").firstMatch.exists)
        XCTAssertFalse(app.buttons["Post score"].exists)
        capture("Landscape retry menu")
        retry.tap()
        XCTAssertTrue(end.waitForExistence(timeout: 6))
        XCTAssertTrue(end.isHittable)
        XCTAssertEqual(end.value as? String, "Practice · 0/10")
        XCTAssertFalse(retry.exists)
        capture("Fresh attempt after Try again")
        XCUIDevice.shared.orientation = .portrait
        XCTAssertTrue(retry.waitForExistence(timeout: 38))
        XCTAssertFalse(app.scrollViews.containing(.button, identifier: "Try again").firstMatch.exists)
        app.buttons["Home"].tap()
        XCTAssertTrue(trophy.waitForExistence(timeout: 5))
        XCTAssertTrue(gear.isHittable)
        XCTAssertFalse(retry.exists)
    }

    func testHomeTapAreas() {
        // These taps land just across the diagonal in the disabled panel.
        gameWindow.coordinate(withNormalizedOffset: CGVector(dx: 0.87, dy: 0.54)).tap()
        XCUIDevice.shared.orientation = .landscapeLeft
        gameWindow.coordinate(withNormalizedOffset: CGVector(dx: 0.53, dy: 0.81)).tap()
        XCTAssertTrue(app.buttons["Play Trampoline"].exists)
        gameWindow.coordinate(withNormalizedOffset: CGVector(dx: 0.49, dy: 0.18)).tap()
        XCTAssertTrue(app.buttons["chooseArena"].waitForExistence(timeout: 10))
        app.buttons["Home"].tap()
        XCTAssertTrue(app.buttons["Settings"].waitForExistence(timeout: 3))
    }

    func testGameplayLayoutFollowsRotation() throws {
        app.buttons["Play Trampoline"].tap()
        XCTAssertTrue(app.buttons["chooseArena"].waitForExistence(timeout: 15))
        for orientation in [UIDeviceOrientation.portrait, .landscapeLeft, .portrait] {
            XCUIDevice.shared.orientation = orientation
            let labels = ["Pike", "Tuck", "Straight", "Left", "Right", "½ Twist"]
            let keys = labels.map { app.staticTexts[$0] }
            let window = gameWindow
            for key in keys {
                XCTAssertTrue(key.waitForExistence(timeout: 3))
                XCTAssertTrue(window.frame.contains(key.frame), key.label)
                XCTAssertTrue(key.isHittable, key.label)
            }
            let points = keys.map(\.frame)
            XCTAssertLessThan(points[0].midX, points[1].midX)
            XCTAssertLessThan(points[1].midX, points[3].midX)
            XCTAssertLessThan(points[3].midX, points[4].midX)
            XCTAssertLessThan(points[0].midY, points[2].midY)
            XCTAssertLessThan(points[5].midY, points[3].midY)
            XCTAssertEqual(points[2].midY, points[5].midY + points[2].height + 8, accuracy: 2)
        }
        let frame = try court()
        capture("Playing after rotation")
        XCTAssertNotEqual(try court(), frame, "Metal stopped submitting frames after rotation")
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
        assertVenue("Nanjing 2026")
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
        assertVenue("St. Petersburg 2012")
        app.buttons["Double Mini"].tap()
        XCTAssertTrue(app.buttons["Double Mini"].isSelected)
        XCUIDevice.shared.orientation = .landscapeLeft
        assertVenue("St. Petersburg 2012")
        app.swipeLeft()
        assertVenue("Training gym")
        app.swipeLeft()
        assertVenue("Nanjing 2026")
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
        assertVenue("St. Petersburg 2012")
        app.buttons["Next arena"].tap()
        assertVenue("Training gym")
        app.buttons["Next arena"].tap()
        assertVenue("Nanjing 2026")
        use.tap()
        XCTAssertTrue(choose.waitForExistence(timeout: 3))
        XCTAssertEqual(choose.label, "Choose arena, current arena Nanjing 2026")
        app.buttons["Done"].tap()
        XCTAssertTrue(app.buttons["Play Trampoline"].waitForExistence(timeout: 3))
    }

    func testLeotardIndependentOfVenue() {
        openPicker()
        app.buttons["Next arena"].tap()
        assertVenue("Nanjing 2026")
        use.tap()
        let leotard = app.buttons["chooseLeotardSetting"]
        XCTAssertTrue(leotard.waitForExistence(timeout: 3))
        leotard.tap()
        let apply = app.buttons["useLeotard"]
        XCTAssertTrue(apply.waitForExistence(timeout: 3))
        XCTAssertEqual(apply.label, "Use Tramped leotard")
        app.buttons["Previous leotard"].tap()
        XCTAssertEqual(apply.label, "Use St. Petersburg 2012 leotard")
        XCUIDevice.shared.orientation = .landscapeLeft
        XCTAssertTrue(apply.isHittable)
        app.buttons["Next leotard"].tap()
        XCTAssertEqual(apply.label, "Use Tramped leotard")
        app.buttons["Previous leotard"].tap()
        XCTAssertEqual(apply.label, "Use St. Petersburg 2012 leotard")
        capture("Landscape leotards")
        app.buttons["closeLeotards"].tap()
        XCTAssertTrue(leotard.waitForExistence(timeout: 3))
        XCTAssertEqual(leotard.label, "Choose leotard, current leotard Tramped")
        XCUIDevice.shared.orientation = .portrait
        leotard.tap()
        app.buttons["Sofia 2022, Dylan Schmidt"].tap()
        XCTAssertEqual(apply.label, "Use Sofia 2022 leotard")
        capture("Leotard picker")
        apply.tap()
        XCTAssertTrue(choose.waitForExistence(timeout: 3))
        XCTAssertEqual(choose.label, "Choose arena, current arena Nanjing 2026")
        XCTAssertEqual(leotard.label, "Choose leotard, current leotard Sofia 2022")
        let female = app.buttons["gymnast-female"]
        let male = app.buttons["gymnast-male"]
        let original = female.isSelected ? female : male
        male.tap()
        female.tap()
        XCTAssertTrue(female.isSelected)
        XCTAssertEqual(leotard.label, "Choose leotard, current leotard Sofia 2022")
        capture("Sofia settings")
        choose.tap()
        assertVenue("Nanjing 2026")
        app.buttons["Double Mini"].tap()
        app.buttons["Next arena"].tap()
        assertVenue("Pamplona 2025")
        capture("Double Mini wearing Sofia")
        app.buttons["closeArenaBrowser"].tap()
        XCTAssertTrue(choose.waitForExistence(timeout: 3))
        XCTAssertEqual(choose.label, "Choose arena, current arena Nanjing 2026")
        app.buttons["Done"].tap()
        app.buttons["Play Trampoline"].tap()
        let current = app.buttons["chooseArena"]
        XCTAssertTrue(current.waitForExistence(timeout: 10))
        capture("Nanjing wearing Sofia")
        current.tap()
        app.buttons["chooseLeotard"].tap()
        XCTAssertTrue(apply.waitForExistence(timeout: 3))
        XCTAssertEqual(apply.label, "Use Sofia 2022 leotard")
        app.buttons["Next leotard"].tap()
        XCTAssertEqual(apply.label, "Use Baku 2021 leotard")
        apply.tap()
        XCTAssertTrue(current.waitForExistence(timeout: 3))
        XCTAssertEqual(current.label, "Choose arena, current arena Nanjing 2026")
        capture("Nanjing wearing Baku")
        app.buttons["Home"].tap()
        app.buttons["Settings"].tap()
        XCTAssertTrue(female.waitForExistence(timeout: 3) && female.isSelected)
        original.tap()
        XCTAssertEqual(leotard.label, "Choose leotard, current leotard Baku 2021")

        app.terminate()
        app.launchArguments = []
        app.launch()
        app.buttons["Settings"].tap()
        XCTAssertTrue(leotard.waitForExistence(timeout: 5))
        XCTAssertEqual(choose.label, "Choose arena, current arena Nanjing 2026")
        XCTAssertEqual(leotard.label, "Choose leotard, current leotard Baku 2021")
        choose.tap()
        app.buttons["Previous arena"].tap()
        assertVenue("Training gym")
        use.tap()
        XCTAssertTrue(leotard.waitForExistence(timeout: 3))
        XCTAssertEqual(leotard.label, "Choose leotard, current leotard Baku 2021")
    }

    func testUseAndReopenFromGame() {
        openPicker()
        app.swipeLeft()
        assertVenue("Nanjing 2026")
        use.tap()
        XCTAssertTrue(choose.waitForExistence(timeout: 3))
        XCTAssertEqual(choose.label, "Choose arena, current arena Nanjing 2026")
        app.buttons["Done"].tap()
        let play = app.buttons["Play Trampoline"]
        XCTAssertTrue(play.waitForExistence(timeout: 3))
        play.tap()
        let current = app.buttons["chooseArena"]
        XCTAssertTrue(current.waitForExistence(timeout: 10))
        XCTAssertEqual(current.label, "Choose arena, current arena Nanjing 2026")
        current.tap()
        assertVenue("Nanjing 2026")
    }
}
