"""Windows x64 SDRplay API 3.15 binding for RSP captures."""
from contextlib import ExitStack
from pathlib import Path
import re
from threading import Event
from queue import Empty, Queue

import numpy as np
from cffi import FFI


MODELS = {"RSP1": 1, "RSP1A": 255, "RSP1B": 6, "RSP2": 2, "RSPduo": 3, "RSPdx": 4, "RSPdx-R2": 7}


def load_api():
    root = Path(r"C:\Program Files\SDRplay\API")
    ffi = FFI()
    # Read the installed SDK declarations instead of duplicating native struct layouts.
    headers = "tuner control rsp1a rsp2 rspDuo rspDx dev rx_channel callback".split()
    defs = "".join((root / "inc" / f"sdrplay_api_{h}.h").read_text("ascii") for h in headers)
    main = (root / "inc/sdrplay_api.h").read_text("ascii")
    if not re.search(r"#define SDRPLAY_API_VERSION\s+\(float\)\(3\.15\)", main):
        raise RuntimeError("SDRplay API 3.15 headers required")
    defs += main[:main.index("// API function definitions")]
    defs += "\n".join(re.findall(r"^\s*_SDRPLAY_DLL_QUALIFIER (.*?;)", main, re.M | re.S))
    ffi.cdef(re.sub(r"^#.*$", "", defs, flags=re.M).replace("SDRPLAY_MAX_SER_NO_LEN", "64"))
    return ffi, ffi.dlopen(str(root / "x64/sdrplay_api.dll"))


