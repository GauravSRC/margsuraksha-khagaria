"""Prepare a bounded OSM source extract. Run only from a development workstation."""
from argparse import ArgumentParser
from collections import Counter
from datetime import datetime, timezone
import json
from pathlib import Path
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
BOUNDS = (25.465, 86.412, 25.573, 86.705)
OSM_MAP_ENDPOINT = "https://api.openstreetmap.org/api/0.6/map"
ROAD_CLASSES = ("motorway", "trunk", "primary", "secondary", "tertiary",
                "unclassified", "residential", "living_street", "service",
                "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link")
ROAD_TAGS = ("highway", "name", "ref", "old_ref", "int_ref", "access", "vehicle",
             "motor_vehicle", "motorcar", "oneway", "junction", "bridge", "layer", "tunnel")
NODE_TAGS = ("barrier", "access", "vehicle", "motor_vehicle", "motorcar")


def overpass_query(bounds=BOUNDS):
    area = ",".join(map(str, bounds))
    road_filter = "|".join(ROAD_CLASSES)
    return (f'[out:json][timeout:45];way["highway"~"^({road_filter})$"]({area})->.roads;'
            f'(.roads;node(w.roads);nwr["amenity"~"^(hospital|clinic)$"]({area});'
            f'nwr["healthcare"~"^(hospital|clinic)$"]({area}););out body center;')


def coordinate(element):
    centre = element if element["type"] == "node" else element.get("center", {})
    if "lat" in centre and "lon" in centre:
        return [centre["lat"], centre["lon"]]
    return None


def geometry_centre(points):
    latitudes, longitudes = zip(*points)
    return {"lat": (min(latitudes) + max(latitudes)) / 2,
            "lon": (min(longitudes) + max(longitudes)) / 2}


def osm_xml_response(source):
    """Normalize the OSM map API response to the Overpass element shape."""
    root = ET.parse(source).getroot()
    if root.tag != "osm":
        raise ValueError("OSM map API did not supply an OSM XML document.")
    elements = []
    coordinates = {}
    way_geometry = {}
    for node in root.findall("node"):
        coordinates[int(node.attrib["id"])] = (float(node.attrib["lat"]), float(node.attrib["lon"]))
    for item in root:
        if item.tag not in ("node", "way", "relation"):
            continue
        ident = int(item.attrib["id"])
        tags = {tag.attrib["k"]: tag.attrib["v"] for tag in item.findall("tag")}
        row = {"type": item.tag, "id": ident, "tags": tags}
        if item.tag == "node":
            row["lat"], row["lon"] = coordinates[ident]
        elif item.tag == "way":
            row["nodes"] = [int(node.attrib["ref"]) for node in item.findall("nd")]
            points = way_geometry[ident] = [coordinates[node] for node in row["nodes"] if node in coordinates]
            if points:
                row["center"] = geometry_centre(points)
        else:
            points = []
            for member in item.findall("member"):
                reference = int(member.attrib["ref"])
                if member.attrib["type"] == "way":
                    points.extend(way_geometry.get(reference, []))
                elif member.attrib["type"] == "node" and reference in coordinates:
                    points.append(coordinates[reference])
            if points:
                row["center"] = geometry_centre(points)
        elements.append(row)
    return {"elements": elements}


def extract(raw, source, query, bounds=BOUNDS):
    if raw.get("remark"):
        raise ValueError(f'Overpass returned an incomplete response: {raw["remark"]}')
    elements = raw["elements"]
    road_classes = set(ROAD_CLASSES)
    ways = [
        {"id": str(e["id"]), "nodes": [str(node) for node in e["nodes"]],
         "tags": {key: value for key, value in e["tags"].items() if key in ROAD_TAGS}}
        for e in elements
        if e["type"] == "way" and e.get("tags", {}).get("highway") in road_classes
    ]
    node_ids = {node for way in ways for node in way["nodes"]}
    nodes = {}
    node_tags = {}
    facilities = []
    for e in elements:
        osm_id = str(e["id"])
        point = coordinate(e)
        tags = e.get("tags", {})
        if e["type"] == "node" and osm_id in node_ids and point is not None:
            nodes[osm_id] = point
            selected = {key: value for key, value in tags.items() if key in NODE_TAGS}
            if selected:
                node_tags[osm_id] = selected
        facility_type = tags.get("healthcare") or tags.get("amenity")
        if point is not None and facility_type in ("hospital", "clinic"):
            facility_id = f'{e["type"]}/{osm_id}'
            facilities.append({
                "id": facility_id, "name": tags.get("name", f"Mapped {facility_type} ({facility_id})"),
                "point": point, "osmType": e["type"], "osmId": osm_id, "capability": "unknown",
            })
    if not ways or node_ids - nodes.keys():
        raise ValueError("OSM response contains no eligible roads or missing topology nodes.")
    return {
        "metadata": {
            "kind": "public-reference", "source": source, "query": query, "bounds": bounds,
            "extractedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "osmDataAsOf": raw.get("osm3s", {}).get("timestamp_osm_base"),
            "attribution": "© OpenStreetMap contributors",
            "license": "https://www.openstreetmap.org/copyright",
            "referenceCounts": dict(sorted(Counter(way["tags"]["ref"] for way in ways if "ref" in way["tags"]).items())),
        },
        "nodes": dict(sorted(nodes.items(), key=lambda item: int(item[0]))),
        "nodeTags": node_tags,
        "ways": sorted(ways, key=lambda way: int(way["id"])),
        "facilities": sorted(facilities, key=lambda item: item["id"]),
    }


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--endpoint")
    parser.add_argument("--osm-api", action="store_true", help="Use OSM map API XML instead of Overpass JSON")
    parser.add_argument("--input", type=Path, help="Load a saved raw response from the same query")
    parser.add_argument("--output", type=Path, default=ROOT / "public" / "khagaria-osm.json")
    args = parser.parse_args()
    endpoint = args.endpoint or (OSM_MAP_ENDPOINT if args.osm_api else "https://overpass-api.de/api/interpreter")
    south, west, north, east = BOUNDS
    query = f"bbox={west},{south},{east},{north}" if args.osm_api else overpass_query()
    if args.input:
        if args.osm_api:
            data = osm_xml_response(args.input)
        else:
            data = json.loads(args.input.read_text(encoding="utf-8"))
    else:
        request = urllib.request.Request(
            endpoint + "?" + (query if args.osm_api else urllib.parse.urlencode({"data": query})),
            headers={"User-Agent": "MargSuraksha/1.0 (bounded road safety research extract)"},
        )
        with urllib.request.urlopen(request, timeout=85) as response:
            data = osm_xml_response(response) if args.osm_api else json.load(response)
    prepared = extract(data, endpoint, query)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(prepared, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f'{len(prepared["nodes"])} nodes, {len(prepared["ways"])} ways, {len(prepared["facilities"])} facilities')
    print(prepared["metadata"]["referenceCounts"])


if __name__ == "__main__":
    main()
