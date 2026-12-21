import { useState } from "react";
import type { MotorDevice } from "./device";
import { firmwareState } from "./firmware";
import { MotorPreview } from "./MotorPreview";
import type { MotorStore } from "./store";

const desktopUrl = "https://github.com/tscircuit/tscircuit-desktop/releases?q=motorcontrol";

const boardNames: Record<string, string> = {
  rp2040_drv8825: "NEMA17 · DRV8825",
  rp2040_drv8825_pd: "NEMA17 · DRV8825 with PD sensing",
  rp2040_drv8847: "NEMA17 · DRV8847 (older boards)",
  rp2040_drv8462_nema23: "NEMA23 WAGO · Rev N · DRV8462",
};

function Row({ device, store }: { device: MotorDevice; store: MotorStore }) {
  const [confirming, setConfirming] = useState(false);
  const [bootStatus, setBootStatus] = useState("");
  if (device.isCh32) return (
    <li className="fwRow">
      <MotorPreview family={device.kind === "nema8" ? "nema8" : device.board.family} dimmed={device.lost} />
      <div className="fwInfo"><h2>{device.name}</h2><p>CH32X035 · {device.last?.firmware_version ?? "Bench firmware"}</p></div>
      <div className="fwAction">
        {store.desktop && device.last?.board_id === "ch32x035_ss8812t_nema17" ? (
          <a href="/_desktop/batch.html">Open Bulk flash</a>
        ) : device.caps.bootloader_supported ? (
          <button type="button" disabled={!device.live} onClick={async () => {
            try {
              await device.send("bootloader");
              setBootStatus("USB bootloader requested. Use wchisp with the binary for this exact board.");
            } catch (error) { setBootStatus((error as Error).message); }
          }}>Enter WCH bootloader</button>
        ) : null}
        <p className="fwStatus" role="status">{bootStatus || (device.last?.board_id === "ch32x035_ss8812t_nema17"
          ? "Unplug PWR. Use Bulk flash in Motorcontrol Desktop for SS8812T v0.4.1."
          : "Disconnect PWR before updating. Flash with wchisp.")}</p>
      </div>
    </li>
  );
  const firmware = firmwareState(device.last, store.manifest);
  const update = device.update;
  const native = !!store.desktop && !!device.port?.path;
  let action;
  if (update?.step === "preparing") action = <p className="fwStatus">Checking the download…</p>;
  else if (update?.step === "manual-boot" || update?.step === "drive") {
    action = (
      <div className="fwStep">
        <p>
          {update.step === "drive"
            ? <>The motor restarted as a USB drive named <strong>RPI-RP2</strong>. Choose that drive to copy the firmware onto it.</>
            : <>Unplug DATA. Hold the <strong>BOOT</strong> button and plug DATA back in. A drive named <strong>RPI-RP2</strong> appears.</>}
        </p>
        {update.message ? <p className="fwError" role="alert">{update.message}</p> : null}
        <div className="fwButtons">
          <button type="button" className="isPrimary" onClick={() => void store.writeUpdate(device)}>Choose the RPI-RP2 drive</button>
          <button type="button" onClick={() => store.dismissUpdate(device)}>Cancel</button>
        </div>
      </div>
    );
  } else if (update?.step === "writing") action = <p className="fwStatus">Copying firmware {update.target}… Keep DATA connected.</p>;
  else if (update?.step === "restarting") action = <p className="fwStatus">Restarting the motor…</p>;
  else if (update?.step === "done") {
    action = (
      <div className="fwStep">
        <p className="fwOk">Updated to {update.target}.</p>
        <div className="fwButtons"><button type="button" onClick={() => store.dismissUpdate(device)}>Done</button></div>
      </div>
    );
  } else if (update?.step === "error") {
    action = (
      <div className="fwStep">
        <p className="fwError" role="alert">{update.message}</p>
        <div className="fwButtons"><button type="button" onClick={() => store.dismissUpdate(device)}>Dismiss</button></div>
      </div>
    );
  } else if (device.simulated) action = <p className="fwStatus">Simulated. Nothing to update.</p>;
  else if (device.lost) action = <p className="fwStatus">Unplugged.</p>;
  else if (!firmware.outdated) action = <p className="fwOk">Up to date</p>;
  else if (!firmware.image) action = <p className="fwStatus">Needs {firmware.target} or newer. See manual install below.</p>;
  else if (confirming) {
    action = (
      <div className="fwStep">
        <p>Unplug the <strong>PWR</strong> cable and leave <strong>DATA</strong> connected. The motor restarts during the update.</p>
        <div className="fwButtons">
          <button type="button" className="isPrimary" onClick={() => { setConfirming(false); void store.startUpdate(device); }}>
            {native || firmware.selfReboot ? "Start update" : "Continue"}
          </button>
          <button type="button" onClick={() => setConfirming(false)}>Cancel</button>
        </div>
      </div>
    );
  } else {
    action = <button type="button" className="isPrimary" onClick={() => setConfirming(true)}>Update to {firmware.target}</button>;
  }
  return (
    <li className="fwRow">
      <MotorPreview family={device.board.family} dimmed={device.lost} />
      <div className="fwInfo">
        <h2>{device.name}{device.simulated ? <span className="simTag">Simulated</span> : null}</h2>
        <p>
          {device.board.label}<span aria-hidden="true"> · </span>
          {device.simulated ? "No hardware connected" : `Firmware ${firmware.current}`}
          {firmware.outdated && !update && !device.simulated ? <span className="firmwareAlert" aria-label="Update available">!</span> : null}
        </p>
      </div>
      <div className="fwAction">{action}</div>
    </li>
  );
}

