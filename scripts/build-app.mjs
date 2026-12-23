// Bundles the Motors app (src/app) into dist/ and publishes the firmware
// images the Firmware page installs. dist/ is committed: Vercel serves it as-is.
import { createHash } from "node:crypto";
import { copyFile, readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";

await build({
  entryPoints: { motors: "src/app/main.tsx" },
  outdir: "dist",
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2022",
  jsx: "automatic",
  legalComments: "none",
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "warning",
});

// The desktop updater's images are the source of truth for the NEMA17 boards.
const bundled = JSON.parse(await readFile("desktop/images/manifest.json", "utf8"));
const manifest = {};
for (const [board, image] of Object.entries(bundled)) {
  const file = `motorcontrol-${image.file}`;
  const bytes = await readFile(`desktop/images/${image.file}`);
  if (createHash("sha256").update(bytes).digest("hex") !== image.sha256) throw Error(`${image.file} does not match its manifest hash`);
  await copyFile(`desktop/images/${image.file}`, `dist/firmware/${file}`);
  manifest[board] = { file, version: image.version, build: image.build, sha256: image.sha256 };
}
// Already published in dist/firmware; its version is recorded here.
const wago = "motorcontrol-nema23-wago-drv8462.uf2";
manifest.rp2040_drv8462_nema23 = {
  file: wago,
  version: "1.0.18",
  sha256: createHash("sha256").update(await readFile(`dist/firmware/${wago}`)).digest("hex"),
};
await writeFile("dist/firmware/manifest.json", JSON.stringify(manifest, null, 2) + "\n");

// Provide the classic dashboards with the same targets as the React app.
await build({
  entryPoints: ["src/app/legacy-firmware.ts"],
  outfile: "dist/firmware-status.js",
  bundle: true,
  format: "iife",
  globalName: "FirmwareStatus",
  target: "es2022",
  footer: { js: "if (typeof module !== 'undefined') module.exports = FirmwareStatus;" },
});
