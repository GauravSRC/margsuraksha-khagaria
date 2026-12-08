# Verification report

Verification ran on Windows with Node.js 24.23.0 and npm 11.21.3, Chromium driven by Playwright and a disposable local Supabase stack on Docker 29.9.2.

## Checks

| Command | Evidence |
| --- | --- |
| npm.cmd ci --no-audit --no-fund | Passed in the original handover. This review used the same lockfile and existing installation. |
| npm.cmd run lint | Passed ESLint app and test source checks. |
| npm.cmd run typecheck | Passed Next route type generation and strict TypeScript validation. |
| npm.cmd test | All 33 cases passed across the analytical domain, geospatial/routing and tracker contract, repository rollback and report consistency. |
| npm.cmd run build | Passed with no Supabase configuration. |
| npm.cmd run test:e2e -- tests/e2e/demo.spec.ts | All 5 passed against the production server with `PLAYWRIGHT_PRODUCTION=1`. Tested mobile navigation, local storage fallback, failed tiles, downloads, console and print. |
| npx.cmd supabase@3.5.0 test db | All 10 pgTAP assertions passed in the final review against local PostgreSQL, including anonymous/viewer denial, workspace isolation, import rollback and preservation of existing records and history during reseeding. |
| npm.cmd run test:e2e -- tests/e2e/workspace.spec.ts | Passed against local Supabase Auth and PostgreSQL. The browser accepted an invitation, set a password, logged out and back in, seeded 733 records, edited a seeded action, created a new action, imported three crashes and reseeded (zero inserts). Reload preserved the changes. CSV contained exactly 651 distinct crash IDs. The public demo made zero Supabase requests. |
| python -m unittest discover -s tools/video -p 'test_*.py' | All 5 model-free tests passed for finite gates, time interpolation, exclusions and speed calculations. |
| python tools/video/process.py --fixture tools/video/trajectory-fixture.json --output local-output/final-tracker-fixture | Produced two valid traversals and one recorded exclusion. |

The independently enumerated historical fixture contains 600 distinct events and 210 known deaths across 513 events with a death count. The 2026 exploration adds 48 events. The historical NH screen returns 64 candidate windows in two display groups. The 20 m / 2 s example yields 36 km/h. The precomputed simulation has two included traversals, P85 of 34.92 km/h and one excluded reversal. The independent golden-hour reference reports 1/2 success among known eligible outcomes and coverage of 2/3.

Reviewed the desktop overview, 390 px site dossier and print screenshots. Chromium generated a one-page committee scorecard and a two-page site dossier with tile-free map geometry. Browser assertions found no unexpected runtime or console errors in the final no-key run.

## Local video verification

On CPU with Python 3.12, YOLO11n, Ultralytics 8.3.228, PyTorch 2.8.0+cpu and OpenCV 4.11.0, the CLI decoded all 100 frames of the supplied geometric simulation using its matched calibration. It wrote all four output files, with zero tracked vehicles and P85 unavailable. The 36 and 28.8 km/h results above come from the separate known trajectories.

On the first 100 frames of Subhashish Panigrahi’s licensed Cuttack traffic clip, the detector and ByteTrack produced 16 distinct track IDs. A track ID is a tracker output and can split or merge across vehicles. The source has no surveyed gate distance, so this check produced no speed measurements. Tracking accuracy and real-world speed accuracy remain unvalidated. [Reproduce both CPU runs](VIDEO_PIPELINE.md#optional-cpu-inference) · [Original footage and license](https://commons.wikimedia.org/wiki/File:Moving_vehicles_in_Link_road,_Cuttack,_Odisha.webm)

## Deployed application

On 9 December 2026 (India time), Chromium opened the deployed overview, imports, hotspots, site directory and dossier, care response, speed survey, actions and committee report. The unfiltered overview showed 648 crashes. The historical preset displayed 600 crashes and the CSV contained 600 crash rows. The NH screen displayed 64 qualifying windows, the simulation replay displayed P85 34.9 km/h, and the committee PDF contained one page. At 360 px, the ten screens checked fit the viewport. The desktop overview and 390 px dossier were also inspected visually. These public demo checks generated no unexpected console errors or Supabase requests. The deployed workspace returned its sign-in form. Authenticated write checks ran in a disposable local workspace. [Public demo](https://margsuraksha-khagaria.vercel.app/demo) · [Connected workspace](https://margsuraksha-khagaria.vercel.app/workspace)

## Limits of verification

CSV intake supports crash evidence. Care timelines use the seeded pseudonymous episodes. The response screen provides case timelines and interval distributions. The printable committee report includes response and golden-hour indicators. Real district source mapping and operational ingestion of care episodes require additional work. Hosted admin login was reported by the owner. The hosted seed and post-refresh counts require verification in that admin session. Hosted invitation email delivery, official records, field observations and clinical facility capabilities remain unverified.

For repeatable PowerShell set-up, local connected test configuration and deployment runbooks, see [Deployment](DEPLOYMENT.md). The test browser captures are local artifacts under test-results and are omitted from Git.
