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
        list.name = "Conversation list"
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

    @MainActor func testAnswerFromTheList() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-CapsuleSample", "YES", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        let allow = app.buttons["Allow once"]
        XCTAssertTrue(allow.waitForExistence(timeout: 20))
        XCTAssertTrue(app.buttons["Deny"].isHittable)
        // The card ignores taps for its first 0.6 s.
        Thread.sleep(forTimeInterval: 1)
        allow.tap()
        XCTAssertTrue(allow.waitForNonExistence(timeout: 5))
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Fix the flaky date tests'")).firstMatch.tap()
        let answered = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Allowed once' AND label CONTAINS 'npm test -- dates'")).firstMatch
        XCTAssertTrue(answered.waitForExistence(timeout: 8))
    }

    @MainActor func testEndedPairingOffersToPairAgain() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-CapsuleFixture", "computers", "-CapsuleSheet", "settings", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        let ended = app.buttons["2 ended pairings"]
        XCTAssertTrue(ended.waitForExistence(timeout: 20))
        let office = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Office'")).firstMatch
        XCTAssertFalse(office.exists)
        ended.tap()
        XCTAssertTrue(office.waitForExistence(timeout: 5))
        office.tap()
        let again = app.buttons["Pair again"]
        XCTAssertTrue(again.waitForExistence(timeout: 5))
        again.tap()
        XCTAssertTrue(app.navigationBars["Pair a computer"].waitForExistence(timeout: 5))
    }

    @MainActor func testPairingAsksBeforeUsingALinkAndExplainsAWrongOne() {
        continueAfterFailure = false
        let app = XCUIApplication()
        let english = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        // Opened by a link: says which computer, and waits.
        app.launchArguments = ["-CapsuleFixture", "pair"] + english
        app.launch()
        XCTAssertTrue(app.buttons["Pair"].waitForExistence(timeout: 20))
        let asked = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Workshop' AND label CONTAINS '192.168.1.50'")).firstMatch
        XCTAssertTrue(asked.exists)
        app.terminate()
        // Typed by hand: something else in the box is explained, and nothing is contacted.
        app.launchArguments = ["-CapsuleFixture", "computers", "-CapsuleSheet", "pairing", "-CapsuleCamera", "denied"] + english
        app.launch()
        let field = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Pairing link' AND (elementType == %d OR elementType == %d)",
                                                                        XCUIElement.ElementType.textView.rawValue, XCUIElement.ElementType.textField.rawValue)).firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 20))
        XCTAssertFalse(app.buttons["Pair"].exists)
        field.tap()
        field.typeText("hello")
        app.buttons["Pair"].tap()
        let wrong = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "isn't a Capsule pairing code")).firstMatch
        XCTAssertTrue(wrong.waitForExistence(timeout: 5))
    }

    @MainActor func testBrowseAProject() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-CapsuleSample", "YES", "-CapsuleOpen", "sample-thread-weather", "-CapsuleSheet", "project", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        func labelled(_ text: String) -> XCUIElement {
            app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
        }
        XCTAssertTrue(labelled("1 commit to push").waitForExistence(timeout: 20))
        app.buttons["Pull requests"].tap()
        XCTAssertTrue(labelled("Checks failing").waitForExistence(timeout: 5))
        app.buttons["Files"].tap()
        let search = app.searchFields.firstMatch
        XCTAssertTrue(search.waitForExistence(timeout: 5))
        search.tap()
        search.typeText("hourly")
        // The conversation behind the sheet names the file too.
        let hit = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'HourlyChart.swift' AND label CONTAINS 'Sources/Forecast'")).firstMatch
        XCTAssertTrue(hit.waitForExistence(timeout: 5))
        hit.tap()
        XCTAssertTrue(app.navigationBars["HourlyChart.swift"].waitForExistence(timeout: 5))
    }

    @MainActor func testStartAConversation() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-CapsuleSample", "YES", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        // The ⌘N shortcut is an invisible button of the same name, earlier in the tree.
        let named = app.buttons.matching(NSPredicate(format: "label == 'New conversation'"))
        XCTAssertTrue(named.firstMatch.waitForExistence(timeout: 20))
        XCTAssertGreaterThan(named.count, 1)
        named.element(boundBy: named.count - 1).tap()
        let start = app.buttons["Start conversation"]
        XCTAssertTrue(start.waitForExistence(timeout: 8))
        XCTAssertFalse(start.isEnabled)
        let agent = app.buttons["Agent"]
        XCTAssertTrue(agent.waitForExistence(timeout: 5))
        agent.tap()
        app.buttons["Codex"].firstMatch.tap()
        XCTAssertEqual(agent.value as? String, "Codex")
        let field = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message' AND (elementType == %d OR elementType == %d)",
                                                                        XCUIElement.ElementType.textView.rawValue, XCUIElement.ElementType.textField.rawValue)).firstMatch
        field.tap()
        field.typeText("Add wind speed")
        XCTAssertTrue(start.isEnabled)
        start.tap()
        XCTAssertTrue(start.waitForNonExistence(timeout: 8))
        let sent = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'You: Add wind speed'")).firstMatch
        XCTAssertTrue(sent.waitForExistence(timeout: 8))
    }

    @MainActor func testStartAConversationWithAPlanAndASkill() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-CapsuleSample", "YES", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        let named = app.buttons.matching(NSPredicate(format: "label == 'New conversation'"))
        XCTAssertTrue(named.firstMatch.waitForExistence(timeout: 20))
        named.element(boundBy: named.count - 1).tap()
        let start = app.buttons["Start conversation"], menu = app.buttons["Add to message"]
        XCTAssertTrue(menu.waitForExistence(timeout: 8))
        menu.tap()
        app.buttons["Plan first"].tap()
        XCTAssertTrue(app.buttons["Plan"].waitForExistence(timeout: 5))
        menu.tap()
        app.buttons["Skill"].tap()
        let details = app.buttons["Details for Inspect layout"]
        XCTAssertTrue(details.waitForExistence(timeout: 5))
        details.tap()
        app.buttons["Attach to next message"].tap()
        XCTAssertTrue(app.buttons["Skill: Inspect layout"].waitForExistence(timeout: 5))
        let field = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message' AND (elementType == %d OR elementType == %d)",
                                                                        XCUIElement.ElementType.textView.rawValue, XCUIElement.ElementType.textField.rawValue)).firstMatch
        field.tap()
        field.typeText("Add wind speed")
        keep(app, "New conversation with a plan and a skill")
        start.tap()
        XCTAssertTrue(start.waitForNonExistence(timeout: 8))
        XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'You: Add wind speed'")).firstMatch.waitForExistence(timeout: 8))
        // The conversation keeps planning, as if it had been turned on there.
        XCTAssertTrue(app.buttons["Plan"].waitForExistence(timeout: 5))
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
            XCTAssertTrue(app.staticTexts["Run npm test -- dates in weather-app"].waitForExistence(timeout: 20))
            let allow = app.buttons["Allow once"]
            let deny = app.buttons["Deny"]
            XCTAssertTrue(allow.waitForExistence(timeout: 5))
            if !deny.isHittable || !allow.isHittable { app.swipeUp() }
            XCTAssertTrue(deny.isHittable)
            XCTAssertTrue(allow.isHittable)
            XCTAssertFalse(app.buttons["Approval waiting"].exists)
            XCTAssertTrue(app.buttons["Stop the running turn"].isHittable)
            let screenshot = XCTAttachment(screenshot: app.screenshot())
            screenshot.lifetime = .keepAlways
            add(screenshot)
            app.terminate()
        }
        app.launch()
        let allow = app.buttons["Allow once"]
        XCTAssertTrue(allow.waitForExistence(timeout: 20))
        // The card ignores taps for its first 0.6 s.
        Thread.sleep(forTimeInterval: 1)
        allow.tap()
        let answered = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Allowed once' AND label CONTAINS 'npm test -- dates'")).firstMatch
        XCTAssertTrue(answered.waitForExistence(timeout: 8))
        XCTAssertTrue(app.buttons["Stop the running turn"].waitForNonExistence(timeout: 5))
    }

    @MainActor private func keep(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    /// The app keeps a draft on purpose, so one from an earlier run can still be in the box.
    @MainActor private func empty(_ box: XCUIElement) {
        guard let left = box.value as? String, !left.isEmpty, left != box.placeholderValue else { return }
        box.typeKey("a", modifierFlags: .command)
        box.typeText(XCUIKeyboardKey.delete.rawValue)
    }

    @MainActor func testChangeAQueuedMessage() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-CapsuleSample", "YES", "-CapsuleOpen", "sample-thread-tests", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        func box() -> XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message' AND (elementType == %d OR elementType == %d)",
                                                                                          XCUIElement.ElementType.textView.rawValue, XCUIElement.ElementType.textField.rawValue)).firstMatch }
        XCTAssertTrue(box().waitForExistence(timeout: 20))
        box().tap()
        empty(box())
        box().typeText("Then update the notes")
        // It would go into the running turn; held down, the button offers the queue instead.
        app.buttons["Send into this turn"].press(forDuration: 1.2)
        let queue = app.buttons["Send after this turn"]
        XCTAssertTrue(queue.waitForExistence(timeout: 5))
        queue.tap()
        let queued = app.buttons["1 queued"]
        XCTAssertTrue(queued.waitForExistence(timeout: 5))
        queued.tap()
        // What's being written waits while the queued message is changed.
        box().tap()
        box().typeText("Half a thought")
        app.buttons["Options for queued message 1"].tap()
        app.buttons["Edit"].tap()
        XCTAssertTrue(app.buttons["Editing queued message"].waitForExistence(timeout: 5))
        XCTAssertEqual(box().value as? String, "Then update the notes")
        keep(app, "Editing a queued message")
        box().typeText(" and the changelog")
        app.buttons["Save queued message"].tap()
        XCTAssertTrue(app.buttons["Editing queued message"].waitForNonExistence(timeout: 5))
        XCTAssertEqual(box().value as? String, "Half a thought")
        XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'the notes and the changelog'")).firstMatch.exists)
    }

    @MainActor func testPointAtAFile() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-CapsuleSample", "YES", "-CapsuleOpen", "sample-thread-weather", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        let box = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message' AND (elementType == %d OR elementType == %d)",
                                                                       XCUIElement.ElementType.textView.rawValue, XCUIElement.ElementType.textField.rawValue)).firstMatch
        XCTAssertTrue(box.waitForExistence(timeout: 20))
        box.tap()
        empty(box)
        box.typeText("Look at @hourly")
        let file = app.buttons["Sources/Forecast/HourlyChart.swift"]
        XCTAssertTrue(file.waitForExistence(timeout: 5))
        keep(app, "Files after an at sign")
        file.tap()
        XCTAssertEqual((box.value as? String)?.trimmingCharacters(in: .whitespaces), "Look at @Sources/Forecast/HourlyChart.swift")
        XCTAssertTrue(file.waitForNonExistence(timeout: 5))
    }
}
