// Only the native bridge supplies this authenticated, same-origin API.
const $ = id => document.getElementById(id);
const call = (name, data, keepalive) => window.motorcontrolDesktop.batch(name, data, keepalive);
// Keep all eight rows within reach, with the wiring procedure one click away.
const native = document.querySelector('link[href="/_desktop/mac.css"]');
let collapseSteps;
if (native) {
  const guide = document.querySelector(".guide");
  const steps = document.createElement("details");
  const label = document.createElement("summary");
  label.textContent = "Flashing procedure";
  steps.open = true;
  steps.className = "procedure";
  guide.replaceWith(steps);
  steps.append(label, guide);
  collapseSteps = () => { steps.open = false; };
}

const selected = new Set();
const nodes = new Map();
let state = { boards: [], limit: 8 }, pending, lease, sending = false, disconnected = true;
let polling = false, lastPoll = 0, generation = 0;
let startingSpin = false;
const spinning = () => startingSpin || lease || state.active === "spin";
const can = (row, action) => row.actions.includes(action);
const chosen = () => state.boards.filter(r => selected.has(r.uid));
const label = (uid) => uid.match(/.{4}/g).join(" ");
const error = message => {
  $("error").textContent = message;
  $("error").hidden = !message;
};

function result(row) {
  if (row.progress) return [row.progress, "Keep DATA connected", "wait"];
  if (row.lastError) return ["Check board", row.lastError, "bad"];
  if (row.error) return ["Check board", row.error, "bad"];
  if (row.flash === "restart") return ["Waiting for restart", row.flashError || "Reconnect DATA without BOOT", "wait"];
  if (row.observed === "failed") return ["Didn’t turn", "Check the motor and wiring", "bad"];
  if (row.observed === "turned") return ["Spin confirmed", row.verifiedAt ? "Flash verified" : "Observed by operator", "good"];
  if (row.spin === "complete") return ["200 steps sent", "Did the shaft turn?", "wait"];
  if (row.mode === "boot") return ["Ready to flash", "Keep PWR unplugged", ""];
  if (row.verifiedAt) return ["Verified v" + row.firmware, row.mode === "offline" ? "Saved in this batch" : "Write and startup passed", "good"];
  if (row.mode === "offline") return ["Disconnected", "", ""];
  if (!row.healthy) return ["⚠︎ Update to v" + state.version, "Unplug PWR and enter BOOT", "update"];
  return ["Running v" + row.version, can(row, "spin") ? "Ready for spin test" : row.dataOnly ? "DATA only" : "Check 9 V PD supply", ""];
}

function updateBoard(row, blocked) {
  const id = row.uid;
  if (!nodes.has(id)) {
    const node = $("boardTemplate").content.firstElementChild.cloneNode(true);
    node.querySelector("code").textContent = label(id);
    const box = node.querySelector("input");
    box.setAttribute("aria-label", "Select board " + id);
    box.onchange = () => { if (box.checked) selected.add(id); else selected.delete(id); render(); };
    node.querySelector(".updateGuide").onclick = () => {
      const steps = document.querySelector(".procedure");
      if (steps) steps.open = true;
      document.querySelector(".guide").scrollIntoView({block: "nearest"});
    };
    node.querySelector(".blink").onclick = () => run("identify", [id]);
    for (const b of node.querySelectorAll("[data-result]")) b.onclick = async () => {
      try { await call("mark", {uid: id, result: b.dataset.result}); await poll(); }
      catch(e) { error(e.message); }
    };
    nodes.set(id, node);
    $("rows").append(node);
  }
  const n = nodes.get(id);
  const el = sel => n.querySelector(sel);
  const set = (sel, val) => { if (el(sel).textContent !== val) el(sel).textContent = val; };
  const box = el("input");
  box.checked = selected.has(id);
  box.disabled = blocked || !row.actions.length || (!box.checked && selected.size >= state.limit);
  n.className = "row board " + row.mode + (box.checked ? " selected" : "");
  set(".path", row.path || (row.slot ? "WCH USB " + row.slot : "—"));
  set(".pill", {app:"Connected", boot:"BOOT", offline:"Offline", conflict:"Conflict"}[row.mode]);
  set(".motion", row.mode === "boot" ? "Bootloader" : row.motion === "stopped" && !row.enabled ? "Outputs off" : row.motion || "");
  set(".fw", row.version ? (row.unsafeMode ? "⚠ " : "") + "v" + row.version : "—");
  el(".fw").title = row.unsafeMode ? "Unsafe mode saved on this board" : "";
  el(".blink").hidden = !can(row,"identify");
  el(".blink").disabled = blocked;
  set(".volts", Number.isFinite(row.volts) ? row.volts.toFixed(2) + " V" : "—");
  set(".temp", Number.isFinite(row.temp) ? row.temp.toFixed(1) + " °C" : "");
  const [name, note, kind] = result(row);
  el(".result").className = "result " + kind;
  el(".result strong").hidden = kind === "update";
  el(".updateGuide").hidden = kind !== "update";
  set(kind === "update" ? ".updateGuide" : ".result strong", name);
  set(".result small", note);
  el(".judge").hidden = row.spin !== "complete" || !!row.observed || !!row.error || blocked;
}

