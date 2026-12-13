"""
3D Track generator and spline geometry utilities for Kartkamp 3D.
Builds 4 distinct closed Catmull-Rom tracks with arc-length parameterization,
elevation profiles, boost pads, item box rows, scenery props, and fast
nearest-point projection for racing logic, bots, and homing shells.
"""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Tuple


NUM_TRACK_SAMPLES = 160


def _catmull_rom(p0: float, p1: float, p2: float, p3: float, t: float) -> float:
    t2 = t * t
    t3 = t2 * t
    return 0.5 * (
        (2.0 * p1)
        + (-p0 + p2) * t
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
    )


def _sample_closed_spline(
    control_pts: List[Tuple[float, float, float]],
    num_samples: int = NUM_TRACK_SAMPLES,
    default_width: float = 17.0,
) -> Tuple[List[Dict[str, float]], float]:
    n_ctrl = len(control_pts)
    dense_per_seg = 16
    raw: List[Tuple[float, float, float]] = []
    for i in range(n_ctrl):
        p0 = control_pts[(i - 1) % n_ctrl]
        p1 = control_pts[i]
        p2 = control_pts[(i + 1) % n_ctrl]
        p3 = control_pts[(i + 2) % n_ctrl]
        for step in range(dense_per_seg):
            t = step / float(dense_per_seg)
            raw.append((
                _catmull_rom(p0[0], p1[0], p2[0], p3[0], t),
                _catmull_rom(p0[1], p1[1], p2[1], p3[1], t),
                _catmull_rom(p0[2], p1[2], p2[2], p3[2], t),
            ))

    # Compute cumulative arc length in 3D
    m = len(raw)
    cum_s = [0.0] * (m + 1)
    for i in range(m):
        a = raw[i]
        b = raw[(i + 1) % m]
        seg_len = math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 + (b[2] - a[2]) ** 2)
        cum_s[i + 1] = cum_s[i] + seg_len
    total_len = cum_s[m]

    # Resample at uniform arc length intervals
    sampled_xyz: List[Tuple[float, float, float, float]] = []
    j = 0
    for k in range(num_samples):
        target_s = (k / float(num_samples)) * total_len
        while j + 1 < m and cum_s[j + 1] < target_s:
            j += 1
        s0 = cum_s[j]
        s1 = cum_s[j + 1]
        frac = (target_s - s0) / max(1e-6, s1 - s0)
        a = raw[j]
        b = raw[(j + 1) % m]
        x = a[0] + (b[0] - a[0]) * frac
        y = a[1] + (b[1] - a[1]) * frac
        z = a[2] + (b[2] - a[2]) * frac
        sampled_xyz.append((x, y, z, target_s))

    points: List[Dict[str, float]] = []
    for k in range(num_samples):
        prev_p = sampled_xyz[(k - 1) % num_samples]
        curr_p = sampled_xyz[k]
        next_p = sampled_xyz[(k + 1) % num_samples]

        dx = next_p[0] - prev_p[0]
        dy = next_p[1] - prev_p[1]
        dz = next_p[2] - prev_p[2]
        horiz = math.hypot(dx, dz) or 1.0
        tx = dx / horiz
        tz = dz / horiz
        full_len = math.sqrt(dx * dx + dy * dy + dz * dz) or 1.0
        ty = dy / full_len
        # Right-hand normal in XZ plane (with +Y up): forward x up = (-tz, 0, tx)
        nx = -tz
        nz = tx

        points.append({
            "x": round(curr_p[0], 3),
            "y": round(curr_p[1], 3),
            "z": round(curr_p[2], 3),
            "tx": round(tx, 5),
            "ty": round(ty, 5),
            "tz": round(tz, 5),
            "nx": round(nx, 5),
            "nz": round(nz, 5),
            "s": round(curr_p[3], 3),
            "width": float(default_width),
        })

    return points, round(total_len, 2)


