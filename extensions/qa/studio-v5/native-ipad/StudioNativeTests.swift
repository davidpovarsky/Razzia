import XCTest

final class StudioNativeTests: XCTestCase {
    private var app: XCUIApplication!
    override func setUpWithError() throws {
        continueAfterFailure=false
        app=XCUIApplication(bundleIdentifier:"dev.tadazz.studiov5.nativeqa")
        let environment=ProcessInfo.processInfo.environment
        for key in ["STUDIO_QA_URL","STUDIO_QA_RUN_ID","STUDIO_QA_SOURCE_COMMIT","STUDIO_QA_INDEX_SHA256","STUDIO_QA_UI_LANGUAGE","STUDIO_QA_LEAF_SHA256"] {
            app.launchEnvironment[key]=try XCTUnwrap(environment[key],"Missing external setting "+key)
        }
        XCUIDevice.shared.orientation = .portrait
        app.launch()
        XCTAssertTrue(app.staticTexts["native-qa-state"].waitForExistence(timeout:90))
    }
    private func state() -> [String:Any] {
        let value=app.staticTexts["native-qa-state"].value as? String ?? "{}"
        return (try? JSONSerialization.jsonObject(with:Data(value.utf8))) as? [String:Any] ?? [:]
    }
    private func wait(_ name:String,timeout:TimeInterval=60,_ check:@escaping ([String:Any])->Bool) {
        let expectation=XCTNSPredicateExpectation(predicate:NSPredicate { _,_ in check(self.state()) },object:nil)
        XCTAssertEqual(XCTWaiter.wait(for:[expectation],timeout:timeout),.completed,name)
    }
    private func entries() -> [[String:Any]] { state()["elements"] as? [[String:Any]] ?? [] }
    private func entry(testid:String) -> [String:Any]? { entries().first { $0["testid"] as? String == testid } }
    private func visible(_ item:[String:Any]) -> Bool {
        guard let r=item["rect"] as? [String:Double],let viewport=state()["visualViewport"] as? [String:Double] else { return false }
        return (r["width"] ?? 0)>0 && (r["height"] ?? 0)>0 &&
            (r["x"] ?? -999)>=(viewport["offsetLeft"] ?? 0) &&
            (r["x"] ?? 999)+(r["width"] ?? 0)<=(viewport["offsetLeft"] ?? 0)+(viewport["width"] ?? 0) &&
            (r["y"] ?? -999)>=(viewport["offsetTop"] ?? 0) &&
            (r["y"] ?? 999)+(r["height"] ?? 0)<=(viewport["offsetTop"] ?? 0)+(viewport["height"] ?? 0)
    }
    private func tap(_ item:[String:Any]) {
        guard visible(item) else { XCTFail("Observed DOM target must be visible before native tap");return }
        guard let rect=item["rect"] as? [String:Double] else { XCTFail("No observed DOM rect");return }
        let viewport=state()["visualViewport"] as? [String:Double] ?? [:]
        let scale=viewport["scale"] ?? 1
        let x=((rect["x"] ?? 0)+(rect["width"] ?? 0)/2-(viewport["offsetLeft"] ?? 0))*scale
        let y=((rect["y"] ?? 0)+(rect["height"] ?? 0)/2-(viewport["offsetTop"] ?? 0))*scale
        app.webViews.firstMatch.coordinate(withNormalizedOffset:CGVector(dx:0,dy:0)).withOffset(CGVector(dx:x,dy:y)).tap()
    }
    private func tap(testid:String) {
        guard let item=entry(testid:testid) else { XCTFail("Missing observed DOM element \(testid)");return }
        XCTAssertTrue(visible(item),"Element \(testid) must be visible before native tap")
        tap(item)
    }
    private func reveal(_ name:String,matching predicate:([String:Any])->Bool) -> [String:Any]? {
        for _ in 0..<10 {
            guard let item=entries().first(where:predicate) else { XCTFail("Observed target unavailable: "+name);return nil }
            if visible(item) { return item }
            let rect=item["rect"] as? [String:Double] ?? [:]
            let viewport=state()["visualViewport"] as? [String:Double] ?? [:]
            if (rect["y"] ?? 0)<(viewport["offsetTop"] ?? 0) {
                app.webViews.firstMatch.swipeDown()
            } else {
                app.webViews.firstMatch.swipeUp()
            }
            Thread.sleep(forTimeInterval:2.8)
        }
        XCTFail("Observed target did not become visible: "+name)
        return nil
    }
    private func dismissKeyboard() {
        app.buttons["native-qa-dismiss-keyboard"].tap()
        wait("Native host dismisses the software keyboard") { $0["nativeKeyboardVisible"] as? Bool==false }
    }
    private func record(_ name:String) {
        let before=state()["nativeRecordCount"] as? Int ?? 0
        app.buttons["native-qa-record"].tap()
        wait("Native record \(name)",timeout:10) { ($0["nativeRecordCount"] as? Int ?? 0)>before }
        wait("simctl screenshot acknowledgement \(name)",timeout:30) { $0["nativeScreenshotAcknowledged"] as? Bool==true }
        let data=try! JSONSerialization.data(withJSONObject:state(),options:[.prettyPrinted,.sortedKeys])
        let attachment=XCTAttachment(data:data,uniformTypeIdentifier:"public.json")
        attachment.name=name+"-geometry";attachment.lifetime = .keepAlways;add(attachment)
        let image=XCTAttachment(screenshot:XCUIScreen.main.screenshot())
        image.name=name;image.lifetime = .keepAlways;add(image)
        Thread.sleep(forTimeInterval:0.5)
    }
    func testNativeQuestionKeyboardAndRotation() throws {
        wait("Normal guest library opens",timeout:120) { ($0["href"] as? String ?? "").contains("/studio/games") && !(($0["gameLinks"] as? [[String:Any]]) ?? []).isEmpty }
        record("01-guest-library-portrait")
        let links=state()["gameLinks"] as? [[String:Any]] ?? []
        guard let royal=links.first(where:{($0["title"] as? String ?? "").localizedCaseInsensitiveContains("Royal")}),
              let href=royal["href"] as? String,
              let observed=reveal("observed Royal edit link",matching:{$0["href"] as? String==href}) else { XCTFail("Royal sample visible link unavailable");return }
        tap(observed)
        let language=try XCTUnwrap(ProcessInfo.processInfo.environment["STUDIO_QA_UI_LANGUAGE"])
        let direction=language=="he" ? "rtl" : "ltr"
        wait("Native editor opens in the requested observed UI language",timeout:120) {
            ($0["href"] as? String ?? "").contains("/manager/quizz/") && $0["simple"] as? Bool==true &&
            ($0["locale"] as? String)==language && ($0["direction"] as? String)==direction
        }
        let gameURL=state()["href"] as? String
        guard let quiz=reveal("quiz card header",matching:{$0["testid"] as? String=="simple-card-open" && $0["screenKind"] as? String=="quiz"}) else { return }
        if quiz["expanded"] as? String != "true" { tap(quiz) }
        wait("Actual quiz fields are expanded") { s in (s["elements"] as? [[String:Any]] ?? []).contains{$0["id"] as? String=="editor-question-text"} }
        guard let question=reveal("Simple question textarea",matching:{$0["id"] as? String=="editor-question-text"}) else { return }
        record("02-simple-portrait-fields")
        tap(question)
        app.typeText(" native")
        wait("Software keyboard and genuine textarea focus") { s in
            s["nativeKeyboardVisible"] as? Bool==true && (s["focused"] as? [String:Any])?["id"] as? String=="editor-question-text"
        }
        record("03-simple-portrait-keyboard")
        let portrait=state()["visualViewport"] as? [String:Double] ?? [:]
        XCTAssertLessThan(portrait["height"] ?? 9999, (state()["nativeWebBounds"] as? [String:Double])?["height"] ?? 0)
        XCUIDevice.shared.orientation = .landscapeLeft
        wait("Landscape viewport and retained textarea focus",timeout:90) { s in
            let v=s["nativeDeviceBounds"] as? [String:Double] ?? [:]
            return (v["width"] ?? 0)>(v["height"] ?? 9999) &&
                s["nativeKeyboardVisible"] as? Bool==true &&
                (s["focused"] as? [String:Any])?["id"] as? String=="editor-question-text"
        }
        record("04-simple-landscape-keyboard")
        dismissKeyboard()
        app.webViews.firstMatch.pinch(withScale:1.25,velocity:1)
        wait("Native pinch changes the observed visual viewport scale",timeout:15) {
            (($0["visualViewport"] as? [String:Double])?["scale"] ?? 1)>1.05
        }
        record("05-simple-landscape-native-pinch")
        if ((state()["visualViewport"] as? [String:Double])?["scale"] ?? 1)>1.02 {
            app.webViews.firstMatch.pinch(withScale:0.8,velocity:-1)
            Thread.sleep(forTimeInterval:3)
        }
        guard let advanced=reveal("Advanced mode button",matching:{$0["testid"] as? String=="studio-mode-advanced"}) else { return }
        tap(advanced)
        wait("Advanced is a distinct editor on the same observed game URL") { $0["simple"] as? Bool==false && ($0["href"] as? String)==gameURL }
        record("06-advanced-landscape")
        XCUIDevice.shared.orientation = .portrait
        wait("Portrait device viewport",timeout:90) { s in let v=s["nativeDeviceBounds"] as? [String:Double] ?? [:];return (v["height"] ?? 0)>(v["width"] ?? 9999) }
        record("07-advanced-portrait")
        if (state()["editorPanel"] as? [String:Any])?["visible"] as? Bool != true {
            let editText=language=="he" ? "\u{05E2}\u{05E8}\u{05D9}\u{05DB}\u{05D4}" : "Edit"
            if let edit=reveal("Advanced Edit panel button",matching:{($0["text"] as? String ?? "").trimmingCharacters(in:.whitespacesAndNewlines)==editText}) { tap(edit) }
        }
        guard let advancedQuestion=reveal("Advanced question textarea",matching:{$0["id"] as? String=="editor-question-text"}) else { return }
        tap(advancedQuestion)
        app.typeText(" test")
        wait("Advanced genuine textarea focus and software keyboard") { s in
            s["nativeKeyboardVisible"] as? Bool==true &&
            (s["focused"] as? [String:Any])?["id"] as? String=="editor-question-text"
        }
        record("08-advanced-portrait-keyboard")
        let doc=state()["document"] as? [String:Double] ?? [:]
        XCTAssertLessThanOrEqual(doc["scrollWidth"] ?? 99999,(doc["clientWidth"] ?? 0)+1)
    }
}