function render() {
  const rows = state.boards;
  if (rows.length && collapseSteps) {
    collapseSteps();
    collapseSteps = null;
  }
  const count = test => rows.filter(test).length;
  const blocked = !!state.active || sending || disconnected;
  for (const [id,n] of nodes) if (!rows.some(r => r.uid === id)) { n.remove(); nodes.delete(id); selected.delete(id); }
  for (const r of rows) {
    if (!r.actions.length) selected.delete(r.uid);
    updateBoard(r, blocked);
  }
  const picks = chosen();
  $("version").textContent = state.version ? "v" + state.version : "—";
  $("online").textContent = count(r => r.mode !== "offline");
  $("ready").textContent = count(r => r.mode === "boot");
  $("verified").textContent = count(r => !!r.verifiedAt);
  $("turned").textContent = count(r => r.observed === "turned");
  $("status").parentElement.classList.toggle("ok", !disconnected);
  $("status").textContent = disconnected ? "Scanner offline" : state.active ? "Batch in progress" : "USB scan active";
  $("empty").hidden = !!rows.length;
  $("table").hidden = !rows.length;
  $("selected").textContent = picks.length + " selected";
  for (const action of ["boot","flash","spin"]) {
    $(action).disabled = blocked || !picks.length || !picks.every(r => can(r,action));
  }
  $("stop").disabled = !spinning();
  const note = !$("flash").disabled ? "SS8812T only · Unplug PWR · Rewrites firmware" :
    !$("spin").disabled ? "Clear shafts · 1 turn at up to 60 RPM · Esc stops" : "";
  if ($("actionNote").textContent !== note) $("actionNote").textContent = note;
  $("selectFlash").disabled = blocked || !rows.some(r=>can(r,"flash"));
  $("selectSpin").disabled = blocked || !rows.some(r=>can(r,"spin"));
  $("deselect").disabled = blocked || !picks.length;
  $("clear").disabled = blocked || !rows.length;
  $("csv").disabled = !rows.length || !!state.active;
  $("hint").textContent = state.active ? "Keep this window visible and leave DATA connected." :
    !picks.length ? "Select up to " + state.limit + " boards per operation." :
    picks.every(r=>can(r,"flash")) ? "BOOT cannot detect the driver or PWR cable. Flashing resets position." :
    picks.every(r=>can(r,"spin")) ? "Secure the motors and use a 9 V PD supply. Selected motors start together." :
    picks.every(r=>can(r,"boot")) ? "Enter BOOT to prepare for flashing. Connect PWR only for a spin test." :
    "Choose boards in the same state. Spin testing needs a 9 V PD supply.";
  $("issues").hidden = !state.issues?.length;
  $("issues").textContent = (state.issues || []).join("\n");
  if (pending && pending.action !== "clear") {
    $("go").disabled = !$("consent").checked || blocked ||
      pending.uids.some(id => !rows.some(r => r.uid === id && can(r, pending.action)));
  }
}

