import { SiteHeader } from "./site-header";

// The signing workflow publishes under a separate tag without moving the
// tscircuit-desktop "latest" release. Update only after both builds are signed.
const tag = "motorcontrol-12c9a993538d";
const releases = "https://github.com/tscircuit/tscircuit-desktop/releases";
const download = `${releases}/download/${tag}`;

function Installer({ platform, file, arch }: {platform: string; file: string; arch: string}) {
  return (
    <a className="installer" href={`${download}/${file}`}>
      <svg viewBox="0 0 24 24" aria-hidden="true" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5" />
      </svg>
      <span>Download for {platform}<small>{arch}</small></span>
    </a>
  );
}

export function DesktopPage() {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Download Motorcontrol Desktop · tscircuit</title>
        <link rel="icon" href="assets/tscircuit-mark.png" />
        <link rel="stylesheet" href="site-nav.css" />
        <link rel="stylesheet" href="motors.css" />
        <link rel="stylesheet" href="desktop.css" />
        <script defer src="site-nav.js" />
      </head>
      <body>
        <SiteHeader page="desktop.html" />
        <main className="page downloads">
          <h1>Motorcontrol Desktop</h1>
          <p className="lede">Flash firmware v0.5.0 on up to eight SS8812T NEMA17 controllers at once. Check each board over USB, test one turn and save the results as a CSV.</p>
          <div className="installers">
            <Installer platform="macOS" file="Motorcontrol-macOS-arm64.dmg" arch="Apple silicon · macOS 12+ · DMG" />
            <Installer platform="Windows" file="Motorcontrol-Windows-x64.exe" arch="64-bit · EXE" />
          </div>
          <p className="releaseLinks">
            <a href={`${releases}/tag/${tag}`}>Signed release</a>
            <a href={`${download}/SHA256SUMS.txt`}>Checksums</a>
            <a href="https://github.com/tscircuit/motorcontrol/tree/main/desktop#bulk-flash-and-spin-test">Setup guide</a>
          </p>
          <div className="walkthrough">
            <div>
              <h2>Start a batch</h2>
              <p>On Mac, open Motorcontrol Desktop and choose <strong>Bulk flash</strong> in the sidebar or press <strong>⌘2</strong>. On Windows, choose <strong>Bulk flash</strong> in the browser tab that opens.</p>
              <ol>
                <li>Leave <strong>PWR</strong> unplugged. Hold BOOT while connecting DATA, then release it.</li>
                <li>Confirm the board model. Use <strong>Select BOOT</strong>, then <strong>Flash selected</strong>. Wait for each board to show Verified.</li>
                <li>Secure the motors and clear the shafts before connecting 9 V USB-PD power for a separate spin test.</li>
              </ol>
              <p className="footnote"><strong>Unsafe mode</strong> is optional. In Motors, open <strong>⋯ → Motor voltage</strong> to enable or disable it. Approval stays on that board across resets for everyone who uses it. Higher voltages still require a manual selection.</p>
              <p className="footnote">On Windows, the WCH bootloader needs a WinUSB driver.</p>
            </div>
            <figure>
              <a href="assets/bulk-flash-mac.png" target="_blank" rel="noopener">
                <img src="assets/bulk-flash-mac.png" width="2240" height="1560" alt="Motorcontrol on Mac showing eight simulated controllers in the Bulk flash sidebar view" />
              </a>
              <figcaption>Mac app with eight simulated boards · <a href="assets/bulk-flash-example.png" target="_blank" rel="noopener">Browser view</a></figcaption>
            </figure>
          </div>
        </main>
      </body>
    </html>
  );
}
