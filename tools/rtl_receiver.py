"""Fixed-gain RTL-SDR receiver using the installed librtlsdr driver."""
import os
from pathlib import Path

import numpy as np
from cffi import FFI


def load_driver():
    ffi = FFI()
    ffi.cdef("""
        typedef struct rtlsdr_dev rtlsdr_dev_t;
        unsigned rtlsdr_get_device_count(void);
        int rtlsdr_get_device_usb_strings(unsigned, char *, char *, char *);
        int rtlsdr_open(rtlsdr_dev_t **, unsigned);
        int rtlsdr_close(rtlsdr_dev_t *);
        int rtlsdr_set_sample_rate(rtlsdr_dev_t *, unsigned);
        int rtlsdr_set_center_freq(rtlsdr_dev_t *, unsigned);
        int rtlsdr_set_tuner_gain_mode(rtlsdr_dev_t *, int);
        int rtlsdr_set_tuner_gain(rtlsdr_dev_t *, int);
        int rtlsdr_get_tuner_gain(rtlsdr_dev_t *);
        int rtlsdr_get_tuner_gains(rtlsdr_dev_t *, int *);
        int rtlsdr_set_agc_mode(rtlsdr_dev_t *, int);
        int rtlsdr_set_bias_tee(rtlsdr_dev_t *, int);
        int rtlsdr_reset_buffer(rtlsdr_dev_t *);
        int rtlsdr_read_sync(rtlsdr_dev_t *, void *, int, int *);
    """)
    for directory in os.get_exec_path():
        for name in ("rtlsdr.dll", "librtlsdr.dll"):
            path = Path(directory) / name
            if path.is_absolute() and path.is_file():
                return ffi, ffi.dlopen(str(path))
    raise RuntimeError("PATH に rtlsdr.dll または librtlsdr.dll がありません")


def receive(args, monitor=None):
    ffi, api = load_driver()

    def check(code):
        if code:
            raise RuntimeError(f"RTL-SDR USB エラー {code}")

    if api.rtlsdr_get_device_count() != 1:
        raise RuntimeError("RTL-SDR を 1 台だけ接続してください")
    strings = [ffi.new("char[256]") for _ in range(3)]
    check(api.rtlsdr_get_device_usb_strings(0, *strings))
    serial = b"/".join(ffi.string(s) for s in strings).hex()
    handle = ffi.new("rtlsdr_dev_t **")
    check(api.rtlsdr_open(handle, 0))
    dev = handle[0]
    try:
        check(api.rtlsdr_set_bias_tee(dev, 0))
        check(api.rtlsdr_set_sample_rate(dev, int(args.sample_rate)))
        check(api.rtlsdr_set_center_freq(dev, int(args.fc_hz + args.tune_offset_hz)))
        check(api.rtlsdr_set_agc_mode(dev, 0))
        check(api.rtlsdr_set_tuner_gain_mode(dev, 1))
        count = api.rtlsdr_get_tuner_gains(dev, ffi.NULL)
        if count <= 0:
            raise RuntimeError("RTL-SDR の利得一覧を取得できません")
        gains = ffi.new("int[]", count)
        if api.rtlsdr_get_tuner_gains(dev, gains) != count or args.rtl_gain not in list(gains):
            raise ValueError("選択可能な利得 [dB]：" + "，".join(str(v / 10) for v in gains))
        check(api.rtlsdr_set_tuner_gain(dev, args.rtl_gain))
        if api.rtlsdr_get_tuner_gain(dev) != args.rtl_gain:
            raise RuntimeError("RTL-SDR の利得を確認してください")
        check(api.rtlsdr_reset_buffer(dev))
        read = ffi.new("int *")

        def samples(n):
            raw = np.empty(n * 2, np.uint8)
            for start in range(0, raw.size, 65536):
                chunk = raw[start:start + 65536]
                check(api.rtlsdr_read_sync(dev, ffi.from_buffer(chunk), chunk.size, read))
                if read[0] != chunk.size:
                    raise RuntimeError("RTL-SDR の受信データが途切れました")
            return ((raw.astype(np.float32) - 127.5) / 128).view(np.complex64)

        samples(204800)
        while True:
            iq = samples(args.fft_size * args.averages)
            if monitor is None:
                return iq, serial, None
            if monitor(iq) is False:
                return
    finally:
        check(api.rtlsdr_close(dev))