def _build_track_objects(
    points: List[Dict[str, float]],
    item_row_fracs: List[float],
    boost_specs: List[Tuple[float, float]],
    scenery_style: str,
    width: float,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[Dict[str, Any]]]:
    n = len(points)
    item_boxes: List[Dict[str, Any]] = []
    box_id = 0
    offsets = (-width * 0.28, -width * 0.095, width * 0.095, width * 0.28)
    for row_idx, frac in enumerate(item_row_fracs):
        pt_idx = int(round(frac * n)) % n
        pt = points[pt_idx]
        for off in offsets:
            item_boxes.append({
                "id": f"box_{box_id}",
                "row": row_idx,
                "idx": pt_idx,
                "x": round(pt["x"] + pt["nx"] * off, 2),
                "y": round(pt["y"] + 1.1, 2),
                "z": round(pt["z"] + pt["nz"] * off, 2),
            })
            box_id += 1

    boost_pads: List[Dict[str, Any]] = []
    for pad_idx, (frac, off_ratio) in enumerate(boost_specs):
        pt_idx = int(round(frac * n)) % n
        pt = points[pt_idx]
        off = off_ratio * (width * 0.5)
        boost_pads.append({
            "id": f"pad_{pad_idx}",
            "idx": pt_idx,
            "x": round(pt["x"] + pt["nx"] * off, 2),
            "y": round(pt["y"] + 0.06, 2),
            "z": round(pt["z"] + pt["nz"] * off, 2),
            "tx": pt["tx"],
            "tz": pt["tz"],
            "nx": pt["nx"],
            "nz": pt["nz"],
            "radius": 3.4,
        })

    scenery: List[Dict[str, Any]] = []
    step = 5 if scenery_style != "rainbow" else 10
    for i in range(0, n, step):
        pt = points[i]
        # Skip start/finish straight area to keep camera and portal clean
        if i < 6 or i > n - 6:
            continue
        side = 1.0 if ((i // step) % 2 == 0) else -1.0
        dist_out = width * 0.5 + 8.5 + ((i * 7) % 9)
        sx = pt["x"] + pt["nx"] * (side * dist_out)
        sz = pt["z"] + pt["nz"] * (side * dist_out)

        # Ensure prop doesn't accidentally sit on another part of the track
        min_d2 = 999999.0
        for other in points:
            d2 = (other["x"] - sx) ** 2 + (other["z"] - sz) ** 2
            if d2 < min_d2:
                min_d2 = d2
        if min_d2 < (width * 0.5 + 4.5) ** 2:
            continue

        prop_kind = "tree"
        if scenery_style == "beach":
            prop_kind = "palm" if ((i // step) % 3 != 0) else "rock"
        elif scenery_style == "ice":
            prop_kind = "crystal" if ((i // step) % 2 == 0) else "pine"
        elif scenery_style == "rainbow":
            prop_kind = "star_pillar"
        else:
            prop_kind = "tree" if ((i // step) % 4 != 0) else "stand"

        scenery.append({
            "kind": prop_kind,
            "x": round(sx, 2),
            "y": round(max(0.0, pt["y"] - 0.5), 2) if scenery_style != "rainbow" else round(pt["y"] - 1.5, 2),
            "z": round(sz, 2),
            "scale": round(0.9 + ((i * 13) % 5) * 0.14, 2),
            "tx": pt["tx"],
            "tz": pt["tz"],
        })

    return item_boxes, boost_pads, scenery


RAW_TRACK_DEFS: List[Dict[str, Any]] = [
    {
        "id": "gloshaugen",
        "name": "Gløshaugen GP",
        "subtitle": "Solrik studentbane med raske langstrekker",
        "difficulty": "Enkel",
        "theme": "park",
        "width": 17.5,
        "grip": 1.0,
        "hasGuardrails": True,
        "offroadSlowdown": 0.62,
        "skyColor": [0.32, 0.66, 0.96],
        "fogColor": [0.64, 0.84, 0.98],
        "groundColor": [0.20, 0.58, 0.24],
        "roadColor": [0.24, 0.27, 0.33],
        "curbColorA": [0.92, 0.18, 0.18],
        "curbColorB": [0.97, 0.97, 0.98],
        "previewColor": "#22c55e",
        "controlPoints": [
            (0.0, 0.2, 68.0),
            (58.0, 0.2, 68.0),
            (108.0, 1.5, 46.0),
            (116.0, 3.8, 0.0),
            (92.0, 4.4, -48.0),
            (45.0, 2.2, -62.0),
            (8.0, 1.0, -34.0),
            (-36.0, 2.8, -64.0),
            (-92.0, 4.0, -52.0),
            (-114.0, 1.8, -4.0),
            (-98.0, 0.4, 48.0),
            (-52.0, 0.2, 68.0),
        ],
        "itemRowFracs": [0.14, 0.48, 0.78],
        "boostSpecs": [(0.25, 0.0), (0.61, 0.25), (0.89, -0.2)],
    },
    {
        "id": "solkyst",
        "name": "Solkysten Strand",
        "subtitle": "Palmekyst, turkist hav & S-svinger",
        "difficulty": "Middels",
        "theme": "beach",
        "width": 16.5,
        "grip": 0.96,
        "hasGuardrails": True,
        "offroadSlowdown": 0.56,
        "skyColor": [0.22, 0.72, 0.98],
        "fogColor": [0.68, 0.89, 0.99],
        "groundColor": [0.89, 0.78, 0.50],
        "roadColor": [0.30, 0.31, 0.35],
        "curbColorA": [0.98, 0.56, 0.14],
        "curbColorB": [0.98, 0.96, 0.88],
        "previewColor": "#f59e0b",
        "controlPoints": [
            (0.0, 0.5, 82.0),
            (66.0, 0.5, 82.0),
            (118.0, 1.8, 54.0),
            (126.0, 4.2, -6.0),
            (84.0, 5.2, -46.0),
            (36.0, 3.0, -28.0),
            (0.0, 1.8, -74.0),
            (-56.0, 4.5, -82.0),
            (-112.0, 5.0, -42.0),
            (-92.0, 2.5, 6.0),
            (-120.0, 1.0, 48.0),
            (-64.0, 0.5, 82.0),
        ],
        "itemRowFracs": [0.16, 0.44, 0.74],
        "boostSpecs": [(0.22, -0.2), (0.38, 0.2), (0.65, 0.0), (0.88, 0.18)],
    },
    {
        "id": "isbre",
        "name": "Isbre-løypa",
        "subtitle": "Glatt isdekke laget for lange sladder",
        "difficulty": "Vanskelig",
        "theme": "ice",
        "width": 16.0,
        "grip": 0.78,
        "hasGuardrails": True,
        "offroadSlowdown": 0.64,
        "skyColor": [0.14, 0.25, 0.48],
        "fogColor": [0.62, 0.76, 0.92],
        "groundColor": [0.82, 0.91, 0.98],
        "roadColor": [0.54, 0.72, 0.90],
        "curbColorA": [0.12, 0.56, 0.96],
        "curbColorB": [0.94, 0.98, 1.0],
        "previewColor": "#38bdf8",
        "controlPoints": [
            (0.0, 0.5, 88.0),
            (72.0, 1.5, 88.0),
            (128.0, 5.5, 58.0),
            (124.0, 8.8, -12.0),
            (76.0, 6.5, -42.0),
            (98.0, 4.0, -92.0),
            (32.0, 2.2, -104.0),
            (-20.0, 5.8, -64.0),
            (-78.0, 8.2, -96.0),
            (-130.0, 5.5, -52.0),
            (-104.0, 2.5, 16.0),
            (-76.0, 0.8, 86.0),
        ],
        "itemRowFracs": [0.12, 0.36, 0.62, 0.84],
        "boostSpecs": [(0.19, 0.0), (0.45, -0.25), (0.71, 0.25), (0.91, 0.0)],
    },
    {
        "id": "regnbue",
        "name": "Regnbueveien",
        "subtitle": "Stjernehimmel uten autovern – hold deg på sporet!",
        "difficulty": "Ekspert",
        "theme": "rainbow",
        "width": 15.5,
        "grip": 0.98,
        "hasGuardrails": False,
        "offroadSlowdown": 0.85,
        "skyColor": [0.04, 0.03, 0.14],
        "fogColor": [0.08, 0.05, 0.22],
        "groundColor": [0.02, 0.02, 0.09],
        "roadColor": [0.22, 0.24, 0.40],
        "curbColorA": [0.96, 0.28, 0.72],
        "curbColorB": [0.22, 0.88, 0.98],
        "previewColor": "#c084fc",
        "controlPoints": [
            (0.0, 8.0, 92.0),
            (76.0, 9.0, 92.0),
            (132.0, 14.0, 52.0),
            (126.0, 16.5, -24.0),
            (66.0, 12.0, -64.0),
            (18.0, 7.5, -96.0),
            (-54.0, 11.5, -94.0),
            (-118.0, 15.5, -48.0),
            (-130.0, 13.0, 16.0),
            (-78.0, 9.5, 42.0),
            (-96.0, 8.0, 82.0),
            (-48.0, 8.0, 92.0),
        ],
        "itemRowFracs": [0.13, 0.38, 0.64, 0.86],
        "boostSpecs": [(0.18, 0.0), (0.33, 0.22), (0.52, -0.22), (0.74, 0.0), (0.91, 0.16)],
    },
]


def _compile_tracks() -> Dict[str, Dict[str, Any]]:
    compiled: Dict[str, Dict[str, Any]] = {}
    for td in RAW_TRACK_DEFS:
        points, total_len = _sample_closed_spline(
            td["controlPoints"],
            num_samples=NUM_TRACK_SAMPLES,
            default_width=td["width"],
        )
        item_boxes, boost_pads, scenery = _build_track_objects(
            points=points,
            item_row_fracs=td["itemRowFracs"],
            boost_specs=td["boostSpecs"],
            scenery_style=td["theme"],
            width=td["width"],
        )
        compiled[td["id"]] = {
            **{k: v for k, v in td.items() if k not in ("controlPoints", "itemRowFracs", "boostSpecs")},
            "length": total_len,
            "numSamples": len(points),
            "points": points,
            "itemBoxes": item_boxes,
            "boostPads": boost_pads,
            "scenery": scenery,
        }
    return compiled


TRACKS: Dict[str, Dict[str, Any]] = _compile_tracks()
TRACK_ORDER = ["gloshaugen", "solkyst", "isbre", "regnbue"]


def get_track(track_id: str) -> Dict[str, Any]:
    tid = (track_id or "gloshaugen").strip().lower()
    return TRACKS.get(tid, TRACKS["gloshaugen"])


def list_tracks_summary() -> List[Dict[str, Any]]:
    out = []
    for tid in TRACK_ORDER:
        t = TRACKS[tid]
        out.append({
            "id": t["id"],
            "name": t["name"],
            "subtitle": t["subtitle"],
            "difficulty": t["difficulty"],
            "theme": t["theme"],
            "length": int(round(t["length"])),
            "width": t["width"],
            "hasGuardrails": t["hasGuardrails"],
            "previewColor": t["previewColor"],
        })
    return out


def project_point_to_track(
    track: Dict[str, Any],
    x: float,
    z: float,
    hint_idx: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Find closest track spline index, arc-length progress s, signed lateral offset,
    road elevation y, and forward tangent at (x, z).
    """
    pts = track["points"]
    n = len(pts)

    best_idx = 0
    best_d2 = 1e18

    if hint_idx is not None and 0 <= hint_idx < n:
        for offset in range(-18, 19):
            idx = (hint_idx + offset) % n
            p = pts[idx]
            d2 = (x - p["x"]) ** 2 + (z - p["z"]) ** 2
            if d2 < best_d2:
                best_d2 = d2
                best_idx = idx
        # Fallback full search if car is very far from hint
        if best_d2 > 36.0 ** 2:
            for idx, p in enumerate(pts):
                d2 = (x - p["x"]) ** 2 + (z - p["z"]) ** 2
                if d2 < best_d2:
                    best_d2 = d2
                    best_idx = idx
    else:
        for idx, p in enumerate(pts):
            d2 = (x - p["x"]) ** 2 + (z - p["z"]) ** 2
            if d2 < best_d2:
                best_d2 = d2
                best_idx = idx

    p = pts[best_idx]
    dx = x - p["x"]
    dz = z - p["z"]
    along = dx * p["tx"] + dz * p["tz"]
    lat = dx * p["nx"] + dz * p["nz"]
    total_len = track["length"]
    s = (p["s"] + along) % total_len
    return {
        "idx": best_idx,
        "s": s,
        "lat": lat,
        "y": p["y"],
        "tx": p["tx"],
        "tz": p["tz"],
        "nx": p["nx"],
        "nz": p["nz"],
        "width": p["width"],
        "dist": math.sqrt(best_d2),
    }


def spawn_pose_for_slot(track: Dict[str, Any], slot: int) -> Dict[str, float]:
    """Return staggered 2-wide starting grid pose just behind start/finish line."""
    pts = track["points"]
    n = len(pts)
    row = slot // 2
    col = slot % 2
    # Start a few samples behind index 0, moving backward with row
    idx = (n - 3 - row * 3) % n
    pt = pts[idx]
    lat_off = (-3.4 if col == 0 else 3.4)
    return {
        "x": round(pt["x"] + pt["nx"] * lat_off, 2),
        "y": round(pt["y"], 2),
        "z": round(pt["z"] + pt["nz"] * lat_off, 2),
        "yaw": round(math.atan2(pt["tx"], pt["tz"]), 4),
        "idx": idx,
    }

