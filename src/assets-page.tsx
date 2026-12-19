import { SiteHeader } from "./site-header";
import {
  nema14EnclosureCatalog,
  nema17SingleShellCatalog,
  nema17ThinRoofCatalog,
  nema17Variant2Catalog,
  nema23EnclosureCatalog,
  nema23RevSCatalog,
} from "./enclosure-catalog";
import type { EnclosurePart } from "./enclosure-catalog";

const linkClass = "text-blue-700 underline";

function EnclosurePartRow({
  part,
  root,
  idPrefix,
  dimensions,
}: {
  part: EnclosurePart;
  root: string;
  idPrefix: string;
  dimensions: string;
}) {
  const previewId = `${idPrefix}-preview-${part.id}`;
  return (
    <li className="px-4 py-3" id={`${idPrefix}-${part.id}`}>
      <h3 className="text-sm font-semibold">{part.title}</h3>
      <p className="mt-1 text-xs text-slate-600">
        {dimensions} {part.notes}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
        <a className={linkClass} href={root + part.stl} download>
          STL · {part.title}
        </a>
        {part.step && (
          <a className={linkClass} href={root + part.step} download>
            STEP · {part.title}
          </a>
        )}
        <button
          type="button"
          className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm hover:bg-slate-50"
          data-enclosure-preview={part.id}
          aria-expanded="false"
          aria-controls={previewId}
        >
          Preview
        </button>
      </div>
      <div id={previewId} className="mt-3" hidden>
        <div
          data-enclosure-model=""
          className="relative h-64 overflow-hidden rounded-md border border-slate-200 bg-white sm:h-80"
        />
        <p
          data-enclosure-status=""
          role="status"
          className="mt-2 text-xs text-slate-600"
        >
          Drag the model to rotate; scroll to zoom.
        </p>
      </div>
    </li>
  );
}

function Nema17SingleShellSection() {
  const catalog = nema17SingleShellCatalog;
  const root = "assets/nema17-single-shell/";
  return (
    <section aria-labelledby="nema17-single-shell-heading" className="mt-5">
      <h2 id="nema17-single-shell-heading" className="text-2xl font-semibold tracking-tight">
        NEMA17 single-shell enclosure
      </h2>
      <p className="mt-1 text-sm text-slate-600">
        {catalog.footprint_mm.join(" × ")} × 14.3 mm assembled · PCB v{catalog.board_revision} · Fit-test draft
      </p>
      <p className="mt-3 text-sm text-slate-600">
        Choose one R5 cover and the R3 spacer. Each cover shows only the status LED on top.
        Start with the cover offset 1 mm toward USB. Lower it over the unplugged board, then slide it back into bolt alignment before fastening.
      </p>
      <p className="mt-3 flex flex-wrap gap-3 text-sm">
        <a className={linkClass} href={root + "full-usb-surround.png"}>View recessed cover</a>
        <a className={linkClass} href={root + "r5-fit-test.stl"} download>Fit test STL · M2 and press-fit holes</a>
        <a className={linkClass} href="https://www.digikey.com/en/products/detail/bivar-inc/PLPC2-8MM/5721869">Bivar PLPC2-8MM lens</a>
        <a className={linkClass} href={root + catalog.assembly_step} download>Assembled STEP · M2 cover and spacer</a>
      </p>
      <ul aria-label="NEMA17 single-shell parts" className="mt-5 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
        <li className="px-4 py-3" id="nema17-r5-two-color">
          <h3 className="text-sm font-semibold">Two-color R5 cover with a flush status window</h3>
          <p className="mt-1 text-xs text-slate-600">
            Bambu Lab H2S · 0.8 mm nozzle. The Ø3.4 mm clear window prints first in transparent PLA (slot 2).
            The printer switches once to black PLA (slot 1) during the 0.30 mm first layer.
            All remaining layers are 0.20 mm. No bolt or insert needed.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
            <a className={linkClass} href={root + catalog.print_plate} download>3MF · Two-color R5 cover</a>
            <a className={linkClass} href={root + "NEMA17-R5-Two-color.png"}>View flush window</a>
          </div>
        </li>
        {catalog.parts.map((part) => (
          <EnclosurePartRow key={part.id} part={part} root={root} idPrefix="nema17-single-shell"
            dimensions={`${(part.footprint_mm ?? catalog.footprint_mm).join(" × ")} × ${part.height_mm} mm.`} />
        ))}
      </ul>
      <p className="mt-3 flex flex-wrap gap-3 text-sm">
        <a className={linkClass} href="assets/nema17-label/tscircuit-nema17-sticker-v6.pdf" download>
          Label PDF
        </a>
        <a className={linkClass} href="assets/nema17-label/tscircuit-nema17-sticker-sheet-v6.pdf" download>
          60-up label sheet PDF
        </a>
        <a
          className={linkClass}
          href="https://github.com/tscircuit/motorcontrol/tree/main/mechanical/nema17-flat-top-enclosure"
        >
          Native CadQuery source and fit notes
        </a>
      </p>
    </section>
  );
}

