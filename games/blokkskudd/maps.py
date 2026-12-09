"""
3D Map definitions and AABB / raycast geometry helpers for Blokkskudd.
Coordinate convention:
  - x, z: box center on horizontal plane (meters)
  - y: bottom elevation (0.0 = ground floor)
  - w, h, d: full box dimensions along X, Y, Z
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple


def _box(
    x: float,
    y: float,
    z: float,
    w: float,
    h: float,
    d: float,
    tex: str = "crate",
    color: Optional[str] = None,
) -> Dict[str, Any]:
    obj: Dict[str, Any] = {
        "x": round(x, 3),
        "y": round(y, 3),
        "z": round(z, 3),
        "w": round(w, 3),
        "h": round(h, 3),
        "d": round(d, 3),
        "tex": tex,
    }
    if color:
        obj["color"] = color
    return obj


def _stairs(
    start_x: float,
    start_z: float,
    dir_x: int,
    dir_z: int,
    steps: int,
    step_run: float,
    step_rise: float,
    width: float,
    tex: str = "sandstone",
    base_y: float = 0.0,
) -> List[Dict[str, Any]]:
    """Build staircase steps using low step_rise (< 0.55m) for smooth auto-step climbing."""
    out: List[Dict[str, Any]] = []
    for i in range(steps):
        h = (i + 1) * step_rise
        if dir_x != 0:
            cx = start_x + dir_x * (i + 0.5) * step_run
            out.append(_box(cx, base_y, start_z, step_run, h, width, tex))
        else:
            cz = start_z + dir_z * (i + 0.5) * step_run
            out.append(_box(start_x, base_y, cz, width, h, step_run, tex))
    return out


def _perimeter_walls(half_w: float, half_d: float, height: float, tex: str) -> List[Dict[str, Any]]:
    t = 1.4
    return [
        _box(0.0, 0.0, -half_d - t * 0.5, half_w * 2 + t * 2, height, t, tex),
        _box(0.0, 0.0, half_d + t * 0.5, half_w * 2 + t * 2, height, t, tex),
        _box(-half_w - t * 0.5, 0.0, 0.0, t, height, half_d * 2, tex),
        _box(half_w + t * 0.5, 0.0, 0.0, t, height, half_d * 2, tex),
    ]


def _build_sandstorm() -> Dict[str, Any]:
    boxes: List[Dict[str, Any]] = []
    boxes.extend(_perimeter_walls(19.0, 19.0, 4.8, "sandstone"))

    # Central stepped plaza (1.28m tall) with stairs from North & South
    boxes.append(_box(0.0, 0.0, 0.0, 6.8, 1.28, 6.8, "sandstone"))
    boxes.extend(_stairs(0.0, -3.4, 0, -1, 4, 0.85, 0.32, 3.2, "sandstone"))
    boxes.extend(_stairs(0.0, 3.4, 0, 1, 4, 0.85, 0.32, 3.2, "sandstone"))
    # Cover crates on center plaza
    boxes.append(_box(-1.9, 1.28, -1.7, 1.35, 1.25, 1.35, "crate"))
    boxes.append(_box(1.9, 1.28, 1.7, 1.35, 1.25, 1.35, "crate"))

    # West & East sandbag/wall bunkers guarding spawns
    boxes.append(_box(-11.5, 0.0, 0.0, 1.8, 2.4, 7.6, "sandstone"))
    boxes.append(_box(11.5, 0.0, 0.0, 1.8, 2.4, 7.6, "sandstone"))
    boxes.append(_box(-13.8, 0.0, -6.5, 2.6, 1.6, 2.2, "crate"))
    boxes.append(_box(13.8, 0.0, 6.5, 2.6, 1.6, 2.2, "crate"))

    # Two elevated sniper towers with ramp stairs (2.24m high)
    boxes.append(_box(-13.5, 0.0, 12.5, 5.0, 2.24, 5.0, "stone"))
    boxes.extend(_stairs(-11.0, 12.5, 1, 0, 7, 0.72, 0.32, 2.4, "stone"))
    boxes.append(_box(-14.6, 2.24, 12.5, 1.1, 1.0, 4.6, "sandstone"))

    boxes.append(_box(13.5, 0.0, -12.5, 5.0, 2.24, 5.0, "stone"))
    boxes.extend(_stairs(11.0, -12.5, -1, 0, 7, 0.72, 0.32, 2.4, "stone"))
    boxes.append(_box(14.6, 2.24, -12.5, 1.1, 1.0, 4.6, "sandstone"))

    # Flanking pillars, arches and crate stacks
    for px, pz in [(-6.5, -9.5), (6.5, -9.5), (-6.5, 9.5), (6.5, 9.5)]:
        boxes.append(_box(px, 0.0, pz, 2.2, 3.8, 2.2, "sandstone"))
    boxes.append(_box(0.0, 0.0, -13.5, 5.2, 2.3, 1.6, "stone"))
    boxes.append(_box(0.0, 0.0, 13.5, 5.2, 2.3, 1.6, "stone"))
    boxes.append(_box(-6.8, 0.0, -3.5, 1.6, 1.5, 1.6, "crate"))
    boxes.append(_box(6.8, 0.0, 3.5, 1.6, 1.5, 1.6, "crate"))
    boxes.append(_box(-6.8, 0.0, 3.8, 1.4, 1.4, 1.4, "crate"))
    boxes.append(_box(6.8, 0.0, -3.8, 1.4, 1.4, 1.4, "crate"))

    return {
        "id": "sandstorm",
        "name": "Sandstorm",
        "desc": "Klassisk ørkenarena med hevet midtplattform, flanker og snikskyttertårn.",
        "skyTop": "#0ea5e9",
        "skyBottom": "#bae6fd",
        "fogColor": "#d6c4a5",
        "size": {"w": 38, "d": 38},
        "floorTex": "floor_sand",
        "boxes": boxes,
        "spawns": [
            {"x": -16.2, "y": 0.1, "z": -14.5, "yaw": -2.35, "team": "red"},
            {"x": -16.2, "y": 0.1, "z": -2.5, "yaw": -1.57, "team": "red"},
            {"x": -16.2, "y": 0.1, "z": 5.5, "yaw": -1.3, "team": "red"},
            {"x": -9.5, "y": 0.1, "z": -15.5, "yaw": -2.9, "team": "red"},
            {"x": 16.2, "y": 0.1, "z": 14.5, "yaw": 0.78, "team": "blue"},
            {"x": 16.2, "y": 0.1, "z": 2.5, "yaw": 1.57, "team": "blue"},
            {"x": 16.2, "y": 0.1, "z": -5.5, "yaw": 1.85, "team": "blue"},
            {"x": 9.5, "y": 0.1, "z": 15.5, "yaw": 0.25, "team": "blue"},
        ],
        "hardpoints": [
            {"x": 0.0, "y": 1.28, "z": 0.0, "r": 4.2, "label": "Midtplassen"},
            {"x": 0.0, "y": 0.0, "z": -10.5, "r": 3.8, "label": "Nordporten"},
            {"x": 0.0, "y": 0.0, "z": 10.5, "r": 3.8, "label": "Sørporten"},
            {"x": -13.5, "y": 2.24, "z": 12.5, "r": 3.4, "label": "Vestre tårn"},
        ],
    }


def _build_havn() -> Dict[str, Any]:
    boxes: List[Dict[str, Any]] = []
    boxes.extend(_perimeter_walls(17.0, 17.0, 4.6, "concrete"))

    # Shipping containers (6.4m x 2.6m x 2.6m, climbable via crate stairs!)
    boxes.append(_box(-6.0, 0.0, -5.5, 6.4, 2.6, 2.6, "container_red"))
    boxes.append(_box(6.0, 0.0, 5.5, 6.4, 2.6, 2.6, "container_blue"))
    boxes.append(_box(-6.5, 0.0, 6.5, 2.6, 2.6, 6.4, "container_yellow"))
    boxes.append(_box(6.5, 0.0, -6.5, 2.6, 2.6, 6.4, "container_teal"))

    # Center container bridge / double-stack flank
    boxes.append(_box(0.0, 0.0, 0.0, 5.8, 2.0, 3.0, "container_blue"))
    boxes.extend(_stairs(-2.9, 0.0, -1, 0, 5, 0.65, 0.4, 2.4, "crate"))
    boxes.extend(_stairs(2.9, 0.0, 1, 0, 5, 0.65, 0.4, 2.4, "crate"))
    boxes.append(_box(0.0, 2.0, 0.0, 1.3, 1.1, 1.3, "crate"))

    # Stairs up to the yellow and teal flank containers (2.6m tall -> 7 steps x 0.37m)
    boxes.extend(_stairs(-6.5, 9.7, 0, 1, 7, 0.56, 0.37, 2.2, "crate"))
    boxes.extend(_stairs(6.5, -9.7, 0, -1, 7, 0.56, 0.37, 2.2, "crate"))

    # Extra stacked containers at corners (cover & elevated vantage points)
    boxes.append(_box(-12.5, 0.0, 0.0, 2.6, 2.7, 6.0, "container_teal"))
    boxes.append(_box(12.5, 0.0, 0.0, 2.6, 2.7, 6.0, "container_red"))
    boxes.append(_box(-12.5, 2.7, -1.2, 2.5, 2.4, 3.2, "container_yellow"))
    boxes.append(_box(12.5, 2.7, 1.2, 2.5, 2.4, 3.2, "container_blue"))

    # Forklift crates & hazard barriers
    for cx, cz in [(0.0, -9.8), (0.0, 9.8), (-11.0, -11.0), (11.0, 11.0)]:
        boxes.append(_box(cx, 0.0, cz, 2.2, 1.4, 2.2, "hazard"))
    boxes.append(_box(-3.2, 0.0, -11.5, 1.5, 1.35, 1.5, "crate"))
    boxes.append(_box(3.2, 0.0, 11.5, 1.5, 1.35, 1.5, "crate"))

    return {
        "id": "havn",
        "name": "Containerhavn",
        "desc": "Kompakt havneområde med klatrbare stålcontainere og kjapp nærkamp.",
        "skyTop": "#1e3a8a",
        "skyBottom": "#7dd3fc",
        "fogColor": "#94a3b8",
        "size": {"w": 34, "d": 34},
        "floorTex": "floor_asphalt",
        "boxes": boxes,
        "spawns": [
            {"x": -14.8, "y": 0.1, "z": -14.2, "yaw": -2.35, "team": "red"},
            {"x": -14.8, "y": 0.1, "z": 13.5, "yaw": -0.78, "team": "red"},
            {"x": -9.5, "y": 0.1, "z": -14.2, "yaw": -2.8, "team": "red"},
            {"x": -15.0, "y": 0.1, "z": 6.0, "yaw": -1.4, "team": "red"},
            {"x": 14.8, "y": 0.1, "z": 14.2, "yaw": 0.78, "team": "blue"},
            {"x": 14.8, "y": 0.1, "z": -13.5, "yaw": 2.35, "team": "blue"},
            {"x": 9.5, "y": 0.1, "z": 14.2, "yaw": 0.35, "team": "blue"},
            {"x": 15.0, "y": 0.1, "z": -6.0, "yaw": 1.75, "team": "blue"},
        ],
        "hardpoints": [
            {"x": 0.0, "y": 2.0, "z": 0.0, "r": 3.6, "label": "Midtcontainer"},
            {"x": 0.0, "y": 0.0, "z": -6.5, "r": 3.6, "label": "Nordkai"},
            {"x": 0.0, "y": 0.0, "z": 6.5, "r": 3.6, "label": "Sørkai"},
        ],
    }


def _build_campus() -> Dict[str, Any]:
    boxes: List[Dict[str, Any]] = []
    boxes.extend(_perimeter_walls(21.0, 18.0, 5.0, "stone"))

    # Symmetric central bridge (width 7.6m, height 1.44m) with wide gentle stairs from West & East
    boxes.append(_box(0.0, 0.0, 0.0, 7.2, 1.44, 7.6, "concrete"))
    boxes.extend(_stairs(-3.6, 0.0, -1, 0, 4, 0.9, 0.36, 4.4, "stone"))
    boxes.extend(_stairs(3.6, 0.0, 1, 0, 4, 0.9, 0.36, 4.4, "stone"))
    boxes.append(_box(0.0, 1.44, -2.5, 2.2, 1.1, 1.0, "stone"))
    boxes.append(_box(0.0, 1.44, 2.5, 2.2, 1.1, 1.0, "stone"))

    # Four campus courtyard pillars + grass planter islands
    for sx in (-1, 1):
        for sz in (-1, 1):
            boxes.append(_box(sx * 9.5, 0.0, sz * 11.2, 3.6, 1.1, 2.8, "grass"))
            boxes.append(_box(sx * 9.5, 1.1, sz * 11.2, 1.6, 2.8, 1.6, "concrete"))
            boxes.append(_box(sx * 14.5, 0.0, sz * 5.2, 2.2, 2.4, 2.2, "stone"))

    # Spawn base arches / cover walls
    boxes.append(_box(-14.5, 0.0, 0.0, 1.6, 2.6, 5.6, "concrete"))
    boxes.append(_box(14.5, 0.0, 0.0, 1.6, 2.6, 5.6, "concrete"))

    # Side lane cover crates
    boxes.append(_box(0.0, 0.0, -11.5, 3.8, 1.8, 1.8, "crate"))
    boxes.append(_box(0.0, 0.0, 11.5, 3.8, 1.8, 1.8, "crate"))
    boxes.append(_box(-5.2, 0.0, -14.2, 1.6, 1.5, 1.6, "crate"))
    boxes.append(_box(5.2, 0.0, 14.2, 1.6, 1.5, 1.6, "crate"))

    return {
        "id": "campus",
        "name": "Campus Arena",
        "desc": "Symmetrisk høyskolegård med bred midtbro, grønne øyer og åpne skytebaner.",
        "skyTop": "#0284c7",
        "skyBottom": "#e0f2fe",
        "fogColor": "#cbd5e1",
        "size": {"w": 42, "d": 36},
        "floorTex": "floor_tile",
        "boxes": boxes,
        "spawns": [
            {"x": -18.2, "y": 0.1, "z": -11.0, "yaw": -2.2, "team": "red"},
            {"x": -18.2, "y": 0.1, "z": -1.5, "yaw": -1.57, "team": "red"},
            {"x": -18.2, "y": 0.1, "z": 2.5, "yaw": -1.57, "team": "red"},
            {"x": -18.2, "y": 0.1, "z": 11.0, "yaw": -0.95, "team": "red"},
            {"x": 18.2, "y": 0.1, "z": 11.0, "yaw": 0.95, "team": "blue"},
            {"x": 18.2, "y": 0.1, "z": 1.5, "yaw": 1.57, "team": "blue"},
            {"x": 18.2, "y": 0.1, "z": -2.5, "yaw": 1.57, "team": "blue"},
            {"x": 18.2, "y": 0.1, "z": -11.0, "yaw": 2.2, "team": "blue"},
        ],
        "hardpoints": [
            {"x": 0.0, "y": 1.44, "z": 0.0, "r": 4.2, "label": "Midtbroen"},
            {"x": 0.0, "y": 0.0, "z": -14.2, "r": 3.8, "label": "Nordre gang"},
            {"x": 0.0, "y": 0.0, "z": 14.2, "r": 3.8, "label": "Søndre gang"},
        ],
    }


MAPS: Dict[str, Dict[str, Any]] = {
    "sandstorm": _build_sandstorm(),
    "havn": _build_havn(),
    "campus": _build_campus(),
}


def ray_aabb_distance(
    ox: float,
    oy: float,
    oz: float,
    dx: float,
    dy: float,
    dz: float,
    min_x: float,
    min_y: float,
    min_z: float,
    max_x: float,
    max_y: float,
    max_z: float,
) -> Optional[float]:
    """Slab method ray-vs-AABB intersection returning closest distance >= 0 or None."""
    tmin = 0.0
    tmax = 1e9
    for o, d, bmin, bmax in (
        (ox, dx, min_x, max_x),
        (oy, dy, min_y, max_y),
        (oz, dz, min_z, max_z),
    ):
        if abs(d) < 1e-8:
            if o < bmin or o > bmax:
                return None
        else:
            inv = 1.0 / d
            t1 = (bmin - o) * inv
            t2 = (bmax - o) * inv
            if t1 > t2:
                t1, t2 = t2, t1
            tmin = max(tmin, t1)
            tmax = min(tmax, t2)
            if tmin > tmax:
                return None
    return tmin


def raycast_boxes(
    boxes: List[Dict[str, Any]],
    ox: float,
    oy: float,
    oz: float,
    dx: float,
    dy: float,
    dz: float,
    max_dist: float = 120.0,
) -> Optional[float]:
    """Return nearest hit distance against map boxes within max_dist, or None."""
    best: Optional[float] = None
    for b in boxes:
        hx = b["w"] * 0.5
        hz = b["d"] * 0.5
        d = ray_aabb_distance(
            ox,
            oy,
            oz,
            dx,
            dy,
            dz,
            b["x"] - hx,
            b["y"],
            b["z"] - hz,
            b["x"] + hx,
            b["y"] + b["h"],
            b["z"] + hz,
        )
        if d is not None and d <= max_dist and (best is None or d < best):
            best = d
    return best

