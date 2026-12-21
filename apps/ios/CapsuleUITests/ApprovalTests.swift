import XCTest

nonisolated final class ApprovalTests: XCTestCase {
    @MainActor func testSearchAndOpenMessage() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-CapsuleSample", "YES", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        let search = app.searchFields.firstMatch
        XCTAssertTrue(search.waitForExistence(timeout: 20))
        let list = XCTAttachment(screenshot: app.screenshot())
        list.name = "Thread list"
        list.lifetime = .keepAlways
        add(list)
        search.tap()
        search.typeText("ten minutes")
        let result = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'Forecasts are cached'")).firstMatch
        XCTAssertTrue(result.waitForExistence(timeout: 8))
        result.tap()
        let target = app.staticTexts["Forecasts are cached for ten minutes per location."]
        XCTAssertTrue(target.waitForExistence(timeout: 8))
        XCTAssertTrue(target.isHittable)
        XCTAssertTrue(app.navigationBars["Explain how caching works"].exists)
        XCTAssertFalse(app.alerts.firstMatch.exists)
    }

    @MainActor func testPreviewAttachAndRemoveSkill() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-CapsuleSample", "YES", "-CapsuleOpen", "sample-thread-docs",
                               "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        let menu = app.buttons["Add to message"]
        XCTAssertTrue(menu.waitForExistence(timeout: 20))
        menu.tap()
        let skill = app.buttons["Skill"]
        XCTAssertTrue(skill.waitForExistence(timeout: 5))
        skill.tap()
        let details = app.buttons["Details for Inspect layout"]
        XCTAssertTrue(details.waitForExistence(timeout: 5))
        let screenshot = XCTAttachment(screenshot: app.screenshot())
        screenshot.name = "Installed skills"
        screenshot.lifetime = .keepAlways
        add(screenshot)
        details.tap()
        let attach = app.buttons["Attach to next message"]
        XCTAssertTrue(attach.waitForExistence(timeout: 5))
        attach.tap()
        let chip = app.buttons["Skill: Inspect layout"]
        XCTAssertTrue(chip.waitForExistence(timeout: 5))
        chip.tap()
        XCTAssertTrue(chip.waitForNonExistence(timeout: 5))
    }

    @MainActor func testApprovalIsReadableAfterRelaunch() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-CapsuleSample", "YES", "-CapsuleOpen", "sample-thread-tests",
                               "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        for _ in 0..<2 {
            app.launch()
            XCTAssertTrue(app.staticTexts["npm test -- dates"].waitForExistence(timeout: 20))
            let allow = app.buttons["Allow once"]
            let deny = app.buttons["Deny"]
            XCTAssertTrue(allow.waitForExistence(timeout: 5))
            if !deny.isHittable || !allow.isHittable { app.swipeUp() }
            XCTAssertTrue(deny.isHittable)
            XCTAssertTrue(allow.isHittable)
            XCTAssertFalse(app.buttons["Approval waiting"].exists)
            let screenshot = XCTAttachment(screenshot: app.screenshot())
            screenshot.lifetime = .keepAlways
            add(screenshot)
            app.terminate()
        }
    }
}