function Nema17ThinRoofSection() {
  const catalog = nema17ThinRoofCatalog;
  return (
    <section aria-labelledby="nema17-thin-roof-heading" className="mt-5">
      <h2 id="nema17-thin-roof-heading" className="text-2xl font-semibold tracking-tight">
        NEMA17 {catalog.footprint_mm.join(" × ")} mm flat-top covers
      </h2>
      <p className="mt-1 text-sm text-slate-600">
        PCB v{catalog.board_revision} · {catalog.mounting_pitch_mm} mm bolt pitch · Fit-test draft
      </p>
      <p className="mt-3 text-sm text-slate-600">
        These covers follow the PCB’s 45° corners and have a continuous roof over the LEDs for clear polycarbonate.
        Print with the flat outer face on the bed.
      </p>
      <ul aria-labelledby="nema17-thin-roof-heading" className="mt-5 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
        {catalog.parts.map((part) => (
          <EnclosurePartRow key={part.id} part={part} root="assets/nema17-thin-roof/" idPrefix="nema17-thin-roof"
            dimensions={`${catalog.footprint_mm.join(" × ")} × ${part.height_mm} mm.`} />
        ))}
      </ul>
    </section>
  );
}

function Nema17Variant2Section() {
  const catalog = nema17Variant2Catalog;
  return (
    <section aria-labelledby="nema17-variant-2-heading" className="mt-5">
      <h2 id="nema17-variant-2-heading" className="text-2xl font-semibold tracking-tight">
        NEMA17 Variant 2
      </h2>
      <p className="mt-1 text-sm text-slate-600">
        CH32X035 + SS8812T · PCB v{catalog.board_revision} · {catalog.mounting_pitch_mm} mm bolt pitch · Fit-test draft
      </p>
      <ul aria-labelledby="nema17-variant-2-heading" className="mt-5 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
        {catalog.parts.map((part) => (
          <EnclosurePartRow key={part.id} part={part} root="assets/nema17-variant-2/" idPrefix="nema17-variant-2"
            dimensions={`${catalog.footprint_mm.join(" × ")} × ${part.height_mm} mm.`} />
        ))}
      </ul>
    </section>
  );
}

