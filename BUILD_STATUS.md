# Build status

The repository began on an unborn `main`. The final review started at `96ef9ef` with two commits and no uncommitted changes.

- The public Vercel demo serves the complete synthetic fixture. On an empty connected workspace, an administrator loads the same 733 records from Overview. The [hosted workspace runbook](docs/DEPLOYMENT.md#populate-an-already-configured-workspace) includes exact steps and a read-only count query.
- Local verification covered login, PostgreSQL authorization, a second seed after edits and imports, reload, CSV/GeoJSON, analytical fixtures, mobile layout and PDF pagination. See the [verification report](docs/TEST_REPORT.md).
- Local CPU inference decoded the supplied simulation and produced 16 track IDs in a separate 100-frame run on licensed road footage. The fixture supplies the independently known speed examples. [Video commands and calibration](docs/VIDEO_PIPELINE.md)
- The operator's remaining hosted check is to seed the designated showcase from their signed-in admin session and confirm the counts after refresh. Real-world speed validation requires independently measured gates and reference observations.
- The final review is a single commit on top of the two handover commits, bringing the repository to three commits out of the six allowed.
