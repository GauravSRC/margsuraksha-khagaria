# Data dictionary

| Entity | Key fields and interpretation |
| --- | --- |
| Import batch | Stable fingerprint, canonical mapping version, source/timezone, import time, coverage, discarded column labels, staged dispositions, canonical redacted evidence and approved subset. |
| Crash event | Stable source ID, UTC occurrence time shown in Asia/Kolkata, nullable original location, nullable independent road match (road, snapped point, analysis chainage, distance and confidence), police station, multivalued road-user involvement, collision, weather, light, reported and normalized severity, nullable casualty counts and quality flags. |
| Care episode | Pseudonymous ID, parent crash ID, serious-injury eligibility, source and linkage confidence; eight optional UTC stage timestamps, verified outcomes, definitive-care verification and evidence for within-60 status. |
| Road/corridor | OSM-derived public geometry where available; original OSM references, continuously ordered analysis path, start/origin and travel-direction-independent analysis chainage. |
| Site | Synthetic location, context, reason, corridor association, local catchment and field verification status. |
| Facility | OSM element ID, mapped location, name and geometry provenance. Capability is unknown until separately verified. |
| Audit | Site, observer period (day/night), observation date, review status, original observation categories, source notes and optional manual conflict count paired with duration. |
| Speed survey | Site, provenance, gate geometry, measured physical road distance, calibration source, per-vehicle class, crossing seconds, calculated speed and review exclusion. |
| Action | Site/issue, supporting evidence, proposed remedy, single lead, optional supports, verification of ownership, priority/cost tier, original and revised due dates, review date, status, completion date and closure review. |
| Workspace membership | Workspace, authenticated user UUID and role. |
| Audit history | Database-generated change event including scoped record, actor, operation and server timestamp. Action records additionally retain lifecycle events and original target dates. |

## Canonical crash CSV

~~~text
source_id,occurred_at,latitude,longitude,police_station,road_users,collision_type,weather,light,reported_severity,fatalities,serious_injuries,minor_injuries
~~~

Use ISO local timestamps with an explicit source-timezone selection, or timestamps with offsets. Coordinates are decimal latitude and longitude in separate named columns. Split multivalued road users with pipes. Counts must be nonnegative integers or empty. Recognized event classes include fatal, grievous, minor, no injury and unknown. Missing values remain unknown. These fields are the application's input contract. An authorized iRAD/e-DAR mapping exercise would precede any future import.

Every batch and output records source status, dates or coverage gaps, retrieval/import/generation time, mapping version and analysis parameters. OSM IDs identify public geography and do not identify real crashes. Location-independent analyses can include valid records with canonical location set to null.