export function FirmwarePage({ store }: { store: MotorStore }) {
  const images = Object.entries(store.manifest ?? {});
  return (
    <main className="page isNarrow">
      <h1>Firmware</h1>
      <p className="lede">Each connected motor shows the firmware it runs. An update takes about a minute.</p>
      {store.devices.length ? (
        <ul className="fwList">
          {store.devices.map((device) => <Row key={device.key} device={device} store={store} />)}
        </ul>
      ) : (
        <div className="fwEmpty">
          <p>Connect a motor by its DATA port to check its firmware.</p>
          <button type="button" className="isPrimary" disabled={!store.supported || store.busy} onClick={() => void store.autoDetect()}>Auto Detect</button>
        </div>
      )}
      {store.devices.length ? (
        <p className="footnote">
          <button type="button" className="linkButton" disabled={!store.supported || store.busy} onClick={() => void store.autoDetect()}>Add another motor</button>
        </p>
      ) : null}

      <section className="fwMore">
        <h2>Motorcontrol Desktop</h2>
        <p>
          Update RP2040 NEMA17 motors or flash and test up to eight CH32 SS8812T controllers at a time.{" "}
          {store.desktop ? <a href="/_desktop/batch.html">Open Bulk flash</a>
            : <a href={desktopUrl}>Download for macOS or Windows</a>}
        </p>
      </section>

      <details className="fwManual">
        <summary>RP2040 manual install and recovery</summary>
        <ol>
          <li>Unplug PWR. Unplug DATA.</li>
          <li>Hold the <strong>BOOT</strong> button and plug DATA back in. A drive named <strong>RPI-RP2</strong> appears.</li>
          <li>Download the image for your exact board and copy it onto that drive. The motor restarts by itself.</li>
        </ol>
        <ul>
          {images.map(([board, image]) => (
            <li key={board}>
              <a href={`firmware/${image.file}`} download>{boardNames[board] ?? board}</a> · {image.version}
            </li>
          ))}
          <li><a href="firmware/motorcontrol-bldc.uf2" download>Brushless (BLDC) · MCT8329A</a></li>
        </ul>
        <p>
          Other boards (NEMA14, NEMA23 PCB 1.3.2) are built from source:{" "}
          <a href="https://github.com/tscircuit/motorcontrol/actions/workflows/native.yml">firmware builds on GitHub</a>.
        </p>
      </details>
    </main>
  );
}
