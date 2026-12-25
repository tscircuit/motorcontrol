import { SiteHeader, howToVideo } from "./site-header";

// The signing workflow publishes under a separate tag without moving the
// tscircuit-desktop "latest" release. Update only after both builds are signed.
const tag = "motorcontrol-bcbc4817aa64";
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
          <p className="lede">Connect your motor over USB, adjust its speed and move it with the arrow keys. Check firmware and install updates in the same app.</p>
          <div className="installers">
            <Installer platform="macOS" file="Motorcontrol-macOS-arm64.dmg" arch="Apple silicon · macOS 12+ · DMG" />
            <Installer platform="Windows" file="Motorcontrol-Windows-x64.exe" arch="64-bit · EXE" />
          </div>
          <p className="releaseLinks">
            <a href={`${releases}/tag/${tag}`}>Signed release</a>
            <a href={`${download}/SHA256SUMS.txt`}>Checksums</a>
            <a href={howToVideo} target="_blank" rel="noopener noreferrer">Setup video</a>
          </p>
          <div className="walkthrough">
            <div>
              <h2>Try the controls</h2>
              <p>Open Motorcontrol Desktop and choose <strong>Simulated Motor</strong> to try the controls without hardware.</p>
              <ol>
                <li>Choose <strong>Jog</strong> and hold an arrow to turn the motor. Release it to stop.</li>
                <li>Adjust <strong>Speed</strong> to change the RPM, or choose <strong>Step</strong> to move a fixed distance.</li>
                <li>Stop the NEMA17 and open <strong>Power</strong> to set Run and Hold current. Physical SS8812T boards need firmware v0.6.0 or later.</li>
                <li>When you’re ready, connect your motor’s <strong>DATA</strong> port to your computer and choose <strong>Auto Detect</strong>.</li>
              </ol>
              <p className="footnote">On Mac, the controls open in their own window. On Windows, they open in your browser.</p>
            </div>
            <figure>
              <a href="assets/motors-mac.png" target="_blank" rel="noopener">
                <img src="assets/motors-mac.png" width="2240" height="1560" alt="Motorcontrol on Mac showing the speed and direction controls for a simulated NEMA17 motor" />
              </a>
              <figcaption>Simulated NEMA17 motor in the Mac app</figcaption>
            </figure>
          </div>
        </main>
      </body>
    </html>
  );
}
