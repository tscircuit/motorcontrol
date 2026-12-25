import json
from types import SimpleNamespace
import threading
import time
import unittest
from unittest.mock import Mock, patch

import motorcontrol
import ss8812t as driver
import station

UID = "AABBCCDD11223344"
OTHER = "1020304011223344"
ROM = {"uid": UID, "chip": driver.CHIP, "slot": "1-3"}


class Controller:
    def __init__(self):
        self.device = SimpleNamespace(vid=0x1209, pid=0xd035, device="/dev/cu.usbmodemCH171",
                                      product="NEMA17 SS8812T", location="1-3")
        self.t = dict(type="telemetry", device_id="ch17-ddccbbaa44332211ffffffff",
                      board_id=driver.BOARD, firmware="native-c-ch32", firmware_version=driver.VERSION,
                      motor_enabled=False, motor_holding=False, motion_mode="stopped", sensor_error=False,
                      driver_fault_asserted=False, temperature_c=20, pd_state=0, pd_source_profiles=0,
                      pd_voltage_requested=0, motor_power_ready=False, unsafe_mode=False, pwr_vbus_v=0, position_full_steps=10,
                      run_current_percent=30, hold_current_percent=30,
                      capabilities=dict(current_control_supported=True, max_peak_ma=1320,
                                        persistent_unsafe_mode_supported=True, max_speed_rpm=800, pd_override_above_v=9, pd_voltages=[9, 12, 15, 20],
                                        full_steps_per_revolution=200, bootloader_supported=True))
        self.pins = dict(phase_clock_ok=True, phase_probe_cycles=1440000, supervision_trips=0,
                         gpio_b=90, peak_setpoint_ma=0, fault_n=True)
        self.commands = []
        self.replies = []
        self.complete = True

    def __enter__(self):
        return self

    def __exit__(self, *_):
        pass

    def reset_input_buffer(self):
        self.replies.clear()

    def write(self, line):
        c = json.loads(line)
        self.commands.append(c)
        name = c["cmd"]
        ack = dict(type="ack", id=c["id"], ok=True)
        if name == "heartbeat":
            return len(line)
        if name == "status":
            self.replies.append(dict(self.t))
        if name == "driver_status":
            ack.update(self.pins)
        if name == "set_pd_voltage":
            self.t.update(motor_power_ready=True, pd_voltage_requested=c["voltage"], pwr_vbus_v=9.01)
        if name == "start":
            if self.complete:
                self.t.update(stop_reason="Step move complete", position_full_steps=210)
            else:
                self.t.update(motion_mode="steps", motor_enabled=True)
        if name == "stop":
            self.t.update(motion_mode="stopped", motor_enabled=False)
        self.replies.append(ack)
        return len(line)

    def read_until(self, *_, **__):
        return json.dumps(self.replies.pop(0)).encode() + b"\n"


