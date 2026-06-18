#!/usr/bin/env python3
"""Build a Zepp trail race-package JSON from GPX and optional plan JSON.

This script intentionally uses only Python standard-library modules so it can
later be packaged into a small standalone executable with PyInstaller.
"""

from __future__ import annotations

import argparse
import json
import math
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from xml.etree import ElementTree as ET


@dataclass
class TrackPoint:
    raw_index: int
    lat: float
    lon: float
    ele_m: float | None
    distance_km: float = 0.0
    gain_m: int = 0
    loss_m: int = 0


@dataclass
class Waypoint:
    index: int
    source_name: str
    station_id: str
    name: str
    lat: float
    lon: float
    ele_m: float | None


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Build race-package.json from GPX")
    parser.add_argument("--gpx", required=True, help="Path to GPX file")
    parser.add_argument("--plan", help="Optional plan JSON with target/cutoff times")
    parser.add_argument("--out", default="race-package.json", help="Output JSON path")
    parser.add_argument("--race-name", help="Race full name. Defaults to GPX track name")
    parser.add_argument("--short-name", help="Short title shown on watch")
    parser.add_argument("--race-id", help="Stable race id")
    parser.add_argument("--start-time", default="07:20", help="Race start clock time, HH:MM")
    parser.add_argument("--timezone", default="Asia/Shanghai", help="Race timezone label")
    parser.add_argument("--sample-every", type=int, default=25, help="Route sampling interval in meters")
    parser.add_argument("--plan-image", help="Optional source image filename to record")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    gpx_path = Path(args.gpx)
    plan = load_json(Path(args.plan)) if args.plan else {}

    gpx = parse_gpx(gpx_path)
    enrich_track(gpx["track_points"])
    stations = build_stations(gpx["waypoints"], gpx["track_points"])
    add_finish_station(stations, gpx["track_points"])
    route_points = sample_route_points(gpx["track_points"], stations, args.sample_every)
    attach_route_point_indices(stations, route_points)
    merge_plan(stations, plan)

    race_name = args.race_name or plan.get("raceName") or gpx["track_name"] or gpx_path.stem
    short_name = args.short_name or plan.get("shortName") or suggest_short_name(race_name)
    race_id = args.race_id or plan.get("raceId") or slugify(race_name)

    package = {
        "schemaVersion": 1,
        "packageType": "trail-race-plan-with-route-index",
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "race": {
            "id": race_id,
            "name": race_name,
            "shortName": short_name,
            "startClockTime": args.start_time,
            "timezone": args.timezone,
        },
        "sourceFiles": {
            "gpx": gpx_path.name,
            "planImage": args.plan_image,
            "planJson": Path(args.plan).name if args.plan else None,
        },
        "sourcePolicy": {
            "routeDistanceAndElevation": "gpx",
            "targetAndCutoffTimes": "planJson_or_manual_input",
        },
        "route": {
            "name": gpx["track_name"],
            "rawTrackPointCount": len(gpx["track_points"]),
            "sampledPointCount": len(route_points),
            "sampleEveryM": args.sample_every,
            "totalDistanceKm": round(gpx["track_points"][-1].distance_km, 3),
            "totalGainM": gpx["track_points"][-1].gain_m,
            "totalLossM": gpx["track_points"][-1].loss_m,
            "minElevationM": min_elevation(gpx["track_points"]),
            "maxElevationM": max_elevation(gpx["track_points"]),
            "bounds": bounds(gpx["track_points"]),
            "projection": {
                "preferredMethod": "gps_nearest_route_point_with_forward_window",
                "maxTrustedDistanceM": 80,
                "fallbackMethod": "workout_distance_estimate",
                "antiJumpBacktrackPoints": 20,
                "antiJumpForwardPoints": 120,
            },
        },
        "stations": [station_to_json(station) for station in stations],
        "routePoints": [route_point_to_json(point) for point in route_points],
    }

    out_path = Path(args.out)
    out_path.write_text(json.dumps(package, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {out_path}")
    print(f"Route points: {len(route_points)}")
    print(f"Stations: {len(stations)}")


def parse_gpx(path: Path) -> dict[str, Any]:
    root = ET.fromstring(path.read_text(encoding="utf-8"))
    ns = namespace(root)

    track_name = first_text(root, ".//gpx:trk/gpx:name", ns) or path.stem
    track_points: list[TrackPoint] = []
    for index, node in enumerate(root.findall(".//gpx:trkpt", ns)):
        track_points.append(
            TrackPoint(
                raw_index=index,
                lat=round(float(node.attrib["lat"]), 7),
                lon=round(float(node.attrib["lon"]), 7),
                ele_m=to_float(first_text(node, "gpx:ele", ns)),
            )
        )

    waypoints: list[Waypoint] = []
    for index, node in enumerate(root.findall(".//gpx:wpt", ns)):
        source_name = first_text(node, "gpx:name", ns) or f"WPT{index + 1}"
        station_id = waypoint_id(source_name, index)
        waypoints.append(
            Waypoint(
                index=index,
                source_name=source_name,
                station_id=station_id,
                name=waypoint_name(source_name, index),
                lat=round(float(node.attrib["lat"]), 7),
                lon=round(float(node.attrib["lon"]), 7),
                ele_m=to_float(first_text(node, "gpx:ele", ns)),
            )
        )

    if not track_points:
        raise ValueError("GPX has no track points")

    return {"track_name": track_name, "track_points": track_points, "waypoints": waypoints}


def namespace(root: ET.Element) -> dict[str, str]:
    match = re.match(r"\{(.+)\}", root.tag)
    return {"gpx": match.group(1) if match else ""}


def first_text(node: ET.Element, path: str, ns: dict[str, str]) -> str:
    found = node.find(path, ns)
    return found.text.strip() if found is not None and found.text else ""


def enrich_track(points: list[TrackPoint]) -> None:
    distance_m = 0.0
    gain_m = 0.0
    loss_m = 0.0
    for index, point in enumerate(points):
        if index > 0:
            prev = points[index - 1]
            distance_m += haversine_m(prev.lat, prev.lon, point.lat, point.lon)
            if point.ele_m is not None and prev.ele_m is not None:
                delta = point.ele_m - prev.ele_m
                if delta > 0:
                    gain_m += delta
                elif delta < 0:
                    loss_m += abs(delta)
        point.distance_km = round(distance_m / 1000, 3)
        point.gain_m = round(gain_m)
        point.loss_m = round(loss_m)


def build_stations(waypoints: list[Waypoint], points: list[TrackPoint]) -> list[dict[str, Any]]:
    stations = []
    for waypoint in waypoints:
        nearest = nearest_track_point(waypoint.lat, waypoint.lon, points)
        stations.append(
            {
                "id": waypoint.station_id,
                "name": waypoint.name,
                "kind": "checkpoint",
                "lat": waypoint.lat,
                "lon": waypoint.lon,
                "routePointRawIndex": nearest.raw_index,
                "routeDistanceKm": nearest.distance_km,
                "routeGainM": nearest.gain_m,
                "routeLossM": nearest.loss_m,
                "targetElapsedMin": None,
                "targetClockTime": None,
                "cutoffElapsedMin": None,
                "cutoffClockTime": None,
            }
        )
    return sorted(stations, key=lambda item: item["routeDistanceKm"])


def add_finish_station(stations: list[dict[str, Any]], points: list[TrackPoint]) -> None:
    finish = points[-1]
    stations.append(
        {
            "id": "FINISH",
            "name": "终点",
            "kind": "finish",
            "lat": finish.lat,
            "lon": finish.lon,
            "routePointRawIndex": finish.raw_index,
            "routeDistanceKm": finish.distance_km,
            "routeGainM": finish.gain_m,
            "routeLossM": finish.loss_m,
            "targetElapsedMin": None,
            "targetClockTime": None,
            "cutoffElapsedMin": None,
            "cutoffClockTime": None,
        }
    )


def sample_route_points(
    points: list[TrackPoint], stations: list[dict[str, Any]], sample_every_m: int
) -> list[TrackPoint]:
    keep = {0, points[-1].raw_index, *(station["routePointRawIndex"] for station in stations)}
    sampled: list[TrackPoint] = []
    last_distance_m = -math.inf
    for point in points:
        current_m = point.distance_km * 1000
        if point.raw_index in keep or current_m - last_distance_m >= sample_every_m:
            sampled.append(point)
            last_distance_m = current_m
    return sampled


def attach_route_point_indices(stations: list[dict[str, Any]], route_points: list[TrackPoint]) -> None:
    for index, point in enumerate(route_points):
        point.sample_index = index  # type: ignore[attr-defined]
    for station in stations:
        nearest = min(route_points, key=lambda p: abs(p.raw_index - station["routePointRawIndex"]))
        station["routePointIndex"] = nearest.sample_index  # type: ignore[attr-defined]
        nearest.station_id = station["id"]  # type: ignore[attr-defined]


def merge_plan(stations: list[dict[str, Any]], plan: dict[str, Any]) -> None:
    by_id = {item.get("id"): item for item in plan.get("stations", [])}
    for station in stations:
        patch = by_id.get(station["id"], {})
        for key in ["name", "targetClockTime", "cutoffClockTime"]:
            if patch.get(key):
                station[key] = patch[key]
        station["targetElapsedMin"] = patch.get("targetElapsedMin", station["targetElapsedMin"])
        station["cutoffElapsedMin"] = patch.get("cutoffElapsedMin", station["cutoffElapsedMin"])
        if patch.get("segmentPlan"):
            station["segmentPlan"] = patch["segmentPlan"]


def station_to_json(station: dict[str, Any]) -> dict[str, Any]:
    keys = [
        "id",
        "name",
        "kind",
        "lat",
        "lon",
        "routePointIndex",
        "routeDistanceKm",
        "routeGainM",
        "routeLossM",
        "targetElapsedMin",
        "targetClockTime",
        "cutoffElapsedMin",
        "cutoffClockTime",
        "segmentPlan",
    ]
    return {key: station.get(key) for key in keys if key in station}


def route_point_to_json(point: TrackPoint) -> dict[str, Any]:
    return {
        "i": getattr(point, "sample_index", 0),
        "rawIndex": point.raw_index,
        "lat": point.lat,
        "lon": point.lon,
        "eleM": point.ele_m,
        "distanceKm": point.distance_km,
        "gainM": point.gain_m,
        "lossM": point.loss_m,
        "stationId": getattr(point, "station_id", None),
    }


def nearest_track_point(lat: float, lon: float, points: list[TrackPoint]) -> TrackPoint:
    return min(points, key=lambda p: haversine_m(lat, lon, p.lat, p.lon))


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius = 6371000
    d_lat = math.radians(lat2 - lat1)
    d_lon = math.radians(lon2 - lon1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(d_lon / 2) ** 2
    )
    return 2 * radius * math.asin(math.sqrt(a))


def waypoint_id(name: str, index: int) -> str:
    match = re.match(r"^(CP\d+)", name or "", flags=re.I)
    return match.group(1).upper() if match else f"WPT{index + 1}"


def waypoint_name(name: str, index: int) -> str:
    cleaned = re.sub(r"^CP\d+\s*", "", name or "", flags=re.I).strip()
    return cleaned or f"路点 {index + 1}"


def min_elevation(points: list[TrackPoint]) -> float | None:
    values = [p.ele_m for p in points if p.ele_m is not None]
    return min(values) if values else None


def max_elevation(points: list[TrackPoint]) -> float | None:
    values = [p.ele_m for p in points if p.ele_m is not None]
    return max(values) if values else None


def bounds(points: list[TrackPoint]) -> dict[str, float]:
    return {
        "minlat": min(p.lat for p in points),
        "maxlat": max(p.lat for p in points),
        "minlon": min(p.lon for p in points),
        "maxlon": max(p.lon for p in points),
    }


def to_float(value: str) -> float | None:
    try:
        return float(value) if value != "" else None
    except ValueError:
        return None


def suggest_short_name(name: str) -> str:
    if "九峰" in name:
        return "九峰大师"
    return re.sub(r"越野|大师赛|最终版|路线|GPX", "", name, flags=re.I)[:8]


def slugify(value: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9\u4e00-\u9fa5]+", "-", value.strip().lower())
    return slug.strip("-") or "race-package"


def load_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


if __name__ == "__main__":
    main()
