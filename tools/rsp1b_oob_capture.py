#!/usr/bin/env python3
"""Capture a narrow RSP spectrum and save levels relative to its carrier peak.

Requires Python packages numpy and cffi plus SDRplay API 3.15.
This is receive-only. Connect through the external attenuator before transmitting.
"""
import argparse
import csv
import datetime as dt
import math
import json
from pathlib import Path
from hashlib import sha256


def relative_level_db(power, carrier_power):
    return 10.0 * math.log10(max(float(power), 1e-30) / max(float(carrier_power), 1e-30))


def reference_gains(tuned_hz, ref_dbm):
    # RSP Spectrum Analyser 1.21.1, RSP1B columns 3, 5 and 9. IF reduction in dB.
    i = (ref_dbm + 100) // 10
    if 30e6 <= tuned_hz < 60e6:
        return (0,0,0,0,0,1,2,3,4,5,6,6,6)[i], (40,40,40,40,40,50,59,59,40,59,40,59,59)[i]
    if 120e6 <= tuned_hz < 250e6:
        return (0,0,1,2,3,4,5,7,8,8,9,9,9)[i], (40,40,40,50,50,59,59,59,50,59,59,59,59)[i]
    if 420e6 <= tuned_hz < 1000e6:
        return (0,0,1,2,3,4,5,7,8,9,9,9,9)[i], (40,40,40,40,50,59,59,59,59,50,59,59,59)[i]
    raise SystemExit("no reference table for this tuning; specify manual RFGR and IFGR")


