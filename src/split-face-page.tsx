import { nema17FlatTopEnclosureCatalog, splitFace } from "./enclosure-catalog";
import { SiteHeader } from "./site-header";

const root = "assets/nema17-flat-top-enclosure/";
const tray = nema17FlatTopEnclosureCatalog.parts.find((part) => part.id === "bottom")!;
const views = [
  ["exploded", "Exploded", "Separated black face, two-color top spacer and lower tray"],
  ["blank", "As printed", "Assembled enclosure with a blank black face"],
  ["engraved", "After engraving", "Assembled enclosure with white visible through the stencil openings"],
] as const;

export function SplitFacePage() {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>NEMA17 split-face enclosure · Motorcontrol</title>
        <link rel="stylesheet" href="site-nav.css" />
        <link rel="stylesheet" href="nema17-split-face.css" />
        <script defer src="site-nav.js" />
        <script type="importmap">{JSON.stringify({ imports: { three: "./vendor/three/three.module.min.js" } })}</script>
      </head>
      <body>
        <SiteHeader page="assets.html" />
        <main>
          <a className="back" href="assets.html#nema17-split-face">← Printable parts</a>
          <h1>NEMA17 split-face enclosure</h1>
          <p className="dimensions">Revision 4 · PCB v1.0.58 · 45.30 × 45.32 × 12.30 mm</p>
          <div className="layout">
            <section className="viewer" aria-label="Enclosure preview">
              <fieldset>
                <legend>Assembly view</legend>
                {views.map(([id, label]) => (
                  <label key={id}>
                    <input type="radio" name="view" value={id} defaultChecked={id === "exploded"} />
                    <span>{label}</span>
                  </label>
                ))}
              </fieldset>
              <div className="stage" id="model" data-tray={root + tray.stl}
                data-face={root + splitFace.face} data-body={root + splitFace.body}
                data-inlay={root + splitFace.inlay} data-artwork={root + splitFace.artwork}>
                {views.map(([id, , alt]) => (
                  <img key={id} className={"still " + id} src={root + "split-face-" + id + ".webp"} alt={alt} />
                ))}
              </div>
              <p id="viewer-status" role="status">CAD preview · Engraving is simulated.</p>
            </section>
            <aside aria-label="Parts and downloads">
              <h2>Parts</h2>
              <dl>
                <dt>Top face</dt>
                <dd>0.32 mm black PETG across the engraving area. Four integral screw seats take the recessed M3 heads.</dd>
                <dt>Top spacer</dt>
                <dd>A 0.40 mm white PETG inlay sits flush with the black body. A 1.20 mm black border surrounds the inlay at the edges and openings.</dd>
                <dt>Spacer tray</dt>
                <dd>The original r1 tray seats the PCB 3.4 mm above the motor.</dd>
              </dl>
              <h2>Downloads</h2>
              <a className="primary" href={root + splitFace.project} download>Print all three parts <span>3MF ↓</span></a>
              <div className="file-links">
                <a href={root + splitFace.step} download>Assembly STEP</a>
                <a href={root + splitFace.artwork} download>Engraving SVG · 1:1</a>
              </div>
              <details className="meshes">
                <summary>Individual STL files</summary>
                <ul>
                  <li><a href={root + splitFace.face} download>Top face · black</a></li>
                  <li><a href={root + splitFace.body} download>Top spacer · black body</a></li>
                  <li><a href={root + splitFace.inlay} download>Top spacer · white inlay</a></li>
                  <li><a href={root + tray.stl} download>Lower spacer tray · r1</a></li>
                </ul>
                <p>Import both top-spacer meshes together at their shared origin.</p>
              </details>
            </aside>
          </div>
          <section className="instructions">
            <h2>Engraving and assembly</h2>
            <p>Print the face in opaque black PETG. Place the loose face exterior side up, with the USB edge at the top
              and the motor connector on the right. Center the 44.94 × 44.96 mm SVG page on the four bolt axes and remove its filled
              marks through the thin panel. Bridges in the stencil retain the letter centers.</p>
            <p>Place the face over the inlay, lower its four seats into the top spacer and install the M3 bolts
              on the 31 mm pattern. The white shows through the cut artwork. Physical fit and engraving contrast
              still need a prototype.</p>
          </section>
        </main>
        <script type="module" src="nema17-split-face.js" />
      </body>
    </html>
  );
}
