import XCTest

extension XCTestCase {
    /// Opens the sample workspace, in English.
    @MainActor func launch(_ arguments: String...) -> XCUIApplication {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-CapsuleSample", "YES", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"] + arguments
        app.launch()
        return app
    }

    @MainActor func labelled(_ text: String, in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }
}

nonisolated final class PhoneControlTests: XCTestCase {
    @MainActor func testCommitAndPush() {
        let app = launch("-CapsuleOpen", "sample-thread-weather", "-CapsuleSheet", "project")
        XCTAssertTrue(labelled("1 commit to push", in: app).waitForExistence(timeout: 20))
        app.buttons["Commit…"].tap()
        let both = app.buttons["Commit and push"]
        XCTAssertTrue(both.waitForExistence(timeout: 5))
        XCTAssertFalse(both.isEnabled)
        let message = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Commit message'")).firstMatch
        message.tap()
        message.typeText("Draw the forecast as a chart")
        XCTAssertTrue(both.isEnabled)
        both.tap()
        XCTAssertTrue(both.waitForNonExistence(timeout: 8))
        XCTAssertTrue(labelled("Nothing uncommitted", in: app).waitForExistence(timeout: 5))
        XCTAssertTrue(labelled("Up to date with the remote", in: app).exists)
        XCTAssertFalse(app.buttons["Commit…"].exists)
    }

    @MainActor func testChooseAModel() {
        let app = launch("-CapsuleOpen", "sample-thread-docs")
        let menu = app.buttons["Add to message"]
        XCTAssertTrue(menu.waitForExistence(timeout: 20))
        menu.tap()
        let model = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Model'")).firstMatch
        XCTAssertTrue(model.waitForExistence(timeout: 5))
        model.tap()
        let fast = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Sample Fast'")).firstMatch
        XCTAssertTrue(fast.waitForExistence(timeout: 8))
        fast.tap()
        XCTAssertTrue(fast.waitForNonExistence(timeout: 5))
        menu.tap()
        XCTAssertTrue(model.waitForExistence(timeout: 5))
        model.tap()
        XCTAssertTrue(fast.waitForExistence(timeout: 8))
        XCTAssertTrue(fast.isSelected)
    }

    @MainActor func testSettleAndReturn() {
        let app = launch()
        let row = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Explain how caching works'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 20))
        row.press(forDuration: 1.2)
        let settle = app.buttons["Settle"]
        XCTAssertTrue(settle.waitForExistence(timeout: 5))
        settle.tap()
        XCTAssertTrue(row.waitForNonExistence(timeout: 5))
        let settled = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Settled'")).firstMatch
        XCTAssertTrue(settled.waitForExistence(timeout: 5))
        settled.tap()
        XCTAssertTrue(row.waitForExistence(timeout: 5))
        row.press(forDuration: 1.2)
        let back = app.buttons["Return to active"]
        XCTAssertTrue(back.waitForExistence(timeout: 5))
        back.tap()
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Settled' AND label CONTAINS '1'")).firstMatch.waitForExistence(timeout: 5))
    }
}
