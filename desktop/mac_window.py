"""Own the macOS window in the same process as the local USB companion."""
import ctypes


Status = ctypes.CFUNCTYPE(ctypes.c_int32, ctypes.c_int32)


def load(root):
    entry = ctypes.CDLL(str(root / "libMotorcontrol.dylib")).motorcontrol_window
    entry.argtypes = [ctypes.c_char_p, Status]
    entry.restype = ctypes.c_int32
    return entry


def show(entry, url, state):
    @Status
    def status(operation):
        # The UI must not wait on the USB scanner's lock while navigating.
        if operation == 3:
            if state.station.active == "spin":
                state.station.cancel.set()
            return 0
        if operation == 2:
            return int(state.updating or bool(state.station.active))
        if operation == 1:
            return int(state.request_quit())
        return int(state.stopping.is_set())

    if entry(url.encode("utf-8"), status):
        raise RuntimeError("Could not open the Motorcontrol window.")