async function poll() {
  if (polling || sending || document.hidden) return;
  polling = true;
  try {
    const before = generation;
    const next = await call("state");
    if (before !== generation) return;
    state = next;
    if (disconnected) error("");
    disconnected = false;
    if (!state.active) lease = null;
    lastPoll = performance.now();
  } catch(e) {
    error(e.message);
    disconnected = true;
    selected.clear();
    lease = null;
  } finally { polling = false; render(); }
}

const prompts = {
  boot: ["Enter the bootloader?", "The selected controllers will restart in BOOT. This step does not write firmware.",
         "Each selected motor is stopped and PWR is unplugged.", "Enter BOOT"],
  clear: ["Start a new batch?", "This clears the local results, including disconnected boards. Connected boards will reappear.",
          "I have saved any results I need.", "New batch"]
};
function confirmAction(action) {
  const uids = action === "clear" ? [] : chosen().map(r=>r.uid);
  pending = {action, uids};
  const [title, detail, check, go] = prompts[action];
  $("title").textContent = title;
  $("detail").textContent = detail;
  $("targets").textContent = uids.map(label).join(" · ");
  $("checkLabel").textContent = check;
  $("consent").checked = false;
  $("go").disabled = true;
  $("go").textContent = go + (uids.length ? " (" + uids.length + ")" : "");
  $("confirm").showModal();
}
async function run(action, uids, confirmed = false) {
  if (sending || disconnected || document.hidden) return;
  sending = true;
  startingSpin = action === "spin";
  generation++;
  error("");
  render();
  try {
    if (action === "clear") await call("clear");
    else {
      const response = await call("run", {action, uids, confirmed});
      if (action === "spin") {
        lease = response.lease;
        lastPoll = performance.now();
        // A stop can arrive before the station returns its lease.
        if (!startingSpin || document.hidden) stop();
      }
    }
    if (action !== "identify") selected.clear();
  } catch(e) { error(e.message); }
  finally { startingSpin = false; sending = false; render(); await poll(); }
}
function stop() {
  startingSpin = false;
  lease = null;
  void call("stop", {}, true).catch(() => error("Stop unconfirmed. Disconnect PWR."));
}
// The button click authorizes exactly the boards selected at that instant.
for (const action of ["flash", "spin"]) {
  $(action).onclick = () => {
    if ($(action).disabled || pending || state.active) return;
    const picks = chosen();
    if (!picks.length || !picks.every(row => can(row, action))) return;
    void run(action, picks.map(row => row.uid), true);
  };
}
for (const action of Object.keys(prompts)) $(action).onclick = () => confirmAction(action);
$("cancel").onclick = () => $("confirm").close();
$("confirm").onclose = () => { pending = null; };
$("consent").onchange = () => { $("go").disabled = !$("consent").checked; render(); };
$("go").onclick = () => {
  if (!pending || !$("consent").checked || $("go").disabled) return;
  const {action,uids} = pending;
  $("confirm").close();
  void run(action, uids, true);
};
for (const [id,action] of [["selectFlash","flash"],["selectSpin","spin"],["deselect",""]]) {
  $(id).onclick = () => {
    selected.clear();
    for (const r of state.boards) if (can(r,action) && selected.size < state.limit) selected.add(r.uid);
    render();
  };
}
$("stop").onclick = stop;
addEventListener("keydown", e => {
  if ((e.key === "Escape" || e.key === " ") && spinning()) {
    e.preventDefault(); stop();
  }
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void poll();
  else if (spinning()) stop();
});
addEventListener("pagehide", () => { if (spinning()) stop(); });
$("csv").onclick = () => {
  const keys = ["uid","mode","version","unsafeMode","firmware","flash","verifiedAt","spin","observed","volts","temp","error","lastError","flashError"];
  const quote = v => '"' + String(v ?? "").replace(/^[=+@\-\t\r]/, "'$&").replaceAll('"','""') + '"';
  const csv = [keys.join(","), ...state.boards.map(r=>keys.map(k=>quote(r[k])).join(","))].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], {type:"text/csv"}));
  a.download = "ss8812t-" + new Date().toISOString().replaceAll(":","-") + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
setInterval(() => {
  if (lease && !document.hidden && performance.now() - lastPoll < 1400)
    void call("keep", {lease}).catch(stop);
}, 240);
setInterval(poll, 550);
void poll();
