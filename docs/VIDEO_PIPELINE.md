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

Use Python 3.12 in PowerShell from the repository root. The web app and model-free fixture do not require this installation.

```powershell
py -3.12 -m venv .venv-video
$videoPython = '.\.venv-video\Scripts\python.exe'
& $videoPython -m pip install --index-url https://download.pytorch.org/whl/cpu torch==2.8.0 torchvision==0.23.0
if ($LASTEXITCODE -ne 0) { throw 'CPU PyTorch installation failed.' }
& $videoPython -m pip install -r tools/video/requirements.txt
if ($LASTEXITCODE -ne 0) { throw 'Video dependencies failed to install.' }
New-Item -ItemType Directory -Force 'local-output/weights','local-output/video-smoke' | Out-Null
$env:YOLO_CONFIG_DIR = (New-Item -ItemType Directory -Force 'local-output/yolo-config').FullName
$videoWeights = 'local-output/weights/yolo11n.pt'
Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt' -OutFile $videoWeights
$expectedWeightsSha = '0ebbc80d4a7680d14987a577cd21342b65ecfd94632bd9a8da63ae6417644ee1'
if ((Get-FileHash -LiteralPath $videoWeights -Algorithm SHA256).Hash -ne $expectedWeightsSha) {
    throw 'The YOLO11n file differs from the tested official release asset.'
}
```

### Run the detector against the bundled simulation

This command reads the calibration authored for the exact bundled clip. It exercises video decoding, the official YOLO11n and ByteTrack invocation, and all four output files. The geometric vehicles in the clip may yield zero tracked detections. The separate model-free fixture uses the known trajectories to verify gate math.

```powershell
$simulation = Get-Content -Raw -Encoding UTF8 -LiteralPath 'tools/video/trajectory-fixture.json' | ConvertFrom-Json
$simulationCalibration = 'local-output/video-smoke/simulation-calibration.json'
$simulation.calibration | ConvertTo-Json -Depth 6 | Set-Content -Encoding UTF8 -LiteralPath $simulationCalibration
& $videoPython tools/video/process.py --video public/speed-simulation.webm --calibration $simulationCalibration --weights $videoWeights --output local-output/video-smoke/simulation-run --device cpu
if ($LASTEXITCODE -ne 0) { throw 'Local detector smoke test failed.' }
Get-Content -LiteralPath 'local-output/video-smoke/simulation-run/summary.json'
```

### Track traffic in an openly licensed clip

“Moving vehicles in Link road, Cuttack, Odisha” by Subhashish Panigrahi is available under CC BY-SA 3.0. This smoke check runs the same detection classes and ByteTrack configuration on the first 100 frames. The source provides no surveyed gate separation. Review the track counts without calculating speeds. The clip stays in the ignored local-output folder. [File and author attribution](https://commons.wikimedia.org/wiki/File:Moving_vehicles_in_Link_road,_Cuttack,_Odisha.webm) · [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)

```powershell
curl.exe --fail --location --retry 2 --user-agent 'MargSuraksha local video smoke test/1.0' 'https://upload.wikimedia.org/wikipedia/commons/6/6d/Moving_vehicles_in_Link_road%2C_Cuttack%2C_Odisha.webm' -o 'local-output/video-smoke/cuttack.webm'
if ($LASTEXITCODE -ne 0) { throw 'The Wikimedia Commons sample could not be downloaded.' }
if ((Get-FileHash -LiteralPath 'local-output/video-smoke/cuttack.webm' -Algorithm SHA1).Hash -ne '9c26ba426f6f1925c4a4d052af67520918c3b906') {
    throw 'The traffic sample differs from the attributed original.'
}
@'
from itertools import islice
from ultralytics import YOLO

model = YOLO("local-output/weights/yolo11n.pt")
stream = model.track(
    source="local-output/video-smoke/cuttack.webm", stream=True, tracker="bytetrack.yaml",
    classes=[1, 2, 3, 5, 7], conf=.1, iou=.7, imgsz=640, device="cpu",
    verbose=False, save=False,
)
track_ids = set()
frames = 0
try:
    for result in islice(stream, 100):
        frames += 1
        if result.boxes is not None and result.boxes.id is not None:
            track_ids.update(result.boxes.id.int().cpu().tolist())
finally:
    stream.close()
print(f"Decoded frames: {frames}; distinct ByteTrack IDs: {len(track_ids)}")
if frames < 100 or not track_ids:
    raise SystemExit("Expected 100 decoded frames and at least one vehicle track.")
'@ | & $videoPython -
```

### Measure a calibrated site clip

Keep authorized footage, calibration tied to the site, weights and run outputs on an approved local workstation. Prepare a short, fixed-camera clip with stable framing, a visible continuous vehicle path and no edits between the gates.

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
& $videoPython tools/video/process.py --video local-output/clip.mp4 --calibration local-output/calibration.json --weights $videoWeights --output local-output/site-run --device cpu
```

The local CLI loads the small official YOLO11n COCO weights and records ByteTrack settings. Its selected labels are bicycle, car, motorcycle, bus and truck. It uses the bottom-centre point of each tracked box and interpolates between successive timestamps where motion intersects a **finite** gate. Display-space pixels define which line was crossed. The measured ground distance supplies the physical scale. The CLI flags missing tracking IDs, excess sample gaps, class changes, abrupt jumps, reversals and incomplete traversals. Track ID switches can still slip through and need review. Empty detections yield an empty summary.

The default timing uses OpenCV's FFmpeg decoded presentation milliseconds and requires a strictly increasing, finite clock throughout the decoded frames. Review source timing and verify intervals against presentation timestamps or player time during calibration. If your backend cannot report reliable presentation time, independently confirm constant frame duration for the input before using `--verified-cfr-fps`. For example, inspect `ffprobe -v error -select_streams v:0 -show_entries frame=best_effort_timestamp_time -of csv=p=0 <clip>` and confirm equal successive intervals within the container time-base tolerance. Supply the verified rate and `--timing-evidence` describing that check. Rate metadata or an unverified FPS value alone provides no physical speed.

## Outputs and review

The version 1 output includes `manifest.json`, `tracks.json`, `measurements.csv` and `summary.json`. The manifest records the clip and weights SHA-256, model version, timing verification method, calibration source, OpenCV version and tracker parameters. Trajectories contain timestamps, image coordinates, model class and confidence. Raw and annotated frames stay out of the output. The UI checks the four files, compares calibrated speeds and summary statistics with browser-domain calculations, and lets the analyst review the provisional results. Public fixture files are marked simulation. Runs produced from real footage are labeled precomputed inference. Verify suspected exclusions, track continuity and timings against manual measurements before drawing operational conclusions.

For a calibrated site run, compare at least one exported gate crossing pair with manual readings from the clip. The fixture verifies formatting and math, and the two smoke procedures exercise decoding and tracking. Establish detector accuracy, calibrated field performance and near-miss TTC/PET in separate evaluations. Manual conflict counts should state the observation duration and event definition.

The optional dependency installation follows upstream distribution terms. Ultralytics distributes its open software and model assets under AGPL-3.0 unless separately licensed for applicable uses. OpenCV uses Apache-2.0, PyTorch uses a BSD-style license, and these dependencies retain their upstream terms. The repository does not bundle pretrained weights. [Ultralytics licensing](https://www.ultralytics.com/license) · [YOLO11 model docs](https://docs.ultralytics.com/models/yolo11/) · [Tracking docs](https://docs.ultralytics.com/modes/track/) · [OpenCV license](https://opencv.org/license/) · [PyTorch license](https://github.com/pytorch/pytorch/blob/main/LICENSE)
