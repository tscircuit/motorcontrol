var FirmwareStatus = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/app/legacy-firmware.ts
  var legacy_firmware_exports = {};
  __export(legacy_firmware_exports, {
    classify: () => classify,
    disconnect: () => disconnect,
    receive: () => receive,
    required: () => required
  });

  // dist/firmware/manifest.json
  var manifest_default = {
    rp2040_drv8825_pd: {
      file: "motorcontrol-drv8825-pd.uf2",
      version: "1.0.25",
      build: "372474fc33468906",
      sha256: "bc52b48608ced25af34f5d23351e569186e6dd0ead76761eafd9773ff88b1460"
    },
    rp2040_drv8825: {
      file: "motorcontrol-drv8825.uf2",
      version: "1.0.17",
      build: "02dfc32b877c0ad5",
      sha256: "fb3b94a7ed10e7b3617b33ddf83901169410bf520ebdce08433fa527de7da292"
    },
    rp2040_drv8847: {
      file: "motorcontrol-drv8847.uf2",
      version: "1.0.17",
      build: "7c6a9f17924dbcc2",
      sha256: "9a2d55fd01cd3abb3a92c62a618f1b78476d29a847a210bf1b30646a04b596aa"
    },
    rp2040_drv8462_nema23: {
      file: "motorcontrol-nema23-wago-drv8462.uf2",
      version: "1.0.18",
      sha256: "9ffb0860b67ff11b9f92afbfbaf50db5c7576fb11a1bfe7cb275667231a2d0f2"
    }
  };

  // src/app/firmware.ts
  var ss8812tBoard = "ch32x035_ss8812t_nema17";
  var ss8812tVersion = "0.6.0";
  var requiredVersion = "1.0.17";
  function parse(version) {
    const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version ?? "");
    return match ? match.slice(1).map(Number) : null;
  }
  function compareVersions(a, b) {
    const left = parse(a), right = parse(b);
    if (!left || !right) return 0;
    for (let i = 0; i < 3; i++) if (left[i] !== right[i]) return Math.sign(left[i] - right[i]);
    return 0;
  }
  function firmwareState(telemetry, manifest) {
    const ss8812t = telemetry?.board_id === ss8812tBoard;
    const image = !ss8812t && telemetry?.board_id && manifest?.[telemetry.board_id] || null;
    const target = ss8812t ? ss8812tVersion : image?.version ?? requiredVersion;
    const native = telemetry?.firmware === "native-c-pio" || telemetry?.firmware === "native-c-ch32";
    const version = telemetry?.firmware_version;
    if (!native || !parse(version)) {
      return {
        current: version || "Unknown",
        target,
        outdated: true,
        versionKnown: false,
        image,
        selfReboot: false,
        reason: "This firmware version can't be verified. Install the current firmware."
      };
    }
    const outdated = compareVersions(version, target) < 0;
    return {
      current: version,
      target,
      outdated,
      versionKnown: true,
      image,
      selfReboot: true,
      reason: outdated ? `Firmware ${target} is available.` : "Firmware is up to date."
    };
  }

  // src/app/legacy-firmware.ts
  var required = requiredVersion;
  function classify(data) {
    const state = firmwareState(data, manifest_default);
    return { upgrade: state.outdated, label: state.current, reason: state.reason, target: state.target, known: state.versionKnown };
  }
  var devices = /* @__PURE__ */ new Map();
  function receive(axis, data) {
    if (data.type !== "telemetry") return;
    let device = devices.get(axis);
    if (!device) {
      const parent = window.document.getElementById(axis === "motor" ? "connect" : "connect" + axis)?.parentNode;
      if (!parent) return;
      const link2 = window.document.createElement("a");
      link2.style.cssText = "display:block;font-size:13px;margin:8px 0";
      parent.append(link2);
      device = { link: link2 };
      devices.set(axis, device);
    }
    const d = data.compact ? { ...device.last, ...data } : data;
    device.last = d;
    const state = classify(d);
    const ss8812t = d.board_id === ss8812tBoard;
    const saved = ss8812t && d.capabilities?.persistent_unsafe_mode_supported === true && d.unsafe_mode === true;
    const unsafe = ss8812t && d.capabilities?.pd_override_above_v === 9 && (saved || d.motor_power_ready && (d.pd_voltage_requested ?? 0) > 9 || (d.pwr_vbus_v ?? 0) > 9.5);
    const build = d.firmware_build ? " \xB7 " + d.firmware_build.slice(0, 8) : "";
    const update = state.known ? "Update to v" + state.target : "Check firmware";
    const label = (state.upgrade ? "\u26A0\uFE0E " : "") + (ss8812t ? "SS8812T \xB7 " : "") + "Firmware " + state.label + build + (state.upgrade ? " \xB7 " + update : "");
    if (label === device.label && unsafe === device.unsafe && saved === device.saved) return;
    const { link } = device;
    link.href = ss8812t && state.upgrade ? "firmware.html#ss8812t" : "firmware.html";
    link.textContent = label;
    if (unsafe) {
      const icon = window.document.createElement("span");
      icon.textContent = "\u26A0\uFE0E ";
      icon.style.color = "#c0271d";
      icon.title = saved ? "Unsafe mode saved on this board. Turn it off in Motors \u2192 Motor voltage." : "Unsafe mode. Select 9 V to exit.";
      link.prepend(icon);
    }
    link.title = state.reason;
    link.setAttribute("aria-label", (unsafe ? "Unsafe mode. " : "") + label + ". " + state.reason);
    link.style.color = state.upgrade ? "#2257c5" : "inherit";
    Object.assign(device, { label, unsafe, saved });
  }
  function disconnect(axis) {
    const device = devices.get(axis);
    if (!device) return;
    const { link } = device;
    link.textContent = "Firmware \u2014 disconnected";
    link.href = "firmware.html";
    link.title = "Connect to read firmware version";
    link.setAttribute("aria-label", link.textContent);
    link.style.color = "inherit";
    devices.set(axis, { link });
  }
  return __toCommonJS(legacy_firmware_exports);
})();
if (typeof module !== 'undefined') module.exports = FirmwareStatus;
