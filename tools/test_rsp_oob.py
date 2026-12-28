"""Use SDK callback types and synthetic samples. No device access."""
import subprocess
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np

import rsp1b_api
import rsp1b_oob_capture as capture

assert capture.reference_gains(30.2e6, -30) == (3, 59)
assert capture.reference_gains(145.2e6, -20) == (8, 50)
assert capture.reference_gains(435.2e6, -20) == (8, 59)
ffi, dll = rsp1b_api.load_api()
hw = ffi.new("sdrplay_api_DevParamsT *")
rx = ffi.new("sdrplay_api_RxChannelParamsT *")
params = ffi.new("sdrplay_api_DeviceParamsT *", [hw, rx, ffi.NULL])


def enumerate_devices(devices, count, limit):
    count[0] = 1
    devices[0].hwVer = 6
    devices[0].valid = 1
    devices[0].SerNo = b"synthetic"
    return 0


def stream(dev, cb, ctx):
    cal = rx.tunerParams.rfFreq.rfHz == 30200000
    assert rx.tunerParams.gain.LNAstate == (3 if cal else 7)
    assert rx.tunerParams.gain.gRdB == 59 and rx.ctrlParams.agc.enable == 0
    event = ffi.new("sdrplay_api_EventParamsT *")
    event.gainParams.currGain = 50 if cal else 47
    cb.EventCbFn(dll.sdrplay_api_GainChange, 1, event, ctx)
    if overload:
        cb.EventCbFn(dll.sdrplay_api_PowerOverloadChange, 1, event, ctx)
        return 0
    info = ffi.new("sdrplay_api_StreamCbParamsT *")
    t = np.arange(32768) / hw.fsFreq.fsHz
    iq = 8192 * np.exp(-2j*np.pi*200000*t)
    if not cal:
        iq += 8192 * 10**(-65/20) * np.exp(-2j*np.pi*225000*t)
    i, q = (ffi.from_buffer("short[]", np.rint(a).astype(np.int16)) for a in (iq.real, iq.imag))
    for num in range(40):
        info.firstSampleNum = num * len(t)
        cb.StreamACbFn(i, q, info, len(t), 0, ctx)
    return 0


api = SimpleNamespace()
for name in ("Open", "LockDeviceApi", "UnlockDeviceApi", "SelectDevice", "ReleaseDevice", "Uninit", "Close", "Update"):
    setattr(api, "sdrplay_api_" + name, lambda *args: 0)
for name in ("GainChange", "AGC_DISABLE", "PowerOverloadChange", "Overload_Detected", "Update_Ctrl_OverloadMsgAck", "IF_Zero", "BW_1_536"):
    setattr(api, "sdrplay_api_" + name, getattr(dll, "sdrplay_api_" + name))
api.sdrplay_api_ApiVersion = lambda out: out.__setitem__(0, 3.15)
api.sdrplay_api_GetDevices = enumerate_devices
api.sdrplay_api_GetDeviceParams = lambda dev, out: out.__setitem__(0, params)
api.sdrplay_api_Init = stream


def run(*args):
    with patch.object(sys, "argv", ["capture", *map(str, args)]):
        capture.main()


with tempfile.TemporaryDirectory() as tmp, patch.object(rsp1b_api, "load_api", return_value=(ffi, api)):
    ref = Path(tmp) / "cal.json"
    output = Path(tmp) / "capture.csv"
    overload = True
    try:
        run("--cal-out", "--output", ref)
        raise AssertionError("overload accepted")
    except RuntimeError as error:
        assert "overload" in str(error)
    overload = False
    run("--cal-out", "--cal-cable-db", 0.5, "--output", ref)
    try:
        run("--fc-hz", 145000000, "--ref-dbm", -20, "--calibration", ref, "--path-loss-db", 70, "--output", output)
        raise AssertionError("different reference settings accepted")
    except SystemExit as error:
        assert "different receiver settings" in str(error)
    run("--fc-hz", 145000000, "--calibration", ref, "--path-loss-db", 70, "--output", output)
    measured = Path(tmp) / "measured.csv"
    estimate = Path(tmp) / "estimate.csv"
    run("--fc-hz", 145000000, "--calibration", ref, "--gain-delta-db", -3, "--path-loss-db", 70, "--output", measured)
    run("--fc-hz", 145000000, "--path-loss-db", 70, "--output", estimate)
    subprocess.run(["node", Path(__file__).with_suffix(".cjs"), output, measured, estimate], check=True)
