# Architecture

~~~mermaid
flowchart LR
  A[App Router screens] --> B[Shared TypeScript selectors]
  A --> C[Workspace repository interface]
  C --> D[Demo IndexedDB transaction]
  C --> E[Supabase SSR identity and browser data client]
  E --> F[Postgres RLS, invoker RPC and audit trigger]
  CSV[Local CSV file] --> W[Browser import worker]
  W --> B
  G[Bundled OSM extract] --> R[Browser network routing]
  R --> A
  V[Local clip or tracker output] --> S[Browser measurement and review]
  S --> A
  B --> X[CSV, GeoJSON and print]
~~~

The Next.js App Router uses strict TypeScript, Tailwind and accessible native controls. Recharts draws distributions and trends. React-Leaflet draws the selected event overlay and road geometry. Dataset-dependent calculations live in the domain or geospatial modules. Web workers validate crash CSVs, screen candidate windows and cluster non-NH evidence. Reports take the same dataset and selector inputs as the dashboard. The browser produces files and the print map without a service call.

The demo route bypasses the Supabase proxy. Its initial dataset is deterministic and persistent edits are stored as a version 1 IndexedDB snapshot. The read-modify-write transaction sees the newest snapshot when multiple tabs edit. If storage is unavailable the session uses memory. The browser never uploads local clips or makes a geocoding, Overpass or routing API request during project use. Optional Leaflet tiles are a separate visual layer.

Connected mode uses a signed-in Supabase Auth identity and database-verified membership. The route validates the user via the SSR client; workspace rows and mutations are protected by database policies. Seed and import RPCs run one database transaction. The deployed demo needs neither a database nor a service-role key.

## Proposal mapping

| Proposed work | Demonstrator feature |
| --- | --- |
| Evidence intake, linkage and quality review | Canonical CSV mapping, structured quality review, source-row decisions and provenance |
| Prioritize major crash locations | Distinct severity classes, adjustable burden score, ordered NH windows and metric exploratory clustering |
| Audit 6–8 road sites in daylight and darkness | Eight synthetic site dossiers, original audit form and draft saves |
| Speed observations | Browser timed crossings and optional Python replay import |
| Trace response from crash to definitive care | Verified person-level timestamps, stage-specific coverage and 60-minute outcome |
| Intervention and agency ownership | One proposed lead, date revisions, closure evidence and action history |
| Monitoring and handover | Seven indicators, downloadable CSV/GeoJSON and browser-print views |

The proposed eight-week timeline and site audits are planning commitments described in the application brief. Next.js replaces the proposed Streamlit/Gradio presentation layer. Automated video processing remains local. Browser calibration and bounded routing are demonstration prototypes. District data access, actual fieldwork and impact evaluation are separate activities.
