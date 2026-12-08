"""Local-only video calibration and YOLO11/ByteTrack execution. See docs/VIDEO_PIPELINE.md."""
from argparse import ArgumentParser
from collections import Counter, defaultdict
import csv
from hashlib import sha256
import json
from math import hypot, isfinite, floor, ceil
from pathlib import Path

SCHEMA_VERSION = 1
MEASUREMENT_COLUMNS = ("id", "vehicleClass", "gateASeconds", "gateBSeconds", "distanceM",
                       "speedKmh", "exclusionReason")
COCO_VEHICLES = (1, 2, 3, 5, 7)  # bicycle, car, motorcycle, bus, truck


def finite(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and isfinite(value)


def subtract(a, b):
    return a[0] - b[0], a[1] - b[1]


def cross(a, b):
    return a[0] * b[1] - a[1] * b[0]


def dot(a, b):
    return a[0] * b[0] + a[1] * b[1]


def gate_fraction(start, end, gate):
    """Intersection fraction along the sampled motion, limited to a finite gate."""
    motion = subtract(end, start)
    gate_direction = subtract(gate[1], gate[0])
    denominator = cross(motion, gate_direction)
    if abs(denominator) < 1e-9:
        return None
    relative = subtract(gate[0], start)
    along_motion = cross(relative, gate_direction) / denominator
    along_gate = cross(relative, motion) / denominator
    # Half-open motion segments count a shared sample at the gate exactly once.
    if 0 < along_motion <= 1 and 0 <= along_gate <= 1:
        return along_motion
    return None


def validate_calibration(calibration):
    if not isinstance(calibration, dict):
        raise ValueError("Calibration must be a JSON object.")

    def pair(item):
        return isinstance(item, list) and len(item) == 2 and all(map(finite, item))

    def in_image(point):
        return pair(point) and 0 <= point[0] <= width and 0 <= point[1] <= height

    width = calibration.get("imageWidth")
    height = calibration.get("imageHeight")
    if type(width) is not int or type(height) is not int or min(width, height) <= 0:
        raise ValueError("Calibration needs positive integer image dimensions.")
    roi = calibration.get("roi")
    if (not isinstance(roi, list) or len(roi) != 4 or not all(map(finite, roi))
            or not (0 <= roi[0] < roi[2] <= width and 0 <= roi[1] < roi[3] <= height)):
        raise ValueError("ROI must be [left, top, right, bottom] within the calibrated image.")
    for name in ("gateA", "gateB"):
        gate = calibration.get(name)
        if not isinstance(gate, list) or len(gate) != 2 or gate[0] == gate[1] or not all(map(in_image, gate)):
            raise ValueError(f"{name} must contain distinct endpoints inside the calibrated image.")
        if not all(roi[0] <= point[0] <= roi[2] and roi[1] <= point[1] <= roi[3] for point in gate):
            raise ValueError(f"{name} must lie inside the ROI.")
    direction = calibration.get("direction")
    if not pair(direction) or hypot(*direction) == 0:
        raise ValueError("Calibration needs a nonzero image-space direction vector.")
    gate_a, gate_b = calibration["gateA"], calibration["gateB"]
    a_to_b = tuple((gate_b[0][i] + gate_b[1][i] - gate_a[0][i] - gate_a[1][i]) / 2 for i in range(2))
    if dot(direction, a_to_b) <= 0:
        raise ValueError("The permitted direction must point from gate A toward gate B.")
    for name in ("distanceM", "maxGapSeconds", "maxJumpPixelsPerSecond"):
        value = calibration.get(name)
        if not finite(value) or value <= 0:
            raise ValueError(f"{name} must be finite and above zero.")
    source = calibration.get("source")
    if not isinstance(source, str) or not source.strip():
        raise ValueError("Calibration needs a measured-distance source.")
    return calibration


def measurement_rows(track, calibration, timing_verified=True):
    samples = track["points"]
    upcoming_a = None
    results = []
    last_reason = "incomplete_gates"
    roi = calibration["roi"]

    def record(first, second, reason=None):
        interval = second - first if first is not None and second is not None else None
        if not reason and (interval is None or interval <= 0):
            reason = "nonpositive_interval"
        distance = calibration["distanceM"]
        results.append({"id": f'{track["id"]}:{len(results) + 1}',
                        "vehicleClass": track["vehicleClass"], "gateASeconds": first,
                        "gateBSeconds": second, "distanceM": distance,
                        "speedKmh": None if reason else 3.6 * distance / interval,
                        "exclusionReason": reason})

    if not timing_verified:
        record(None, None, "unverified_timing")
        return results

    for before, after in zip(samples, samples[1:]):
        a = (before["x"], before["y"])
        b = (after["x"], after["y"])
        delta = after["t"] - before["t"]
        in_roi = all(roi[0] <= p[0] <= roi[2] and roi[1] <= p[1] <= roi[3] for p in (a, b))
        movement = subtract(b, a)
        gap_reason = None
        if not in_roi:
            gap_reason = "left_roi"
        elif delta <= 0 or delta > calibration["maxGapSeconds"]:
            gap_reason = "missing_or_excessive_sample_gap"
        elif hypot(*movement) / delta > calibration["maxJumpPixelsPerSecond"]:
            gap_reason = "possible_track_id_switch"
        elif before.get("vehicleClass", track["vehicleClass"]) != after.get("vehicleClass", track["vehicleClass"]):
            gap_reason = "possible_track_id_or_class_switch"
        if gap_reason:
            if upcoming_a is not None:
                record(upcoming_a, None, gap_reason)
            upcoming_a = None
            last_reason = gap_reason
            continue

        crossings = sorted((fraction, name) for name in ("gateA", "gateB")
                           if (fraction := gate_fraction(a, b, calibration[name])) is not None)
        forward = dot(movement, calibration["direction"]) > 0
        if not forward and (crossings or upcoming_a is not None) and dot(movement, calibration["direction"]) < 0:
            if upcoming_a is not None:
                record(upcoming_a, None, "reverse_motion")
            upcoming_a = None
            last_reason = "wrong_crossing_direction"
            continue
        if not forward:
            continue
        for fraction, gate in crossings:
            crossing_time = before["t"] + delta * fraction
            if gate == "gateA":
                if upcoming_a is not None:
                    record(upcoming_a, None, "repeated_gate_a")
                upcoming_a = crossing_time
            elif upcoming_a is not None:
                record(upcoming_a, crossing_time)
                upcoming_a = None
            else:
                last_reason = "gate_b_before_gate_a"
    if upcoming_a is not None:
        record(upcoming_a, None, "missing_gate_b")
    if not results:
        record(None, None, last_reason if len(samples) >= 2 else "insufficient_track_samples")
    return results


def percentile(values, quantile):
    ordered = sorted(values)
    if not ordered:
        return None
    location = (len(ordered) - 1) * quantile
    lower, upper = ordered[floor(location)], ordered[ceil(location)]
    return lower + (upper - lower) * (location - floor(location))


def digest(path):
    with path.open("rb") as source:
        return sha256(source.read()).hexdigest() if path.stat().st_size < 2**20 else _stream_hash(source)


def _stream_hash(source):
    checksum = sha256()
    for block in iter(lambda: source.read(1024 * 1024), b""):
        checksum.update(block)
    return checksum.hexdigest()


def write_run(output, manifest, tracks, calibration, timing_verified):
    output.mkdir(parents=True, exist_ok=True)
    measurements = [row for track in tracks for row in measurement_rows(track, calibration, timing_verified)]
    accepted = [row["speedKmh"] for row in measurements if row["speedKmh"] is not None]
    summary = {
        "schemaVersion": SCHEMA_VERSION, "sampleSize": len(accepted),
        "excludedCount": len(measurements) - len(accepted), "lowSampleSize": len(accepted) < 20,
        "p85Kmh": percentile(accepted, .85), "trackCount": len(tracks),
        "emptyReason": "no_tracked_vehicles" if not tracks else None,
    }
    for name, data in (("manifest", manifest), ("summary", summary),
                       ("tracks", {"schemaVersion": SCHEMA_VERSION, "tracks": tracks})):
        (output / f"{name}.json").write_text(json.dumps(data, ensure_ascii=False, allow_nan=False,
                                                          separators=(",", ":")) + "\n", encoding="utf-8")
    with (output / "measurements.csv").open("w", newline="", encoding="utf-8") as sink:
        writer = csv.DictWriter(sink, fieldnames=MEASUREMENT_COLUMNS)
        writer.writeheader()
        writer.writerows(measurements)
    return summary


def run_model(args, calibration):
    import cv2
    import ultralytics
    from ultralytics import YOLO

    if not args.video.is_file() or not args.weights.is_file():
        raise ValueError("Provide a local video and downloaded official yolo11n.pt weights.")
    if args.verified_cfr_fps is not None and (
            not finite(args.verified_cfr_fps) or args.verified_cfr_fps <= 0 or not args.timing_evidence):
        raise ValueError("Verified constant frame rate requires a positive FPS and independent timing evidence.")
    if args.weights.name != "yolo11n.pt":
        raise ValueError("This implementation is pinned to the standard COCO yolo11n.pt model.")
    tracker_path = Path(ultralytics.__file__).resolve().parent / "cfg" / "trackers" / "bytetrack.yaml"
    config = tracker_path.read_text(encoding="utf-8")
    model = YOLO(str(args.weights))
    capture = cv2.VideoCapture(str(args.video), cv2.CAP_FFMPEG)
    if not capture.isOpened():
        raise ValueError("OpenCV FFmpeg could not open the local clip.")
    tracks = defaultdict(list)
    frame_number = 0
    missing_id_detections = 0
    timing_verified = True
    last_pts = None
    try:
        fps = capture.get(cv2.CAP_PROP_FPS)
        verified_fps = args.verified_cfr_fps
        if verified_fps is not None and (not finite(fps) or abs(fps / verified_fps - 1) > .001):
            raise ValueError("Decoded FPS disagrees with the independently verified constant FPS.")
        while True:
            ok, frame = capture.read()
            if not ok:
                break
            height, width = frame.shape[:2]
            if (width, height) != (calibration["imageWidth"], calibration["imageHeight"]):
                raise ValueError("Decoded video dimensions differ from the calibration.")
            seconds = frame_number / verified_fps if verified_fps else capture.get(cv2.CAP_PROP_POS_MSEC) / 1000
            if not finite(seconds) or seconds < 0 or (last_pts is not None and seconds <= last_pts):
                timing_verified = False
            last_pts = seconds
            frame_number += 1
            prediction = model.track(frame, persist=True, tracker=str(tracker_path), classes=list(COCO_VEHICLES),
                                     conf=.1, iou=.7, imgsz=640, device=args.device, verbose=False)[0]
            if prediction.boxes is None or not len(prediction.boxes):
                continue
            boxes = prediction.boxes
            if boxes.id is None:
                missing_id_detections += len(boxes)
                continue
            for box, ident, label, confidence in zip(
                    boxes.xyxy.cpu().tolist(), boxes.id.int().cpu().tolist(),
                    boxes.cls.int().cpu().tolist(), boxes.conf.cpu().tolist()):
                x1, _, x2, y2 = box
                tracks[ident].append({"t": seconds if finite(seconds) and seconds >= 0 else None,
                                      "x": (x1 + x2) / 2, "y": y2, "confidence": confidence,
                                      "vehicleClass": prediction.names[label]})
    finally:
        capture.release()
    if frame_number < 1:
        raise ValueError("The clip has no decodable frames.")
    records = [{"id": str(ident), "vehicleClass": Counter(p["vehicleClass"] for p in points).most_common(1)[0][0],
                "points": points} for ident, points in sorted(tracks.items())]
    timing = ("verified-cfr-frame-index" if args.verified_cfr_fps else "opencv-ffmpeg-presentation-ms"
              if timing_verified else "unverified-presentation-ms")
    manifest = {
        "schemaVersion": SCHEMA_VERSION, "kind": "precomputed-inference",
        "model": {"name": "YOLO11n COCO", "version": ultralytics.__version__, "sha256": digest(args.weights)},
        "clipSha256": digest(args.video), "calibrationSource": calibration["source"], "calibration": calibration,
        "timingMethod": timing, "timingVerified": timing_verified, "timingEvidence": args.timing_evidence,
        "tracker": {"name": "ByteTrack", "settings": {"yaml": config, "conf": .1, "iou": .7, "imgsz": 640}},
        "frames": frame_number, "detectionsWithoutTrackId": missing_id_detections,
        "opencvVersion": cv2.__version__, "reviewStatus": "provisional",
    }
    return write_run(args.output, manifest, records, calibration, timing_verified)


def run_fixture(path, output):
    fixture = json.loads(path.read_text(encoding="utf-8-sig"))
    calibration = validate_calibration(fixture["calibration"])
    return write_run(output, fixture["manifest"], fixture["tracks"], calibration, True)


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--fixture", type=Path)
    parser.add_argument("--video", type=Path)
    parser.add_argument("--calibration", type=Path)
    parser.add_argument("--weights", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--device", default="cpu")
    parser.add_argument("--verified-cfr-fps", type=float)
    parser.add_argument("--timing-evidence", help="Frame-by-frame PTS verification evidence for constant FPS")
    args = parser.parse_args()
    try:
        if args.fixture:
            if args.video or args.calibration or args.weights:
                parser.error("Fixture mode takes --fixture and --output.")
            summary = run_fixture(args.fixture, args.output)
        else:
            if not all((args.video, args.calibration, args.weights)):
                parser.error("Inference requires --video, --calibration and --weights.")
            calibration = validate_calibration(json.loads(args.calibration.read_text(encoding="utf-8-sig")))
            summary = run_model(args, calibration)
        print(json.dumps(summary, ensure_ascii=False, allow_nan=False))
    except (OSError, ValueError, RuntimeError, ImportError) as error:
        parser.exit(2, f"Video processing failed: {error}\n")


if __name__ == "__main__":
    main()
