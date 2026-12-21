"""In-memory batch history, keyed by silicon UID across ROM/serial transitions."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import re
import secrets
import threading
import time

import ss8812t as board

MAX_PARALLEL = 8


def scan():
    rows = {}
    issues = []

    def add(row):
        uid = row["uid"]
        if uid in rows:
            rows[uid] = dict(uid=uid, mode="conflict", error="Duplicate chip ID. Isolate these boards.", actions=[])
        else:
            rows[uid] = row

    try:
        for info in board.isp("scan"):
            uid = info.get("uid", "")
            if info.get("chip") != board.CHIP or not re.fullmatch("[0-9A-F]{16}", uid):
                reason = info.get("error") or f"Unsupported chip {info.get('chip', '')}"
                issues.append(f"USB {info['slot']} · {reason}")
                continue
            add(dict(info, mode="boot", actions=["flash"]))
    except (ValueError, OSError) as e:
        issues.append(str(e))

    with ThreadPoolExecutor(MAX_PARALLEL) as pool:
        pending = [(p, pool.submit(board.inspect_port, p)) for p in board.candidates()]
        for p, future in pending:
            try:
                add(future.result())
            except (ValueError, OSError, KeyError, TypeError) as e:
                issues.append(f"{p.device} · {e}")
    return rows, issues


class Station:
    def __init__(self, lock):
        self.lock = lock
        self.rows = {}
        self.issues = []
        self.history = {}
        self.jobs = {}
        self.active = None
        self.refreshed = float("-inf")
        self.cancel = threading.Event()

    def snapshot(self):
        if not self.active and time.monotonic() - self.refreshed > .65:
            self.rows, self.issues = scan()
            self.refreshed = time.monotonic()
            for uid, row in self.rows.items():
                history = self.history.setdefault(uid, {})
                if history.get("flash") == "restart" and row["mode"] == "app":
                    if row.get("healthy") and row.get("dataOnly"):
                        history.update(flash="verified", verifiedAt=datetime.now(timezone.utc).isoformat(),
                                       firmware=board.VERSION, flashError="")
                    else:
                        history["flashError"] = row.get("error") or "Unplug PWR and reconnect DATA without BOOT."
        rows = []
        for uid, history in self.history.items():
            live = self.rows.get(uid, dict(uid=uid, mode="offline", actions=[]))
            row = dict(live, **history, progress=self.jobs.get(uid))
            if history.get("flash") == "restart":
                row["actions"] = []
            rows.append(row)
        return {"boards": rows, "issues": self.issues, "active": self.active,
                "version": board.VERSION, "limit": MAX_PARALLEL}

    def handle(self, op, data):
        # Desktop holds the common lock. No ordinary dashboard may open a
        # serial session or launch its RP2 updater during a station job.
        if op == "state":
            return self.snapshot()
        if op == "stop":
            if self.active == "spin":
                self.cancel.set()
            return True
        if op == "keep":
            if self.active == "spin" and data.get("lease") == self.lease:
                self.check_live()
                self.last_seen = time.monotonic()
            return True
        board.require(not self.active, "Wait for the current batch.")
        if op == "clear":
            self.history.clear()
            self.refreshed = float("-inf")
            return True
        if op == "mark":
            h = self.history[data["uid"]]
            board.require(h.get("spin") == "complete" and data["result"] in ("turned", "failed"),
                          "Complete a spin test before recording a visual check.")
            h["observed"] = data["result"]
            return True
        board.require(op == "run", "Unknown station command.")
        action, ids = data["action"], data["uids"]
        board.require(action in ("boot", "flash", "spin", "identify") and isinstance(ids, list) and
                      0 < len(ids) <= MAX_PARALLEL and len(set(ids)) == len(ids), "Invalid batch selection.")
        if action != "identify":
            board.require(data.get("confirmed") is True, "Confirm the fixture or DATA-only connection.")
        board.require(time.monotonic() - self.refreshed < 4, "Scan again before starting.")
        selected = []
        for uid in ids:
            row = self.rows.get(uid)
            board.require(row and action in row["actions"] and self.history[uid].get("flash") != "restart",
                          "Board or power state changed. Check the selection.")
            selected.append(row.copy())
        self.active = action
        self.jobs = {uid: "Starting" for uid in ids}
        self.lease = secrets.token_urlsafe(20)
        self.last_seen = time.monotonic()
        self.cancel.clear()
        for row in selected:
            worker = threading.Thread(target=self.worker, args=(row, action), daemon=True)
            worker.start()
        return {"lease": self.lease}

    def check_live(self):
        if self.cancel.is_set() or time.monotonic() - self.last_seen > 1.1:
            self.cancel.set()
            raise ValueError("Spin stopped. Keep the batch tab visible.")

    def worker(self, row, action):
        uid = row["uid"]

        def progress(label):
            with self.lock:
                self.jobs[uid] = label

        changes = {"lastError": ""}
        try:
            if action == "flash":
                progress("Writing & verifying")
                changes.update(flash="failed", firmware="", verifiedAt="", spin="", observed="", flashError="")
                board.flash(row)
                changes["flash"] = "restart"
            else:
                if action == "spin":
                    changes.update(spin="failed", observed="")
                progress({"boot": "Entering BOOT", "spin": "Checking motor", "identify": "Blinking"}[action])
                board.operate(row, action, self.check_live, progress)
                if action == "spin":
                    changes["spin"] = "complete"
        except Exception as e:
            changes["lastError"] = str(e) or "USB operation failed."
        finally:
            with self.lock:
                self.history[uid].update(changes)
                del self.jobs[uid]
                if not self.jobs:
                    self.active = None
                    self.refreshed = float("-inf")
                    self.rows.clear()
