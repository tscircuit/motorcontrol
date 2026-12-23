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

/** The setup walkthrough: plug in, connect, more motors, arrow keys. */
export const howToVideo = "https://www.youtube.com/watch?v=YNoK7rbiVIM";

export function FirmwareWarning() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
      <path fill="currentColor" d="M6.8 2a1.38 1.38 0 0 1 2.4 0l6.1 10.7a1.38 1.38 0 0 1-1.2 2.05H1.9A1.38 1.38 0 0 1 .7 12.7Z" />
      <path stroke="white" strokeWidth="1.65" strokeLinecap="round" d="M8 5.7v3.5M8 11.9v.1" />
    </svg>
  );
}

export interface SiteHeaderProps {
  page: string;
  /** In the Motors app, page changes happen in place so motors stay connected. */
  onNavigate?: (event: MouseEvent<HTMLAnchorElement>, href: string) => void;
  /** A connected motor runs outdated firmware. */
  firmwareAlert?: boolean;
  desktop?: boolean;
}

export function SiteHeader({ page, onNavigate, firmwareAlert, desktop }: SiteHeaderProps) {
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
            {firmwareAlert ? <span className="navAlert" role="img" aria-label="Check firmware" title="Check connected firmware"><FirmwareWarning /></span> : null}
          </a>
          {desktop ? (
            <a className="desktopLink" href="/_desktop/batch.html">Bulk flash</a>
          ) : (
            <a className="desktopLink" href="desktop.html" aria-current={current("desktop.html")} target={onNavigate ? "_blank" : undefined} rel="noopener noreferrer" title="Download Motorcontrol Desktop">Desktop</a>
          )}
          <a href="assets.html" aria-current={current("assets.html")}>Printable parts</a>
          <a href={howToVideo} target="_blank" rel="noopener noreferrer">
            <span className="navIconLabel">Instructions</span>
            <svg className="navIcon" viewBox="0 0 20 20" aria-hidden="true">
              <rect x="2" y="4" width="16" height="12" rx="3" /><path className="navIconPlay" d="m8.5 7.5 4 2.5-4 2.5z" />
            </svg>
          </a>
          <a
            href="https://shop.tscircuit.com/products/nema17-motor-with-integrated-usb-controller-usb-pd-power"
            target="_blank"
            rel="noopener noreferrer"
          >
            Shop
          </a>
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