function Nema14EnclosureSection() {
  const catalog = nema14EnclosureCatalog;
  const footprint = catalog.footprint_mm.join(" × ");
  return (
    <section aria-labelledby="nema14-enclosure-heading" className="mt-5">
      <h2 id="nema14-enclosure-heading" className="text-2xl font-semibold tracking-tight">
        NEMA14 WAGO controller enclosure
      </h2>
      <p className="mt-1 text-sm text-slate-600">
        {footprint} mm motor footprint · {catalog.mounting_pitch_mm} mm bolt pitch · Fit-test draft
      </p>
      <ul
        aria-label="NEMA14 WAGO enclosure parts"
        className="mt-5 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white"
      >
        {catalog.parts.map((part) => (
          <EnclosurePartRow
            key={part.id}
            part={part}
            root="assets/nema14-enclosure/"
            idPrefix="nema14-enclosure"
            dimensions={`${part.footprint_mm?.join(" × ") ?? footprint} × ${part.height_mm} mm.`}
          />
        ))}
      </ul>
      <p className="mt-3 text-sm text-slate-600">
        The USB-C collars project 3.05 mm past two motor edges. They fit the
        modeled 12.7 × 7.8 mm plug bodies. The rear bay gives access to the
        WAGO push tabs with the cover installed.{" "}
        <a
          className={linkClass}
          href="https://github.com/tscircuit/motorcontrol/tree/main/mechanical/nema14-enclosure"
        >
          Native FreeCAD model and fit notes
        </a>
      </p>
    </section>
  );
}

function Nema23RevSSection() {
  const catalog = nema23RevSCatalog;
  const root = "assets/nema23-rev-s/";
  return (
    <section aria-labelledby="nema23-rev-s-heading" className="mt-5">
      <h2 id="nema23-rev-s-heading" className="text-2xl font-semibold tracking-tight">
        NEMA23 WAGO-style enclosure · Rev S
      </h2>
      <p className="mt-1 text-sm text-slate-600">
        PCB v{catalog.board_revision} · {catalog.footprint_mm.join(" × ")} × 30.1 mm assembled ·
        {" "}{catalog.mounting_pitch_mm.join(" × ")} mm bolt pattern · Fit-test draft
      </p>
      <p className="mt-3 text-sm text-slate-600">
        Both covers have a flat top above the WJ250B terminal. With power disconnected,
        wire the motor first and guide the leads through the side opening.
        Offset the cover 1 mm toward USB, lower it over the board and slide it back into alignment.
      </p>
      <p className="mt-3 flex flex-wrap gap-3 text-sm">
        <a className={linkClass} href={root + catalog.print_plate} download>Plain cover and spacer (3MF)</a>
        <a className={linkClass} href="https://tscircuit.com/imrishabh18/nema-23-stepper-controller-wago?version=1.5.0#pcb">PCB layout</a>
        <a className={linkClass} href="https://github.com/tscircuit/motorcontrol/tree/main/mechanical/nema23-enclosure">Fit notes and CAD source</a>
      </p>
      <ul aria-labelledby="nema23-rev-s-heading" className="mt-5 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
        {catalog.parts.map((part) => (
          <EnclosurePartRow key={part.id} part={part} root={root} idPrefix="nema23-rev-s"
            dimensions={`${(part.footprint_mm ?? catalog.footprint_mm).join(" × ")} × ${part.height_mm} mm.`} />
        ))}
      </ul>
    </section>
  );
}

function Nema23EnclosureSection() {
  const catalog = nema23EnclosureCatalog;
  const footprint = catalog.footprint_mm.join(" × ");
  return (
    <section aria-labelledby="nema23-enclosure-heading" className="mt-5">
      <h2 id="nema23-enclosure-heading" className="text-2xl font-semibold tracking-tight">
        NEMA23 WAGO-style controller enclosure · Rev N
      </h2>
      <p className="mt-1 text-sm text-slate-600">
        For the PCB marked REV N / PROTOTYPE, v{catalog.board_revision}. Assembled size{" "}
        {footprint} × 26.9 mm. Rear bolt pattern {catalog.mounting_pitch_mm.join(" × ")} mm.
        Physical fit is unverified.
      </p>
      <p className="mt-3 text-sm">
        <a className={linkClass} href={"assets/nema23-enclosure/" + catalog.print_plate} download>
          Download both parts arranged for printing (3MF)
        </a>
      </p>
      <ul
        aria-label="NEMA23 enclosure parts"
        className="mt-5 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white"
      >
        {catalog.parts.map((part) => (
          <EnclosurePartRow
            key={part.id}
            part={part}
            root="assets/nema23-enclosure/"
            idPrefix="nema23-enclosure"
            dimensions={`${footprint} × ${part.height_mm} mm.`}
          />
        ))}
      </ul>
      <p className="mt-3 flex flex-wrap gap-3 text-sm">
        <a className={linkClass} href="https://tscircuit.com/imrishabh18/nema-23-stepper-controller?version=1.4.27#pcb">
          PCB layout
        </a>
        <a className={linkClass} href="https://github.com/tscircuit/motorcontrol/tree/6ee5f9df746d5c56fac4f6b3d0d1657d905501a8/mechanical/nema23-enclosure">
          Assembly drawing, fasteners and CAD source
        </a>
      </p>
    </section>
  );
}

