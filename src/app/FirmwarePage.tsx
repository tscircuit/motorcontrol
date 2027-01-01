import { useState } from "react";
import type { MotorDevice } from "./device";
import { FirmwareWarning } from "../site-header";
import { firmwareState, ss8812tBoard, ss8812tVersion } from "./firmware";
import { MotorPreview } from "./MotorPreview";
import type { MotorStore } from "./store";

const desktopUrl = "desktop.html";

const boardNames: Record<string, string> = {
  rp2040_drv8825: "NEMA17 · DRV8825",
  rp2040_drv8825_pd: "NEMA17 · DRV8825 with PD sensing",
  rp2040_drv8847: "NEMA17 · DRV8847 (older boards)",
  rp2040_drv8462_nema23: "NEMA23 WAGO · Rev N · DRV8462",
};

function Ss8812tGuide({ desktop, expanded }: { desktop: boolean; expanded: boolean }) {
  return (
    <details id="ss8812t" className="fwGuide" open={expanded}>
      <summary>How to update the NEMA17 SS8812T</summary>
      <p>Firmware v{ss8812tVersion} adds Run and Hold current controls. In <strong>Motors</strong>, stop the motor to use the <strong>Power Slider</strong> or <strong>Fine-tune current</strong>. Only update if the target is newer than your installed firmware.</p>
      <ol>
        <li>Stop the motor. Unplug <strong>PWR</strong>, then <strong>DATA</strong>. Keep PWR unplugged until verification finishes.</li>
        <li>
          {desktop ? <>Open <a href="/_desktop/batch.html">Bulk flash</a>.</>
            : <>Open <a href={desktopUrl} target="_blank" rel="noopener noreferrer">Motorcontrol Desktop</a> for macOS or Windows and choose <strong>Bulk flash</strong>.</>}{" "}
          If <strong>Target firmware</strong> is older than <strong>v{ss8812tVersion}</strong>, install the latest Desktop first.
        </li>
        <li>Hold <strong>BOOT</strong> while plugging in <strong>DATA</strong>, then release BOOT. Select your SS8812T board in the list.</li>
        <li>Click <strong>Flash selected</strong>. This replaces the firmware and resets the position. Keep DATA connected until you see <strong>Verified</strong>. If prompted, reconnect DATA without holding BOOT.</li>
        <li>Leave Bulk flash, reconnect PWR and use <strong>Auto Detect</strong> in Motors to check the new version.</li>
      </ol>
    </details>
  );
}

function Row({ device, store }: { device: MotorDevice; store: MotorStore }) {
  const [confirming, setConfirming] = useState(false);
  const [bootStatus, setBootStatus] = useState("");
  const firmware = firmwareState(device.last, store.manifest);
  const ss8812t = device.last?.board_id === ss8812tBoard;
  if (ss8812t || device.isCh32) {
    const boot = device.caps.bootloader_supported && !device.lost ? (
      <button type="button" disabled={!device.live} onClick={async () => {
        try {
          await device.send("bootloader");
          setBootStatus(ss8812t ? "USB bootloader requested. Select the board in Bulk flash."
            : "USB bootloader requested. Use wchisp with the binary for this exact board.");
        } catch (error) { setBootStatus((error as Error).message); }
      }}>Enter WCH bootloader</button>
    ) : null;
    return (
      <li className="fwRow">
        <MotorPreview family={device.kind === "nema8" ? "nema8" : device.board.family} dimmed={device.lost} />
        <div className="fwInfo">
          <h2>{device.name}</h2>
          <p>{ss8812t ? `SS8812T · Firmware ${firmware.current}` : `CH32X035 · ${device.last?.firmware_version ?? "Bench firmware"}`}</p>
        </div>
        <div className="fwAction">
          {ss8812t ? (
            <>
              {device.lost ? <p className="fwStatus">Unplugged.</p>
                : device.simulated ? <p className="fwStatus">Simulated. Nothing to update.</p>
                : firmware.outdated ? (
                  <a className="firmwareAlert" href="#ss8812t"
                    onClick={() => document.querySelector<HTMLDetailsElement>("#ss8812t")?.setAttribute("open", "")}>
                    <FirmwareWarning />
                    {firmware.versionKnown ? `v${firmware.target} available` : "Check firmware"} · View steps
                  </a>
                ) : <p className="fwOk">Up to date</p>}
              {!store.desktop && boot && !device.simulated ? (
                <details className="fwAdvanced">
                  <summary>Advanced</summary>
                  <p>Stop the motor and unplug PWR before restarting in BOOT.</p>
                  {boot}
                </details>
              ) : null}
            </>
          ) : <>{boot}<p className="fwStatus">Disconnect PWR before updating. Flash with wchisp.</p></>}
          {bootStatus ? <p className="fwStatus" role="status">{bootStatus}</p> : null}
        </div>
      </li>
    );
  }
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
          {firmware.outdated && !update && !device.simulated && !device.lost ? (
            <span className="firmwareAlert" role="img" aria-label="Check firmware"><FirmwareWarning /></span>
          ) : null}
        </p>
      </div>
      <div className="fwAction">{action}</div>
    </li>
  );
}

export function FirmwarePage({ store }: { store: MotorStore }) {
  const images = Object.entries(store.manifest ?? {});
  // The instructions must still be available after DATA is unplugged or a legacy dashboard hands off.
  const showGuide = location.hash === "#ss8812t" || store.devices.some((device) =>
    !device.simulated && device.last?.board_id === ss8812tBoard && firmwareState(device.last, store.manifest).outdated);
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

      <Ss8812tGuide desktop={!!store.desktop} expanded={showGuide} />
      {!showGuide ? <section className="fwMore">
        <h2>Motorcontrol Desktop</h2>
        <p>
          Update compatible NEMA17 controllers over USB.{" "}
          {store.desktop ? <a href="/_desktop/batch.html">Open Bulk flash</a>
            : <a href={desktopUrl}>Download for macOS or Windows</a>}
        </p>
      </section> : null}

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
