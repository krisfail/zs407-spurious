"""Use SDK callback types and synthetic samples. No device access."""
import subprocess
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np

import rsp1b_api
import rsp1b_deviation as fm
import rsp1b_oob_capture as capture

assert capture.reference_gains(30.2e6, -30) == (3, 59)
assert capture.reference_gains(145.2e6, -20) == (8, 50)
assert capture.reference_gains(435.2e6, -20) == (8, 59)
for ref in (-110, -35, 21):
    with np.testing.assert_raises(ValueError):
        capture.reference_gains(145.2e6, ref)
ffi, dll = rsp1b_api.load_api()
hw = ffi.new("sdrplay_api_DevParamsT *")
rx = ffi.new("sdrplay_api_RxChannelParamsT *")
params = ffi.new("sdrplay_api_DeviceParamsT *", [hw, rx, ffi.NULL])


def enumerate_devices(devices, count, limit):
    count[0] = 1
    devices[0].hwVer = model_id
    devices[0].valid = 1
    devices[0].SerNo = b"synthetic"
    return 0


def stream(dev, cb, ctx):
    cal = rx.tunerParams.rfFreq.rfHz == 30200000
    assert rx.tunerParams.gain.LNAstate == ((3 if cal else 7) if model_id == 6 else 2)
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
    for num in range(19 if monitoring else 40):
        info.firstSampleNum = num * len(t)
        cb.StreamACbFn(i, q, info, len(t), 0, ctx)
    return 0


api = SimpleNamespace()
for name in ("Open", "LockDeviceApi", "UnlockDeviceApi", "SelectDevice", "ReleaseDevice", "Uninit", "Close", "Update"):
    setattr(api, "sdrplay_api_" + name, lambda *args: 0)
for name in ("GainChange", "AGC_DISABLE", "PowerOverloadChange", "Overload_Detected", "Update_Ctrl_OverloadMsgAck", "IF_Zero", "BW_1_536"):
    setattr(api, "sdrplay_api_" + name, getattr(dll, "sdrplay_api_" + name))
api.sdrplay_api_Tuner_A = dll.sdrplay_api_Tuner_A
api.sdrplay_api_RspDuoMode_Single_Tuner = dll.sdrplay_api_RspDuoMode_Single_Tuner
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
    model_id = 6
    overload = False
    monitoring = True
    blocks = []
    args = SimpleNamespace(sample_rate=fm.FS, fc_hz=145e6, tune_offset_hz=fm.OFFSET, rfgr=7,
                           ifgr_db=59, fft_size=fm.N, averages=1, timeout_s=1)
    def collect(block):
        blocks.append(block)
        return len(blocks) < 2
    rsp1b_api.receive(args, monitor=collect)
    assert len(blocks) == 2 and all(len(b) == fm.N for b in blocks)
    monitoring = False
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

t = np.arange(fm.N) / fm.FS
for offset, dev, expected in [(1234, 3500, "目標内"), (-520, 1750, "入力不足"), (200, 4500, "入力過大"), (0, 5300, "最大偏移超過")]:
    iq = .1 * np.exp(2j*np.pi*(offset-fm.OFFSET)*t + 1j*dev/1000*np.sin(2*np.pi*1000*t))
    center, measured = fm.measure(iq)
    assert abs(center-offset) < 2 and abs(measured-dev) < 2
    assert fm.judge(measured, 5000) == expected
assert fm.judge(1750, 2500) == "目標内"
for bad in [np.zeros(fm.N), blocks[0], iq*11, np.random.default_rng(1).normal(0,.01,fm.N),
            .1*np.exp(-2j*np.pi*fm.OFFSET*t+3j*np.sin(2*np.pi*1500*t))]:
    with np.testing.assert_raises(ValueError):
        fm.measure(bad)
print("FM deviation and streaming checks passed")

# Exercise the same loopback endpoint as the measurement page, without a radio.
import http.client
import json
from threading import Thread

with fm.ThreadingHTTPServer(("127.0.0.1", 0), fm.Meter) as server:
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    def request(origin, hz):
        conn = http.client.HTTPConnection(*server.server_address, timeout=3)
        conn.request("POST", "/deviation", headers={"Origin":origin, "X-Frequency-Hz":hz})
        response = conn.getresponse()
        return response.status, response.read()
    try:
        origin = f"http://127.0.0.1:{server.server_port}"
        assert request("https://example.org", "145000000")[0] == 403
        assert request(origin, "150000000")[0] == 400
        def capture_post(options):
            conn = http.client.HTTPConnection(*server.server_address, timeout=5)
            conn.request("POST", "/capture", json.dumps(options), {"Origin":origin, "Content-Type":"application/json"})
            return json.loads(conn.getresponse().read())

        assert "error" in capture_post({"output":"other"})
        assert "error" in capture_post({"fc_hz":123})
        with patch.object(rsp1b_api, "load_api", return_value=(ffi, api)):
            ref = json.loads(capture_post({"cal_cable_db":0.2})["data"])
            result = capture_post({"fc_hz":145000000, "path_loss_db":70, "calibration":ref})
            assert "cal_source=ZS405_CAL_30MHz_v1" in result["data"]
            for model, model_id in rsp1b_api.MODELS.items():
                if model == "RSP1B":
                    continue
                settings = dict(device=model, rfgr=2, ifgr_db=59)
                result = capture_post({"fc_hz":145000000, "receiver":settings})
                assert "API 3.15 " + model + "," in result["data"]
                assert "error" in capture_post({"fc_hz":145000000, "receiver":settings, "path_loss_db":70, "calibration":ref})
        def rtl_samples(args, monitor=None):
            assert args.device == "RTL-SDR" and args.rtl_gain == 100
            t = np.arange(args.fft_size * args.averages) / args.sample_rate
            return .2 * np.exp(-2j*np.pi*args.tune_offset_hz*t), "synthetic", None

        with patch("rtl_receiver.receive", rtl_samples):
            rtl = {"device":"RTL-SDR", "rtl_gain":100}
            ref = json.loads(capture_post({"receiver":rtl, "cal_cable_db":0.2})["data"])
            options = {"receiver":rtl, "fc_hz":145000000, "averages":2}
            relative = capture_post(options)["data"]
            assert "librtlsdr RTL-SDR" in relative and "carrier_tx_dbm" not in relative
            options.update(calibration=ref, path_loss_db=70)
            assert "error" in capture_post(options)
            options.update(gain_delta_db=-3)
            result = capture_post(options)["data"]
            assert "delta_source=measured" in result and "carrier_tx_dbm=36.3," in result
            rtl["rtl_gain"] = 0
            assert "error" in capture_post(options)

        with patch.object(fm, "receive", lambda args, monitor: monitor(iq)):
            status, data = request(origin, "145000000")
            assert status == 200 and abs(json.loads(data)["dev"]-5300) < 2
        for block, key in [(np.zeros(fm.N), "reason"), (iq*11, "error"), (blocks[0], "error")]:
            with patch.object(fm, "receive", lambda args, monitor: monitor(block)):
                status, data = request(origin, "145000000")
                assert status == 200 and key in json.loads(data)
    finally:
        server.shutdown()
        thread.join()
print("Local meter checks passed")
