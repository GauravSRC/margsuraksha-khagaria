"""Generate a short VP8 browser replay and independently timed synthetic tracks."""
from argparse import ArgumentParser
import json
from pathlib import Path

from process import digest, validate_calibration, write_run

ROOT = Path(__file__).resolve().parents[2]
FPS = 20
WIDTH, HEIGHT = 640, 360


def main():
    import cv2
    import numpy as np

    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--public", type=Path, default=ROOT / "public")
    args = parser.parse_args()
    args.public.mkdir(parents=True, exist_ok=True)
    video = args.public / "speed-simulation.webm"
    writer = cv2.VideoWriter(str(video), cv2.VideoWriter_fourcc(*"VP80"), FPS, (WIDTH, HEIGHT))
    if not writer.isOpened():
        raise RuntimeError("OpenCV FFmpeg could not encode VP8 WebM.")
    calibration = validate_calibration({
        "imageWidth": WIDTH, "imageHeight": HEIGHT, "roi": [25, 82, 615, 317],
        "gateA": [[180, 102], [180, 306]], "gateB": [[380, 102], [380, 306]],
        "direction": [1, 0], "distanceM": 20, "maxGapSeconds": .3,
        "maxJumpPixelsPerSecond": 500, "source": "Simulation: imposed 20 m along the vehicle path",
    })
    tracks = [
        {"id": "sim-car", "vehicleClass": "car", "points": []},
        {"id": "sim-bus", "vehicleClass": "bus", "points": []},
        {"id": "sim-reverse", "vehicleClass": "truck", "points": []},
    ]
    colours = [(103, 146, 251), (229, 180, 72), (196, 164, 203)]
    try:
        for index in range(FPS * 5):
            seconds = index / FPS
            image = np.full((HEIGHT, WIDTH, 3), (32, 40, 48), dtype=np.uint8)
            cv2.rectangle(image, (18, 83), (622, 315), (55, 62, 69), -1)
            for y in (104, 184, 247, 306):
                cv2.line(image, (25, y), (615, y), (86, 93, 102), 1)
            for x, title in ((180, "GATE A"), (380, "GATE B")):
                cv2.line(image, (x, 102), (x, 306), (94, 193, 241), 2, cv2.LINE_AA)
                cv2.putText(image, title, (x - 28, 92), cv2.FONT_HERSHEY_SIMPLEX, .5, (94, 193, 241), 1, cv2.LINE_AA)
            cv2.putText(image, "SIMULATION  |  20 m calibrated path", (25, 43),
                        cv2.FONT_HERSHEY_SIMPLEX, .62, (235, 239, 247), 1, cv2.LINE_AA)
            cv2.putText(image, f"Replay clock  {seconds:.2f} s", (25, 338),
                        cv2.FONT_HERSHEY_SIMPLEX, .48, (183, 198, 213), 1, cv2.LINE_AA)
            vehicles = ((80 + 100 * seconds, 160), (120 + 80 * seconds, 230), (560 - 88 * seconds, 292))
            for track, (x, y), colour in zip(tracks, vehicles, colours):
                x_pixel = round(x)
                cv2.rectangle(image, (x_pixel - 17, y - 23), (x_pixel + 17, y), colour, -1, cv2.LINE_AA)
                cv2.circle(image, (x_pixel, y), 3, (245, 245, 245), -1, cv2.LINE_AA)
                cv2.putText(image, track["vehicleClass"], (x_pixel - 16, y - 30),
                            cv2.FONT_HERSHEY_SIMPLEX, .39, colour, 1, cv2.LINE_AA)
                track["points"].append({"t": seconds, "x": x, "y": y, "confidence": 1.0})
            writer.write(image)
    finally:
        writer.release()
    checksum = digest(video)
    manifest = {
        "schemaVersion": 1, "kind": "simulation",
        "model": {"name": "Deterministic synthetic paths", "version": "1", "sha256": None},
        "clipSha256": checksum, "calibrationSource": calibration["source"], "calibration": calibration,
        "timingMethod": "simulated-exact-frame-clock-20fps", "timingVerified": True,
        "tracker": {"name": "Simulated trajectories", "settings": {"fps": FPS}},
        "reviewStatus": "simulation", "frames": FPS * 5,
    }
    fixture = {"calibration": calibration, "manifest": manifest, "tracks": tracks}
    fixture_path = ROOT / "tools" / "video" / "trajectory-fixture.json"
    fixture_path.write_text(json.dumps(fixture, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(write_run(args.public / "tracker-fixture", manifest, tracks, calibration, True))


if __name__ == "__main__":
    main()