def parse_args(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--fc-hz", type=float, help="transmitter carrier frequency in Hz")
    p.add_argument("--span-hz", type=float, default=220_000, help="total captured span centered on carrier (default 220000)")
    p.add_argument("--tune-offset-hz", type=float, default=200_000, help="tune this far above carrier to keep the carrier away from DC")
    p.add_argument("--sample-rate", type=float, default=2_048_000, help="RSP1B sample rate in samples/s")
    p.add_argument("--fft-size", type=int, default=32768, help="power-of-two FFT size; bin width is sample-rate / size")
    p.add_argument("--averages", type=int, default=32, help="number of FFT frames averaged")
    p.add_argument("--ref-dbm", type=int, choices=range(-100, 21, 10),
                   help="RSP1B reference level (default -30); alternative to manual gain")
    p.add_argument("--rfgr", type=int, help="fixed SDRplay RF gain reduction state")
    p.add_argument("--ifgr-db", type=int, help="fixed SDRplay IF gain reduction in dB")
    p.add_argument("--carrier-search-hz", type=float, default=5_000, help="carrier peak search half-width")
    p.add_argument("--min-carrier-snr-db", type=float, default=10, help="reject capture if carrier peak is less than this above median noise")
    p.add_argument("--timeout-s", type=float, default=30, help="maximum receive time")
    p.add_argument("--output", help="output CSV path; default rsp_oob_<timestamp>.csv")
    p.add_argument("--cal-out", action="store_true", help="measure tinySA Ultra CAL OUT at 30 MHz into the RSP1B; save JSON")
    p.add_argument("--cal-cable-db", type=float, default=0, help="loss from CAL OUT to RSP1B at 30 MHz")
    p.add_argument("--calibration", type=Path, help="CAL OUT reference JSON for this receiver")
    p.add_argument("--path-loss-db", type=float, help="total DUT-to-RSP1B loss at the measured frequency")
    p.add_argument("--gain-delta-db", type=float, help="measured RSP gain at target minus gain at 30 MHz")
    p.add_argument("--self-test", action="store_true", help="check relative-level math without SDR dependencies")
    return p.parse_args(argv)


def main(args=None):
    if args is None:
        args = parse_args()
    if args.self_test:
        assert abs(relative_level_db(0.001, 1.0) + 30.0) < 1e-12
        assert abs(relative_level_db(1.0, 1.0)) < 1e-12
        print("relative-level checks passed")
        return
    if args.cal_out:
        if args.fc_hz is not None or args.calibration:
            raise SystemExit("--cal-out sets 30 MHz and cannot be combined with --fc-hz or --calibration")
        args.fc_hz = 30_000_000
    elif args.fc_hz is None or args.cal_cable_db:
        raise SystemExit("use --fc-hz for measurement and --cal-cable-db only with --cal-out")
    if args.path_loss_db is not None and (args.path_loss_db < 0 or args.cal_out):
        raise SystemExit("--path-loss-db requires measurement mode and non-negative loss")
    if args.calibration:
        if args.path_loss_db is None:
            raise SystemExit("specify non-negative --path-loss-db for the RSP1B signal path")
    elif args.gain_delta_db is not None:
        raise SystemExit("--gain-delta-db requires --calibration")
    model = getattr(args, "device", "RSP1B")
    rtl = model == "RTL-SDR"
    if rtl and args.path_loss_db is not None and (not args.calibration or args.gain_delta_db is None):
        raise SystemExit("RTL-SDR の電力換算には校正 JSON と実測した利得差が必要です")
    import numpy as np
    from rsp1b_api import receive
    if not all(math.isfinite(x) for x in vars(args).values() if isinstance(x, float)):
        raise SystemExit("all numeric settings must be finite")
    if not 0 < args.carrier_search_hz < args.span_hz / 2 or args.min_carrier_snr_db < 10:
        raise SystemExit("invalid carrier search range or SNR threshold below 10 dB")
    if args.fc_hz <= 0 or args.span_hz <= 0 or args.sample_rate < args.span_hz or args.timeout_s <= 0:
        raise SystemExit("fc-hz and span-hz must be positive, and sample-rate must cover span-hz")
    if args.fft_size < 2 or args.fft_size & (args.fft_size - 1) or args.averages < 1:
        raise SystemExit("fft-size must be a power of two and averages must be positive")
    bin_hz = args.sample_rate / args.fft_size
    if bin_hz > args.span_hz / 100 or bin_hz * 1.5 * args.fft_size / (args.fft_size - 1) > 100:
        raise SystemExit(f"FFT bin width {bin_hz:.1f} Hz is too coarse for span {args.span_hz:.0f} Hz")

    if abs(args.tune_offset_hz) + args.span_hz / 2 >= args.sample_rate / 2 - 5 * bin_hz:
        raise SystemExit("requested span reaches the Nyquist edge; increase sample-rate or reduce tune-offset/span")
    manual = args.rfgr is not None or args.ifgr_db is not None
    if rtl:
        args.rfgr = args.ifgr_db = None
    elif model != "RSP1B" and not manual:
        raise SystemExit("この機種では LNA state と IF 利得低減量を指定してください")
    elif manual:
        if args.ref_dbm is not None or args.rfgr is None or args.ifgr_db is None:
            raise SystemExit("use either --ref-dbm or both --rfgr and --ifgr-db")
    else:
        if args.ref_dbm is None:
            args.ref_dbm = -30
        args.rfgr, args.ifgr_db = reference_gains(args.fc_hz + args.tune_offset_hz, args.ref_dbm)
    if not 2e6 <= args.sample_rate <= 10e6 or (not rtl and not (0 <= args.rfgr <= 9 and 20 <= args.ifgr_db <= 59)):
        raise SystemExit("invalid RSP rate, LNA state or IF gain reduction")
    if args.cal_cable_db < 0 or args.fft_size * args.averages > 32_000_000:
        raise SystemExit("invalid cable loss or capture too large")
    if not args.span_hz / 2 < abs(args.tune_offset_hz) < 768000 - args.span_hz / 2:
        raise SystemExit("keep the span away from DC and within the 1.536 MHz IF")
    settings = dict(sample_rate=args.sample_rate, fft_size=args.fft_size, ref_dbm=args.ref_dbm,
                    tune_offset_hz=args.tune_offset_hz)
    if model != "RSP1B":
        settings.update(device=model)
    if rtl:
        settings.update(rtl_gain=args.rtl_gain)
    elif manual:
        settings.update(rfgr=args.rfgr, ifgr_db=args.ifgr_db)
    if args.calibration:
        cal = json.loads(args.calibration.read_text(encoding="utf8"))
        cal_gains = (args.rfgr, args.ifgr_db) if manual or rtl else reference_gains(30e6 + args.tune_offset_hz, args.ref_dbm)
        fields = ("peak_dbfs", "cable_db", "peak_hz", "snr_db")
        if not rtl:
            fields += ("gain_db",)
        if (not isinstance(cal, dict) or cal.get("source") != "ZS405_CAL_30MHz_v1"
                or cal.get("settings") != settings or not cal.get("receiver")
                or (cal.get("rfgr"), cal.get("ifgr_db")) != cal_gains
                or not all(type(cal.get(k)) in (int, float) and math.isfinite(cal[k]) for k in fields)
                or cal["cable_db"] < 0 or cal["peak_dbfs"] >= 0
                or abs(cal["peak_hz"] - 30e6) > 1000 or cal["snr_db"] < 30):
            raise SystemExit("invalid CAL OUT file or different receiver settings")
        cal_time = dt.datetime.fromisoformat(cal["captured_at"]).isoformat()
    if not rtl:
        print(f"RX only: LNA state {args.rfgr}, IF GR {args.ifgr_db} dB", flush=True)
    iq, serial, gain = receive(args)
    captured = dt.datetime.now().astimezone().isoformat(timespec="seconds")
    if not serial or (not rtl and not math.isfinite(gain)):
        raise SystemExit("missing receiver identity or invalid gain")
    if model != "RSP1B":
        serial = model + ":" + serial
    receiver = sha256(serial.encode()).hexdigest()[:16]
    peak_sample = float(np.max(np.abs(iq)))
    if not 0 < peak_sample < 0.98:
        raise SystemExit("empty, invalid or clipped SDR capture")
    window = np.hanning(args.fft_size)
    power = np.zeros(args.fft_size)
    for frame in iq.reshape(args.averages, args.fft_size):
        power += np.abs(np.fft.fftshift(np.fft.fft(frame * window))) ** 2
    actual_center_hz = args.fc_hz + args.tune_offset_hz
    power /= args.averages
    offsets = np.fft.fftshift(np.fft.fftfreq(args.fft_size, d=1.0 / args.sample_rate)) + args.tune_offset_hz
    keep = np.abs(offsets) <= args.span_hz / 2
    carrier = (np.abs(offsets) <= args.carrier_search_hz) & keep
    if not np.any(carrier) or not np.any(keep & ~carrier):
        raise SystemExit("carrier search range contains no FFT bins")
    carrier_i = np.flatnonzero(carrier)[np.argmax(power[carrier])]
    carrier_power = float(power[carrier_i])
    noise = float(np.median(power[keep & ~carrier]))
    carrier_snr_db = relative_level_db(carrier_power, noise)
    if carrier_snr_db < args.min_carrier_snr_db:
        raise SystemExit(f"no clear carrier: peak is only {carrier_snr_db:.1f} dB above median noise")
    stamp = dt.datetime.now().strftime("%Y%m%d_%H%M%S")

    enbw_hz = args.sample_rate * float(np.sum(window ** 2)) / float(np.sum(window) ** 2)
    # A unit-magnitude complex sinusoid at a bin center is 0 dBFS.
    scale = float(np.sum(window)) ** 2
    carrier_dbfs = relative_level_db(carrier_power, scale)
    if args.cal_out:
        if abs(offsets[carrier_i]) > 1000 or carrier_snr_db < 30:
            raise SystemExit("check 30 MHz CAL OUT connection, frequency or gain")
        path = args.output or f"rsp_cal_{stamp}.json"
        ref = dict(source="ZS405_CAL_30MHz_v1", captured_at=captured, receiver=receiver, settings=settings,
                   rfgr=args.rfgr, ifgr_db=args.ifgr_db, peak_dbfs=carrier_dbfs, cable_db=args.cal_cable_db, gain_db=gain,
                   peak_hz=args.fc_hz + float(offsets[carrier_i]), snr_db=carrier_snr_db)
        with open(path, "x", encoding="utf8") as out:
            json.dump(ref, out, indent=2, allow_nan=False)
        print(f"Saved {path}; 30 MHz correction {-36.5 - args.cal_cable_db - carrier_dbfs:.2f} dB")
        return

    correction = {}
    if args.calibration:
        if cal["receiver"] != receiver:
            raise SystemExit("CAL OUT reference belongs to a different receiver")
        delta = args.gain_delta_db
        if delta is None:
            if not gain or not cal["gain_db"]:
                raise SystemExit("API gain unavailable; supply measured --gain-delta-db")
            delta = gain - cal["gain_db"]
        tx_dbm = carrier_dbfs - cal["peak_dbfs"] - 36.5 - cal["cable_db"] - delta + args.path_loss_db
        print(f"CAL OUT referenced carrier: {tx_dbm:.2f} dBm (gain delta {delta:+.2f} dB)")
        correction = dict(carrier_tx_dbm=round(tx_dbm, 4), cal_source=cal["source"], cal_at=cal_time,
                          cal_rfgr=cal["rfgr"], cal_ifgr_db=cal["ifgr_db"], cal_peak_dbfs=cal["peak_dbfs"], cal_cable_db=cal["cable_db"], cal_gain_db=cal.get("gain_db"),
                          gain_delta_db=delta, delta_source="api" if args.gain_delta_db is None else "measured",
                          path_loss_db=args.path_loss_db)
    elif args.path_loss_db is not None:
        if not gain:
            raise SystemExit("no system gain reported for API level estimate")
        # RSP Spectrum Analyser 1.21.1 ConvertTodBm: 1.5 V peak, 50 ohm.
        full_scale_dbm = 10 * math.log10(1000 * 1.5**2 / (2 * 50))
        tx_dbm = carrier_dbfs + full_scale_dbm - gain + args.path_loss_db
        correction = dict(carrier_tx_dbm=round(tx_dbm, 4), cal_source="API_gain",
                          delta_source="api", path_loss_db=args.path_loss_db)
        print(f"API carrier estimate: {tx_dbm:.2f} dBm")
    path = args.output or f"rsp_oob_{stamp}.csv"
    with open(path, "x", newline="", encoding="utf-8-sig") as f:
        source = "librtlsdr RTL-SDR" if rtl else f"SDRplay API 3.15 {model}"
        f.write(f"# source={source},captured_at={captured},receiver={receiver}")
        if rtl:
            f.write(f",tuner_gain_db={args.rtl_gain / 10}\n")
        else:
            f.write(f",ref_dbm={args.ref_dbm if args.ref_dbm is not None else 'manual'},gain_db={gain}\n")
        if correction:
            f.write("# " + ",".join(f"{k}={v}" for k, v in correction.items() if v is not None) + "\n")
        f.write(f"# carrier_hz={args.fc_hz:.3f},carrier_peak_hz={args.fc_hz + offsets[carrier_i]:.3f},carrier_peak_dBFS={carrier_dbfs:.2f},carrier_search_hz={args.carrier_search_hz:.1f},carrier_snr_db={carrier_snr_db:.2f}\n")
        gr = "" if rtl else f"rfgr={args.rfgr:g},ifgr_db={args.ifgr_db:g},"
        f.write(f"# tuned_center_hz={actual_center_hz:.3f},tune_offset_hz={args.tune_offset_hz:.3f},sample_rate_sps={args.sample_rate:.3f},{gr}peak_sample={peak_sample:.6f},fft_size={args.fft_size},bin_width_hz={bin_hz:.6f},enbw_hz={enbw_hz:.6f},averages={args.averages},window=Hann\n")
        writer = csv.writer(f)
        writer.writerow(["freq_Hz", "level_dBFS", "relative_dBc"])
        for i in np.flatnonzero(keep):
            dbfs = relative_level_db(power[i], scale)
            writer.writerow([f"{args.fc_hz + offsets[i]:.3f}", f"{dbfs:.2f}", f"{relative_level_db(power[i], carrier_power):.2f}"])
    print(f"Saved {path}; carrier reference {args.fc_hz + offsets[carrier_i]:.3f} Hz, bin {bin_hz:.3f} Hz, frames {args.averages}")


if __name__ == "__main__":
    main()
