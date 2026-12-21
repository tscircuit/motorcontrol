import AppKit

struct Page {
    let name: String
    let symbol: String
    let path: String

    static let groups: [(String, [Page])] = [
        (
            "Workspace",
            [
                Page(name: "Motors", symbol: "gauge", path: "/"),
                Page(name: "Bulk flash", symbol: "bolt.fill", path: "/_desktop/batch.html"),
                Page(name: "Firmware", symbol: "cpu", path: "/firmware.html"),
            ]
        ),
        (
            "Control",
            [
                Page(name: "Motor bench", symbol: "waveform.path.ecg", path: "/motor-bench.html"),
                Page(name: "Single stepper", symbol: "arrow.triangle.2.circlepath", path: "/single-motor.html"),
                Page(name: "Brushless", symbol: "fanblades", path: "/bldc.html"),
                Page(name: "2-axis gantry", symbol: "move.3d", path: "/gantry.html"),
                Page(name: "3-axis gantry", symbol: "cube", path: "/three-axis-gantry.html"),
            ]
        ),
        (
            "Library",
            [
                Page(name: "Printable parts", symbol: "square.3.layers.3d", path: "/assets.html")
            ]
        ),
    ]

    static let all = groups.flatMap { $0.1 }
    static func lookup(_ path: String) -> Page? {
        all.first { $0.path == (path == "/index.html" ? "/" : path) }
    }
}

@MainActor
final class Sidebar: NSViewController, NSTableViewDataSource, NSTableViewDelegate {
    private let table = NSTableView()
    private let rows: [(name: String, page: Page?)] = Page.groups.flatMap { section, items in
        [(section, nil)] + items.map { ($0.name, Optional($0)) }
    }
    var choose: ((Page) -> Void)?
    private var updating = false

    override func loadView() {
        let scroll = NSScrollView()
        scroll.hasVerticalScroller = true
        scroll.drawsBackground = false
        scroll.borderType = .noBorder
        let column = NSTableColumn(identifier: NSUserInterfaceItemIdentifier("Page"))
        column.resizingMask = .autoresizingMask
        table.addTableColumn(column)
        table.headerView = nil
        table.style = .sourceList
        table.floatsGroupRows = false
        table.columnAutoresizingStyle = .uniformColumnAutoresizingStyle
        table.allowsEmptySelection = false
        table.allowsMultipleSelection = false
        table.dataSource = self
        table.delegate = self
        table.setAccessibilityLabel("Motorcontrol")
        scroll.documentView = table
        view = scroll
    }

    func select(_ page: Page) {
        guard let index = rows.firstIndex(where: { $0.page?.path == page.path }), table.selectedRow != index else {
            return
        }
        updating = true
        table.selectRowIndexes(IndexSet(integer: index), byExtendingSelection: false)
        table.scrollRowToVisible(index)
        updating = false
    }

    func numberOfRows(in tableView: NSTableView) -> Int { rows.count }
    func tableView(_ tableView: NSTableView, isGroupRow row: Int) -> Bool { rows[row].page == nil }
    func tableView(_ tableView: NSTableView, heightOfRow row: Int) -> CGFloat { rows[row].page == nil ? 24 : 30 }
    func tableView(_ tableView: NSTableView, shouldSelectRow row: Int) -> Bool { rows[row].page != nil }

    func tableViewSelectionDidChange(_ notification: Notification) {
        if !updating, table.selectedRow >= 0, let page = rows[table.selectedRow].page {
            choose?(page)
        }
    }

    func tableView(_ tableView: NSTableView, viewFor column: NSTableColumn?, row: Int) -> NSView? {
        let item = rows[row]
        let cell = NSTableCellView()
        let label = NSTextField(labelWithString: item.name)
        label.font = .systemFont(ofSize: 13)
        label.lineBreakMode = .byTruncatingTail
        label.translatesAutoresizingMaskIntoConstraints = false
        cell.textField = label
        cell.addSubview(label)
        label.trailingAnchor.constraint(lessThanOrEqualTo: cell.trailingAnchor).isActive = true
        if let page = item.page {
            let image =
                NSImage(systemSymbolName: page.symbol, accessibilityDescription: nil)
                ?? NSImage(systemSymbolName: "gearshape", accessibilityDescription: nil)
            let icon = NSImageView()
            icon.image = image
            icon.symbolConfiguration = .init(pointSize: 15, weight: .medium)
            icon.contentTintColor = .controlAccentColor
            icon.translatesAutoresizingMaskIntoConstraints = false
            cell.imageView = icon
            cell.addSubview(icon)
            NSLayoutConstraint.activate([
                icon.leadingAnchor.constraint(equalTo: cell.leadingAnchor, constant: 2),
                icon.centerYAnchor.constraint(equalTo: cell.centerYAnchor),
                icon.widthAnchor.constraint(equalToConstant: 20),
                label.leadingAnchor.constraint(equalTo: icon.trailingAnchor, constant: 7),
                label.centerYAnchor.constraint(equalTo: cell.centerYAnchor),
            ])
        } else {
            label.font = .systemFont(ofSize: 11, weight: .semibold)
            label.textColor = .secondaryLabelColor
            label.leadingAnchor.constraint(equalTo: cell.leadingAnchor, constant: 2).isActive = true
            label.bottomAnchor.constraint(equalTo: cell.bottomAnchor, constant: -3).isActive = true
        }
        return cell
    }
}