function SpacerSection() {
  return (
    <>
      <h2 className="mt-5 text-2xl font-semibold tracking-tight">
        Backface spacers
      </h2>
      <p className="mt-1 text-sm text-slate-600">
        4 mm backface spacers for NEMA 8–34 and a 10 mm option for NEMA 17. Each
        has a 1 mm base and four sleeves with 45° corner cuts; total height
        includes the base.
      </p>
      <ul
        id="assets"
        aria-label="Printable models"
        className="mt-5 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white"
      />
      <p
        id="catalog-status"
        role="status"
        className="mt-3 text-sm text-slate-600"
      >
        Loading assets…
      </p>
      <p className="mt-4 text-xs text-slate-600">
        Compare the hole pitch and clearances with your motor before printing.{" "}
        <a
          className={linkClass}
          href="assets/backface-spacer-4mm.scad"
          download
        >
          OpenSCAD source
        </a>
      </p>
    </>
  );
}

function SpacerTemplate() {
  return (
    <template id="asset-row">
      <li>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold" />
            <p
              data-dimensions=""
              className="mt-0.5 text-xs tabular-nums text-slate-600"
            />
          </div>
          <div className="flex shrink-0 items-center gap-3 text-sm">
            <a
              data-download=""
              className="rounded-md px-2 py-1.5 font-medium text-blue-700 hover:bg-blue-50"
              download
            >
              STL
            </a>
            <button
              type="button"
              aria-expanded="false"
              className="w-24 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm font-medium hover:bg-slate-50"
            >
              Preview
            </button>
          </div>
        </div>
        <div
          data-panel=""
          hidden
          className="border-t border-slate-200 bg-slate-50 p-3 sm:p-4"
        >
          <div
            data-model=""
            className="relative h-64 overflow-hidden rounded-md border border-slate-200 bg-white sm:h-80"
          >
            <p
              data-preview-status=""
              role="status"
              className="absolute inset-x-0 top-3 text-center text-sm text-slate-600"
            />
          </div>
          <div className="mt-2 flex flex-wrap justify-between gap-1 text-xs text-slate-600">
            <p>Drag to rotate · Scroll or pinch to zoom</p>
            <a data-drawing="" className={linkClass}>
              Motor drawing
            </a>
          </div>
        </div>
      </li>
    </template>
  );
}

export function AssetsPage() {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light" />
        <title>Assets · Motorcontrol</title>
        <link rel="stylesheet" href="assets/viewer.css" />
        <link rel="stylesheet" href="site-nav.css" />
        <script defer src="site-nav.js" />
        <script type="importmap">
          {JSON.stringify({
            imports: { three: "./vendor/three/three.module.min.js" },
          })}
        </script>
      </head>
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        <SiteHeader page="assets.html" />
        <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
          <h1 className="text-2xl font-semibold tracking-tight">Assets</h1>
          <p className="mt-1 text-sm text-slate-600">
            Download printable motor spacers and controller enclosures.
          </p>
          <Nema17SingleShellSection />
          <Nema17ThinRoofSection />
          <Nema17Variant2Section />
          <Nema14EnclosureSection />
          <Nema23RevSSection />
          <Nema23EnclosureSection />
          <SpacerSection />
        </main>
        <SpacerTemplate />
        <script type="module" src="assets-viewer.js" />
        <script type="module" src="enclosure-assets.js" />
      </body>
    </html>
  );
}
