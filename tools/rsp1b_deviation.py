"""Live 1 kHz FM deviation meter for the RSP1B (receive only)."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from threading import Lock
import time
from types import SimpleNamespace
import numpy as np
from rsp1b_api import receive
from rsp1b_oob_capture import reference_gains

FS = 2_048_000
OFFSET = 200_000
N = FS // 10
RATE = 64_000


class SignalPending(ValueError):
    """No usable carrier yet."""


def measure(iq):
    if len(iq) != N or not np.isfinite(iq).all() or np.max(np.abs(iq)) >= .98:
        raise ValueError("入力過大または受信データ異常。減衰量と受信機の接続を確認してください")
    # Translate the offset carrier and isolate +/-16 kHz before phase discrimination.
    center = N - OFFSET // 10
    band = np.fft.fft(iq)[center-1600:center+1600]
    z = np.fft.ifft(np.fft.ifftshift(np.pad(band, (1600, 1600)))) * (RATE / FS)
    z = z[320:-319]  # discard edge transients, leaving 90 complete tone periods
    amplitude = np.abs(z)
    if amplitude.min() < .45 * amplitude.mean() or amplitude.mean() < 1e-4:
        raise SignalPending("受信信号が弱いか、干渉があります")
    freq = np.angle(z[1:] * z[:-1].conj()) * (RATE / (2*np.pi))
    error = freq.mean()
    if abs(error) > 5000:
        raise ValueError("中心周波数を確認")
    tone = np.exp(2j*np.pi*1000*np.arange(freq.size)/RATE)
    coef = 2 * np.mean((freq-error) * tone.conj())
    deviation = abs(coef) / np.sinc(1000/RATE)
    residual = freq-error-(coef*tone).real
    if deviation < 50 or np.std(residual) > .12 * deviation:
        raise ValueError("1 kHz 正弦波・歪み・受信 S/N を確認")
    return error, deviation


def judge(deviation, maximum):
    ratio = deviation / maximum
    if ratio > 1:
        return "最大偏移超過"
    return "入力不足" if ratio < .68 else "入力過大" if ratio > .72 else "目標内"


def configure(args):
    args.sample_rate, args.tune_offset_hz = FS, OFFSET
    args.fft_size, args.averages, args.timeout_s = N, 1, 2
    args.rfgr, args.ifgr_db = reference_gains(args.fc_hz + OFFSET, args.ref_dbm)


def valid_frequency(hz):
    return 144e6 <= hz <= 146e6 or 430e6 <= hz <= 440e6


class Meter(BaseHTTPRequestHandler):
    receiver = Lock()

    def allowed(self):
        host = f"127.0.0.1:{self.server.server_port}"
        return self.headers.get("Host") == host

    def do_GET(self):
        if not self.allowed() or self.path not in ("/", "/spurious_measure.html", "/spurious_report.html"):
            return self.send_error(404)
        name = self.path[1:] or "spurious_measure.html"
        page = (Path(__file__).resolve().parents[1] / name).read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(page)

    def send_frame(self, **data):
        row = json.dumps(dict(at=time.time_ns() // 1000000, **data), allow_nan=False)
        self.wfile.write((row + "\n").encode())

    def do_POST(self):
        if not self.allowed() or self.headers.get("Origin") != "http://" + self.headers["Host"]:
            return self.send_error(403)
        if self.path != "/deviation" or not self.headers.get("X-Frequency-Hz", "").isdigit():
            return self.send_error(400)
        frequency = self.headers["X-Frequency-Hz"]
        if len(frequency) != 9 or not valid_frequency(int(frequency)):
            return self.send_error(400)
        if not self.receiver.acquire(blocking=False):
            return self.send_error(409)
        try:
            self.connection.settimeout(2)
            self.send_response(200)
            self.send_header("Content-Type", "application/x-ndjson")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            args = SimpleNamespace(fc_hz=int(frequency), ref_dbm=-30)
            configure(args)
            deadline = time.monotonic() + 32

            def display(iq):
                try:
                    offset, deviation = measure(iq)
                except SignalPending as exc:
                    self.send_frame(reason=str(exc))
                else:
                    self.send_frame(offset=offset, dev=deviation)
                return time.monotonic() < deadline

            try:
                receive(args, monitor=display)
            except ConnectionError:
                return
            except Exception as exc:
                self.send_frame(error=str(exc))
        finally:
            self.receiver.release()


def serve():
    with ThreadingHTTPServer(("127.0.0.1", 8765), Meter) as server:
        print("測定アプリ http://127.0.0.1:8765/  終了 Ctrl+C", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--app", action="store_true", help="Start the local measurement app")
    parser.add_argument("--fc-hz", type=int)
    parser.add_argument("--max-dev-hz", type=int, choices=range(1000, 5001), metavar="1000..5000")
    parser.add_argument("--ref-dbm", type=int, choices=range(-100, 21, 10), default=-30)
    args = parser.parse_args()
    if args.app:
        return serve()
    if args.fc_hz is None or args.max_dev_hz is None:
        parser.error("--fc-hz and --max-dev-hz required without --app")
    if not valid_frequency(args.fc_hz):
        parser.error("144 MHz / 430 MHz only")
    configure(args)
    print(f"RSP1B RX  1 kHz 正弦波  目標 {args.max_dev_hz*.7:.0f} Hz（最大偏移の 68～72 %） 終了 Ctrl+C")

    def display(iq):
        try:
            error, dev = measure(iq)
            msg = f"設定周波数からのずれ {error:+.0f} Hz   偏移 ±{dev:.0f} Hz   {100*dev/args.max_dev_hz:.1f}%   {judge(dev, args.max_dev_hz)}"
        except ValueError as exc:
            msg = f"判定不可   {exc}"
        print("\r" + msg + " " * 28, end="", flush=True)

    try:
        receive(args, monitor=display)
    except KeyboardInterrupt:
        pass
    finally:
        print("\n偏移監視終了")


if __name__ == "__main__":
    main()
