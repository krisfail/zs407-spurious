"""Mocked RTL-SDR receiver tests; never loads librtlsdr or a device."""
import unittest
from types import SimpleNamespace
from unittest import mock

from cffi import FFI

import numpy as np

import rtl_receiver

PATTERN = (0, 127, 128, 255)
WARMUP_BYTES = 204800 * 2
EXPECTED_IQ = np.array(
    [-0.99609375 - 0.00390625j, 0.00390625 + 0.99609375j], dtype=np.complex64
)


ffi = FFI()
ffi.cdef("typedef struct rtlsdr_dev rtlsdr_dev_t;")


class FakeAPI:
    def __init__(self, gains=(0, 100, 297), short_read=False):
        self.dev = ffi.cast("rtlsdr_dev_t *", 1)
        self.gains = gains
        self.short_read = short_read
        self.gain = None
        self.set_tuner_gain_calls = []
        self.bytes_filled = 0
        self.close_count = 0
        self.center_freq = None
        self.sample_rate = None
        self.bias_tee = None
        self.agc_mode = None
        self.tuner_gain_mode = None

    def rtlsdr_get_device_count(self):
        return 1

    def rtlsdr_get_device_usb_strings(self, index, *buffers):
        for buffer, text in zip(buffers, (b"Maker", b"RTL2832U", b"SN1")):
            buffer[0:len(text)] = text
        return 0

    def rtlsdr_open(self, handle, index):
        handle[0] = self.dev
        return 0

    def rtlsdr_close(self, dev):
        assert dev == self.dev
        self.close_count += 1
        return 0

    def rtlsdr_set_bias_tee(self, dev, on):
        self.bias_tee = on
        return 0

    def rtlsdr_set_sample_rate(self, dev, rate):
        self.sample_rate = rate
        return 0

    def rtlsdr_set_center_freq(self, dev, freq):
        self.center_freq = freq
        return 0

    def rtlsdr_set_agc_mode(self, dev, mode):
        self.agc_mode = mode
        return 0

    def rtlsdr_set_tuner_gain_mode(self, dev, mode):
        self.tuner_gain_mode = mode
        return 0

    def rtlsdr_get_tuner_gains(self, dev, ptr):
        if ptr == ffi.NULL:
            return len(self.gains)
        for i, gain in enumerate(self.gains):
            ptr[i] = gain
        return len(self.gains)

    def rtlsdr_set_tuner_gain(self, dev, gain):
        self.set_tuner_gain_calls.append(gain)
        self.gain = gain
        return 0

    def rtlsdr_get_tuner_gain(self, dev):
        return self.gain

    def rtlsdr_reset_buffer(self, dev):
        return 0

    def rtlsdr_read_sync(self, dev, buffer, length, read_ptr):
        pattern = np.array(PATTERN, dtype=np.uint8)
        indices = (self.bytes_filled + np.arange(length)) % len(PATTERN)
        buffer[0:length] = pattern[indices].tobytes()
        self.bytes_filled += length
        # Report a short read only once the post-warmup capture starts.
        if self.short_read and self.bytes_filled > WARMUP_BYTES:
            read_ptr[0] = length - 1
        else:
            read_ptr[0] = length
        return 0


def make_args(**overrides):
    args = SimpleNamespace(
        sample_rate=2_048_000,
        fc_hz=100_000_000,
        tune_offset_hz=250_000,
        rtl_gain=297,
        fft_size=2,
        averages=1,
    )
    for key, value in overrides.items():
        setattr(args, key, value)
    return args


class TestRtlReceiver(unittest.TestCase):
    def run_receive(self, api, args=None, monitor=None):
        with mock.patch.object(
            rtl_receiver, "load_driver", return_value=(ffi, api)
        ):
            return rtl_receiver.receive(args or make_args(), monitor)

    def test_reconstructs_8bit_iq_with_fixed_gain_and_close(self):
        api = FakeAPI()
        iq, serial, gain = self.run_receive(api)

        self.assertEqual(iq.dtype, np.complex64)
        np.testing.assert_array_equal(iq, EXPECTED_IQ)
        self.assertEqual(serial, b"Maker/RTL2832U/SN1".hex())
        self.assertIsNone(gain)
        # Warm-up block is discarded before the returned capture.
        self.assertEqual(api.bytes_filled, WARMUP_BYTES + 4)

        self.assertEqual(api.tuner_gain_mode, 1)  # manual fixed gain
        self.assertEqual(api.agc_mode, 0)
        self.assertEqual(api.set_tuner_gain_calls, [297])
        self.assertEqual(api.gain, 297)
        self.assertEqual(api.bias_tee, 0)
        self.assertEqual(api.sample_rate, 2_048_000)
        self.assertEqual(api.center_freq, 100_000_000 + 250_000)
        self.assertEqual(api.close_count, 1)

    def test_unavailable_gain_is_rejected_and_device_closed(self):
        api = FakeAPI()
        with self.assertRaises(ValueError):
            self.run_receive(api, make_args(rtl_gain=999))
        self.assertEqual(api.set_tuner_gain_calls, [])
        self.assertEqual(api.close_count, 1)

    def test_short_read_is_rejected_and_device_closed(self):
        api = FakeAPI(short_read=True)
        with self.assertRaisesRegex(RuntimeError, "途切れました"):
            self.run_receive(api)
        self.assertEqual(api.close_count, 1)

    def test_monitor_false_stops_offset_loop_and_closes(self):
        api = FakeAPI()
        seen = []

        def monitor(iq):
            seen.append(iq.copy())
            return len(seen) < 2  # continue once, then stop

        result = self.run_receive(api, monitor=monitor)

        self.assertIsNone(result)
        self.assertEqual(len(seen), 2)
        for iq in seen:
            np.testing.assert_array_equal(iq, EXPECTED_IQ)
        self.assertEqual(api.center_freq, 100_000_000 + 250_000)
        self.assertEqual(api.bytes_filled, WARMUP_BYTES + 8)
        self.assertEqual(api.close_count, 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
