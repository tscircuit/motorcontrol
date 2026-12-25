"""Bounded USB operations for Motorcontrol Desktop's SS8812T station."""
import hashlib
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
import time

import firmware

BOARD = "ch32x035_ss8812t_nema17"
CHIP = "CH32X035G8R6"
VERSION = "0.6.0"
IMAGE = firmware.IMAGES / "ss8812t-0.6.0.bin"
SHA256 = "f8dabe0cfadc64a660dd2d4d1db12135e9b3a14c50866370f26e4ce77374a5de"
HERE = Path(__file__).resolve().parent
PROGRAMMER = "motorcontrol-isp.exe" if os.name == "nt" else "motorcontrol-isp"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def check_image():
    require(hashlib.sha256(IMAGE.read_bytes()).hexdigest() == SHA256, "SS8812T image failed its checksum.")


def isp(*args):
    if getattr(sys, "frozen", False):
        helper = HERE / PROGRAMMER
    else:
        target = Path(os.environ.get("CARGO_TARGET_DIR", HERE / "isp" / "target"))
        helper = target / "release" / PROGRAMMER
    require(helper.is_file(), "Build the USB helper with cargo build --release --locked in desktop/isp.")
    try:
        p = subprocess.run([str(helper), *args], capture_output=True, text=True, timeout=35 if args[0] == "flash" else 12,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except subprocess.TimeoutExpired:
        raise ValueError("USB operation timed out. Reconnect DATA and check the board.") from None
    require(p.returncode == 0, p.stderr.strip()[-300:] or "USB helper stopped unexpectedly.")
    return json.loads(p.stdout)


def flash(row):
    check_image()
    require(row["chip"] == CHIP and row["mode"] == "boot", "Expected the SS8812T bootloader.")
    result = isp("flash", row["slot"], row["uid"])
    require(result.get("verified") == row["uid"], "Missing firmware verification for this chip.")


def uid_from_status(status):
    require(status.get("board_id") == BOARD and status.get("firmware") == "native-c-ch32",
            "Not a CH32 SS8812T controller.")
    ident = status.get("device_id", "")
    require(re.fullmatch(r"ch17-[a-f0-9]{24}", ident), "Invalid SS8812T device ID.")
    # Application prints little-endian words. ISP reports the first eight bytes.
    raw = bytes.fromhex(ident[5:21])
    require(len(set(raw)) > 1, "Invalid chip UID.")
    return (raw[:4][::-1] + raw[4:][::-1]).hex().upper()


def candidates():
    return [p for p in firmware.ports()
            if (p.vid, p.pid) == (0x1209, 0xd035) and "NEMA8" not in (p.product or "").upper()
            and (sys.platform != "darwin" or p.device.startswith("/dev/cu."))]


class Link:
    """Use one handle from identity check to final stop. Never retry a motion command."""
    def __init__(self, port, uid=None):
        self.port = port
        self.uid = uid
        self.seq = 800

    def send(self, cmd, **fields):
        self.seq += 1
        buf = (json.dumps(dict(cmd=cmd, id=self.seq, **fields), separators=(",", ":")) + "\n").encode()
        require(self.port.write(buf) == len(buf), "Incomplete serial write.")

    def request(self, cmd, **fields):
        self.port.reset_input_buffer()
        self.send(cmd, **fields)
        report = ack = None
        deadline = time.monotonic() + .85
        line = b""
        while time.monotonic() < deadline:
            line += self.port.read_until(b"\n", size=4096)
            require(len(line) <= 8192, "Oversized USB message.")
            if not line.endswith(b"\n"):
                continue
            try:
                msg = json.loads(line)
            except (ValueError, UnicodeError):
                continue
            finally:
                line = b""
            if not isinstance(msg, dict):
                continue
            if msg.get("type") == "telemetry":
                actual = uid_from_status(msg)
                require(not self.uid or actual == self.uid, "Board changed. Scan again.")
                self.uid = actual
                report = msg
            if msg.get("type") == "ack" and msg.get("id") == self.seq:
                require(msg.get("ok") is True, msg.get("error") or f"Board rejected {cmd}.")
                ack = msg
            if ack and (cmd != "status" or report):
                return report if cmd == "status" else ack
        raise ValueError(f"No {cmd} response. Close other dashboards and check DATA.")


def idle(t, pins):
    require(t.get("motion_mode") == "stopped" and t.get("motor_enabled") is False and
            t.get("motor_holding") is False and pins.get("peak_setpoint_ma") == 0 and
            not (pins.get("gpio_b", 0x500) & 0x500), "Stop the motor and release holding torque.")
    require(t.get("driver_fault_asserted") is False and pins.get("fault_n") is True, "Driver fault.")
    temp = t.get("temperature_c")
    require(t.get("sensor_error") is False and isinstance(temp, (int, float)) and 0 < temp < 50,
            "Check the temperature sensor or let the board cool.")


def healthy(t, pins):
    idle(t, pins)
    require(t.get("firmware_version") == VERSION, f"Expected firmware {VERSION}.")
    require(pins.get("phase_clock_ok") is True and pins.get("supervision_trips") == 0 and
            abs(pins.get("phase_probe_cycles", 0) - 1440000) < 14400, "Check phase timer or supervision fault.")
    caps = t.get("capabilities", {})
    require(caps.get("full_steps_per_revolution") == 200 and caps.get("max_speed_rpm") == 800 and
            caps.get("current_control_supported") is True and caps.get("max_peak_ma") == 1320 and
            caps.get("persistent_unsafe_mode_supported") is True and isinstance(t.get("unsafe_mode"), bool) and
            caps.get("pd_override_above_v") == 9 and caps.get("pd_voltages") == [9, 12, 15, 20],
            "Unexpected motor capabilities.")
    require(t.get("run_current_percent") == 30 and t.get("hold_current_percent") == 30,
            "Use the default 30% current for verification and spin tests.")


def detached(t):
    v = t.get("pwr_vbus_v")
    return (isinstance(v, (float, int)) and 0 <= v < 1 and t.get("motor_power_ready") is False and
            t.get("pd_state") == 0 and t.get("pd_source_profiles") == 0)


def powered(t):
    v = t.get("pwr_vbus_v")
    return (t.get("motor_power_ready") is True and t.get("pd_voltage_requested") == 9 and
            isinstance(v, (int, float)) and 8.7 <= v <= 9.5)


def can_power(t):
    v = t.get("pwr_vbus_v")
    return powered(t) or (t.get("motor_power_ready") is False and t.get("pd_voltage_requested") in (0, 9)
                          and isinstance(v, (int, float)) and 4.4 <= v <= 5.5 and t.get("pd_source_profiles", 0) > 0)


def inspect_port(p):
    with firmware.open_port(p.device) as port:
        link = Link(port)
        t = link.request("status")
        pins = link.request("driver_status")
    version = t.get("firmware_version", "")
    row = dict(mode="app", path=p.device, location=p.location, uid=link.uid,
               version=version, unsafeMode=t.get("unsafe_mode"), temp=t.get("temperature_c"), volts=t.get("pwr_vbus_v"),
               motion=t.get("motion_mode"), enabled=t.get("motor_enabled"), actions=[])
    try:
        idle(t, pins)
        row["actions"].append("identify")
        current = version == VERSION
        if not current:
            require(re.fullmatch(r"\d+\.\d+\.\d+", version) and
                    tuple(map(int, version.split("."))) < tuple(map(int, VERSION.split("."))), "Unknown or newer firmware. Update Desktop.")
        else:
            healthy(t, pins)
            row["healthy"] = True
            row["dataOnly"] = detached(t) and t.get("pd_voltage_requested") == 0
            if can_power(t):
                row["actions"].append("spin")
        if detached(t) and t.get("capabilities", {}).get("bootloader_supported"):
            row["actions"].append("boot")
    except ValueError as exc:
        row["error"] = str(exc)
    return row


def operate(row, action, check_live, progress):
    path, uid = row["path"], row["uid"]
    require(any(p.device == path for p in candidates()), "Controller disconnected.")
    with firmware.open_port(path) as port:
        link = Link(port, uid)
        t = link.request("status")
        require(t["firmware_version"] == row["version"], "Firmware changed. Scan again.")
        pins = link.request("driver_status")
        idle(t, pins)
        if action == "identify":
            link.request("identify")
        elif action == "boot":
            require(detached(t), "Unplug PWR before entering BOOT.")
            link.request("bootloader")
        elif action == "spin":
            healthy(t, pins)
            require(can_power(t), "Select 9 V or connect a 9 V USB-PD source.")
            spin(link, t, check_live, progress)
        else:
            raise ValueError("Unknown station operation.")


def spin(link, t, check_live, progress):
    # Never use a jog, saved settings, or an elevated voltage for acceptance tests.
    try:
        check_live()
        if not powered(t):
            progress("Requesting 9 V")
            link.request("set_pd_voltage", voltage=9)
            deadline = time.monotonic() + 6
            while not powered(t):
                require(time.monotonic() < deadline, "No verified 9 V contract. Check the PD supply.")
                time.sleep(.12)
                check_live()
                t = link.request("status")
                require(t.get("pd_voltage_requested") in (0, 9), "Unexpected voltage request.")
        healthy(t, link.request("driver_status"))
        require(powered(t), "PWR is not at 9 V.")
        origin = t["position_full_steps"]
        require(math.isfinite(origin), "No starting position.")
        check_live()
        link.send("heartbeat")
        progress("Spinning")
        check_live()
        link.request("start", mode="steps", resolution="full", direction=1,
                     steps=200, speed_sps=200, acceleration_sps2=500, hold_position=False)
        deadline = time.monotonic() + 4
        while True:
            check_live()
            require(time.monotonic() < deadline, "Move timed out.")
            time.sleep(.08)
            check_live()
            t = link.request("status")
            require(powered(t) and t.get("sensor_error") is False and t.get("temperature_c", 100) < 50 and
                    t.get("driver_fault_asserted") is False, "Motor power, temperature or driver fault.")
            if t["motion_mode"] == "stopped":
                require(t.get("stop_reason") == "Step move complete" and
                        t["position_full_steps"] - origin == 200, "Incomplete move. " + t.get("stop_reason", ""))
                break
            require(t["motion_mode"] == "steps", "Unexpected motion state.")
            check_live()
            link.send("heartbeat")
    finally:
        try:
            link.request("stop")
            healthy(link.request("status"), link.request("driver_status"))
        except (ValueError, OSError, KeyError, TypeError) as exc:
            raise ValueError(f"Stop unconfirmed. Disconnect PWR. {exc}") from exc