class StationTests(unittest.TestCase):
    def setUp(self):
        self.board = Controller()
        self.ports = []
        self.roms = []
        self.isp = Mock(side_effect=lambda *args: self.roms if args == ("scan",) else {"verified": args[-1]})
        for mocked in [patch.object(driver, "isp", self.isp),
                       patch.object(driver.firmware, "ports", return_value=self.ports),
                       patch.object(driver.firmware, "open_port", return_value=self.board)]:
            mocked.start()
            self.addCleanup(mocked.stop)
        self.desktop = motorcontrol.Desktop()
        self.call = self.desktop.handle

    def refresh(self):
        self.desktop.station.refreshed = -100
        return self.call("batch-state", {})["boards"]

    def run_job(self, action, ids=(UID,), confirmed=True):
        return self.call("batch-run", dict(action=action, uids=list(ids), confirmed=confirmed))

    def finish(self):
        deadline = time.monotonic() + 3
        while self.desktop.station.active and time.monotonic() < deadline:
            time.sleep(.005)
        self.assertFalse(self.desktop.station.active)
        return self.refresh()

    def test_update_from_041_and_report_saved_mode_without_enabling_it(self):
        self.ports.append(self.board.device)
        self.board.t.update(firmware_version="0.4.1")
        row = self.refresh()[0]
        self.assertIn("boot", row["actions"])
        self.assertNotIn("spin", row["actions"])
        self.board.t.update(firmware_version=driver.VERSION, unsafe_mode=True)
        row = self.refresh()[0]
        self.assertIs(row["unsafeMode"], True)
        self.assertTrue(row["dataOnly"])
        self.assertNotIn("spin", row["actions"])
        self.assertFalse(any(c["cmd"] == "set_unsafe_mode" for c in self.board.commands))

    def test_target_checks_exclude_other_mcus_and_disallow_duplicates(self):
        self.roms.extend([dict(ROM, chip="CH32X035F8U6"), dict(ROM, uid=OTHER)])
        self.assertEqual([r["uid"] for r in self.refresh()], [OTHER])
        with self.assertRaises(ValueError):
            self.run_job("flash")
        self.roms.append(dict(ROM, uid=OTHER))
        self.assertEqual(self.refresh()[0]["actions"], [])
        with self.assertRaises(ValueError):
            self.run_job("flash", [OTHER])

    def test_image_and_readback_required_for_credit(self):
        driver.check_image()
        self.roms.append(ROM)
        self.refresh()
        with self.assertRaises(ValueError):
            self.run_job("flash", confirmed=False)
        with patch.object(driver, "SHA256", "bad"):
            self.run_job("flash")
            self.assertEqual(self.finish()[0]["flash"], "failed")
        self.run_job("flash")
        self.assertEqual(self.finish()[0]["flash"], "restart")
        self.roms.clear()
        self.assertEqual(self.refresh()[0]["mode"], "offline")
        self.ports.append(self.board.device)
        self.board.t.update(device_id="ch17-4030201044332211ffffffff")
        self.assertEqual(self.refresh()[0]["flash"], "restart")
        self.board.t.update(device_id="ch17-ddccbbaa44332211ffffffff", pwr_vbus_v=5)
        self.assertEqual(self.refresh()[0]["flash"], "restart")
        self.board.t.update(pwr_vbus_v=0)
        self.board.pins.update(phase_clock_ok=False)
        self.assertEqual(self.refresh()[0]["flash"], "restart")
        self.board.pins.update(phase_clock_ok=True)
        self.assertEqual(self.refresh()[0]["flash"], "verified")
        self.ports.clear()
        self.assertTrue(self.refresh()[0]["verifiedAt"])
        self.assertEqual(sum(r.get("flash") == "verified" for r in self.refresh()), 1)

    def test_true_parallel_operations_with_independent_failure_and_lockout(self):
        self.roms.extend([ROM, dict(ROM, slot="1-4", uid=OTHER)])
        self.refresh()
        barrier = threading.Barrier(3, timeout=2)
        release = threading.Event()

        def write(row):
            barrier.wait()
            release.wait(1)
            if row["uid"] == OTHER:
                raise ValueError("Verification failed")

        with patch.object(driver, "flash", side_effect=write):
            self.run_job("flash", [UID, OTHER])
            barrier.wait()
            for op in ["identify", "flash", "batch-clear", "open"]:
                with self.assertRaises(ValueError):
                    self.call(op, {"path": "a"})
            release.set()
            rows = self.finish()
        self.assertEqual([r["flash"] for r in rows], ["restart", "failed"])
        self.assertIn("Verification", rows[-1]["lastError"])

    def test_changed_uid_refused_before_boot(self):
        self.ports.append(self.board.device)
        self.refresh()
        self.board.t.update(device_id="ch17-4030201044332211ffffffff")
        self.run_job("boot")
        self.assertIn("changed", self.finish()[0]["lastError"])
        self.assertNotIn("bootloader", [c["cmd"] for c in self.board.commands])

    def test_no_motion_without_confirmation_and_safe_power(self):
        self.ports.append(self.board.device)
        for v in [0, 12, 15, 20]:
            self.board.t.update(pwr_vbus_v=v)
            self.assertNotIn("spin", self.refresh()[0]["actions"])
            with self.assertRaises(ValueError):
                self.run_job("spin")
        self.board.t.update(pwr_vbus_v=5, pd_source_profiles=4)
        self.refresh()
        with self.assertRaises(ValueError):
            self.run_job("spin", confirmed=False)
        self.board.t.update(pwr_vbus_v=20, pd_voltage_requested=20, motor_power_ready=True)
        self.run_job("spin")
        self.assertEqual(self.finish()[0]["spin"], "failed")
        self.assertNotIn("start", [c["cmd"] for c in self.board.commands])

    def test_spin_rechecks_current_before_moving(self):
        self.ports.append(self.board.device)
        self.board.t.update(pwr_vbus_v=5, pd_source_profiles=4)
        self.assertIn("spin", self.refresh()[0]["actions"])
        self.board.t.update(run_current_percent=75)
        self.run_job("spin")
        self.assertEqual(self.finish()[0]["spin"], "failed")
        self.assertNotIn("start", [c["cmd"] for c in self.board.commands])
        self.assertNotIn("spin", self.refresh()[0]["actions"])

    def test_finite_spin_and_operator_check(self):
        self.ports.append(self.board.device)
        self.board.t.update(pwr_vbus_v=5, pd_source_profiles=4)
        self.refresh()
        self.run_job("spin")
        row = self.finish()[0]
        self.assertEqual(row["spin"], "complete")
        self.assertFalse(row["observed"])
        cmds = {c["cmd"]: c for c in self.board.commands}
        self.assertEqual(cmds["set_pd_voltage"]["voltage"], 9)
        self.assertEqual(cmds["start"]["steps"], 200)
        self.assertEqual(cmds["start"]["mode"], "steps")
        self.assertNotIn("jog", cmds)
        self.assertIn("stop", cmds)
        self.call("batch-mark", {"uid": UID, "result": "turned"})
        self.assertEqual(self.refresh()[0]["observed"], "turned")

    def test_stop_and_expired_session_release_outputs(self):
        self.ports.append(self.board.device)
        self.board.t.update(pwr_vbus_v=9, pd_voltage_requested=9, motor_power_ready=True)
        self.board.complete = False
        for cancel in [True, False]:
            self.refresh()
            self.run_job("spin")
            deadline = time.monotonic() + 1
            while not self.board.t["motor_enabled"] and time.monotonic() < deadline:
                time.sleep(.005)
            self.assertTrue(self.board.t["motor_enabled"])
            if cancel:
                self.call("batch-stop", {})
            else:
                self.desktop.station.last_seen -= 3
                self.call("batch-keep", {"lease": "wrong"})
            self.assertEqual(self.finish()[0]["spin"], "failed")
            self.assertFalse(self.board.t["motor_enabled"])
