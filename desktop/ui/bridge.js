// Only the local companion includes this adapter. USB access belongs to the native process.
(() => {
  const launch = new URLSearchParams(location.hash.slice(1)).get("desktop");
  if (launch) {
    sessionStorage.setItem("motorcontrol-key", launch);
    history.replaceState(null, "", location.pathname + location.search);
  }
  const token = sessionStorage.getItem("motorcontrol-key") || "";
  const sessions = new Set();
  const serial = new EventTarget();

  async function call(operation, data = {}, keepalive = false) {
    const response = await fetch("/api/" + operation, {
      method: "POST", keepalive,
      headers: {"Content-Type": "application/json", "X-Motorcontrol": token},
      body: JSON.stringify(data)
    });
    if (response.status === 403) throw Error("Open Motorcontrol Desktop again to start a session.");
    const body = await response.json();
    if (!response.ok) throw Error(body.error || "Desktop connection failed.");
    return body.result;
  }

  async function choose() {
    const devices = await call("ports");
    if (!devices.length) throw Error("No USB serial controllers found. Check the DATA cable and try again.");
    const dialog = document.createElement("dialog");
    dialog.innerHTML = '<form method="dialog"><h2>Choose a USB controller</h2><label>Controller <select></select></label><p><button value="cancel">Cancel</button> <button value="ok">Select</button></p></form>';
    const select = dialog.querySelector("select");
    for (const device of devices) select.add(new Option(device.label + " · " + device.path, device.path));
    document.body.append(dialog);
    const result = new Promise(resolve => dialog.addEventListener("close", resolve, {once: true}));
    dialog.showModal();
    await result;
    dialog.remove();
    if (dialog.returnValue !== "ok") throw new DOMException("No board selected.", "NotFoundError");
    return select.value;
  }

  class NativePort {
    constructor(path) { this.path = path; }
    async open({baudRate}) {
      if (baudRate !== 115200) throw Error("This dashboard requires 115200 baud.");
      const key = await call("open", {path: this.path});
      this.key = key;
      sessions.add(key);
      let reading = true;
      this.readable = new ReadableStream({
        pull: async controller => {
          try {
            while (reading) {
              const bytes = await call("read", {key});
              if (bytes && reading) {
                controller.enqueue(Uint8Array.from(atob(bytes), c => c.charCodeAt(0)));
                return;
              }
            }
          } catch (error) {
            if (!reading) return;
            controller.error(error);
            const event = new Event("disconnect");
            event.port = this;
            serial.dispatchEvent(event);
          }
        },
        cancel: () => { reading = false; }
      });
      this.writable = new WritableStream({
        write: bytes => call("write", {key, bytes: btoa(String.fromCharCode(...bytes))})
      });
    }
    async setSignals({dataTerminalReady, requestToSend}) {
      // The host establishes these signals when it opens the device.
      if (!dataTerminalReady || requestToSend) throw Error("Unsupported serial signals.");
    }
    async close() {
      if (!this.key) return;
      const key = this.key;
      this.key = this.readable = this.writable = null;
      sessions.delete(key);
      await call("close", {key});
    }
  }
  // One object per device path, so pages can tell a controller they already hold.
  const chosen = new Map();
  serial.requestPort = async () => {
    const path = await choose();
    if (!chosen.has(path)) chosen.set(path, new NativePort(path));
    return chosen.get(path);
  };
  // Controllers chosen earlier in this page that are still plugged in. The
  // Motors page uses it to reopen a controller after a rename or update.
  serial.getPorts = async () => {
    const present = new Set((await call("ports")).map(device => device.path));
    return [...chosen.values()].filter(port => present.has(port.path));
  };
  Object.defineProperty(navigator, "serial", {value: serial});
  addEventListener("pagehide", () => {
    for (const key of sessions) void call("close", {key}, true).catch(() => {});
  });
  setInterval(() => void call("ping").catch(() => {}), 30000);

  // The Firmware page (src/app) drives the native updater through this.
  window.motorcontrolDesktop = {
    batch: (operation, data, keepalive) => call("batch-" + operation, data, keepalive),
    identify: path => call("identify", {path}),
    flash: (path, expected) => call("flash", {path, expected})
  };

  addEventListener("DOMContentLoaded", () => {
    if (document.querySelector('link[href="/_desktop/mac.css"]')) return;
    const bar = document.createElement("footer");
    bar.className = "native-footer";
    bar.innerHTML = '<img src="/_desktop/logo.png" alt="tscircuit" width="74"> <span>Motorcontrol Desktop · Native USB</span> <button type="button">Quit desktop</button>';
    bar.querySelector("button").onclick = async () => {
      try {
        await call("quit");
        bar.textContent = "Motorcontrol Desktop closed. You can close this tab.";
      } catch (error) { alert(error.message); }
    };
    const css = document.createElement("link");
    css.rel = "stylesheet"; css.href = "/_desktop/desktop.css";
    document.head.append(css);
    document.body.append(bar);
  });
})();
