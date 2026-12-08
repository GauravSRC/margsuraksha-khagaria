# MargSuraksha — Khagaria Road Safety Observatory

**Gaurav Singh · IIT (BHU) Varanasi**

A deployable Track 1 interview demonstrator for the road-safety and fatality-reduction proposal submitted in response to Khagaria District Administration Letter No. 305, dated 7 November 2026. The eight-week proposal dates were 1 December 2026 to 25 January 2027, with buffer to 29 January. The prototype uses synthetic crash records, audits, care episodes, surveys and actions. It is designed as a district-specific pilot complementing iRAD/e-DAR.

## Run locally on Windows

The [public demo](https://margsuraksha-khagaria.vercel.app/demo) opens with synthetic data. For the [connected workspace](https://margsuraksha-khagaria.vercel.app/workspace), an administrator loads the same fixture once from Overview. [Seed and verify an existing workspace](docs/DEPLOYMENT.md#populate-an-already-configured-workspace)

Use PowerShell from the repository root with Node.js 24 LTS.

~~~powershell
node --version
npm.cmd ci
npm.cmd run dev
~~~

Open [http://localhost:3000/demo](http://localhost:3000/demo). The public workflow runs with zero credentials. Browser-local edits persist in IndexedDB and Reset demo clears local edits. Use only synthetic test data.

~~~powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
npx.cmd playwright install chromium
npm.cmd run test:e2e
npm.cmd run build
npm.cmd start
~~~

## Interview workflow

1. Open **Imports & quality** and load a synthetic [clean CSV](public/samples/crashes-clean.csv) or [dirty CSV](public/samples/crashes-dirty.csv). Assign a source label, inspect the mapping and preview, then approve selected events.
2. Open **Hotspot explorer**. Review weights and recorded burden, compare the historical and 2026 controls, and expand 500 m candidate windows. Open one of the eight example sites.
3. In the site dossier, compare day and night observations, inspect the local facility route and record an audit draft. In **Post-crash response**, inspect median/P90 delays and verified 60-minute outcome coverage.
4. In **Speed survey**, mark the simulation vehicle at 1 and 3 seconds with a 20 m path distance. Review 36 km/h and open the bundled tracker replay.
5. Assign one proposed lead agency in **Action register**, review the seven monitoring indicators, then download evidence or print the committee scorecard and site dossier.

## Handover

- [Interview walkthrough](docs/DEMO_SCRIPT.md) and [verification](docs/TEST_REPORT.md)
- [Architecture and proposal mapping](docs/ARCHITECTURE.md), [methodology](docs/METHODOLOGY.md), [data contracts](docs/DATA_DICTIONARY.md) and [data governance](docs/DATA_GOVERNANCE.md)
- [Deployment and optional Supabase workspace](docs/DEPLOYMENT.md) and [local video pipeline](docs/VIDEO_PIPELINE.md)
- [Build status](BUILD_STATUS.md)

Next.js replaces Streamlit/Gradio as the shareable presentation layer. Automated video inference remains an optional local CLI. Synthetic outcomes illustrate the workflow. Any later operational use requires district approval, authorized source mapping, evidence review and validation on the district's approved infrastructure.
