# 14-minute interview walkthrough

Open the public demo and allow a clean browser profile or reset its local edits. Use the fixed reference date of 8 December 2026. Introduce the eight-week proposal as proposed work.

| Time | Demo | Expected observation |
| --- | --- | --- |
| 0:00–1:30 | Overview and pilot boundaries | Click **2023–2025** for 600 distinct events, 210 known fatalities, and 402 known serious injuries. The 2026 YTD subset has 48 events. |
| 1:30–4:00 | Imports & quality | Load the dirty crash sample, choose a synthetic source label and validate. Inspect missing identity, invalid location, duplicate, contradiction and discarded identifier. Confirm an explicitly reviewed subset. Reimporting the same mapping leaves event totals unchanged. |
| 4:00–6:30 | Hotspot explorer | The historical default weights rank West approach at 180. Change a weight. The fixed NH screen shows 64 windows in two groups. Expand a group and inspect an individual 500 m window and its crash IDs. Change DBSCAN parameters and compare sensitivity. |
| 6:30–8:30 | One site dossier | Inspect day and night observations and the recorded crash subset. Show facility travel estimates and 15/30/60 minute reachable road edges. Create a night audit draft. |
| 8:30–10:30 | Post-crash response | Explain eligible vs known outcomes and the separate case timeline. The independent three-case fixture yields 14 minute median call-to-scene, 40 minute eligible total median among measured cases, 1/2 golden-hour success and 2/3 coverage. |
| 10:30–12:00 | Speed survey | Show the 20 m simulation and use A=1 s, B=3 s. Review 36 km/h. Open the precomputed simulation replay with two valid traversals and one excluded reversal. |
| 12:00–14:00 | Action register and reports | Draft an action for one accountable proposed lead, inspect its due dates and history, then open the committee scorecard. Print / Save as PDF and download the scope-matched CSV/GeoJSON. |

The [expected-results fixture](../fixtures/EXPECTED_RESULTS.json) documents independent analytical checks. Discuss exposure and comparability prerequisites, consent for official data, engineering review, calibrated real-video validation, and how the pilot could complement existing systems. [iRAD/e-DAR overview](https://coers.iitm.ac.in/irad/)
