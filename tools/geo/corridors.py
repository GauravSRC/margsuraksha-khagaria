"""Select continuous, documented analysis paths from the bundled OSM topology."""
from argparse import ArgumentParser
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PATHS = (
    ("demo-nh-east-west", "NH-31", "NH31", ["NH-31"],
     "From the southwest extract boundary east toward Maheshkhunt, following one carriageway on divided sections",
     [1009810889, 1025799473, 44841159, 44841151, 1557833195, 44843607]),
    ("demo-nh-connector", "NH-231 (historical NH-107)", "NH231", ["NH-107"],
     "From southern OSM node 1774715335 northeast along the mapped trunk corridor",
     [-638750308, -638750307, -165967996, -121474070]),
    ("demo-market", "Khagaria town road (MDR)", "MDR", [],
     "From eastern OSM node 2088322490 west through Khagaria",
     [198730895]),
    ("demo-local", "Khagaria southeast local road", None, [],
     "From northern OSM node 14169530446 east along the mapped residential road",
     [283873164]),
)
COMPETING_CARRIAGEWAYS = {"demo-nh-east-west": [1557833194, 1557833193, 1025799472]}


def clip_path(points, bounds):
    south, west, north, east = bounds
    # Retain one continuous set of original OSM nodes in the bounding window.
    runs = [[]]
    for ident, point in points:
        if south <= point[0] <= north and west <= point[1] <= east:
            runs[-1].append((ident, point))
        elif runs[-1]:
            runs.append([])
    return max(runs, key=len)


def continuous_path(ways, extract, ordered_ways, osm_ref):
    path_ids = []
    for way_number in ordered_ways:
        way_id = str(abs(way_number))
        way = ways[way_id]
        if osm_ref and way["tags"].get("ref") != osm_ref:
            raise ValueError(f"OSM ref changed for {way_id}; review the analysis path.")
        piece = way["nodes"] if way_number > 0 else list(reversed(way["nodes"]))
        if path_ids and path_ids[-1] != piece[0]:
            raise ValueError(f"OSM way {way_id} no longer joins the prior path topologically.")
        path_ids.extend(piece[1:] if path_ids else piece)
    return clip_path([(node, extract["nodes"][node]) for node in path_ids], extract["metadata"]["bounds"])


def corridor_rows(extract):
    ways = {way["id"]: way for way in extract["ways"]}
    result = []
    for ident, name, osm_ref, aliases, direction, ordered_ways in PATHS:
        path = continuous_path(ways, extract, ordered_ways, osm_ref)
        if len(path) < 2:
            raise ValueError(f"Continuous path {ident} is outside the extract.")
        row = {"id": ident, "name": name, "isNationalHighway": (osm_ref or "").startswith("NH"),
               "path": [point for _, point in path], "originLabel": f"OSM node {path[0][0]}",
               "direction": direction, "sourceWayIds": [str(abs(way)) for way in ordered_ways],
               "osmRef": osm_ref, "historicalAliases": aliases}
        if competing_ids := COMPETING_CARRIAGEWAYS.get(ident):
            competing = continuous_path(ways, extract, competing_ids, osm_ref)
            if len(competing) >= 2:
                row["competingPaths"] = [[point for _, point in competing]]
                row["competingWayIds"] = [str(abs(way)) for way in competing_ids]
        result.append(row)
    return result


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=ROOT / "public" / "khagaria-osm.json")
    parser.add_argument("--output", type=Path, default=ROOT / "src" / "lib" / "geo" / "khagaria-corridors.json")
    args = parser.parse_args()
    data = json.loads(args.input.read_text(encoding="utf-8"))
    result = corridor_rows(data)
    args.output.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print([(road["id"], len(road["path"]), road["originLabel"]) for road in result])


if __name__ == "__main__":
    main()
