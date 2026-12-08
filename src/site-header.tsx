import type { MouseEvent } from "react";

// The earlier single-purpose dashboards. They still work and keep their URLs;
// the Motors page replaces them for everyday use.
const legacyPages = [
  ["motor-bench.html", "Motor bench"],
  ["single-motor.html", "Single stepper jog"],
  ["gantry.html", "Two-axis gantry"],
  ["three-axis-gantry.html", "Three-axis gantry"],
  ["bldc.html", "Brushless motor (BLDC)"],
];

const resources = [
  ["manual/NEMA17-Kit-Booklet.pdf", "NEMA17 kit booklet (PDF)"],
  ["https://github.com/tscircuit/motorcontrol", "Source on GitHub"],
];

export interface SiteHeaderProps {
  page: string;
  /** In the Motors app, page changes happen in place so motors stay connected. */
  onNavigate?: (event: MouseEvent<HTMLAnchorElement>, href: string) => void;
  /** A connected motor runs outdated firmware. */
  firmwareAlert?: boolean;
}

export function SiteHeader({ page, onNavigate, firmwareAlert }: SiteHeaderProps) {
  const inApp = (href: string) => (onNavigate ? (event: MouseEvent<HTMLAnchorElement>) => onNavigate(event, href) : undefined);
  const current = (href: string) => (page === href ? "page" as const : undefined);
  return (
    <header className="siteHeader">
      <nav className="siteNav" aria-label="Motorcontrol">
        <a className="brand" href="/" onClick={inApp("/")}>
          <img fetchPriority="low" src="assets/tscircuit-mark.png" width="30" height="30" alt="tscircuit" />
          Motorcontrol
        </a>
        <div className="navItems">
          <a href="/" aria-current={current("index.html")} onClick={inApp("/")}>Motors</a>
          <a href="firmware.html" aria-current={current("firmware.html")} onClick={inApp("firmware.html")}>
            Firmware
            {firmwareAlert ? <span className="navAlert" title="A firmware update is available">!</span> : null}
          </a>
          <a href="assets.html" aria-current={current("assets.html")}>Printable parts</a>
          <details className="navGroup" name="motorcontrol-navigation">
            <summary>More</summary>
            <div className="navList">
              {resources.map(([href, label]) => <a key={href} href={href}>{label}</a>)}
              <p className="navLabel">Legacy pages</p>
              {legacyPages.map(([href, label]) => (
                <a key={href} href={href} aria-current={current(href!)}>{label}</a>
              ))}
            </div>
          </details>
        </div>
      </nav>
    </header>
  );
}
