import { useEffect, useState, useSyncExternalStore, type MouseEvent } from "react";
import { createRoot } from "react-dom/client";
import toast, { Toaster } from "react-hot-toast";
import { SiteHeader } from "../site-header";
import "./app.css";
import { FirmwarePage } from "./FirmwarePage";
import { MotorsPage } from "./MotorsPage";
import type { SerialLike } from "./protocol";
import { SimSerial } from "./sim";
import { MotorStore, type DesktopUpdater, type DriveLike } from "./store";

declare global {
  interface Window {
    showDirectoryPicker?: (options: { id: string; mode: "readwrite" }) => Promise<DriveLike>;
    motorcontrolDesktop?: DesktopUpdater;
  }
}

const simulate = new URLSearchParams(location.search).get("simulate");
const simulator = simulate ? new SimSerial(simulate) : null;
const serial = simulator ?? ("serial" in navigator ? (navigator as Navigator & { serial: SerialLike }).serial : null);

let storage: Storage | null = null;
try { storage = window.localStorage; } catch { /* blocked storage: settings last for this visit only */ }

const store: MotorStore = new MotorStore({
  serial,
  storage,
  desktop: simulator ? null : window.motorcontrolDesktop ?? null,
  notify(kind, message, key) {
    if (kind === "error") toast.error(message, { id: key, duration: 7000 });
    else if (kind === "success") toast.success(message, { id: key });
    else toast(message, { id: key, duration: 6000 });
  },
  loadManifest: () => fetch("firmware/manifest.json").then((response) => response.json()),
  async loadImage(file) {
    const response = await fetch(`firmware/${file}`);
    if (!response.ok) throw Error("Couldn't download the firmware. Check your connection and try again.");
    return response.arrayBuffer();
  },
  pickDrive: simulator
    ? async () => simulator.drive((frame) => store.manifest?.[frame === "nema23" ? "rp2040_drv8462_nema23" : "rp2040_drv8825"]?.version ?? "1.0.17")
    : window.showDirectoryPicker ? () => window.showDirectoryPicker!({ id: "rpi-rp2", mode: "readwrite" }) : undefined,
});

const pageOf = (pathname: string) => (pathname.endsWith("firmware.html") ? "firmware.html" : "index.html");

function App() {
  useSyncExternalStore(store.subscribe, store.getVersion);
  const [page, setPage] = useState(() => pageOf(location.pathname));
  useEffect(() => store.start(), []);
  useEffect(() => {
    const back = () => setPage(pageOf(location.pathname));
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);
  useEffect(() => {
    // Same behaviour site-nav.js gives the static pages: the More menu closes
    // when you click elsewhere or press Escape.
    const close = (event: Event) => {
      for (const group of document.querySelectorAll<HTMLDetailsElement>(".navGroup[open]")) {
        if (event.type === "keydown" ? (event as KeyboardEvent).key === "Escape" : !group.contains(event.target as Node)) group.open = false;
      }
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  useEffect(() => {
    document.title = page === "firmware.html" ? "Firmware · Motorcontrol by tscircuit" : "Motorcontrol by tscircuit";
  }, [page]);
  // Changing page in place keeps every motor connected.
  const navigate = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const next = pageOf(href);
    if (next !== page) {
      history.pushState(null, "", (next === "firmware.html" ? "firmware.html" : "./") + location.search);
      setPage(next);
      window.scrollTo(0, 0);
    }
  };
  return (
    <>
      <SiteHeader page={page} onNavigate={navigate} firmwareAlert={store.anyOutdated} />
      {simulator ? <p className="simBanner">Simulated motors. Nothing here is connected to real hardware.</p> : null}
      {page === "firmware.html" ? <FirmwarePage store={store} /> : <MotorsPage store={store} onNavigate={navigate} />}
      <Toaster position="bottom-right" toastOptions={{ className: "toast" }} />
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