def receive(args, monitor=None):
    model = getattr(args, "device", "RSP1B")
    if model == "RTL-SDR":
        import rtl_receiver
        return rtl_receiver.receive(args, monitor)
    ffi, api = load_api()

    def check(result):
        if result:
            raise RuntimeError(ffi.string(api.sdrplay_api_GetErrorString(result)).decode())

    with ExitStack() as cleanup:
        check(api.sdrplay_api_Open())
        cleanup.callback(lambda: check(api.sdrplay_api_Close()))
        version = ffi.new("float *")
        check(api.sdrplay_api_ApiVersion(version))
        if abs(version[0] - 3.15) > 0.0001:
            raise RuntimeError(f"Expected API 3.15, got {version[0]}")
        devices, count = ffi.new("sdrplay_api_DeviceT[16]"), ffi.new("unsigned int *")
        check(api.sdrplay_api_LockDeviceApi())
        try:
            check(api.sdrplay_api_GetDevices(devices, count, 16))
            matches = [devices + i for i in range(count[0]) if devices[i].hwVer == MODELS[model] and devices[i].valid]
            if len(matches) != 1:
                raise RuntimeError(f"Expected one available {model}, found {len(matches)}")
            dev = matches[0]
            if model == "RSPduo":
                dev.tuner = api.sdrplay_api_Tuner_A
                dev.rspDuoMode = api.sdrplay_api_RspDuoMode_Single_Tuner
            check(api.sdrplay_api_SelectDevice(dev))
            cleanup.callback(lambda: check(api.sdrplay_api_ReleaseDevice(dev)))
        finally:
            check(api.sdrplay_api_UnlockDeviceApi())
        params = ffi.new("sdrplay_api_DeviceParamsT **")
        check(api.sdrplay_api_GetDeviceParams(dev.dev, params))
        hw, rx = params[0].devParams, params[0].rxChannelA
        hw.fsFreq.fsHz = args.sample_rate
        tuner = rx.tunerParams
        tuner.rfFreq.rfHz = args.fc_hz + args.tune_offset_hz
        tuner.bwType = api.sdrplay_api_BW_1_536
        tuner.ifType = api.sdrplay_api_IF_Zero
        tuner.gain.LNAstate = args.rfgr
        tuner.gain.gRdB = args.ifgr_db
        rx.ctrlParams.agc.enable = api.sdrplay_api_AGC_DISABLE
        if model in ("RSP1A", "RSP1B"):
            rx.rsp1aTunerParams.biasTEnable = 0
        elif model == "RSP2":
            rx.rsp2TunerParams.biasTEnable = 0
        elif model == "RSPduo":
            rx.rspDuoTunerParams.biasTEnable = 0
        elif model.startswith("RSPdx"):
            hw.rspDxParams.biasTEnable = 0

        skip = int(args.sample_rate * 0.1)
        samples = np.empty((skip + args.fft_size * args.averages, 2), dtype=np.int16)
        done = Event()
        frames = Queue(maxsize=2) if monitor is not None else None
        errors = []
        pos = 0
        expected = None
        gains = []

        def fail(reason):
            errors.append(reason)
            done.set()

        @ffi.callback("sdrplay_api_StreamCallback_t", onerror=lambda *exc: fail(str(exc[1])))
        def stream(xi, xq, info, size, reset, ctx):
            nonlocal pos, expected
            if done.is_set():
                return
            if pos and (reset or info.firstSampleNum != expected):
                return fail("RSP stream reset or missing samples")
            if pos >= skip and (info.grChanged or info.rfChanged or info.fsChanged):
                return fail("RSP settings changed during capture")
            expected = (info.firstSampleNum + size) & 0xffffffff
            offset = 0
            while offset < size:
                n = min(size - offset, len(samples) - pos)
                for col, src in enumerate((xi, xq)):
                    samples[pos:pos+n, col] = np.frombuffer(ffi.buffer(src + offset, 2*n), dtype=np.int16)
                offset += n
                pos += n
                if pos == len(samples):
                    if monitor is None:
                        done.set()
                        return
                    if frames.full():
                        return fail("deviation monitor cannot keep up")
                    frames.put_nowait(samples[skip:].copy())
                    pos = skip

        @ffi.callback("sdrplay_api_EventCallback_t", onerror=lambda *exc: fail(str(exc[1])))
        def event(kind, channel, data, ctx):
            if kind == api.sdrplay_api_GainChange:
                gain = data.gainParams.currGain
                if pos >= skip and gains and gain != gains[-1]:
                    fail("gain changed during measurement")
                gains[:] = [gain]
            elif kind == api.sdrplay_api_PowerOverloadChange:
                check(api.sdrplay_api_Update(dev.dev, channel, api.sdrplay_api_Update_Ctrl_OverloadMsgAck, 0))
                if data.powerOverloadParams.powerOverloadChangeType == api.sdrplay_api_Overload_Detected:
                    fail("RSP overload")
            elif kind in (api.sdrplay_api_DeviceRemoved, api.sdrplay_api_DeviceFailure):
                fail("RSP removed or failed")

        callbacks = ffi.new("sdrplay_api_CallbackFnsT *", [stream, ffi.NULL, event])
        check(api.sdrplay_api_Init(dev.dev, callbacks, ffi.NULL))
        try:
            if monitor is None and not done.wait(args.timeout_s):
                raise TimeoutError("RSP capture timed out")
            actual = (hw.fsFreq.fsHz, tuner.rfFreq.rfHz, tuner.gain.LNAstate, tuner.gain.gRdB, rx.ctrlParams.agc.enable)
            if actual != (args.sample_rate, args.fc_hz + args.tune_offset_hz, args.rfgr, args.ifgr_db, 0):
                raise RuntimeError(f"RSP readback differs from requested settings: {actual}")
            if monitor is not None:
                while not done.is_set():
                    try:
                        block = frames.get(timeout=args.timeout_s)
                    except Empty:
                        if errors:
                            break
                        raise TimeoutError("RSP stream timed out") from None
                    if not done.is_set() and monitor(block.astype(np.float32).view(np.complex64).ravel() / 32768) is False:
                        break
            gain = gains[-1] if gains else tuner.gain.gainVals.curr
        finally:
            check(api.sdrplay_api_Uninit(dev.dev))
        if errors:
            raise RuntimeError(errors[0])
        if monitor is not None:
            return
        serial = ffi.string(dev.SerNo).decode("ascii")
        return samples[skip:].astype(np.float32).view(np.complex64).ravel() / 32768, serial, gain
