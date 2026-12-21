import AppKit
import WebKit
import UniformTypeIdentifiers

// The Python process owns USB and the loopback server. Pump AppKit on its
// main thread and return to Python for cleanup, including stopping the motors.
public typealias Status = @convention(c) (Int32) -> Int32

@MainActor
private final class Dashboard: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate,
    WKUIDelegate, WKDownloadDelegate, NSToolbarDelegate
{
    let home: URL
    let status: Status
    let window = NSWindow(
        contentRect: NSRect(x: 0, y: 0, width: 1120, height: 780),
        styleMask: [.titled, .closable, .miniaturizable, .resizable],
        backing: .buffered, defer: false)
    let split = NSSplitViewController()
    let sidebar = Sidebar()
    let web: WKWebView = {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        return WKWebView(frame: .zero, configuration: config)
    }()
    var observingURL: NSKeyValueObservation?
    let back = NSToolbarItem.Identifier("back")
    let forward = NSToolbarItem.Identifier("forward")
    let help = NSToolbarItem.Identifier("help")
    let divider = NSToolbarItem.Identifier("divider")
    var current: Page?
    var helpMenu: NSMenu {
        let menu = NSMenu(title: "Help")
        for (label, url) in [
            (
                "Bulk flash guide",
                "https://github.com/tscircuit/motorcontrol/tree/main/desktop#bulk-flash-and-spin-test"
            ),
            ("Motor setup video", "https://www.youtube.com/watch?v=YNoK7rbiVIM"),
            ("Motorcontrol on GitHub", "https://github.com/tscircuit/motorcontrol"),
            ("tscircuit Store", "https://shop.tscircuit.com/"),
        ] {
            let item = menu.addItem(withTitle: label, action: #selector(openHelp), keyEquivalent: "")
            item.target = self
            item.representedObject = URL(string: url)
        }
        return menu
    }

    @objc func openHelp(_ sender: NSMenuItem) {
        if let url = sender.representedObject as? URL { NSWorkspace.shared.open(url) }
    }

    @objc func openPage(_ sender: NSMenuItem) { navigate(Page.all[sender.tag]) }

    func navigate(_ page: Page) {
        guard current?.path != page.path else { return }
        if let from = current {
            sidebar.select(from)
            guard status(2) == 0 else {
                warn("Finish the current operation before switching views.")
                return
            }
            // Motors and Firmware share the same controller store. Use the
            // app's own in-place routing to preserve open USB sessions.
            let shared = ["/", "/firmware.html"]
            if shared.contains(from.path) && shared.contains(page.path) {
                let selector = page.path == "/" ? ".siteNav .brand" : ".siteNav a[href='firmware.html']"
                web.callAsyncJavaScript(
                    "document.querySelector(selector).click()",
                    arguments: ["selector": selector], in: nil, in: .page
                ) { [weak self] result in
                    if case .failure = result {
                        self?.warn("The dashboard is still loading. Try again in a moment.")
                    }
                }
                return
            }
        }
        guard let url = URL(string: page.path, relativeTo: home)?.absoluteURL else { return }
        web.load(URLRequest(url: url))
    }

    func syncNavigation() {
        guard let url = web.url, local(url) else { return }
        window.toolbar?.validateVisibleItems()
        guard let page = Page.lookup(url.path) else { return }
        current = page
        sidebar.select(page)
        window.title = page.name
        UserDefaults.standard.set(page.path, forKey: "lastPage")
    }

    func toolbarDefaultItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        [.toggleSidebar, divider, back, forward, .flexibleSpace, help]
    }
    func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        toolbarDefaultItemIdentifiers(toolbar)
    }

    func toolbar(
        _ toolbar: NSToolbar, itemForItemIdentifier id: NSToolbarItem.Identifier,
        willBeInsertedIntoToolbar flag: Bool
    ) -> NSToolbarItem? {
        if id == divider {
            return NSTrackingSeparatorToolbarItem(identifier: id, splitView: split.splitView, dividerIndex: 0)
        }
        if id == help {
            let item = NSMenuToolbarItem(itemIdentifier: id)
            item.image = NSImage(systemSymbolName: "questionmark.circle", accessibilityDescription: "Help")
            item.label = "Help"
            item.toolTip = "Guides and resources"
            item.menu = helpMenu
            return item
        }
        if id == back || id == forward {
            let item = NSToolbarItem(itemIdentifier: id)
            item.label = id == back ? "Back" : "Forward"
            item.toolTip = item.label
            item.target = web
            item.action = id == back ? #selector(WKWebView.goBack(_:)) : #selector(WKWebView.goForward(_:))
            item.image = NSImage(
                systemSymbolName: id == back ? "chevron.left" : "chevron.right",
                accessibilityDescription: item.label)
            return item
        }
        return nil
    }

    var timer: Timer?

    init(_ url: URL, _ status: @escaping Status) {
        home = url
        self.status = status
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu = NSMenu()
        let app = NSMenu()
        menu.addItem(withTitle: "Motorcontrol Desktop", action: nil, keyEquivalent: "").submenu = app
        app.addItem(
            withTitle: "About Motorcontrol Desktop",
            action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(
            withTitle: "Hide Motorcontrol Desktop", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(.separator())
        app.addItem(
            withTitle: "Quit Motorcontrol Desktop", action: #selector(NSApplication.terminate(_:)),
            keyEquivalent: "q")
        let edit = NSMenu(title: "Edit")
        menu.addItem(withTitle: "Edit", action: nil, keyEquivalent: "").submenu = edit
        for (title, key) in [("Undo", "z"), ("Cut", "x"), ("Copy", "c"), ("Paste", "v"), ("Select All", "a")] {
            let action = title == "Select All" ? "selectAll:" : title.lowercased() + ":"
            edit.addItem(withTitle: title, action: Selector(action), keyEquivalent: key)
        }
        let pages = NSMenu(title: "View")
        menu.addItem(withTitle: "View", action: nil, keyEquivalent: "").submenu = pages
        let toggle = pages.addItem(
            withTitle: "Toggle Sidebar", action: #selector(NSSplitViewController.toggleSidebar(_:)),
            keyEquivalent: "s")
        toggle.keyEquivalentModifierMask = [.command, .control]
        toggle.target = split
        pages.addItem(.separator())
        for (index, page) in Page.all.enumerated() {
            let item = pages.addItem(
                withTitle: page.name, action: #selector(openPage), keyEquivalent: String(index + 1))
            item.tag = index
            item.target = self
        }
        let view = NSMenu(title: "Window")
        menu.addItem(withTitle: "Window", action: nil, keyEquivalent: "").submenu = view
        view.addItem(withTitle: "Back", action: #selector(WKWebView.goBack(_:)), keyEquivalent: "[")
        view.addItem(withTitle: "Forward", action: #selector(WKWebView.goForward(_:)), keyEquivalent: "]")
        view.addItem(.separator())
        view.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        view.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        menu.addItem(withTitle: "Help", action: nil, keyEquivalent: "").submenu = helpMenu
        NSApp.mainMenu = menu

        window.title =
            Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String ?? "Motorcontrol Desktop"
        window.isReleasedWhenClosed = false
        window.styleMask.insert(.fullSizeContentView)
        window.delegate = self
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        let content = NSViewController()
        let container = NSView()
        content.view = container
        web.translatesAutoresizingMaskIntoConstraints = false
        container.addSubview(web)
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: container.safeAreaLayoutGuide.topAnchor),
            web.bottomAnchor.constraint(equalTo: container.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: container.trailingAnchor),
        ])
        let navigation = NSSplitViewItem(sidebarWithViewController: sidebar)
        navigation.minimumThickness = 200
        navigation.maximumThickness = 280
        navigation.preferredThicknessFraction = 0.19
        navigation.canCollapse = true
        navigation.allowsFullHeightLayout = true
        let detail = NSSplitViewItem(viewController: content)
        detail.minimumThickness = 480
        split.addSplitViewItem(navigation)
        split.addSplitViewItem(detail)
        split.splitView.autosaveName = "Motorcontrol Split"
        sidebar.choose = { [weak self] page in self?.navigate(page) }
        window.contentViewController = split
        let toolbar = NSToolbar(identifier: "Motorcontrol")
        toolbar.delegate = self
        toolbar.displayMode = .iconOnly
        window.toolbarStyle = .unified
        window.toolbar = toolbar
        window.contentMinSize = NSSize(width: 720, height: 510)
        if let frame = NSScreen.main?.visibleFrame {
            window.setContentSize(NSSize(width: min(1120, frame.width - 44), height: min(780, frame.height - 76)))
        }
        window.center()
        window.setFrameAutosaveName("Motorcontrol Dashboard")
        observingURL = web.observe(\.url, options: [.new]) { [weak self] _, _ in
            DispatchQueue.main.async { self?.syncNavigation() }
        }
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        var start = URLComponents(url: home, resolvingAgainstBaseURL: false)
        if home.path == "/", let path = UserDefaults.standard.string(forKey: "lastPage"), Page.lookup(path) != nil {
            start?.path = path
        }
        web.load(URLRequest(url: start?.url ?? home))
        timer = Timer.scheduledTimer(
            timeInterval: 0.3, target: self,
            selector: #selector(checkForQuit), userInfo: nil, repeats: true)
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if window.isMiniaturized { window.deminiaturize(nil) }
        window.makeKeyAndOrderFront(nil)
        return true
    }

    func applicationDidResignActive(_ notification: Notification) {
        // WebKit may still report a visible document behind another app.
        _ = status(3)
    }

    @objc func checkForQuit() {
        if status(0) == 1 { stop() }
    }

    func stop() {
        timer?.invalidate()
        window.orderOut(nil)
        NSApp.stop(nil)
        // When the dashboard's Quit button fired, wake the event loop as well.
        if let event = NSEvent.otherEvent(
            with: .applicationDefined, location: .zero, modifierFlags: [], timestamp: 0,
            windowNumber: 0, context: nil, subtype: 0, data1: 0, data2: 0)
        {
            NSApp.postEvent(event, atStart: true)
        }
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if status(1) == 1 {
            stop()
        } else {
            warn("Wait for programming to finish or stop the motor test before quitting.")
        }
        return .terminateCancel
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        NSApp.terminate(nil)
        return false
    }

    func warn(_ message: String) {
        let alert = NSAlert()
        alert.messageText = message
        alert.beginSheetModal(for: window)
    }

    func local(_ url: URL) -> Bool {
        url.scheme == home.scheme && url.host == home.host && url.port == home.port
    }

    func webView(
        _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = action.request.url else {
            decisionHandler(.cancel)
            return
        }
        if action.shouldPerformDownload
            && (local(url)
                || (url.scheme == "blob" && url.absoluteString.hasPrefix("blob:http://127.0.0.1:\(home.port!)/")))
        {
            decisionHandler(.download)
        } else if local(url) {
            if action.targetFrame?.isMainFrame != false && current != nil && status(2) != 0 {
                decisionHandler(.cancel)
                warn("Finish the current operation before switching views.")
            } else if action.targetFrame == nil {
                decisionHandler(.cancel)
                web.load(action.request)
            } else {
                decisionHandler(.allow)
            }
        } else {
            decisionHandler(.cancel)
            if action.navigationType == .linkActivated && url.scheme == "https" {
                NSWorkspace.shared.open(url)
            }
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        syncNavigation()
        window.makeFirstResponder(web)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        web.load(URLRequest(url: home))
        warn("The dashboard restarted. Check the controllers before continuing.")
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(
        _ download: WKDownload, decideDestinationUsing response: URLResponse,
        suggestedFilename: String, completionHandler: @escaping (URL?) -> Void
    ) {
        let panel = NSSavePanel()
        if suggestedFilename.lowercased().hasSuffix(".csv") {
            panel.allowedContentTypes = [.commaSeparatedText]
            panel.isExtensionHidden = false
        }
        panel.nameFieldStringValue = (suggestedFilename as NSString).lastPathComponent
        panel.beginSheetModal(for: window) { result in completionHandler(result == .OK ? panel.url : nil) }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if (error as NSError).code != NSURLErrorCancelled { warn(error.localizedDescription) }
    }

    func webView(
        _ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void
    ) {
        let alert = NSAlert()
        alert.messageText = message
        alert.beginSheetModal(for: window) { _ in completionHandler() }
    }

    func webView(
        _ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void
    ) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "Cancel")
        alert.addButton(withTitle: "Continue")
        alert.beginSheetModal(for: window) { result in completionHandler(result == .alertSecondButtonReturn) }
    }

    func webView(
        _ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
        initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void
    ) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.beginSheetModal(for: window) { result in completionHandler(result == .OK ? panel.urls : nil) }
    }
}

@MainActor
@_cdecl("motorcontrol_window")
public func runWindow(_ launch: UnsafePointer<CChar>, _ status: @escaping Status) -> Int32 {
    guard let url = URL(string: String(cString: launch)), url.scheme == "http", url.host == "127.0.0.1",
        url.port != nil
    else { return 1 }
    let app = NSApplication.shared
    app.setActivationPolicy(.regular)
    let dashboard = Dashboard(url, status)
    app.delegate = dashboard
    withExtendedLifetime(dashboard) { app.run() }
    return 0
}
