# Verification report

Verification ran on Windows with Node.js 24.23.0 and npm 11.21.3, Chromium driven by Playwright and a disposable local Supabase stack on Docker 29.9.2.

## Checks

| Command | Evidence |
| --- | --- |
| npm.cmd ci --no-audit --no-fund | Passed. The npm lockfile installed from a clean dependency tree. |
| npm.cmd run lint | Passed ESLint app and test source checks. |
| npm.cmd run typecheck | Passed Next route type generation and strict TypeScript validation. |
| npm.cmd test | All 27 cases passed across the analytical domain, geospatial/routing and tracker contract, repository rollback and report consistency. |
| npm.cmd run build | Passed with no Supabase configuration. |
| npm.cmd run test:e2e -- tests/e2e/demo.spec.ts | All 5 passed against the production server with `PLAYWRIGHT_PRODUCTION=1`. Tested mobile navigation, local storage fallback, failed tiles, downloads, console and print. |
| npx.cmd supabase@3.5.0 test db | All 10 pgTAP assertions passed against local PostgreSQL, including anonymous/viewer denial, workspace isolation and import rollback. |
| npm.cmd run test:e2e -- tests/e2e/workspace.spec.ts | Passed the configured local test for invite confirmation, password update, login, seeding, persistent action reload and zero Supabase requests while using the demo. |
| python -m unittest discover -s tools/video -p 'test_*.py' | All 4 model-free tests passed for finite gates, time interpolation, exclusions and speed calculations. |
| python tools/video/process.py --fixture tools/video/trajectory-fixture.json --output local-output/final-tracker-fixture | Produced two valid traversals and one recorded exclusion. |

The independently enumerated historical fixture contains 600 distinct events and 210 known deaths across 513 events with a death count. The 2026 exploration adds 48 events. The historical NH screen returns 64 candidate windows in two display groups. The 20 m / 2 s example yields 36 km/h. The precomputed simulation has two included traversals, P85 of 34.92 km/h and one excluded reversal. The independent golden-hour reference reports 1/2 success among known eligible outcomes and coverage of 2/3.

Reviewed the desktop overview, 390 px site dossier and print screenshots. Chromium generated a one-page committee scorecard and a two-page site dossier with tile-free map geometry. Browser assertions found no unexpected runtime or console errors in the final no-key run.

## Limits of verification

The detector was not run on real footage or evaluated for tracking accuracy. Model weights and authorized footage were outside the fixture run. Hosted Vercel deployment, hosted SMTP invitation delivery, production health checks, official records, actual fieldwork and clinical facility capabilities remain unverified. Prepare those external checks only with workspace and district authorization as applicable.

For repeatable PowerShell set-up, local connected test configuration and deployment runbooks, see [Deployment](DEPLOYMENT.md). The test browser captures are local artifacts under test-results and are omitted from Git.
