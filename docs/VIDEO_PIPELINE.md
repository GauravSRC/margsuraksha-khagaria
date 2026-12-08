# Video measurement

The Speed survey accepts a local fixed-camera clip. Video playback and manual timestamping stay in the browser. Mark the same vehicle reference point at gate A and gate B. Measure the road-path distance between gates independently, in metres. The measured interval is the difference between the two video times, in seconds. The survey computes `3.6 × metres / seconds` and keeps records excluded from the summary with their review reason.

The five-second demonstration clip is generated from deterministic geometric tracks. In it, the white marker represents the bottom centre of each vehicle. Gate A is at x = 180 and gate B at x = 380 on the 640 × 360 frame. For the car, seek to 1.00 s and 3.00 s. The imposed 20 m path gives 36 km/h. The bus takes 2.50 s and gives 28.8 km/h. The reversing truck is excluded. The simulation fixture has n = 2 and P85 = 34.92 km/h. P85 is linearly interpolated at sorted index `(n−1) × 0.85`. Fewer than 20 measurements trigger the illustrative low sample flag.

## Model-free fixture

Run this on Windows with Python 3.12 from the repository root.

```powershell
py -3.12 tools/video/process.py --fixture tools/video/trajectory-fixture.json --output local-output/tracker-fixture
py -3.12 -m unittest discover -s tools/video -p 'test_*.py'
```

These commands use the standard library. To regenerate the committed VP8 simulation clip and its aligned tracker outputs, use an environment with the pinned OpenCV and NumPy packages and run `py -3.12 tools/video/simulate.py`. Encoder bytes may differ by OpenCV build. The manifest hash follows the file produced by that run.

## Optional CPU inference

Keep authorized footage, calibration tied to an actual site, weights and run outputs on an approved local workstation. Prepare a short, fixed-camera clip with stable framing, a visible continuous vehicle path and no edits between the gates. Establish lawful use and permission to handle the clip before inference.

```powershell
py -3.12 -m venv .venv-video
.\.venv-video\Scripts\python.exe -m pip install --upgrade pip
.\.venv-video\Scripts\python.exe -m pip install --index-url https://download.pytorch.org/whl/cpu torch==2.8.0 torchvision==0.23.0
.\.venv-video\Scripts\python.exe -m pip install -r tools/video/requirements.txt
New-Item -ItemType Directory -Force local-output/weights | Out-Null
Invoke-WebRequest -Uri 'https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt' -OutFile 'local-output/weights/yolo11n.pt'
```

Create a local calibration JSON following this structure. The values are an illustrative 1920 × 1080 example. Obtain actual gate endpoints and permitted direction from your clip and verify the distance physically along the lane.

```json
{
  "imageWidth": 1920,
  "imageHeight": 1080,
  "roi": [180, 240, 1740, 1020],
  "gateA": [[540, 360], [540, 950]],
  "gateB": [[1060, 360], [1060, 950]],
  "direction": [1, 0],
  "distanceM": 20,
  "maxGapSeconds": 0.25,
  "maxJumpPixelsPerSecond": 1300,
  "source": "Verified tape measurement, 20 m along the observed lane"
}
```

```powershell
.\.venv-video\Scripts\python.exe tools/video/process.py --video local-output/clip.mp4 --calibration local-output/calibration.json --weights local-output/weights/yolo11n.pt --output local-output/smoke-test --device cpu
```

The local CLI loads the small official YOLO11n COCO weights and records ByteTrack settings. Its selected labels are bicycle, car, motorcycle, bus and truck. It uses the bottom-centre point of each tracked box and interpolates between successive timestamps where motion intersects a **finite** gate. Display-space pixels define which line was crossed. The measured ground distance supplies the physical scale. The CLI flags missing tracking IDs, excess sample gaps, class changes, abrupt jumps, reversals and incomplete traversals. Track ID switches can still slip through and need review. Empty detections yield an empty summary.

The default timing uses OpenCV's FFmpeg decoded presentation milliseconds and requires a strictly increasing, finite clock throughout the decoded frames. Review source timing and verify intervals against presentation timestamps or player time during calibration. If your backend cannot report reliable presentation time, independently confirm constant frame duration for the input before using `--verified-cfr-fps`. For example, inspect `ffprobe -v error -select_streams v:0 -show_entries frame=best_effort_timestamp_time -of csv=p=0 <clip>` and confirm equal successive intervals within the container time-base tolerance. Supply the verified rate and `--timing-evidence` describing that check. Rate metadata or an unverified FPS value alone provides no physical speed.

## Outputs and review

The version 1 output includes `manifest.json`, `tracks.json`, `measurements.csv` and `summary.json`. The manifest records the clip and weights SHA-256, model version, timing verification method, calibration source, OpenCV version and tracker parameters. Trajectories contain timestamps, image coordinates, model class and confidence. Raw and annotated frames stay out of the output. The UI checks the four files, compares calibrated speeds and summary statistics with browser-domain calculations, and lets the analyst review the provisional results. Public fixture files are marked simulation. Runs produced from real footage are labeled precomputed inference. Verify suspected exclusions, track continuity and timings against manual measurements before drawing operational conclusions.

A real-inference smoke test requires an authorized clip, validated calibration and local weights. Inspect the exported files and compare at least one gate crossing pair against manual reading. The committed synthetic fixture verifies formatting and math. Detector speed, accuracy, real-video performance and calibrated near-miss TTC/PET require separate evaluation. Manual conflict counts should state the observation duration and event definition.

The optional dependency installation follows upstream distribution terms. Ultralytics distributes its open software and model assets under AGPL-3.0 unless separately licensed for applicable uses. OpenCV uses Apache-2.0, PyTorch uses a BSD-style license, and these dependencies retain their upstream terms. The repository does not bundle pretrained weights. [Ultralytics licensing](https://www.ultralytics.com/license) · [YOLO11 model docs](https://docs.ultralytics.com/models/yolo11/) · [Tracking docs](https://docs.ultralytics.com/modes/track/) · [OpenCV license](https://opencv.org/license/) · [PyTorch license](https://github.com/pytorch/pytorch/blob/main/LICENSE)
