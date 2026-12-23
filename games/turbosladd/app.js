/**
 * Turbosladd - Top-down 2D Racing & Drifting Game Engine
 * Features:
 * - Single standardized high-performance drift car with custom paint
 * - Addictive, responsive drift physics: slide easily around every corner
 * - Counter-steering stabilization, tire smoke, rubber skid marks & drift turbo boost
 * - High-performance pre-rendered offscreen track caching for solid 60 FPS
 * - Multi-device synchronization over /api/turbosladd/sync and Party Lounge bridge
 * - Immediate camera centering with forward look-ahead
 * - Highly responsive keyboard controls (Arrows for P1 / Solo / Online, WASD for P2)
 * - Web Audio procedural sound synthesizer (engine rev, drift screech, turbo burst)
 */

(() => {
  "use strict";

  // =========================================================================
  // CONSTANTS & PALETTE
  // =========================================================================

  const PALETTE = [
    { color: "#ef4444", name: "Rød Turbo" },
    { color: "#38bdf8", name: "Blå Lyn" },
    { color: "#10b981", name: "Grønn Fart" },
    { color: "#fbbf24", name: "Gul Sol" },
    { color: "#a855f7", name: "Lilla Flamme" },
    { color: "#f97316", name: "Oransje Ild" },
    { color: "#ec4899", name: "Rosa Rakett" },
    { color: "#06b6d4", name: "Cyan Drifter" },
    { color: "#84cc16", name: "Lime Stunt" },
    { color: "#6366f1", name: "Indigo Nitro" },
    { color: "#e11d48", name: "Karmosin" },
    { color: "#14b8a6", name: "Teal Racer" },
    { color: "#d946ef", name: "Fuchsia" },
    { color: "#eab308", name: "Gull Pokal" },
    { color: "#3b82f6", name: "Kongeblå" },
    { color: "#22c55e", name: "Smaragd" },
  ];

  // Single Standardized Drift Car Spec: Responsive, realistic acceleration & drifty on ice
  const CAR_SPEC = {
    name: "Turbosladd GT",
    accel: 420, // Noticeably slower, heavier acceleration giving true momentum
    maxSpeed: 520,
    reverseSpeed: 180,
    turnSpeed: 3.8,
  };

  // =========================================================================
  // DIRT RALLY TRACK SYSTEM & PROCEDURAL GENERATOR
  // =========================================================================

  function createRallyRng(seed) {
    let s = (typeof seed === "number" ? seed : hashString(String(seed))) >>> 0;
    if (s === 0) s = 12345;
    return function() {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashString(str) {
    let hash = 5381;
    for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) + hash) + str.charCodeAt(i);
    }
    return hash >>> 0;
  }

  function evalSplinePoint(p0, p1, p2, p3, t) {
    const t2 = t * t;
    const t3 = t2 * t;
    return {
      x: 0.5 * (
        (2 * p1.x) +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3
      ),
      y: 0.5 * (
        (2 * p1.y) +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3
      ),
    };
  }

  function generateSmoothTrack(rawPoints, samplesPerSegment = 16) {
    const smoothPoints = [];
    const n = rawPoints.length;
    for (let i = 0; i < n; i++) {
      const p0 = rawPoints[(i - 1 + n) % n];
      const p1 = rawPoints[i];
      const p2 = rawPoints[(i + 1) % n];
      const p3 = rawPoints[(i + 2) % n];
      for (let s = 0; s < samplesPerSegment; s++) {
        const t = s / samplesPerSegment;
        smoothPoints.push(evalSplinePoint(p0, p1, p2, p3, t));
      }
    }
    return smoothPoints;
  }

  // Circuit 1: Grand Prix Skogsrally - Huge forest rally stage in 5000x3500 world with 2100px starting straight
  const RAW_GP_POINTS = [
    { x: 2000, y: 2900 }, // 0: Start / Finish line
    { x: 3100, y: 2900 }, // 1: Main straight blast
    { x: 3800, y: 2800 }, // 2: Turn 1 sweeper entry
    { x: 4350, y: 2500 }, // 3: Fast outer bend
    { x: 4550, y: 1950 }, // 4: High-speed curve
    { x: 4300, y: 1450 }, // 5: Chicane 1 entry
    { x: 4500, y: 1050 }, // 6: Chicane 1 flick
    { x: 4250, y: 650 },  // 7: Turn into north stretch
    { x: 3650, y: 450 },  // 8: North plateau straight
    { x: 3000, y: 450 },  // 9: Plateau continuation
    { x: 2450, y: 650 },  // 10: Hairpin 1 entry
    { x: 2250, y: 1050 }, // 11: Hairpin 1 apex
    { x: 2600, y: 1450 }, // 12: Infield drift loop entry
    { x: 3200, y: 1600 }, // 13: Infield drift sweep
    { x: 3450, y: 2050 }, // 14: Infield hairpin entry
    { x: 3100, y: 2250 }, // 15: Infield hairpin apex
    { x: 2350, y: 2150 }, // 16: Switchback straight
    { x: 1700, y: 2150 }, // 17: Valley chicane entry
    { x: 1400, y: 1800 }, // 18: Chicane apex
    { x: 1700, y: 1450 }, // 19: North-west sweep
    { x: 1600, y: 950 },  // 20: West hairpin 1
    { x: 1150, y: 750 },  // 21: Hairpin apex
    { x: 750, y: 950 },   // 22: Downhill esses 1
    { x: 950, y: 1400 },  // 23: Downhill esses 2
    { x: 600, y: 1750 },  // 24: Forest hook
    { x: 350, y: 2150 },  // 25: South-west hairpin entry
    { x: 350, y: 2650 },  // 26: South-west hairpin apex
    { x: 650, y: 2880 },  // 27: Final curve exit into runway
    { x: 1000, y: 2900 }, // 28: Start runway straight
    { x: 1500, y: 2900 }, // 29: Runway straight continuation to p0
  ];

  // Circuit 2: Fjordsvingen - Huge mountain drift track with cascading hairpins and switchbacks
  const RAW_FJORD_POINTS = [
    { x: 2000, y: 3000 }, // 0: Start / Finish line
    { x: 3100, y: 3000 }, // 1: Launch straight
    { x: 3850, y: 2950 }, // 2: High-speed right sweep
    { x: 4400, y: 2650 }, // 3: Canyon entrance
    { x: 4650, y: 2150 }, // 4: Mountain curve 1
    { x: 4350, y: 1750 }, // 5: Hairpin Tier 1 entry
    { x: 3700, y: 1850 }, // 6: Hairpin Tier 1 apex (drifting west)
    { x: 3000, y: 1950 }, // 7: Serpentine connector
    { x: 2400, y: 2250 }, // 8: Hairpin Tier 2 entry
    { x: 1850, y: 2450 }, // 9: Hairpin Tier 2 apex
    { x: 1350, y: 2200 }, // 10: Switchback left
    { x: 1000, y: 1750 }, // 11: Switchback right
    { x: 1350, y: 1300 }, // 12: Infield drift loop entry
    { x: 2100, y: 1300 }, // 13: Infield drift acceleration
    { x: 2900, y: 1300 }, // 14: Mid-mountain straight
    { x: 3750, y: 1250 }, // 15: Hairpin Tier 3 entry
    { x: 4400, y: 1100 }, // 16: Cliffside sweep
    { x: 4600, y: 650 },  // 17: North mountain peak turn
    { x: 4100, y: 400 },  // 18: Peak hairpin apex
    { x: 3300, y: 400 },  // 19: High altitude straight
    { x: 2500, y: 400 },  // 20: Alpine crest
    { x: 1800, y: 550 },  // 21: Downhill chicane 1
    { x: 1350, y: 750 },  // 22: Chicane flick
    { x: 800, y: 650 },   // 23: Waterfall hairpin entry
    { x: 400, y: 950 },   // 24: Waterfall hairpin apex
    { x: 400, y: 1450 },  // 25: Fjord descent
    { x: 650, y: 1900 },  // 26: Rocky valley curve
    { x: 350, y: 2350 },  // 27: Final hairpin entry
    { x: 400, y: 2800 },  // 28: Final hairpin apex
    { x: 750, y: 2980 },  // 29: Final turn exit into runway
    { x: 1100, y: 3000 }, // 30: Start runway straight
    { x: 1550, y: 3000 }, // 31: Runway straight continuation to p0
  ];

  // Circuit 3: Fjellpasset - Fast mountain rally pass with sharp corners, double apices and elevation switchbacks
  const RAW_FJELL_POINTS = [
    { x: 1900, y: 3050 }, // 0: Start / Finish line
    { x: 3000, y: 3050 }, // 1: Launch straight
    { x: 3750, y: 3000 }, // 2: Speed curve
    { x: 4350, y: 2800 }, // 3: 90-degree right 1
    { x: 4600, y: 2200 }, // 4: Ridge ascent
    { x: 4400, y: 1650 }, // 5: Sharp 90-degree left
    { x: 3850, y: 1550 }, // 6: Ridge straight
    { x: 3300, y: 1750 }, // 7: Double-apex bend 1
    { x: 2750, y: 1650 }, // 8: Double-apex bend 2
    { x: 2300, y: 1250 }, // 9: Uphill chicane
    { x: 2700, y: 850 },  // 10: Infield power bend
    { x: 3500, y: 850 },  // 11: High plateau straight
    { x: 4250, y: 800 },  // 12: Mountain hairpin entry
    { x: 4550, y: 450 },  // 13: Summit hairpin apex
    { x: 4100, y: 350 },  // 14: Summit exit
    { x: 3200, y: 350 },  // 15: North pass straight
    { x: 2200, y: 350 },  // 16: High speed pass
    { x: 1500, y: 450 },  // 17: Descent chicane entry
    { x: 1050, y: 700 },  // 18: Chicane apex
    { x: 1350, y: 1050 }, // 19: Valley hook
    { x: 1100, y: 1450 }, // 20: Technical S-turn 1
    { x: 650, y: 1650 },  // 21: Technical S-turn 2
    { x: 800, y: 2100 },  // 22: Forest switchback entry
    { x: 1350, y: 2250 }, // 23: Switchback hook
    { x: 1550, y: 2550 }, // 24: Infield return loop
    { x: 1100, y: 2750 }, // 25: Loop exit
    { x: 550, y: 2600 },  // 26: South hairpin entry
    { x: 350, y: 2850 },  // 27: South hairpin apex
    { x: 650, y: 3030 },  // 28: Exit into runway
    { x: 1000, y: 3050 }, // 29: Runway straight
    { x: 1450, y: 3050 }, // 30: Runway straight continuation to p0
  ];

  // Circuit 4: Canyon Rally - Vast canyon passes, tight chicanes and high-altitude hairpins
  const RAW_CANYON_POINTS = [
    { x: 1950, y: 3050 }, // 0: Start / Finish line
    { x: 3050, y: 3050 }, // 1: Launch straight
    { x: 3800, y: 3000 }, // 2: High-speed bend
    { x: 4450, y: 2750 }, // 3: Canyon entrance right
    { x: 4650, y: 2150 }, // 4: Wall ride curve
    { x: 4350, y: 1550 }, // 5: Hairpin 1 entry
    { x: 3750, y: 1450 }, // 6: Hairpin 1 apex
    { x: 3200, y: 1650 }, // 7: Infield sweep
    { x: 2650, y: 1850 }, // 8: Infield apex
    { x: 2100, y: 1750 }, // 9: Infield exit
    { x: 1650, y: 1350 }, // 10: Chicane entry
    { x: 2050, y: 1050 }, // 11: Chicane flick
    { x: 2650, y: 950 },  // 12: Plateau straight
    { x: 3450, y: 950 },  // 13: Plateau blast
    { x: 4250, y: 750 },  // 14: North canyon hairpin entry
    { x: 4450, y: 400 },  // 15: North canyon hairpin apex
    { x: 3900, y: 350 },  // 16: Summit pass
    { x: 3000, y: 350 },  // 17: North straight
    { x: 2000, y: 350 },  // 18: North descent
    { x: 1250, y: 450 },  // 19: Hairpin 3 entry
    { x: 750, y: 650 },   // 20: Hairpin 3 apex
    { x: 450, y: 1050 },  // 21: Waterfall curve
    { x: 650, y: 1550 },  // 22: River bend
    { x: 1150, y: 1750 }, // 23: S-curve entry
    { x: 950, y: 2150 },  // 24: S-curve flick
    { x: 550, y: 2450 },  // 25: Hairpin 4 entry
    { x: 350, y: 2800 },  // 26: Hairpin 4 apex
    { x: 650, y: 3020 },  // 27: Exit into runway
    { x: 1050, y: 3050 }, // 28: Runway straight
    { x: 1500, y: 3050 }, // 29: Runway straight continuation to p0
  ];

  const RALLY_ARCHETYPES = [
    RAW_GP_POINTS,
    RAW_FJORD_POINTS,
    RAW_FJELL_POINTS,
    RAW_CANYON_POINTS,
  ];

  function generateRallyRawPoints(seed, worldW = 5000, worldH = 3500) {
    const rng = createRallyRng(seed);
    const archIdx = Math.floor(rng() * RALLY_ARCHETYPES.length);
    const base = RALLY_ARCHETYPES[archIdx];
    const n = base.length;

    return base.map((p, idx) => {
      // Keep straightaway runway points aligned along the start straight
      const isRunway = (idx === 0 || idx === 1 || idx >= n - 2);
      if (isRunway) {
        return { x: p.x, y: p.y };
      }
      const jx = (rng() - 0.5) * 140;
      const jy = (rng() - 0.5) * 140;
      return {
        x: Math.round(Math.max(300, Math.min(worldW - 300, p.x + jx))),
        y: Math.round(Math.max(300, Math.min(worldH - 300, p.y + jy))),
      };
    });
  }

  function generateTrackScenery(track) {
    const rng = createRallyRng(typeof track.seed === "number" ? track.seed : 4281);
    const pts = track.points;
    const rw = track.roadWidth;
    const offroadW = track.offroadWidth || 24;
    const wallDist = (rw * 0.5) + offroadW; // 94px
    const trees = [];
    const rocks = [];

    // 1. Roadside trees & boulders (Strictly outside timber barrier walls)
    for (let i = 0; i < pts.length; i += 6) {
      const p1 = pts[i];
      const p2 = pts[(i + 1) % pts.length];
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;

      for (const side of [-1, 1]) {
        const roll = rng();
        if (roll < 0.28) {
          // Large overhanging pine tree whose canopy reaches over the timber wall above the dirt road
          const dist = wallDist + 16 + rng() * 24;
          const size = 100 + Math.floor(rng() * 32);
          trees.push({
            x: Math.round(p1.x + nx * side * dist),
            y: Math.round(p1.y + ny * side * dist),
            tile: rng() > 0.5 ? 1 : 0,
            size,
            overhang: true,
          });
        } else if (roll < 0.58) {
          // Roadside forest pine tree
          const dist = wallDist + 40 + rng() * 100;
          const size = 80 + Math.floor(rng() * 40);
          trees.push({
            x: Math.round(p1.x + nx * side * dist),
            y: Math.round(p1.y + ny * side * dist),
            tile: rng() > 0.5 ? 1 : 0,
            size,
            overhang: false,
          });
        } else if (roll < 0.78) {
          // Roadside boulder / mossy rock outside the timber barrier
          const dist = wallDist + 16 + rng() * 32;
          const size = 34 + Math.floor(rng() * 24);
          rocks.push({
            x: Math.round(p1.x + nx * side * dist),
            y: Math.round(p1.y + ny * side * dist),
            tile: rng() > 0.4 ? 1 : 0,
            size,
          });
        }
      }
    }

    // 2. Wilderness background forest groves (outer boundary wilderness and deeper infield)
    for (let x = 60; x < (track.worldWidth || 5000) - 60; x += 150) {
      for (let y = 60; y < (track.worldHeight || 3500) - 60; y += 150) {
        const rx = x + (rng() - 0.5) * 80;
        const ry = y + (rng() - 0.5) * 80;
        let minDist = Infinity;
        for (let i = 0; i < pts.length; i += 4) {
          const d = Math.hypot(rx - pts[i].x, ry - pts[i].y);
          if (d < minDist) minDist = d;
        }

        if (minDist > wallDist + 55 && minDist < 700) {
          if (rng() > 0.25) {
            trees.push({
              x: Math.round(rx),
              y: Math.round(ry),
              tile: rng() > 0.5 ? 1 : 0,
              size: 72 + Math.floor(rng() * 44),
              overhang: false,
            });
          } else {
            rocks.push({
              x: Math.round(rx),
              y: Math.round(ry),
              tile: rng() > 0.4 ? 1 : 0,
              size: 32 + Math.floor(rng() * 24),
            });
          }
        }
      }
    }

    return { trees, rocks };
  }

  function createRallyTrack(id, name, rawPoints, seed = 12345, roadWidth = 140, offroadWidth = 24) {
    const smoothPoints = generateSmoothTrack(rawPoints, 16);
    const track = {
      id,
      name,
      seed,
      worldWidth: 5000,
      worldHeight: 3500,
      roadWidth,
      offroadWidth,
      rawPoints,
      points: smoothPoints,
      checkpoints: rawPoints,
      totalPoints: smoothPoints.length,
    };
    track.scenery = generateTrackScenery(track);
    return track;
  }

  const TRACK_PRESETS = {
    rally_random: { name: "Tilfeldig Rallyetappe", seed: null, type: "random" },
    grand_prix: { name: "Skogsrally Grand Prix", seed: 4281, type: "gp" },
    fjord_drift: { name: "Fjordsvingen Rally", seed: 7719, type: "fjord" },
    fjellpasset: { name: "Fjellpasset Rally", seed: 9942, type: "fjell" },
    // Compatibility aliases
    f1_random: { name: "Tilfeldig Rallyetappe", seed: null, type: "random" },
    f1_gp_classic: { name: "Skogsrally Grand Prix", seed: 4281, type: "gp" },
    f1_fjordsvingen: { name: "Fjordsvingen Rally", seed: 7719, type: "fjord" },
    f1_monza: { name: "Skogsrally Grand Prix", seed: 4281, type: "gp" },
    f1_silverstone: { name: "Fjellpasset Rally", seed: 9942, type: "fjell" },
    f1_spa: { name: "Fjordsvingen Rally", seed: 7719, type: "fjord" },
    f1_redbull: { name: "Fjellpasset Rally", seed: 9942, type: "fjell" },
    f1_suzuka: { name: "Fjordsvingen Rally", seed: 7719, type: "fjord" },
  };

  const trackCache = {};

  function getTrack(trackId, seed = null) {
    const tid = TRACK_PRESETS[trackId] ? trackId : "rally_random";
    const preset = TRACK_PRESETS[tid] || TRACK_PRESETS.rally_random;
    const finalSeed = (preset.type === "random" && seed) ? seed : (preset.seed || seed || 42819);
    const cacheKey = `${tid}_${finalSeed}`;

    if (!trackCache[cacheKey]) {
      let rawPoints;
      if (preset.type === "random") {
        rawPoints = generateRallyRawPoints(finalSeed);
      } else if (preset.type === "fjord") {
        rawPoints = RAW_FJORD_POINTS;
      } else if (preset.type === "fjell") {
        rawPoints = RAW_FJELL_POINTS;
      } else {
        rawPoints = RAW_GP_POINTS;
      }
      trackCache[cacheKey] = createRallyTrack(tid, preset.name, rawPoints, finalSeed, 140, 24);
    }
    return trackCache[cacheKey];
  }

  const TRACKS = new Proxy({}, {
    get: (target, prop) => getTrack(prop, state.trackSeed)
  });

  // Starting grid slots on the spacious dirt start straightaway (1–16 players)
  // Generous spacing between starting blocks so cars have plenty of room
  function getStartGridSlots(track, count = 16) {
    const p0 = track.rawPoints[0];
    const p1 = track.rawPoints[1];
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const len = Math.hypot(dx, dy) || 1;
    const forwardX = dx / len;
    const forwardY = dy / len;
    const rightX = -forwardY;
    const rightY = forwardX;
    const angle = Math.atan2(dy, dx);

    const slots = [];
    for (let i = 0; i < count; i++) {
      const row = Math.floor(i / 2);
      const side = (i % 2 === 0) ? -1 : 1;
      const distBack = 70 + row * 95;
      const lateralOffset = side * 36;

      slots.push({
        x: p0.x - forwardX * distBack + rightX * lateralOffset,
        y: p0.y - forwardY * distBack + rightY * lateralOffset,
        angle: angle,
      });
    }
    return slots;
  }

  // =========================================================================
  // APP STATE
  // =========================================================================

  const state = {
    mode: "online", // "online" | "solo" | "splitscreen"
    driverName: localStorage.getItem("ts_driver_name") || "Sjåfør 1",
    driverColor: localStorage.getItem("ts_driver_color") || PALETTE[0].color,
    driverBodyId: 1,
    driverWheelId: parseInt(localStorage.getItem("ts_driver_wheel_id") || "1", 10),
    driverAccessories: JSON.parse(localStorage.getItem("ts_driver_accessories") || "[]"),
    driverAvatar: "",

    roomCode: "",
    playerId: "",
    hostToken: "",
    isHost: false,
    trackId: "rally_random",
    trackSeed: Math.floor(Math.random() * 90000) + 10000,
    laps: 3,
    maxPlayers: 16,

    roomStatus: "lobby", // "lobby" | "countdown" | "racing" | "finished"
    isGaragePhase: false,
    players: [],

    myCar: {
      x: 1200,
      y: 1500,
      angle: 0,
      vx: 0,
      vy: 0,
      speed: 0,
      accelInput: 0,
      brakeInput: 0,
      steerInput: 0,
      isDrifting: false,
      driftAngle: 0,
      driftBoostCharge: 0,
      turboTimer: 0,
      lap: 1,
      checkpoint: 0,
      finished: false,
      isReady: false,
      finishTime: 0,
      bestLap: 0,
      lapStartTime: 0,
      raceStartTime: 0,
      bodyId: 1,
      wheelId: parseInt(localStorage.getItem("ts_driver_wheel_id") || "1", 10),
      accessories: JSON.parse(localStorage.getItem("ts_driver_accessories") || "[]"),
      color: "#ef4444",
    },

    // Solo Car Customizer state
    soloBodyId: 1,
    soloWheelId: 1,
    soloAccessories: [],
    soloColor: localStorage.getItem("ts_driver_color") || PALETTE[0].color,

    // Splitscreen 2-Player Local State
    splitP1: {
      name: "Spiller 1",
      color: "#f97316",
      bodyId: 1,
      wheelId: 1,
      accessories: [],
    },
    splitP2: {
      name: "Spiller 2",
      color: "#06b6d4",
      bodyId: 1,
      wheelId: 2,
      accessories: [],
    },
    splitLaps: 3,
    car1: null,
    car2: null,
    cam1: { x: 2000, y: 2900, zoom: 1.15 },
    cam2: { x: 2000, y: 2900, zoom: 1.15 },
    keysP1: { up: false, down: false, left: false, right: false },
    keysP2: { up: false, down: false, left: false, right: false },
    splitFinishTimeout: null,
    soloFinishTimer: null,

    opponentCars: {},
    camera: { x: 2000, y: 2900, zoom: 2.75 },
    skidmarks: [],
    particles: [],

    keys: { up: false, down: false, left: false, right: false },
    phoneConnected: false,
    phoneInput: null,
    phonePollTimer: null,

    animFrameId: null,
    syncTimerId: null,
    lobbyPollTimerId: null,

    soundEnabled: localStorage.getItem("ts_sound") !== "false",
    audioCtx: null,
    engineOsc: null,
    engineGain: null,
  };

  // =========================================================================
  // DOM REFERENCES
  // =========================================================================

  const el = {
    // Header
    btnHeaderBack: document.getElementById("btnHeaderBack"),
    backBtnText: document.getElementById("backBtnText"),
    btnAudioToggle: document.getElementById("btnAudioToggle"),
    iconSoundOn: document.getElementById("iconSoundOn"),
    iconSoundOff: document.getElementById("iconSoundOff"),
    btnHeaderLeave: document.getElementById("btnHeaderLeave"),

    // Views
    viewLobby: document.getElementById("viewLobby"),
    viewGame: document.getElementById("viewGame"),
    viewRoom: document.getElementById("viewRoom"),

    // Lobby Tabs & Panels
    tabOnline: document.getElementById("tabOnline"),
    tabSolo: document.getElementById("tabSolo"),
    tabSplitscreen: document.getElementById("tabSplitscreen"),
    panelOnline: document.getElementById("panelOnline"),
    panelSolo: document.getElementById("panelSolo"),
    panelSplitscreen: document.getElementById("panelSplitscreen"),
    btnGoToOnlineTab: document.getElementById("btnGoToOnlineTab"),

    inputHostName: document.getElementById("inputHostName"),
    inputJoinName: document.getElementById("inputJoinName"),
    inputRoomCode: document.getElementById("inputRoomCode"),
    btnCreateRace: document.getElementById("btnCreateRace"),
    btnJoinRace: document.getElementById("btnJoinRace"),

    // Solo Setup & Customizer
    selectSoloTrack: document.getElementById("selectSoloTrack"),
    btnRegenSoloTrack: document.getElementById("btnRegenSoloTrack"),
    controlSoloLaps: document.getElementById("controlSoloLaps"),
    btnStartSolo: document.getElementById("btnStartSolo"),
    soloCarPreviewCanvas: document.getElementById("soloCarPreviewCanvas"),
    soloBodyOptions: document.getElementById("soloBodyOptions"),
    soloWheelOptions: document.getElementById("soloWheelOptions"),
    soloColorSwatches: document.getElementById("soloColorSwatches"),
    soloColorPicker: document.getElementById("soloColorPicker"),
    soloColorName: document.getElementById("soloColorName"),

    // Splitscreen Local 2-Player Controls & Customizers
    inputSplitP1Name: document.getElementById("inputSplitP1Name"),
    inputSplitP2Name: document.getElementById("inputSplitP2Name"),
    splitP1CarPreviewCanvas: document.getElementById("splitP1CarPreviewCanvas"),
    splitP1BodyOptions: document.getElementById("splitP1BodyOptions"),
    splitP1WheelOptions: document.getElementById("splitP1WheelOptions"),
    splitP1Colors: document.getElementById("splitP1Colors"),
    splitP1ColorPicker: document.getElementById("splitP1ColorPicker"),

    splitP2CarPreviewCanvas: document.getElementById("splitP2CarPreviewCanvas"),
    splitP2BodyOptions: document.getElementById("splitP2BodyOptions"),
    splitP2WheelOptions: document.getElementById("splitP2WheelOptions"),
    splitP2Colors: document.getElementById("splitP2Colors"),
    splitP2ColorPicker: document.getElementById("splitP2ColorPicker"),

    selectSplitTrack: document.getElementById("selectSplitTrack"),
    btnRegenSplitTrack: document.getElementById("btnRegenSplitTrack"),
    controlSplitLaps: document.getElementById("controlSplitLaps"),
    btnStartSplitscreen: document.getElementById("btnStartSplitscreen"),

    // Pre-race Room Lounge / Garasje (viewRoom)
    displayRoomCode: document.getElementById("displayRoomCode"),
    btnCopyRoomCode: document.getElementById("btnCopyRoomCode"),
    btnCopyCode: document.getElementById("btnCopyRoomCode"),
    displayTrackName: document.getElementById("displayTrackName"),
    displayLapsCount: document.getElementById("displayLapsCount"),
    loungeTrackName: document.getElementById("displayTrackName"),
    loungeLapsBadge: document.getElementById("displayLapsCount"),
    loungeCarPreviewCanvas: document.getElementById("loungeCarPreviewCanvas"),
    loungeBodyOptions: document.getElementById("loungeBodyOptions"),
    loungeWheelOptions: document.getElementById("loungeWheelOptions"),
    loungeColorSwatches: document.getElementById("loungeColorSwatches"),
    loungeColorPalette: document.getElementById("loungeColorSwatches"),
    loungeColorPicker: document.getElementById("loungeColorPicker"),
    loungeColorNameDisplay: document.getElementById("loungeColorNameDisplay"),
    loungeCarColorName: document.getElementById("loungeColorNameDisplay"),
    loungeHostSettingsCard: document.getElementById("loungeHostSettingsCard"),
    selectLoungeTrack: document.getElementById("selectLoungeTrack"),
    loungeSelectTrack: document.getElementById("selectLoungeTrack"),
    controlLoungeLaps: document.getElementById("controlLoungeLaps"),
    loungeControlLaps: document.getElementById("controlLoungeLaps"),
    racersGrid: document.getElementById("racersGrid"),
    racersCountBadge: document.getElementById("racersCountBadge"),
    btnHostStartRace: document.getElementById("btnHostStartRace"),
    btnToggleReady: document.getElementById("btnToggleReady"),
    btnLeaveLobbyRoom: document.getElementById("btnLeaveLobbyRoom"),

    // Profile elements
    onlineAvatarPreview: document.getElementById("onlineAvatarPreview"),
    carPreviewCanvas: document.getElementById("carPreviewCanvas"),
    carColorNameDisplay: document.getElementById("carColorNameDisplay"),
    cpwQuickColors: document.getElementById("cpwQuickColors"),

    // Race In-Game
    raceCanvas: document.getElementById("raceCanvas"),
    minimapCanvas: document.getElementById("minimapCanvas"),
    hudPosNum: document.getElementById("hudPosNum"),
    hudPosSuffix: document.getElementById("hudPosSuffix"),
    hudLapText: document.getElementById("hudLapText"),
    driftMeterWrap: document.getElementById("driftMeterWrap"),
    driftMeterBar: document.getElementById("driftMeterBar"),
    driftMeterLabel: document.getElementById("driftMeterLabel"),
    hudCurrentTime: document.getElementById("hudCurrentTime"),
    hudBestLap: document.getElementById("hudBestLap"),
    hudSpeedNum: document.getElementById("hudSpeedNum"),
    countdownOverlay: document.getElementById("countdownOverlay"),
    countdownText: document.getElementById("countdownText"),

    // Podium Modal
    modalPodium: document.getElementById("modalPodium"),
    podiumTitle: document.getElementById("podiumTitle"),
    podiumDesc: document.getElementById("podiumDesc"),
    podiumStandings: document.getElementById("podiumStandings"),
    btnPodiumReturnLobby: document.getElementById("btnPodiumReturnLobby"),

    // In-game Garage Modal (Single / Online)
    inGameGarage: document.getElementById("inGameGarage"),
    inGameRoomCodePill: document.getElementById("inGameRoomCodePill"),
    inGameRoomCodeText: document.getElementById("inGameRoomCodeText"),
    inGameCarPreviewCanvas: document.getElementById("inGameCarPreviewCanvas"),
    btnInGameWheelPrev: document.getElementById("btnInGameWheelPrev"),
    btnInGameWheelNext: document.getElementById("btnInGameWheelNext"),
    inGameAccessoriesGrid: document.getElementById("inGameAccessoriesGrid"),
    btnInGameRandomize: document.getElementById("btnInGameRandomize"),
    btnInGameReady: document.getElementById("btnInGameReady"),

    // In-game Splitscreen Garage Modal
    inGameSplitGarage: document.getElementById("inGameSplitGarage"),
    splitP1GarageName: document.getElementById("splitP1GarageName"),
    splitP2GarageName: document.getElementById("splitP2GarageName"),
    btnSplitP1WheelPrev: document.getElementById("btnSplitP1WheelPrev"),
    btnSplitP1WheelNext: document.getElementById("btnSplitP1WheelNext"),
    splitP1AccessoriesGrid: document.getElementById("splitP1AccessoriesGrid"),
    splitP1CarPreviewCanvas: document.getElementById("splitP1CarPreviewCanvas"),
    btnSplitP1Ready: document.getElementById("btnSplitP1Ready"),

    btnSplitP2WheelPrev: document.getElementById("btnSplitP2WheelPrev"),
    btnSplitP2WheelNext: document.getElementById("btnSplitP2WheelNext"),
    splitP2AccessoriesGrid: document.getElementById("splitP2AccessoriesGrid"),
    splitP2CarPreviewCanvas: document.getElementById("splitP2CarPreviewCanvas"),
    btnSplitP2Ready: document.getElementById("btnSplitP2Ready"),

    // In-game Standby Banner
    inGameStandbyBanner: document.getElementById("inGameStandbyBanner"),
    standbyWaitingText: document.getElementById("standbyWaitingText"),
    standbyReadyCount: document.getElementById("standbyReadyCount"),
    btnReopenGarage: document.getElementById("btnReopenGarage"),
    btnHostForceStart: document.getElementById("btnHostForceStart"),
  };

  // =========================================================================
  // AUDIO SYNTHESIZER
  // =========================================================================

  function initAudio() {
    if (!state.audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      state.audioCtx = new AudioCtx();
    }
  }

  function startEngineSound() {
    if (!state.soundEnabled) return;
    try {
      initAudio();
      if (!state.audioCtx) return;
      if (state.audioCtx.state === "suspended") state.audioCtx.resume();
      if (state.engineOsc) return;

      const osc = state.audioCtx.createOscillator();
      const gain = state.audioCtx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(55, state.audioCtx.currentTime);
      gain.gain.setValueAtTime(0.04, state.audioCtx.currentTime);

      osc.connect(gain);
      gain.connect(state.audioCtx.destination);
      osc.start();

      state.engineOsc = osc;
      state.engineGain = gain;
    } catch (e) {}
  }

  function stopEngineSound() {
    if (state.engineOsc) {
      try {
        state.engineOsc.stop();
        state.engineOsc.disconnect();
      } catch (e) {}
      state.engineOsc = null;
      state.engineGain = null;
    }
  }

  function updateEngineAudio(speed, throttle) {
    if (!state.engineOsc || !state.audioCtx) return;
    try {
      const targetFreq = 55 + (speed * 0.45) + (throttle * 30);
      state.engineOsc.frequency.setTargetAtTime(targetFreq, state.audioCtx.currentTime, 0.05);
      const targetVol = state.soundEnabled ? (0.03 + (speed / 500) * 0.05 + throttle * 0.03) : 0;
      state.engineGain.gain.setTargetAtTime(targetVol, state.audioCtx.currentTime, 0.05);
    } catch (e) {}
  }

  function playTone(freq, dur, type = "triangle", vol = 0.25) {
    if (!state.soundEnabled) return;
    try {
      initAudio();
      if (!state.audioCtx) return;
      if (state.audioCtx.state === "suspended") state.audioCtx.resume();
      const osc = state.audioCtx.createOscillator();
      const gain = state.audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, state.audioCtx.currentTime);
      gain.gain.setValueAtTime(vol, state.audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, state.audioCtx.currentTime + dur);
      osc.connect(gain);
      gain.connect(state.audioCtx.destination);
      osc.start();
      osc.stop(state.audioCtx.currentTime + dur);
    } catch (e) {}
  }

  function playDriftChirp() {
    if (!state.soundEnabled) return;
    try {
      initAudio();
      if (!state.audioCtx) return;
      const now = state.audioCtx.currentTime;
      const osc = state.audioCtx.createOscillator();
      const gain = state.audioCtx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(220 + Math.random() * 80, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.12);
      gain.gain.setValueAtTime(0.055, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain);
      gain.connect(state.audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    } catch (e) {}
  }

  function playBoostSound() {
    if (!state.soundEnabled) return;
    try {
      initAudio();
      if (!state.audioCtx) return;
      if (state.audioCtx.state === "suspended") state.audioCtx.resume();
      const now = state.audioCtx.currentTime;

      // Rocket whoosh tone (rising sawtooth ramp)
      const osc1 = state.audioCtx.createOscillator();
      const gain1 = state.audioCtx.createGain();
      osc1.type = "sawtooth";
      osc1.frequency.setValueAtTime(260, now);
      osc1.frequency.exponentialRampToValueAtTime(740, now + 0.22);
      gain1.gain.setValueAtTime(0.22, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc1.connect(gain1);
      gain1.connect(state.audioCtx.destination);
      osc1.start(now);
      osc1.stop(now + 0.3);

      // Bright harmonic chime (high triangle)
      const osc2 = state.audioCtx.createOscillator();
      const gain2 = state.audioCtx.createGain();
      osc2.type = "triangle";
      osc2.frequency.setValueAtTime(587.33, now + 0.04);
      osc2.frequency.exponentialRampToValueAtTime(1174.66, now + 0.24);
      gain2.gain.setValueAtTime(0.20, now + 0.04);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
      osc2.connect(gain2);
      gain2.connect(state.audioCtx.destination);
      osc2.start(now + 0.04);
      osc2.stop(now + 0.32);
    } catch (e) {}
  }

  let lastKerbTick = 0;
  function playKerbRumble() {
    if (!state.soundEnabled) return;
    const now = performance.now();
    if (now - lastKerbTick < 70) return;
    lastKerbTick = now;
    playTone(105 + Math.random() * 25, 0.04, "square", 0.07);
  }

  // =========================================================================
  // VIEW NAVIGATION
  // =========================================================================

  function showView(viewName) {
    if (el.viewLobby) el.viewLobby.classList.add("hidden");
    if (el.viewGame) {
      el.viewGame.classList.add("hidden");
      el.viewGame.classList.remove("splitscreen-active");
    }
    if (el.viewRoom) el.viewRoom.classList.add("hidden");

    if (viewName === "game") {
      if (el.viewGame) {
        el.viewGame.classList.remove("hidden");
        if (state.mode === "splitscreen") {
          el.viewGame.classList.add("splitscreen-active");
        } else {
          el.viewGame.classList.remove("splitscreen-active");
        }
      }
      // Only keep 1 leave button in race: hide left back button
      if (el.btnHeaderBack) el.btnHeaderBack.classList.add("hidden");
      if (el.btnHeaderLeave) {
        el.btnHeaderLeave.classList.remove("hidden");
        el.btnHeaderLeave.textContent = "Forlat løp";
      }
      resizeCanvas();
      startEngineSound();
    } else if (viewName === "room") {
      if (el.viewRoom) el.viewRoom.classList.remove("hidden");
      if (el.btnHeaderBack) {
        el.btnHeaderBack.classList.remove("hidden");
        el.btnHeaderBack.href = state.roomCode ? `/party/?room=${encodeURIComponent(state.roomCode)}` : "/";
      }
      if (el.backBtnText) el.backBtnText.textContent = state.roomCode ? "Lounge" : "Hub";
      if (el.btnHeaderLeave) el.btnHeaderLeave.classList.add("hidden");
      stopEngineSound();
      stopSimulation();
      stopRoomSync();
    } else {
      // Main Turbosladd Lobby
      if (el.viewLobby) el.viewLobby.classList.remove("hidden");
      if (el.btnHeaderBack) {
        el.btnHeaderBack.classList.remove("hidden");
        el.btnHeaderBack.href = "/";
      }
      if (el.backBtnText) el.backBtnText.textContent = "Hub";
      if (el.btnHeaderLeave) el.btnHeaderLeave.classList.add("hidden");
      stopEngineSound();
      stopSimulation();
      stopRoomSync();
      stopLobbyPolling();
    }
  }

  // =========================================================================
  // CAR MODEL SPRITES, WHEELS, ACCESSORIES & DYNAMIC COLOR TINTING
  // =========================================================================

  const WHEEL_DEFS = [
    { id: 1, name: "Stålfelger", file: "/turbosladd/assets/wheels/wheels_0001.png" },
    { id: 2, name: "Sportsfelger", file: "/turbosladd/assets/wheels/wheels_0002.png" },
    { id: 3, name: "Rallyfelger", file: "/turbosladd/assets/wheels/wheels_0003.png" },
    { id: 4, name: "Turbinfelger", file: "/turbosladd/assets/wheels/wheels_0004.png" },
    { id: 5, name: "Stjernefelger", file: "/turbosladd/assets/wheels/wheels_0005.png" },
    { id: 6, name: "Racingfelger", file: "/turbosladd/assets/wheels/wheels_0006.png" },
  ];

  const ACCESSORY_DEFS = [
    { id: 1, file: "/turbosladd/assets/accessories/accesory_0001.png" },
    { id: 2, file: "/turbosladd/assets/accessories/accesory_0002.png" },
    { id: 3, file: "/turbosladd/assets/accessories/accesory_0003.png" },
    { id: 4, file: "/turbosladd/assets/accessories/accesory_0004.png" },
    { id: 5, file: "/turbosladd/assets/accessories/accesory_0005.png" },
  ];

  const bodyImage = new Image();
  bodyImage.src = "/turbosladd/assets/body.png";
  bodyImage.onload = () => {
    tintedBodyCache.clear();
    compositeCarCache.clear();
    refreshAllCustomizers();
  };

  const wheelImages = {};
  for (let i = 1; i <= 6; i++) {
    const wImg = new Image();
    wImg.src = `/turbosladd/assets/wheels/wheels_000${i}.png`;
    wImg.onload = () => {
      compositeCarCache.clear();
      refreshAllCustomizers();
    };
    wheelImages[i] = wImg;
  }

  const accessoryImages = {};
  ACCESSORY_DEFS.forEach(acc => {
    const aImg = new Image();
    aImg.src = acc.file;
    aImg.onload = () => {
      compositeCarCache.clear();
      refreshAllCustomizers();
    };
    accessoryImages[acc.id] = aImg;
  });

  const tintedBodyCache = new Map();
  const compositeCarCache = new Map();

  function hexToRgb(hex) {
    if (!hex) return { r: 56, g: 189, b: 248 };
    let c = String(hex).replace("#", "");
    if (c.length === 3) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
    const num = parseInt(c, 16);
    if (isNaN(num)) return { r: 56, g: 189, b: 248 };
    return {
      r: (num >> 16) & 255,
      g: (num >> 8) & 255,
      b: num & 255,
    };
  }

  function normalizeAccessories(accs) {
    if (!accs) return [];
    if (typeof accs === "string") {
      accs = accs.split(",").map(x => parseInt(x.trim(), 10)).filter(x => !isNaN(x));
    }
    if (!Array.isArray(accs)) return [];
    return Array.from(new Set(accs.map(x => parseInt(x, 10)).filter(x => x >= 1 && x <= 5))).sort((a, b) => a - b);
  }

  function getTintedBodyCanvas(hex) {
    const safeHex = (hex || "#ef4444").toLowerCase();
    const cacheKey = safeHex;
    if (tintedBodyCache.has(cacheKey)) {
      return tintedBodyCache.get(cacheKey);
    }
    if (!bodyImage || !bodyImage.complete || bodyImage.naturalWidth === 0) return null;

    const w = 64;
    const h = 64;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bodyImage, 0, 0, w, h);

    try {
      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;
      const target = hexToRgb(safeHex);

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const a = data[i + 3];

        if (a < 20) continue;

        // Black outlines remain crisp black
        if (r < 25 && g < 25 && b < 25) continue;

        // Yellow headlights remain yellow
        if (r > 200 && g > 200 && b < 60) continue;

        // Cockpit / windshield glass (blueish tinted glass)
        if (b > r + 6 && b > g) continue;

        // Greyscale car body: tint to chosen character color with shading intact
        if (Math.abs(r - g) <= 12 && Math.abs(g - b) <= 12) {
          const lum = (r + g + b) / (3.0 * 255.0);
          data[i] = Math.min(255, Math.round(target.r * lum * 1.15));
          data[i + 1] = Math.min(255, Math.round(target.g * lum * 1.15));
          data[i + 2] = Math.min(255, Math.round(target.b * lum * 1.15));
        }
      }

      ctx.putImageData(imgData, 0, 0);
      tintedBodyCache.set(cacheKey, canvas);
      return canvas;
    } catch (e) {
      return canvas;
    }
  }

  function getCompositeCarCanvas(wheelId = 1, accessories = [], colorHex = "#ef4444") {
    // Handle flexible arguments: (wheelId, accessories, colorHex) or legacy signatures
    let actualWheel = wheelId;
    let actualAccs = accessories;
    let actualHex = colorHex;

    if (typeof actualAccs === "string" && !colorHex) {
      actualHex = actualAccs;
      actualAccs = [];
    } else if (typeof actualAccs === "number") {
      actualWheel = actualAccs;
      actualAccs = [];
      actualHex = arguments[2] || "#ef4444";
    }

    const wId = Math.max(1, Math.min(6, parseInt(actualWheel, 10) || 1));
    const normAccs = normalizeAccessories(actualAccs);
    const hex = (actualHex || "#ef4444").toLowerCase();
    const cacheKey = `${wId}_${normAccs.join("-")}_${hex}`;

    if (compositeCarCache.has(cacheKey)) {
      return compositeCarCache.get(cacheKey);
    }

    const wheelImg = wheelImages[wId];
    if (!bodyImage || !bodyImage.complete || bodyImage.naturalWidth === 0) return null;

    const w = 64;
    const h = 64;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");

    // 1. Draw wheels underneath
    if (wheelImg && wheelImg.complete && wheelImg.naturalWidth > 0) {
      ctx.drawImage(wheelImg, 0, 0, w, h);
    }

    // 2. Draw tinted body on top
    const tintedBody = getTintedBodyCanvas(hex);
    if (tintedBody) {
      ctx.drawImage(tintedBody, 0, 0, w, h);
    } else {
      ctx.drawImage(bodyImage, 0, 0, w, h);
    }

    // 3. Draw active accessories on top (in aesthetic layering order)
    const renderOrder = [4, 3, 1, 2, 5];
    for (const accId of renderOrder) {
      if (normAccs.includes(accId)) {
        const aImg = accessoryImages[accId];
        if (aImg && aImg.complete && aImg.naturalWidth > 0) {
          ctx.drawImage(aImg, 0, 0, w, h);
        }
      }
    }

    compositeCarCache.set(cacheKey, canvas);
    return canvas;
  }

  function getTintedCarCanvas(colorHex) {
    return getCompositeCarCanvas(state.driverWheelId || 1, state.driverAccessories || [], colorHex);
  }

  function drawCarPreviewOnCanvas(canvas, wheelId = 1, accessories = [], color = "#ef4444") {
    if (!canvas) return;

    let actualWheel = wheelId;
    let actualAccs = accessories;
    let actualColor = color;

    if (typeof actualAccs === "number" && typeof color === "string") {
      actualWheel = actualAccs;
      actualAccs = [];
      actualColor = arguments[3] || "#ef4444";
    } else if (typeof actualAccs === "string") {
      actualColor = actualAccs;
      actualAccs = [];
    }

    const ctx = canvas.getContext("2d");
    const cw = canvas.width;
    const ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    // Subtle background grid
    ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
    ctx.lineWidth = 1;
    const step = 12;
    for (let x = 0; x < cw; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, ch);
      ctx.stroke();
    }
    for (let y = 0; y < ch; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(cw, y);
      ctx.stroke();
    }

    // Ground shadow
    ctx.save();
    ctx.translate(cw / 2, ch / 2 + 3);
    ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
    ctx.beginPath();
    ctx.ellipse(0, 0, 20, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Composite car sprite (facing UP)
    const sprite = getCompositeCarCanvas(actualWheel, actualAccs, actualColor);
    if (sprite) {
      ctx.imageSmoothingEnabled = false;
      ctx.save();
      ctx.translate(cw / 2, ch / 2);
      ctx.drawImage(sprite, -32, -32, 64, 64);
      ctx.restore();
    } else {
      ctx.save();
      ctx.translate(cw / 2, ch / 2);
      ctx.fillStyle = actualColor || "#ef4444";
      ctx.beginPath();
      ctx.roundRect(-14, -22, 28, 44, 4);
      ctx.fill();
      ctx.restore();
    }
  }

  // =========================================================================
  // DIRT RALLY TILESET & SPRITE ASSETS (Trees & Rocks)
  // =========================================================================

  const tilemapImage = new Image();
  tilemapImage.src = "/turbosladd/map_assets_tilemap.png";
  let treeCanopyCanvas = null;
  let treeShadowCanvas = null;

  function initTilemapAssets() {
    if (!tilemapImage.complete || tilemapImage.naturalWidth === 0) return;
    try {
      const w = tilemapImage.naturalWidth || 32;
      const h = tilemapImage.naturalHeight || 32;

      // 1. Canopy canvas: only foliage (alpha >= 200) for overhead drawing above cars
      treeCanopyCanvas = document.createElement("canvas");
      treeCanopyCanvas.width = 32;
      treeCanopyCanvas.height = 16;
      const cCtx = treeCanopyCanvas.getContext("2d");
      cCtx.drawImage(tilemapImage, 0, 0);
      const cData = cCtx.getImageData(0, 0, 32, 16);
      for (let i = 0; i < cData.data.length; i += 4) {
        if (cData.data[i + 3] < 200) {
          cData.data[i + 3] = 0; // Strip ground shadows from the overhead canopy layer
        }
      }
      cCtx.putImageData(cData, 0, 0);

      // 2. Tree ground shadow canvas
      treeShadowCanvas = document.createElement("canvas");
      treeShadowCanvas.width = 32;
      treeShadowCanvas.height = 16;
      const sCtx = treeShadowCanvas.getContext("2d");
      sCtx.drawImage(tilemapImage, 0, 0);
      const sData = sCtx.getImageData(0, 0, 32, 16);
      for (let i = 0; i < sData.data.length; i += 4) {
        if (sData.data[i + 3] >= 200) {
          sData.data[i + 3] = 0;
        } else if (sData.data[i + 3] > 0) {
          sData.data[i + 3] = Math.min(255, Math.round(sData.data[i + 3] * 1.6));
        }
      }
      sCtx.putImageData(sData, 0, 0);

      // Invalidate offscreen track canvas so scenery re-renders
      cachedTrackId = null;
      cachedTrackCanvas = null;
    } catch (e) {
      console.warn("Tilemap asset init warning:", e);
    }
  }

  tilemapImage.onload = () => {
    initTilemapAssets();
  };
  if (tilemapImage.complete) {
    initTilemapAssets();
  }

  function drawCarOnCanvas(ctx, cx, cy, angle, color, scale = 1.0, steerInput = 0, isBraking = false, wheelId = 1, accessories = []) {
    ctx.save();
    ctx.translate(cx, cy);

    // Car sprite points UP. Angle = 0 in game physics points RIGHT.
    // Rotate 90 deg so the sprite's nose points along car.angle.
    ctx.rotate(angle + Math.PI / 2);
    ctx.scale(scale, scale);

    let actualWheel = wheelId;
    let actualAccs = accessories;
    if (typeof accessories === "number") {
      actualWheel = accessories;
      actualAccs = [];
    }

    const sprite = getCompositeCarCanvas(actualWheel, actualAccs, color);
    if (sprite) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sprite, -32, -32, 64, 64);
    } else {
      // Clean fallback placeholder while image loads
      ctx.fillStyle = color || "#ef4444";
      ctx.beginPath();
      ctx.roundRect(-15, -25, 30, 50, 5);
      ctx.fill();
    }

    // Rear glowing brake lights when braking
    if (isBraking) {
      ctx.fillStyle = "#ff2222";
      ctx.shadowColor = "#ef4444";
      ctx.shadowBlur = 8;
      ctx.fillRect(-14, 23, 6, 4);
      ctx.fillRect(8, 23, 6, 4);
      ctx.shadowBlur = 0;
    }

    ctx.restore();
  }

  function extractCharacterColor(avatarId, fallbackColor = "#ef4444") {
    if (!avatarId) return fallbackColor;
    if (typeof CharacterCreator !== "undefined" && typeof CharacterCreator.parseConfig === "function") {
      try {
        const cfg = CharacterCreator.parseConfig(avatarId);
        if (cfg && cfg.headColor) return cfg.headColor;
      } catch (e) {}
    }
    const str = String(avatarId).trim();
    if (str.startsWith("char:")) {
      for (const part of str.slice(5).split(":")) {
        if (part.startsWith("c_")) return "#" + part.slice(2).toLowerCase();
        if (part.startsWith("c") && !part.startsWith("char")) return "#" + part.slice(1).toLowerCase();
      }
    }
    if (str.startsWith("#") && (str.length === 4 || str.length === 7)) return str.toLowerCase();
    return fallbackColor;
  }

  let selectedAvatar = null;
  let selectedAvatarStr = "";

  let splitP1Customizer = null;
  let splitP2Customizer = null;
  let inGameCustomizer = null;

  function cycleOption(list, currentId, dir) {
    const idx = list.findIndex(item => item.id === currentId);
    const safeIdx = idx === -1 ? 0 : idx;
    const nextIdx = (safeIdx + dir + list.length) % list.length;
    return list[nextIdx];
  }

  function setupArrowCustomizerUI(config) {
    const {
      btnWheelPrev,
      btnWheelNext,
      wheelLabel,
      accessoriesContainer,
      colorDotEl,
      colorLabelEl,
      btnRandomize,
      previewCanvas,
      getValues, // () => ({ wheelId, accessories, color })
      setValues, // ({ wheelId, accessories, color }) => void
      compact = false,
      onChanged,
    } = config;

    function refreshPreviews() {
      const vals = getValues();
      drawCarPreviewOnCanvas(previewCanvas, vals.wheelId, vals.accessories, vals.color);

      const curWheel = WHEEL_DEFS.find(w => w.id === vals.wheelId) || WHEEL_DEFS[0];
      if (wheelLabel) wheelLabel.textContent = curWheel.name;

      if (colorDotEl) {
        colorDotEl.style.backgroundColor = vals.color || "#ef4444";
      }
      if (colorLabelEl) {
        const match = PALETTE.find(p => p.color.toLowerCase() === (vals.color || "").toLowerCase());
        colorLabelEl.textContent = match ? match.name : "Karakterfarge";
      }

      if (accessoriesContainer) {
        const selAccs = vals.accessories || [];
        accessoriesContainer.querySelectorAll(".accessory-tile").forEach(tile => {
          const accId = parseInt(tile.dataset.accId, 10);
          tile.classList.toggle("active", selAccs.includes(accId));
        });
      }
    }

    // 1. Felger Arrow Controls
    if (btnWheelPrev) {
      btnWheelPrev.addEventListener("click", (e) => {
        e.preventDefault();
        const next = cycleOption(WHEEL_DEFS, getValues().wheelId, -1);
        setValues({ wheelId: next.id });
        refreshPreviews();
        playTone(340, 0.05, "sine", 0.15);
        if (onChanged) onChanged();
      });
    }
    if (btnWheelNext) {
      btnWheelNext.addEventListener("click", (e) => {
        e.preventDefault();
        const next = cycleOption(WHEEL_DEFS, getValues().wheelId, 1);
        setValues({ wheelId: next.id });
        refreshPreviews();
        playTone(380, 0.05, "sine", 0.15);
        if (onChanged) onChanged();
      });
    }

    // 2. Accessories Toggle Tiles (pure pictures, no text labels, no emojis)
    if (accessoriesContainer) {
      accessoriesContainer.innerHTML = "";
      ACCESSORY_DEFS.forEach(acc => {
        const tile = document.createElement("button");
        tile.type = "button";
        const isSelected = (getValues().accessories || []).includes(acc.id);
        tile.className = "accessory-tile" + (isSelected ? " active" : "");
        tile.dataset.accId = acc.id;
        tile.setAttribute("aria-label", `Tilbehør ${acc.id}`);
        tile.innerHTML = `<img src="${acc.file}" class="acc-tile-img" alt="" draggable="false" />`;
        tile.addEventListener("click", (e) => {
          e.preventDefault();
          const curVals = getValues();
          let curAccs = [...(curVals.accessories || [])];
          if (curAccs.includes(acc.id)) {
            curAccs = curAccs.filter(x => x !== acc.id);
            playTone(280, 0.05, "sine", 0.12);
          } else {
            curAccs.push(acc.id);
            playTone(460, 0.05, "sine", 0.15);
          }
          setValues({ accessories: curAccs });
          refreshPreviews();
          if (onChanged) onChanged();
        });
        accessoriesContainer.appendChild(tile);
      });
    }

    // 3. Randomize Button
    if (btnRandomize) {
      btnRandomize.addEventListener("click", (e) => {
        e.preventDefault();
        btnRandomize.classList.remove("spin");
        void btnRandomize.offsetWidth;
        btnRandomize.classList.add("spin");

        const randWheel = WHEEL_DEFS[Math.floor(Math.random() * WHEEL_DEFS.length)];
        const randAccs = ACCESSORY_DEFS.filter(() => Math.random() > 0.45).map(a => a.id);
        setValues({
          wheelId: randWheel.id,
          accessories: randAccs,
        });
        refreshPreviews();
        playTone(480, 0.1, "triangle", 0.25);
        if (onChanged) onChanged();
      });
    }

    refreshPreviews();
    return { refresh: refreshPreviews };
  }

  function initAllCustomizers() {
    // Splitscreen P1 (Character-creator Arrow controls)
    splitP1Customizer = setupArrowCustomizerUI({
      btnWheelPrev: el.btnSplitP1WheelPrev,
      btnWheelNext: el.btnSplitP1WheelNext,
      accessoriesContainer: el.splitP1AccessoriesGrid,
      previewCanvas: el.splitP1CarPreviewCanvas,
      compact: true,
      getValues: () => ({
        wheelId: state.splitP1.wheelId || 1,
        accessories: state.splitP1.accessories || [],
        color: state.splitP1.color || "#f97316",
      }),
      setValues: (v) => {
        if (v.wheelId !== undefined) {
          state.splitP1.wheelId = v.wheelId;
          if (state.car1) state.car1.wheelId = v.wheelId;
        }
        if (v.accessories !== undefined) {
          state.splitP1.accessories = v.accessories;
          if (state.car1) state.car1.accessories = v.accessories;
        }
      },
    });

    // Splitscreen P2 (Character-creator Arrow controls)
    splitP2Customizer = setupArrowCustomizerUI({
      btnWheelPrev: el.btnSplitP2WheelPrev,
      btnWheelNext: el.btnSplitP2WheelNext,
      accessoriesContainer: el.splitP2AccessoriesGrid,
      previewCanvas: el.splitP2CarPreviewCanvas,
      compact: true,
      getValues: () => ({
        wheelId: state.splitP2.wheelId || 2,
        accessories: state.splitP2.accessories || [],
        color: state.splitP2.color || "#06b6d4",
      }),
      setValues: (v) => {
        if (v.wheelId !== undefined) {
          state.splitP2.wheelId = v.wheelId;
          if (state.car2) state.car2.wheelId = v.wheelId;
        }
        if (v.accessories !== undefined) {
          state.splitP2.accessories = v.accessories;
          if (state.car2) state.car2.accessories = v.accessories;
        }
      },
    });

    // In-game Garage Customizer (Singleplayer & Online - Character-creator Arrow controls)
    inGameCustomizer = setupArrowCustomizerUI({
      btnWheelPrev: el.btnInGameWheelPrev,
      btnWheelNext: el.btnInGameWheelNext,
      accessoriesContainer: el.inGameAccessoriesGrid,
      btnRandomize: el.btnInGameRandomize,
      previewCanvas: el.inGameCarPreviewCanvas,
      getValues: () => ({
        wheelId: state.myCar.wheelId || state.driverWheelId || 1,
        accessories: state.myCar.accessories || state.driverAccessories || [],
        color: state.myCar.color || state.driverColor || "#ef4444",
      }),
      setValues: (v) => {
        if (v.wheelId !== undefined) {
          state.driverWheelId = v.wheelId;
          state.myCar.wheelId = v.wheelId;
          localStorage.setItem("ts_driver_wheel_id", v.wheelId);
        }
        if (v.accessories !== undefined) {
          state.driverAccessories = v.accessories;
          state.myCar.accessories = v.accessories;
          localStorage.setItem("ts_driver_accessories", JSON.stringify(v.accessories));
        }
        if (state.mode === "online") {
          syncCustomizationToServer();
        }
      },
      onChanged: () => {
        renderProfileCarPreview();
      },
    });
  }

  function refreshAllCustomizers() {
    if (inGameCustomizer) inGameCustomizer.refresh();
    if (splitP1Customizer) splitP1Customizer.refresh();
    if (splitP2Customizer) splitP2Customizer.refresh();
    renderProfileCarPreview();
  }

  function refreshLoungeCustomizer() {
    if (loungeCustomizer) {
      loungeCustomizer.refresh();
    }
  }

  async function syncCustomizationToServer() {
    if (!state.roomCode || !state.playerId) return;
    try {
      const res = await fetch("/api/turbosladd/customize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: state.roomCode,
          playerId: state.playerId,
          bodyId: 1,
          wheelId: state.driverWheelId || 1,
          accessories: state.driverAccessories || [],
          color: state.driverColor || "#ef4444",
        }),
      });
      const data = await res.json();
      if (data && data.ok) {
        pollLobbyState();
      }
    } catch (err) {
      console.warn("Feil ved synkronisering av bil:", err);
    }
  }

  function renderProfileCarPreview() {
    const canvas = el.carPreviewCanvas;
    if (canvas) {
      drawCarPreviewOnCanvas(canvas, state.driverWheelId || 1, state.driverAccessories || [], state.driverColor);
    }
    const soloCanvas = document.getElementById("soloLobbyCarCanvas");
    if (soloCanvas) {
      drawCarPreviewOnCanvas(soloCanvas, state.driverWheelId || 1, state.driverAccessories || [], state.driverColor);
    }
    const p1Canvas = document.getElementById("splitP1LobbyCarCanvas");
    if (p1Canvas) {
      drawCarPreviewOnCanvas(p1Canvas, state.splitP1.wheelId || 1, state.splitP1.accessories || [], state.splitP1.color || "#f97316");
    }
    const p2Canvas = document.getElementById("splitP2LobbyCarCanvas");
    if (p2Canvas) {
      drawCarPreviewOnCanvas(p2Canvas, state.splitP2.wheelId || 2, state.splitP2.accessories || [], state.splitP2.color || "#06b6d4");
    }
  }

  function renderLoungeCarPreview() {
    const canvas = el.loungeCarPreviewCanvas;
    if (!canvas) return;
    drawCarPreviewOnCanvas(canvas, state.driverWheelId || 1, state.driverAccessories || [], state.driverColor);

    if (el.loungeColorNameDisplay) {
      const match = PALETTE.find(p => p.color.toLowerCase() === (state.driverColor || "").toLowerCase());
      el.loungeColorNameDisplay.textContent = match ? match.name : "Valgt lakk";
      el.loungeColorNameDisplay.style.color = state.driverColor || "#38bdf8";
    }
  }

  function renderLoungeColorPalette(players = []) {
    if (loungeCustomizer) loungeCustomizer.refresh();
  }

  async function handleSelectLobbyColor(newColor) {
    state.driverColor = newColor;
    localStorage.setItem("ts_driver_color", newColor);
    syncCustomizationToServer();
  }

  function updateDriverProfileUI() {
    // 1. Character avatar circular preview image
    if (el.onlineAvatarPreview && typeof CharacterCreator !== "undefined") {
      el.onlineAvatarPreview.src = CharacterCreator.getAvatarImgSrc(selectedAvatarStr);
    }

    // 2. Refresh car preview canvas
    renderProfileCarPreview();

    // 3. Update text color display
    if (el.carColorNameDisplay) {
      const match = PALETTE.find(p => p.color.toLowerCase() === state.driverColor.toLowerCase());
      el.carColorNameDisplay.textContent = match ? match.name : "Valgt lakk";
      el.carColorNameDisplay.style.color = state.driverColor;
    }

    // 4. Quick color swatches (matching character creator head colors)
    if (el.cpwQuickColors) {
      el.cpwQuickColors.innerHTML = "";
      const colors = (typeof CharacterCreator !== "undefined" && CharacterCreator.HEAD_COLORS)
        ? CharacterCreator.HEAD_COLORS.slice(0, 10).map(c => ({ color: c.hex, name: c.name }))
        : PALETTE.slice(0, 10);

      colors.forEach(col => {
        const sw = document.createElement("button");
        sw.type = "button";
        sw.className = "cpw-quick-swatch" + (col.color.toLowerCase() === state.driverColor.toLowerCase() ? " active" : "");
        sw.style.backgroundColor = col.color;
        sw.title = col.name;
        sw.addEventListener("click", () => {
          state.driverColor = col.color;
          localStorage.setItem("ts_driver_color", col.color);
          if (typeof CharacterCreator !== "undefined" && selectedAvatar) {
            selectedAvatar.headColor = col.color;
            selectedAvatarStr = CharacterCreator.saveCharacter(selectedAvatar);
          }
          updateDriverProfileUI();
        });
        el.cpwQuickColors.appendChild(sw);
      });
    }
  }

  function openCharCreatorModal() {
    if (typeof CharacterCreator === "undefined") return;
    CharacterCreator.openModal({
      initialConfig: selectedAvatarStr,
      onSave: (newCfg) => {
        selectedAvatar = newCfg;
        selectedAvatarStr = CharacterCreator.encodeConfig(newCfg);
        if (newCfg.headColor) {
          state.driverColor = newCfg.headColor;
          localStorage.setItem("ts_driver_color", newCfg.headColor);
        }
        updateDriverProfileUI();
      },
    });
  }

  function initCharacterProfile() {
    const savedPartyAvatar = sessionStorage.getItem("party_avatar") || localStorage.getItem("party_avatar");
    if (savedPartyAvatar) {
      selectedAvatarStr = savedPartyAvatar;
      const c = extractCharacterColor(savedPartyAvatar);
      if (c) {
        state.driverColor = c;
        localStorage.setItem("ts_driver_color", c);
      }
    } else if (typeof CharacterCreator !== "undefined") {
      selectedAvatar = CharacterCreator.getSavedCharacter();
      selectedAvatarStr = CharacterCreator.encodeConfig(selectedAvatar);
      if (selectedAvatar && selectedAvatar.headColor) {
        state.driverColor = selectedAvatar.headColor;
        localStorage.setItem("ts_driver_color", state.driverColor);
      }
    } else {
      state.driverColor = localStorage.getItem("ts_driver_color") || PALETTE[0].color;
    }

    const savedName = (
      sessionStorage.getItem("party_player_name") ||
      localStorage.getItem("party_player_name") ||
      localStorage.getItem("spillhjornet_player_name") ||
      localStorage.getItem("ts_driver_name") ||
      "Sjåfør 1"
    );
    state.driverName = savedName;
    if (el.inputHostName) el.inputHostName.value = savedName;
    if (el.inputJoinName) el.inputJoinName.value = savedName;
    updateDriverProfileUI();
  }

  // =========================================================================
  // ENHANCED DRIFT PHYSICS & SIMULATION
  // =========================================================================

  function createCarState(slotIndex, track, bodyId = 1, wheelId = 1, color = "#ef4444", accessories = []) {
    const slots = getStartGridSlots(track, 16);
    const slot = slots[slotIndex % slots.length];
    return {
      x: slot.x,
      y: slot.y,
      angle: slot.angle,
      vx: 0,
      vy: 0,
      speed: 0,
      accelInput: 0,
      brakeInput: 0,
      steerInput: 0,
      isDrifting: false,
      driftAngle: 0,
      driftBoostCharge: 0,
      turboTimer: 0,
      lap: 1,
      checkpoint: 0,
      finished: false,
      finishTime: 0,
      bestLap: 0,
      lapStartTime: performance.now(),
      raceStartTime: performance.now(),
      bodyId: 1,
      wheelId: wheelId || 1,
      accessories: accessories || [],
      color: color || "#ef4444",
    };
  }

  function resetCarToSlot(car, track, slotIndex) {
    const savedWheelId = car.wheelId || state.driverWheelId || 1;
    const savedAccessories = car.accessories || state.driverAccessories || [];
    const savedColor = car.color || state.driverColor || "#ef4444";
    const fresh = createCarState(slotIndex, track, 1, savedWheelId, savedColor, savedAccessories);
    Object.assign(car, fresh);

    // Immediately snap camera to the car
    state.camera.x = fresh.x;
    state.camera.y = fresh.y;
    state.camera.zoom = 2.75;
  }

  function resolveCarCarCollision(c1, c2) {
    if (!c1 || !c2) return;
    const dx = c2.x - c1.x;
    const dy = c2.y - c1.y;
    const dist = Math.hypot(dx, dy);
    const minDist = 36;
    if (dist < minDist && dist > 0.001) {
      const nx = dx / dist;
      const ny = dy / dist;
      const overlap = 0.5 * (minDist - dist);
      c1.x -= nx * overlap;
      c1.y -= ny * overlap;
      c2.x += nx * overlap;
      c2.y += ny * overlap;

      const rvx = c1.vx - c2.vx;
      const rvy = c1.vy - c2.vy;
      const velAlongNormal = rvx * nx + rvy * ny;
      if (velAlongNormal > 0) {
        const impulse = 1.35 * velAlongNormal;
        c1.vx -= impulse * 0.5 * nx;
        c1.vy -= impulse * 0.5 * ny;
        c2.vx += impulse * 0.5 * nx;
        c2.vy += impulse * 0.5 * ny;
        addSparkParticles((c1.x + c2.x) * 0.5, (c1.y + c2.y) * 0.5);
        playTone(180, 0.09, "sawtooth", 0.25);
      }
    }
  }

  function updateCarPhysics(car, track, dt) {
    // Lock car stationary before start (in garage phase, lobby standby, or countdown)
    if (state.isGaragePhase || state.roomStatus === "lobby" || state.roomStatus === "countdown") {
      car.vx = 0;
      car.vy = 0;
      car.speed = 0;
      car.accelInput = 0;
      car.brakeInput = 0;
      if (state.roomStatus !== "countdown") {
        car.steerInput = 0;
      }
      return;
    }

    // Finished car coasting: smoothly coast to a gentle stop without ever reversing
    if (car.finished) {
      car.vx *= Math.pow(0.92, dt * 60);
      car.vy *= Math.pow(0.92, dt * 60);
      car.speed = Math.hypot(car.vx, car.vy);
      if (car.speed < 2) {
        car.vx = 0;
        car.vy = 0;
        car.speed = 0;
      }
      car.accelInput = 0;
      car.brakeInput = 0;
      car.steerInput = 0;
      car.x += car.vx * dt;
      car.y += car.vy * dt;
      return;
    }

    const throttle = car.accelInput;
    const brake = car.brakeInput;
    const steer = car.steerInput;

    let enginePower = CAR_SPEC.accel;
    let maxSpeed = CAR_SPEC.maxSpeed;

    // Active Turbo Boost state
    if (car.turboTimer > 0) {
      car.turboTimer -= dt;
      enginePower *= 1.5;
      maxSpeed *= 1.28;
      addBoostParticle(car);
    }

    const forwardX = Math.cos(car.angle);
    const forwardY = Math.sin(car.angle);
    const rightX = -Math.sin(car.angle);
    const rightY = Math.cos(car.angle);

    let vForward = car.vx * forwardX + car.vy * forwardY;
    let vLateral = car.vx * rightX + car.vy * rightY;
    const speed = Math.hypot(car.vx, car.vy);
    car.speed = speed;

    // Steering yaw rotation: agile and responsive ice rotation
    const steerDir = vForward >= -15 ? 1 : -1;
    car.angle += steer * CAR_SPEC.turnSpeed * steerDir * dt;

    // Slip angle between heading and travel velocity vector
    let slip = 0;
    if (speed > 25) {
      const travelAngle = Math.atan2(car.vy, car.vx);
      let diff = car.angle - travelAngle;
      while (diff < -Math.PI) diff += Math.PI * 2;
      while (diff > Math.PI) diff -= Math.PI * 2;
      slip = diff;
    }
    const absSlip = Math.abs(slip);

    // Drifting on ice:
    // 1. Sliding sideways when heading diverges from travel vector (absSlip > 0.18 & speed > 35)
    // 2. Tapping brake while steering at speed
    const isSlidingOnIce = (absSlip > 0.18 && speed > 35) ||
      Boolean(brake > 0 && Math.abs(steer) > 0.15 && speed > 40);

    if (isSlidingOnIce) {
      car.isDrifting = true;
      car.driftAngle = absSlip;
      // Drift meter charges up smoothly during the slide
      car.driftBoostCharge = Math.min(1.0, car.driftBoostCharge + dt * 0.82);

      addSkidmark(car);
      addIceSprayParticle(car);
      if (Math.random() < 0.28) playDriftChirp();
    } else {
      // DRIFT EXIT BOOST TRIGGER:
      // When straightening the car back to the road vector (counter-steering or wheel centering)
      if (car.isDrifting) {
        if (car.driftBoostCharge >= 0.22 && speed > 40) {
          const boostLevel = car.driftBoostCharge;
          // 1. Instant forward rocket impulse
          const forwardKick = 160 + 190 * boostLevel;
          car.vx += forwardX * forwardKick;
          car.vy += forwardY * forwardKick;

          // 2. Turbo boost duration with extra power and top speed
          car.turboTimer = 0.85 + boostLevel * 1.35;

          // 3. Turbo pop sound effect
          playBoostSound();

          // 4. Boost exhaust flames
          for (let i = 0; i < 14; i++) {
            addBoostParticle(car);
          }
        }
        car.isDrifting = false;
      }
      // Decay charge when straightened out and not boosting
      car.driftBoostCharge = Math.max(0, car.driftBoostCharge - dt * 2.2);
      car.driftAngle = 0;
    }

    // Surface detection & driving physics:
    // 1. Packed Main Rally Dirt: trackDist <= halfRoad
    // 2. Offroad Shoulder Verge: halfRoad < trackDist <= wallDist
    // 3. Constraining Timber Barrier Wall: trackDist > wallDist
    const closest = getClosestPointOnTrack(car.x, car.y, track);
    const toTrackX = closest.x - car.x;
    const toTrackY = closest.y - car.y;
    const trackDist = Math.hypot(toTrackX, toTrackY);
    const halfRoad = track.roadWidth * 0.5;
    const offroadWidth = track.offroadWidth || 24;
    const wallDist = halfRoad + offroadWidth;

    const onDirt = trackDist <= halfRoad;
    const onOffroad = !onDirt && trackDist <= wallDist;

    // Lateral grip retention: uniform on road and offroad shoulder
    const latRetention = isSlidingOnIce ? 0.978 : 0.88;
    let newVLateral = vLateral * Math.pow(latRetention, dt * 60);

    // Forward drive & slide braking on surface
    let newVForward = vForward;

    // Visual feedback: extra rally dust & gravel kicked up on the offroad shoulder, but NO slowdown!
    if (onOffroad && car.speed > 20) {
      addRallyDustParticle(car);
    }

    const effectiveEnginePower = enginePower;
    const effectiveMaxSpeed = maxSpeed;

    if (throttle > 0 && newVForward < effectiveMaxSpeed) {
      newVForward += throttle * effectiveEnginePower * dt;
    }
    if (brake > 0) {
      if (newVForward > 15) {
        newVForward *= Math.pow(0.965, dt * 60);
        newVLateral *= Math.pow(0.965, dt * 60);
        newVForward -= brake * effectiveEnginePower * 0.35 * dt;
      } else if (newVForward > -CAR_SPEC.reverseSpeed) {
        newVForward -= brake * effectiveEnginePower * 0.7 * dt;
      }
    }

    // Rolling drag: uniform across dirt road and offroad shoulder (same top speed everywhere!)
    const rollingDrag = 0.996;
    newVForward *= Math.pow(rollingDrag, dt * 60);

    car.vx = newVForward * forwardX + newVLateral * rightX;
    car.vy = newVForward * forwardY + newVLateral * rightY;

    if (!Number.isFinite(car.vx)) car.vx = 0;
    if (!Number.isFinite(car.vy)) car.vy = 0;

    car.x += car.vx * dt;
    car.y += car.vy * dt;

    // Solid Timber Log Barrier Walls (Constrains car strictly to the road circuit!)
    const currentClosest = getClosestPointOnTrack(car.x, car.y, track);
    const curToTrackX = currentClosest.x - car.x;
    const curToTrackY = currentClosest.y - car.y;
    const curTrackDist = Math.hypot(curToTrackX, curToTrackY);

    if (curTrackDist > wallDist) {
      const d = curTrackDist || 1;
      const nx = curToTrackX / d; // Inward normal towards centerline
      const ny = curToTrackY / d;

      // Keep car firmly inside wall boundary (cannot penetrate or clip through)
      car.x = currentClosest.x - nx * wallDist;
      car.y = currentClosest.y - ny * wallDist;

      // Normal velocity component towards track centerline (inward)
      const vn = car.vx * nx + car.vy * ny;
      if (vn < 0) {
        // Moving outward into the barrier wall: absorb 88% of impact, realistic friction slide along wall
        const vtX = car.vx - vn * nx;
        const vtY = car.vy - vn * ny;
        const bounce = 0.12;       // Absorbs 88% of normal impact energy (no pinball catapulting!)
        const wallFriction = 0.65; // Realistic friction sliding along timber wall
        car.vx = vtX * wallFriction + nx * (-vn * bounce);
        car.vy = vtY * wallFriction + ny * (-vn * bounce);
        car.speed = Math.hypot(car.vx, car.vy);

        const now = performance.now();
        if (!car.lastWallHit || now - car.lastWallHit > 120) {
          car.lastWallHit = now;
          playTone(150, 0.14, "sawtooth", 0.35);
          addSparkParticles(car.x, car.y);
        }
      }
    }

    if (!Number.isFinite(car.x) || !Number.isFinite(car.y)) {
      car.x = track.rawPoints[0].x;
      car.y = track.rawPoints[0].y;
      car.vx = 0;
      car.vy = 0;
    }

    updateCheckpointsAndLap(car, track);
  }

  // =========================================================================
  // TRACK QUERIES & CHECKPOINTS
  // =========================================================================

  function getClosestPointOnSegment(px, py, pA, pB) {
    const dx = pB.x - pA.x;
    const dy = pB.y - pA.y;
    const l2 = dx * dx + dy * dy;
    if (l2 === 0) return { x: pA.x, y: pA.y };
    const t = Math.max(0, Math.min(1, ((px - pA.x) * dx + (py - pA.y) * dy) / l2));
    return { x: pA.x + t * dx, y: pA.y + t * dy };
  }

  function getClosestPointOnTrack(px, py, track) {
    let bestDist = Infinity;
    let bestPt = { x: px, y: py };
    const pts = track.points;
    for (let i = 0; i < pts.length; i += 2) {
      const pA = pts[i];
      const pB = pts[(i + 2) % pts.length];
      const cp = getClosestPointOnSegment(px, py, pA, pB);
      const d = Math.hypot(px - cp.x, py - cp.y);
      if (d < bestDist) {
        bestDist = d;
        bestPt = cp;
      }
    }
    return bestPt;
  }

  function getDistanceToTrackSpine(px, py, track) {
    const cp = getClosestPointOnTrack(px, py, track);
    return Math.hypot(px - cp.x, py - cp.y);
  }

  function updateCheckpointsAndLap(car, track) {
    if (car.finished) return;
    const cps = track.checkpoints;
    const nextIdx = (car.checkpoint + 1) % cps.length;

    if (nextIdx === 0) {
      // Crossing Finish Line (checkpoint 0)
      // Car MUST have passed all preceding checkpoints (car.checkpoint === cps.length - 1)
      if (car.checkpoint === cps.length - 1) {
        const p0 = cps[0];
        const p1 = cps[1];
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const len = Math.hypot(dx, dy) || 1;
        const forwardX = dx / len;
        const forwardY = dy / len;
        const rightX = -forwardY;
        const rightY = forwardX;

        // Position relative to start/finish line center p0
        const toCarX = car.x - p0.x;
        const toCarY = car.y - p0.y;
        const forwardDist = toCarX * forwardX + toCarY * forwardY;
        const lateralDist = Math.abs(toCarX * rightX + toCarY * rightY);

        // Check if car actually reaches or crosses the checkered line:
        // forwardDist >= -24: front reaches the checkered line
        // forwardDist <= 160: within reasonable window past the finish line
        // lateralDist <= track.roadWidth * 0.85: within track limits / kerbs
        if (forwardDist >= -24 && forwardDist <= 160 && lateralDist <= track.roadWidth * 0.85) {
          // Completed Lap!
          const now = performance.now();
          const lapDuration = (now - car.lapStartTime) / 1000.0;
          if (car.bestLap === 0 || lapDuration < car.bestLap) {
            car.bestLap = lapDuration;
          }
          car.lapStartTime = now;

          if (car.lap >= state.laps) {
            car.finished = true;
            car.finishTime = (now - car.raceStartTime) / 1000.0;
            playTone(523.25, 0.25, "triangle", 0.3);
            setTimeout(() => playTone(659.25, 0.35, "triangle", 0.3), 150);
          } else {
            car.lap++;
            car.checkpoint = 0;
            playTone(587.33, 0.15, "triangle", 0.25);
          }
        }
      }
    } else {
      // Intermediate checkpoints
      const nextCp = cps[nextIdx];
      const dist = Math.hypot(car.x - nextCp.x, car.y - nextCp.y);
      if (dist < track.roadWidth * 1.35) {
        if (nextIdx === car.checkpoint + 1) {
          car.checkpoint = nextIdx;
        }
      }
    }
  }

  // =========================================================================
  // PARTICLES & SKIDMARKS (F1 Tarmac & Grass Style)
  // =========================================================================

  function addGrassParticle(car) {
    const rightX = -Math.sin(car.angle);
    const rightY = Math.cos(car.angle);
    const backX = -Math.cos(car.angle) * 16;
    const backY = -Math.sin(car.angle) * 16;

    [-9, 9].forEach(sideOffset => {
      const startX = car.x + backX + rightX * sideOffset;
      const startY = car.y + backY + rightY * sideOffset;
      const sprayAngle = Math.atan2(car.vy || 1, car.vx || 1) + Math.PI + (Math.random() - 0.5) * 0.9;
      const spraySpeed = (car.speed * 0.22) + 16 + Math.random() * 40;

      const grassColors = [
        "rgba(52, 168, 83,",
        "rgba(34, 197, 94,",
        "rgba(22, 101, 52,",
        "rgba(21, 128, 61,",
        "rgba(40, 26, 15,"
      ];
      const col = grassColors[Math.floor(Math.random() * grassColors.length)];

      state.particles.push({
        x: startX + (Math.random() - 0.5) * 4,
        y: startY + (Math.random() - 0.5) * 4,
        vx: Math.cos(sprayAngle) * spraySpeed + (Math.random() - 0.5) * 12,
        vy: Math.sin(sprayAngle) * spraySpeed + (Math.random() - 0.5) * 12,
        size: 3 + Math.random() * 4,
        alpha: 0.9,
        decay: 1.8,
        color: col,
      });
    });
  }

  function addSkidmark(car) {
    const rightX = -Math.sin(car.angle);
    const rightY = Math.cos(car.angle);
    const backX = -Math.cos(car.angle) * 16;
    const backY = -Math.sin(car.angle) * 16;

    // Packed dirt tire ruts
    state.skidmarks.push({ x: car.x + backX - rightX * 11, y: car.y + backY - rightY * 11, alpha: 0.72 });
    state.skidmarks.push({ x: car.x + backX + rightX * 11, y: car.y + backY + rightY * 11, alpha: 0.72 });

    if (state.skidmarks.length > 700) {
      state.skidmarks.splice(0, 60);
    }
  }

  function addRallyDustParticle(car) {
    const rightX = -Math.sin(car.angle);
    const rightY = Math.cos(car.angle);
    const backX = -Math.cos(car.angle) * 16;
    const backY = -Math.sin(car.angle) * 16;

    // Both left and right rear tires throw up chunky dirt dust clouds & flying gravel
    [-10, 10].forEach(sideOffset => {
      const startX = car.x + backX + rightX * sideOffset;
      const startY = car.y + backY + rightY * sideOffset;
      const sprayAngle = Math.atan2(car.vy || 1, car.vx || 1) + Math.PI + (Math.random() - 0.5) * 0.85;
      const spraySpeed = (car.speed * 0.28) + 24 + Math.random() * 50;

      // Earthy rally dust tones: tan, light ochre, dirt clay, and coarse gravel
      const dustColors = [
        "rgba(214, 168, 120,",
        "rgba(186, 138, 92,",
        "rgba(142, 94, 48,",
        "rgba(92, 58, 30,"
      ];
      const col = dustColors[Math.floor(Math.random() * dustColors.length)];

      state.particles.push({
        x: startX + (Math.random() - 0.5) * 5,
        y: startY + (Math.random() - 0.5) * 5,
        vx: Math.cos(sprayAngle) * spraySpeed + (Math.random() - 0.5) * 15,
        vy: Math.sin(sprayAngle) * spraySpeed + (Math.random() - 0.5) * 15,
        size: 3 + Math.random() * 5,
        alpha: 0.88,
        decay: 1.4,
        color: col,
      });

      // Occasional flying gravel pebble
      if (Math.random() < 0.35) {
        const pAngle = sprayAngle + (Math.random() - 0.5) * 0.6;
        const pSpeed = spraySpeed * 1.35;
        state.particles.push({
          x: startX,
          y: startY,
          vx: Math.cos(pAngle) * pSpeed,
          vy: Math.sin(pAngle) * pSpeed,
          size: 2,
          alpha: 1.0,
          decay: 2.2,
          color: "rgba(50, 32, 18,",
        });
      }
    });
  }

  const addIceSprayParticle = addRallyDustParticle;
  const addSmokeParticle = addRallyDustParticle;

  function addBoostParticle(car) {
    const backX = -Math.cos(car.angle) * 23;
    const backY = -Math.sin(car.angle) * 23;
    const rightX = -Math.sin(car.angle);
    const rightY = Math.cos(car.angle);

    // Twin rocket exhaust flame jets
    [-7, 7].forEach(exhaustOffset => {
      state.particles.push({
        x: car.x + backX + rightX * exhaustOffset + (Math.random() - 0.5) * 4,
        y: car.y + backY + rightY * exhaustOffset + (Math.random() - 0.5) * 4,
        vx: -Math.cos(car.angle) * (180 + Math.random() * 80) + (Math.random() - 0.5) * 25,
        vy: -Math.sin(car.angle) * (180 + Math.random() * 80) + (Math.random() - 0.5) * 25,
        size: 4.5 + Math.random() * 5.5,
        alpha: 0.95,
        decay: 2.1,
        color: Math.random() > 0.35 ? "rgba(249, 115, 22," : "rgba(251, 191, 36,",
      });
    });
  }

  function addSparkParticles(x, y) {
    for (let i = 0; i < 8; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = 60 + Math.random() * 100;
      state.particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        size: 2.5,
        alpha: 1.0,
        decay: 2.5,
        color: "rgba(253, 224, 71,",
      });
    }
  }

  function updateParticles(dt) {
    if (state.particles.length > 350) {
      state.particles.splice(0, state.particles.length - 350);
    }
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.alpha -= p.decay * dt;
      p.size += dt * 8;
      if (p.alpha <= 0) {
        state.particles.splice(i, 1);
      }
    }
  }

  // =========================================================================
  // PRE-RENDERED OFFSCREEN FORMULA 1 TRACK CACHING (Solid 60 FPS)
  // =========================================================================

  let cachedTrackKey = null;
  let cachedTrackCanvas = null;

  function renderTrackToOffscreen(track) {
    const pts = track.points;
    const rw = track.roadWidth || 140;
    const offroadW = track.offroadWidth || 24;
    const totalW = rw + offroadW * 2; // 188px
    const worldW = track.worldWidth || 5000;
    const worldH = track.worldHeight || 3500;

    const canvas = document.createElement("canvas");
    canvas.width = worldW;
    canvas.height = worldH;
    const ctx = canvas.getContext("2d");

    // 1. Deep forest green base ground (dirt rally wilderness)
    ctx.fillStyle = "#183017";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // 2. Procedural pixel-art terrain tufts & forest loam
    const bgRng = createRallyRng(typeof track.seed === "number" ? track.seed : 4281);
    for (let i = 0; i < 7000; i++) {
      const px = Math.floor(bgRng() * canvas.width);
      const py = Math.floor(bgRng() * canvas.height);
      const roll = bgRng();
      if (roll < 0.35) {
        ctx.fillStyle = "#122511"; // Deep moss
      } else if (roll < 0.65) {
        ctx.fillStyle = "#1f3e1d"; // Pine needle grass
      } else if (roll < 0.85) {
        ctx.fillStyle = "#274f24"; // Bright fern tuft
      } else {
        ctx.fillStyle = "#22170e"; // Forest dirt patch
      }
      const sz = Math.floor(bgRng() * 3) * 2 + 2; // 2, 4, or 6 px
      ctx.fillRect(px, py, sz, sz);
    }

    // 3. Dirt road path construction
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();

    // 4. Forest road clearance edge / dark soil ditch
    ctx.lineWidth = totalW + 42;
    ctx.strokeStyle = "rgba(14, 24, 12, 0.7)";
    ctx.stroke();

    // 5. Timber Log Barriers (Solid wall fence along road boundaries)
    // Outer drop shadow of timber barrier
    ctx.lineWidth = totalW + 26;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.45)";
    ctx.stroke();

    // Heavy timber guardrail beam body
    ctx.lineWidth = totalW + 18;
    ctx.strokeStyle = "#25150a"; // Dark rustic log
    ctx.stroke();

    // Timber top cap rail highlight
    ctx.lineWidth = totalW + 10;
    ctx.strokeStyle = "#53341b"; // Weathered timber rail
    ctx.stroke();

    // 6. Offroad Edges / Shoulder (Rough gravel & mud verge between the wall and dirt road)
    ctx.lineWidth = totalW;
    ctx.strokeStyle = "#472c15"; // Dark embankment mud
    ctx.stroke();

    ctx.lineWidth = totalW - 12;
    ctx.strokeStyle = "#5a371c"; // Coarse gravel shoulder
    ctx.stroke();

    // 7. Offroad texture granules (coarse gravel, loose rocks, and mud clumps)
    for (let i = 0; i < pts.length; i += 3) {
      const pt = pts[i];
      for (let s = 0; s < 4; s++) {
        const side = s % 2 === 0 ? 1 : -1;
        const dist = (rw * 0.5) + (bgRng() * (offroadW - 2) + 1);
        const pNext = pts[(i + 1) % pts.length];
        const dx = pNext.x - pt.x;
        const dy = pNext.y - pt.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const gx = pt.x + nx * side * dist + (bgRng() - 0.5) * 8;
        const gy = pt.y + ny * side * dist + (bgRng() - 0.5) * 8;
        ctx.fillStyle = bgRng() > 0.4 ? "#341f0f" : "#784b25";
        ctx.fillRect(Math.round(gx), Math.round(gy), bgRng() > 0.6 ? 3 : 2, bgRng() > 0.6 ? 3 : 2);
      }
    }

    // 8. Packed Main Rally Dirt Bed (Solid continuous dirt road without 2 lanes)
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();

    ctx.lineWidth = rw;
    ctx.strokeStyle = "#7c4e27"; // Warm rally dirt
    ctx.stroke();

    // 9. Surface loam & fine clay center
    ctx.lineWidth = rw - 16;
    ctx.strokeStyle = "#8e5a2e";
    ctx.stroke();

    // 10. Organic soil variation (smooth continuous dirt track)
    ctx.lineWidth = rw - 36;
    ctx.strokeStyle = "#845329";
    ctx.stroke();

    // 11. Dirt pebble granules along the main road
    for (let i = 0; i < pts.length; i += 2) {
      const pt = pts[i];
      for (let s = 0; s < 4; s++) {
        const off = (bgRng() - 0.5) * (rw * 0.75);
        const pNext = pts[(i + 1) % pts.length];
        const dx = pNext.x - pt.x;
        const dy = pNext.y - pt.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const gx = pt.x + nx * off;
        const gy = pt.y + ny * off;
        ctx.fillStyle = bgRng() > 0.5 ? "#2c190c" : "#a8713c";
        ctx.fillRect(Math.round(gx), Math.round(gy), 2, 2);
      }
    }

    // 12. Starting Grid Boxes (Slots 1..16 along the Straight)
    const slots = getStartGridSlots(track, 16);
    slots.forEach((s, idx) => {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      ctx.strokeStyle = "rgba(254, 243, 199, 0.75)";
      ctx.lineWidth = 2;
      ctx.strokeRect(-24, -16, 48, 32);
      ctx.fillStyle = "rgba(254, 243, 199, 0.85)";
      ctx.font = "8px 'Press Start 2P', monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(idx + 1), -14, 0);
      ctx.restore();
    });

    // 13. Checkered Start / Finish Line
    const p0 = track.rawPoints[0];
    const p1 = track.rawPoints[1];
    const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);

    ctx.save();
    ctx.translate(p0.x, p0.y);
    ctx.rotate(angle);

    const halfW = totalW * 0.5;
    const boxSize = 14;
    const cols = 4;
    const rows = Math.floor(totalW / boxSize);

    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        ctx.fillStyle = (c + r) % 2 === 0 ? "#fef3c7" : "#26150b";
        ctx.fillRect(-28 + c * boxSize, -halfW + r * boxSize, boxSize, boxSize);
      }
    }
    ctx.restore();

    // 14. Scenery: Ground Rocks & Boulders outside the timber walls
    if (tilemapImage.complete && track.scenery && track.scenery.rocks) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      for (let i = 0; i < track.scenery.rocks.length; i++) {
        const r = track.scenery.rocks[i];
        const sx = r.tile === 1 ? 16 : 0;
        const halfSize = r.size * 0.5;
        ctx.drawImage(tilemapImage, sx, 16, 16, 16, Math.round(r.x - halfSize), Math.round(r.y - halfSize), r.size, r.size);
      }
      ctx.restore();
    }

    // 15. Scenery: Tree Ground Shadows (Cast on ground before overhead foliage)
    if (treeShadowCanvas && track.scenery && track.scenery.trees) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.globalAlpha = 0.55;
      for (let i = 0; i < track.scenery.trees.length; i++) {
        const t = track.scenery.trees[i];
        const sx = t.tile === 1 ? 16 : 0;
        const halfSize = t.size * 0.5;
        ctx.drawImage(treeShadowCanvas, sx, 0, 16, 16, Math.round(t.x - halfSize), Math.round(t.y - halfSize), t.size, t.size);
      }
      ctx.restore();
    }

    return canvas;
  }

  const TURBOSLADD_REF_W = 1600;
  const TURBOSLADD_REF_H = 900;

  function getViewportScale(cw, ch, refW = TURBOSLADD_REF_W, refH = TURBOSLADD_REF_H) {
    return Math.max(cw / refW, ch / refH);
  }

  function resizeCanvas() {
    const canvas = el.raceCanvas;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 0.1), 2);
      let targetW = Math.max(320, Math.round(rect.width * dpr));
      let targetH = Math.max(200, Math.round(rect.height * dpr));
      const cap = Math.min(1, 2560 / targetW, 1440 / targetH);
      targetW = Math.round(targetW * cap);
      targetH = Math.round(targetH * cap);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    }
  }

  function drawTexturedTrack(ctx, track) {
    const key = `${track.id}_${track.seed || "0"}`;
    if (cachedTrackKey !== key || !cachedTrackCanvas) {
      cachedTrackCanvas = renderTrackToOffscreen(track);
      cachedTrackKey = key;
    }
    ctx.drawImage(cachedTrackCanvas, 0, 0);
  }

  function drawSkidmarks(ctx) {
    if (!state.skidmarks.length) return;
    for (let i = 0; i < state.skidmarks.length; i++) {
      const sm = state.skidmarks[i];
      ctx.fillStyle = "rgba(42, 24, 10, " + ((sm.alpha || 0.6) * 0.75) + ")";
      // Chunky pixel rut block
      ctx.fillRect(Math.round(sm.x - 3), Math.round(sm.y - 3), 6, 6);
    }
  }

  function drawParticles(ctx) {
    for (let i = 0; i < state.particles.length; i++) {
      const p = state.particles[i];
      ctx.fillStyle = p.color + p.alpha + ")";
      const s = Math.max(2, Math.round(p.size * 2));
      // Crisp pixel-art square dust & pebbles
      ctx.fillRect(Math.round(p.x - s * 0.5), Math.round(p.y - s * 0.5), s, s);
    }
  }

  function drawTreeCanopies(ctx, track) {
    if (!track || !track.scenery || !track.scenery.trees) return;
    const img = treeCanopyCanvas || (tilemapImage.complete ? tilemapImage : null);
    if (!img) return;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    const trees = track.scenery.trees;
    for (let i = 0; i < trees.length; i++) {
      const t = trees[i];
      const sx = t.tile === 1 ? 16 : 0;
      const halfSize = t.size * 0.5;
      // Foliage canopy drawn overhead so cars drive UNDER overhanging branches!
      ctx.drawImage(img, sx, 0, 16, 16, Math.round(t.x - halfSize), Math.round(t.y - halfSize), t.size, t.size);
    }
    ctx.restore();
  }

  function drawPlayerCar(ctx, car, color, name, isLocal = false) {
    const isBraking = car.brakeInput > 0;
    const steer = car.steerInput || 0;
    const wheelId = car.wheelId || 1;
    const accessories = car.accessories || [];
    drawCarOnCanvas(ctx, car.x, car.y, car.angle, color, 1.4, steer, isBraking, wheelId, accessories);

    const isInPreRacePhase = (state.roomStatus === "lobby" || state.isGaragePhase || state.roomStatus === "countdown");

    if (isInPreRacePhase) {
      // Compact pre-race ready tag hovering right above the car (no name, small pixel tag)
      ctx.save();
      const isReady = Boolean(isLocal ? (state.mode === "splitscreen" ? car.isReady : state.myCar.isReady) : car.isReady);
      const badgeText = isReady ? "KLAR" : "VENTER...";
      const badgeBg = isReady ? "rgba(16, 185, 129, 0.94)" : "rgba(245, 158, 11, 0.94)";
      const badgeBorder = isReady ? "#34d399" : "#fbbf24";

      ctx.font = "7px 'Press Start 2P', monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      const textW = ctx.measureText(badgeText).width;
      const tagW = Math.round(textW + 12);
      const tagH = 15;
      const tagX = Math.round(car.x - tagW / 2);
      const tagY = Math.round(car.y - 34);

      // Dark backing shadow
      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.beginPath();
      ctx.roundRect(tagX - 1, tagY - 1, tagW + 2, tagH + 2, 4);
      ctx.fill();

      // Status pill
      ctx.fillStyle = badgeBg;
      ctx.beginPath();
      ctx.roundRect(tagX, tagY, tagW, tagH, 3);
      ctx.fill();
      ctx.strokeStyle = badgeBorder;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Status text
      ctx.fillStyle = "#ffffff";
      ctx.fillText(badgeText, car.x, tagY + tagH / 2 + 1);

      ctx.restore();
    } else if (!isLocal) {
      // Normal In-Race Opponent Floating Name Tag
      ctx.save();
      ctx.fillStyle = "rgba(11, 15, 25, 0.88)";
      ctx.font = "bold 12px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      const txt = name || "Sjåfør";
      const w = ctx.measureText(txt).width + 14;
      ctx.beginPath();
      ctx.roundRect(car.x - w / 2, car.y - 38, w, 20, 6);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.fillText(txt, car.x, car.y - 24);
      ctx.restore();
    }
  }

  function drawMinimap(track, allCars) {
    const canvas = el.minimapCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const worldW = track.worldWidth || 5000;
    const worldH = track.worldHeight || 3500;
    const scale = Math.min((canvas.width - 16) / worldW, (canvas.height - 16) / worldH);
    const offsetX = (canvas.width - worldW * scale) / 2;
    const offsetY = (canvas.height - worldH * scale) / 2;

    // Track path (radar outline - no card background or border)
    const pts = track.points;
    if (pts && pts.length > 0) {
      ctx.beginPath();
      ctx.moveTo(offsetX + pts[0].x * scale, offsetY + pts[0].y * scale);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(offsetX + pts[i].x * scale, offsetY + pts[i].y * scale);
      }
      ctx.closePath();

      // High-contrast dark casing behind track so it pops over any background
      const rw = track.roadWidth || 140;
      ctx.lineWidth = Math.max(6, Math.round((rw + 36) * scale));
      ctx.strokeStyle = "rgba(15, 23, 42, 0.85)";
      ctx.stroke();

      // Bright radar ribbon
      ctx.lineWidth = Math.max(3, Math.round(rw * scale));
      ctx.strokeStyle = "rgba(255, 255, 255, 0.6)";
      ctx.stroke();
    }

    // Start / Finish line marker
    const p0 = (track.rawPoints && track.rawPoints[0]) || (track.points && track.points[0]);
    if (p0) {
      ctx.beginPath();
      ctx.arc(offsetX + p0.x * scale, offsetY + p0.y * scale, 4, 0, Math.PI * 2);
      ctx.fillStyle = "#fbbf24";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#0f172a";
      ctx.stroke();
    }

    if (Array.isArray(allCars)) {
      allCars.forEach(c => {
        const cx = offsetX + c.x * scale;
        const cy = offsetY + c.y * scale;
        const r = c.isMe ? 5 : 3.5;

        // Dark halo for crisp contrast
        ctx.beginPath();
        ctx.arc(cx, cy, r + 1.8, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
        ctx.fill();

        // Car dot
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = c.color || "#38bdf8";
        ctx.fill();

        if (c.isMe) {
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.8;
          ctx.stroke();
        }
      });
    }
  }

  function formatTime(seconds) {
    if (!seconds || seconds <= 0) return "--:--.-";
    const mins = Math.floor(seconds / 60);
    const secs = (seconds % 60).toFixed(1);
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(4, "0")}`;
  }

  function updateHUD(track) {
    const now = performance.now();
    const curLapSecs = (now - state.myCar.lapStartTime) / 1000.0;
    if (el.hudCurrentTime) el.hudCurrentTime.textContent = formatTime(curLapSecs);
    if (el.hudBestLap) el.hudBestLap.textContent = formatTime(state.myCar.bestLap);

    const kmh = Math.round(state.myCar.speed * 0.48);
    if (el.hudSpeedNum) el.hudSpeedNum.textContent = String(kmh);
    if (el.hudLapText) {
      el.hudLapText.textContent = state.myCar.finished ? "MÅL" : `${state.myCar.lap}/${state.laps}`;
    }

    const pct = Math.round(state.myCar.driftBoostCharge * 100);
    if (el.driftMeterBar) {
      el.driftMeterBar.style.width = pct + "%";
      if (pct > 75) {
        el.driftMeterBar.style.background = "linear-gradient(90deg, #38bdf8 0%, #3b82f6 40%, #fbbf24 100%)";
      } else {
        el.driftMeterBar.style.background = "linear-gradient(90deg, #38bdf8 0%, #06b6d4 60%, #3b82f6 100%)";
      }
    }

    if (el.driftMeterWrap && el.driftMeterLabel) {
      if (state.myCar.turboTimer > 0) {
        el.driftMeterLabel.textContent = "TURBO BOOST!";
        el.driftMeterWrap.style.boxShadow = "0 0 16px rgba(56, 189, 248, 0.95)";
      } else if (state.myCar.driftBoostCharge > 0.75) {
        el.driftMeterLabel.textContent = "BOOST KLAR! (RETT OPP)";
        el.driftMeterWrap.style.boxShadow = "0 0 14px rgba(251, 191, 36, 0.9)";
      } else if (state.myCar.isDrifting) {
        el.driftMeterLabel.textContent = `RALLY SLADD ${pct}%`;
        el.driftMeterWrap.style.boxShadow = "0 0 12px rgba(56, 189, 248, 0.8)";
      } else {
        el.driftMeterLabel.textContent = "RALLY SLADD BOOST";
        el.driftMeterWrap.style.boxShadow = "none";
      }
    }

    // Dynamic rank
    const allRacers = [
      { id: state.playerId || "local", lap: state.myCar.lap, checkpoint: state.myCar.checkpoint, finished: state.myCar.finished, finishTime: state.myCar.finishTime },
      ...Object.values(state.opponentCars).map(o => ({ id: o.id, lap: o.lap || 1, checkpoint: o.checkpoint || 0, finished: o.finished || false, finishTime: o.finishTime || 0 })),
    ];
    allRacers.sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      if (a.lap !== b.lap) return b.lap - a.lap;
      return b.checkpoint - a.checkpoint;
    });
    const rank = allRacers.findIndex(r => r.id === (state.playerId || "local")) + 1;
    if (el.hudPosNum) el.hudPosNum.textContent = String(rank > 0 ? rank : 1);
  }

  // =========================================================================
  // MAIN GAME LOOP & SIMULATION
  // =========================================================================

  let lastTime = 0;

  function drawSplitscreenHUD(ctx, vx, vy, vw, vh, car, name, color, playerNum, totalLaps, hudScale = 1) {
    ctx.save();
    ctx.translate(vx, vy);
    ctx.scale(hudScale, hudScale);
    const lvw = vw / hudScale;
    const lvh = vh / hudScale;

    // Symmetrical outer corner badge (P1 on far-left, P2 on far-right)
    const badgeW = Math.min(210, Math.max(140, lvw - 32));
    const badgeH = 34;
    const badgeX = playerNum === 1 ? 16 : lvw - badgeW - 16;
    const badgeY = 14;

    ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
    ctx.beginPath();
    ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 6);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Player color indicator dot
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(badgeX + 13, badgeY + badgeH / 2, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Name & player label
    ctx.fillStyle = "#ffffff";
    ctx.font = "8px 'Press Start 2P', monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const displayName = (name && name.length > 9) ? name.substring(0, 8) + ".." : (name || `P${playerNum}`);
    ctx.fillText(`P${playerNum}: ${displayName}`, badgeX + 24, badgeY + 11);

    // Lap status / Finish time
    if (car.finished) {
      ctx.fillStyle = "#22c55e";
      ctx.font = "7px 'Press Start 2P', monospace";
      ctx.fillText(`MÅL! ${formatTime(car.finishTime)}`, badgeX + 24, badgeY + 23);
    } else {
      ctx.fillStyle = "#94a3b8";
      ctx.font = "7px 'Press Start 2P', monospace";
      ctx.fillText("RUNDE: ", badgeX + 24, badgeY + 23);
      ctx.fillStyle = "#38bdf8";
      ctx.fillText(`${car.lap}/${totalLaps}`, badgeX + 72, badgeY + 23);
    }

    // Bottom-center Drift Boost Meter (sleek, minimal bar)
    const barW = Math.min(180, Math.max(110, lvw * 0.32));
    const barH = 6;
    const barX = (lvw - barW) / 2;
    const barY = lvh - 18;

    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.beginPath();
    ctx.roundRect(barX - 2, barY - 2, barW + 4, barH + 4, 4);
    ctx.fill();

    const pct = Math.max(0, Math.min(1, car.driftBoostCharge));
    if (pct > 0) {
      ctx.fillStyle = car.turboTimer > 0
        ? "#f97316"
        : (pct > 0.75 ? "#fbbf24" : "#38bdf8");
      ctx.beginPath();
      ctx.roundRect(barX, barY, barW * pct, barH, 3);
      ctx.fill();
    }

    if (car.turboTimer > 0 || car.isDrifting || pct > 0.75) {
      ctx.fillStyle = car.turboTimer > 0 ? "#f97316" : (pct > 0.75 ? "#fbbf24" : "#38bdf8");
      ctx.font = "6px 'Press Start 2P', monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(car.turboTimer > 0 ? "TURBO!" : (pct >= 1 ? "BOOST KLAR" : "SLADD"), barX + barW / 2, barY - 4);
    }

    // Splitscreen Winner / Finish Banner Overlay
    if (car.finished) {
      ctx.save();
      const bannerH = 74;
      const bannerY = (lvh - bannerH) / 2;
      ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
      ctx.fillRect(0, bannerY, lvw, bannerH);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.strokeRect(0, bannerY, lvw, bannerH);

      ctx.fillStyle = "#ffffff";
      ctx.font = "16px 'Press Start 2P', monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("MÅLGANG!", lvw / 2, bannerY + 24);

      ctx.font = "8px 'Press Start 2P', monospace";
      ctx.fillStyle = "#38bdf8";
      ctx.fillText(`TID: ${formatTime(car.finishTime)}   BESTE: ${formatTime(car.bestLap)}`, lvw / 2, bannerY + 52);
      ctx.restore();
    }

    ctx.restore();
  }

  function gameLoop(timestamp) {
    if (!lastTime) lastTime = timestamp;
    const dt = Math.min(0.08, (timestamp - lastTime) / 1000.0);
    lastTime = timestamp;

    try {
      const track = getTrack(state.trackId, state.trackSeed);

      if (state.mode === "splitscreen" && state.car1 && state.car2) {
        if (state.isGaragePhase || state.roomStatus !== "racing") {
          state.car1.accelInput = 0;
          state.car1.brakeInput = 0;
          state.car1.steerInput = 0;
          state.car2.accelInput = 0;
          state.car2.brakeInput = 0;
          state.car2.steerInput = 0;
        } else {
          // Player 1 inputs (WASD + optional mobile controller for LEFT screen)
          if (state.car1.finished) {
            state.car1.accelInput = 0;
            state.car1.brakeInput = 0;
            state.car1.steerInput = 0;
          } else {
            const ph = (state.phoneConnected && state.phoneInput) ? state.phoneInput : null;
            const kbUp = state.keysP1.up ? 1 : 0;
            const kbDn = state.keysP1.down ? 1 : 0;
            const kbSt = (state.keysP1.right ? 1 : 0) - (state.keysP1.left ? 1 : 0);
            state.car1.accelInput = Math.max(kbUp, ph ? Number(ph.throttle || 0) : 0);
            state.car1.brakeInput = Math.max(kbDn, ph ? Number(ph.brake || 0) : 0);
            const phSt = ph ? Number(ph.steer || 0) : 0;
            state.car1.steerInput = Math.abs(kbSt) > Math.abs(phSt) ? kbSt : phSt;
          }

          // Player 2 inputs (Arrows for RIGHT screen)
          if (state.car2.finished) {
            state.car2.accelInput = 0;
            state.car2.brakeInput = 0;
            state.car2.steerInput = 0;
          } else {
            state.car2.accelInput = state.keysP2.up ? 1 : 0;
            state.car2.brakeInput = state.keysP2.down ? 1 : 0;
            state.car2.steerInput = (state.keysP2.right ? 1 : 0) - (state.keysP2.left ? 1 : 0);
          }
        }

        updateCarPhysics(state.car1, track, dt);
        updateCarPhysics(state.car2, track, dt);
        resolveCarCarCollision(state.car1, state.car2);

        const maxSpd = Math.max(state.car1.speed, state.car2.speed);
        const maxThrottle = Math.max(state.car1.accelInput, state.car2.accelInput);
        updateEngineAudio(maxSpd, maxThrottle);

        updateParticles(dt);

        resizeCanvas();
        const canvas = el.raceCanvas;
        if (canvas && canvas.width > 0 && canvas.height > 0) {
          const ctx = canvas.getContext("2d");
          const w = canvas.width;
          const h = canvas.height;
          const halfW = Math.floor(w / 2);
          const splitViewScale = getViewportScale(halfW, h, 800, 900);

          // Splitscreen zoom: zoomed in during pre-race car customization, zooming out when ready
          const splitGarageActive = Boolean(el.inGameSplitGarage && !el.inGameSplitGarage.classList.contains("hidden"));
          const splitTargetZoom = splitGarageActive ? 2.3 : 1.15;
          const splitZoomLerp = state.roomStatus === "countdown" ? 0.045 : 0.09;
          state.cam1.zoom += (splitTargetZoom - state.cam1.zoom) * splitZoomLerp;
          state.cam2.zoom += (splitTargetZoom - state.cam2.zoom) * splitZoomLerp;

          // P1 camera update
          const look1 = Math.min(100, state.car1.speed * 0.28);
          state.cam1.x += (state.car1.x + Math.cos(state.car1.angle) * look1 - state.cam1.x) * 0.16;
          state.cam1.y += (state.car1.y + Math.sin(state.car1.angle) * look1 - state.cam1.y) * 0.16;

          // P2 camera update
          const look2 = Math.min(100, state.car2.speed * 0.28);
          state.cam2.x += (state.car2.x + Math.cos(state.car2.angle) * look2 - state.cam2.x) * 0.16;
          state.cam2.y += (state.car2.y + Math.sin(state.car2.angle) * look2 - state.cam2.y) * 0.16;

          // --- VIEWPORT 1 (PLAYER 1 - VENSTRE HALVDEL) ---
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, halfW, h);
          ctx.clip();
          ctx.fillStyle = "#193218";
          ctx.fillRect(0, 0, halfW, h);

          ctx.save();
          ctx.translate(halfW / 2, h / 2);
          ctx.scale(state.cam1.zoom * splitViewScale, state.cam1.zoom * splitViewScale);
          ctx.translate(-state.cam1.x, -state.cam1.y);

          drawTexturedTrack(ctx, track);
          drawSkidmarks(ctx);
          drawParticles(ctx); // Under bilene!

          drawPlayerCar(ctx, state.car2, state.splitP2.color, state.splitP2.name, false);
          drawPlayerCar(ctx, state.car1, state.splitP1.color, state.splitP1.name, true);
          drawTreeCanopies(ctx, track); // Bilene kjører under tretoppene!
          ctx.restore();

          drawSplitscreenHUD(ctx, 0, 0, halfW, h, state.car1, state.splitP1.name, state.splitP1.color, 1, state.laps, splitViewScale);
          ctx.restore();

          // --- VIEWPORT 2 (PLAYER 2 - HØYRE HALVDEL) ---
          ctx.save();
          ctx.beginPath();
          ctx.rect(halfW, 0, w - halfW, h);
          ctx.clip();
          ctx.fillStyle = "#193218";
          ctx.fillRect(halfW, 0, w - halfW, h);

          ctx.save();
          ctx.translate(halfW + (w - halfW) / 2, h / 2);
          ctx.scale(state.cam2.zoom * splitViewScale, state.cam2.zoom * splitViewScale);
          ctx.translate(-state.cam2.x, -state.cam2.y);

          drawTexturedTrack(ctx, track);
          drawSkidmarks(ctx);
          drawParticles(ctx); // Under bilene!

          drawPlayerCar(ctx, state.car1, state.splitP1.color, state.splitP1.name, false);
          drawPlayerCar(ctx, state.car2, state.splitP2.color, state.splitP2.name, true);
          drawTreeCanopies(ctx, track); // Bilene kjører under tretoppene!
          ctx.restore();

          drawSplitscreenHUD(ctx, halfW, 0, w - halfW, h, state.car2, state.splitP2.name, state.splitP2.color, 2, state.laps, splitViewScale);
          ctx.restore();

          // --- VERTIKAL NEON DELELINJE (MIDTEN) ---
          ctx.save();
          ctx.fillStyle = "#38bdf8";
          ctx.shadowColor = "#38bdf8";
          ctx.shadowBlur = 10;
          const divW = Math.max(2, Math.round(4 * splitViewScale));
          ctx.fillRect(halfW - Math.floor(divW / 2), 0, divW, h);
          ctx.shadowBlur = 0;
          ctx.restore();

          // Splitscreen felles radar-minimap i midten på delelinjen
          drawMinimap(track, [
            { x: state.car1.x, y: state.car1.y, color: state.splitP1.color, isMe: true },
            { x: state.car2.x, y: state.car2.y, color: state.splitP2.color, isMe: true }
          ]);
        }

        // Splitscreen race finished handling: gi nestemann tid til å komme i mål, og litt tid før pallen vises!
        if (state.car1.finished || state.car2.finished) {
          if (!state.splitFirstFinishTime) {
            state.splitFirstFinishTime = performance.now();
          }
          if (state.car1.finished && state.car2.finished && !state.splitSecondFinishTime) {
            state.splitSecondFinishTime = performance.now();
          }

          const now = performance.now();
          // Avslutt hvis begge er i mål (3.5s etter nestemann) ELLER etter 12s grace period for nestemann
          const shouldEnd =
            (state.splitSecondFinishTime && now - state.splitSecondFinishTime >= 3500) ||
            (!state.splitSecondFinishTime && now - state.splitFirstFinishTime >= 12000);

          if (shouldEnd && !state.splitPodiumShown) {
            state.splitPodiumShown = true;
            const racers = [
              { name: state.splitP1.name, color: state.splitP1.color, finishTime: state.car1.finishTime, bestLap: state.car1.bestLap, lap: state.car1.lap, finished: state.car1.finished },
              { name: state.splitP2.name, color: state.splitP2.color, finishTime: state.car2.finishTime, bestLap: state.car2.bestLap, lap: state.car2.lap, finished: state.car2.finished },
            ];
            racers.sort((a, b) => {
              if (a.finished && b.finished) return a.finishTime - b.finishTime;
              if (a.finished) return -1;
              if (b.finished) return 1;
              if (a.lap !== b.lap) return b.lap - a.lap;
              return (a.finishTime || 9999) - (b.finishTime || 9999);
            });
            showGameOverPodium(racers);
            return;
          }
        }
      } else {
        // Normal Singleplayer / Online Mode
        if (state.myCar.finished) {
          state.myCar.accelInput = 0;
          state.myCar.brakeInput = 0;
          state.myCar.steerInput = 0;
        } else if (!state.isGaragePhase && state.roomStatus === "racing") {
          const ph = (state.phoneConnected && state.phoneInput) ? state.phoneInput : null;
          const kbUp = state.keys.up ? 1 : 0;
          const kbDn = state.keys.down ? 1 : 0;
          const kbSt = (state.keys.right ? 1 : 0) - (state.keys.left ? 1 : 0);
          state.myCar.accelInput = Math.max(kbUp, ph ? Number(ph.throttle || 0) : 0);
          state.myCar.brakeInput = Math.max(kbDn, ph ? Number(ph.brake || 0) : 0);
          const phSt = ph ? Number(ph.steer || 0) : 0;
          state.myCar.steerInput = Math.abs(kbSt) > Math.abs(phSt) ? kbSt : phSt;
        } else if (state.roomStatus === "countdown") {
          // Allow steering & wheel angling before green flag
          const ph = (state.phoneConnected && state.phoneInput) ? state.phoneInput : null;
          const kbSt = (state.keys.right ? 1 : 0) - (state.keys.left ? 1 : 0);
          const phSt = ph ? Number(ph.steer || 0) : 0;
          state.myCar.accelInput = 0;
          state.myCar.brakeInput = 0;
          state.myCar.steerInput = Math.abs(kbSt) > Math.abs(phSt) ? kbSt : phSt;
        } else {
          state.myCar.accelInput = 0;
          state.myCar.brakeInput = 0;
          state.myCar.steerInput = 0;
        }

        updateCarPhysics(state.myCar, track, dt);
        updateEngineAudio(state.myCar.speed, state.myCar.accelInput);

        // Opponent interpolation
        Object.values(state.opponentCars).forEach(opp => {
          if (opp.targetX !== undefined) {
            opp.x += (opp.targetX - opp.x) * Math.min(1.0, dt * 14.0);
            opp.y += (opp.targetY - opp.y) * Math.min(1.0, dt * 14.0);
            let diff = opp.targetAngle - opp.angle;
            while (diff < -Math.PI) diff += Math.PI * 2;
            while (diff > Math.PI) diff -= Math.PI * 2;
            opp.angle += diff * Math.min(1.0, dt * 14.0);

            if (opp.isDrifting) {
              addIceSprayParticle(opp);
              addSkidmark(opp);
            }
          }
        });

        updateParticles(dt);

        // Render Canvas
        resizeCanvas();
        const canvas = el.raceCanvas;
        if (canvas && canvas.width > 0 && canvas.height > 0) {
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#193218";
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          // Dynamic camera zoom: zoomed in close (2.75x) on the startblocks during garage/pre-race,
          // smoothly zooming out to normal (1.25x) when everyone is ready and countdown begins!
          const NORMAL_ZOOM = 1.25;
          const GARAGE_ZOOM = 2.75;

          const isInPreRacePhase = (state.roomStatus === "lobby" || state.isGaragePhase);
          const isCountdownOrRacing = (state.roomStatus === "countdown" || state.roomStatus === "racing");

          let targetZoom = NORMAL_ZOOM;
          if (isInPreRacePhase) {
            targetZoom = GARAGE_ZOOM;
          } else if (isCountdownOrRacing) {
            targetZoom = NORMAL_ZOOM;
          }

          const viewScale = getViewportScale(canvas.width, canvas.height);
          const effectiveZoom = state.camera.zoom * viewScale;

          // Smooth zoom interpolation: slightly gentler rate during countdown for cinematic reveal
          const zoomLerp = state.roomStatus === "countdown" ? 0.045 : 0.09;
          state.camera.zoom += (targetZoom - state.camera.zoom) * zoomLerp;

          // Camera follow target
          let targetCamX = state.myCar.x;
          let targetCamY = state.myCar.y;

          if (isCountdownOrRacing) {
            const lookahead = Math.min(110, state.myCar.speed * 0.3);
            targetCamX += Math.cos(state.myCar.angle) * lookahead;
            targetCamY += Math.sin(state.myCar.angle) * lookahead;
          } else if (isInPreRacePhase) {
            // When side garage menu is open, shift camera in world space
            // so the car is visually centered in the remaining visible track area on the left!
            const sideMenuOpen = el.inGameGarage && !el.inGameGarage.classList.contains("hidden");
            if (sideMenuOpen) {
              const sidebarW = el.inGameGarage.offsetWidth || 350;
              const rect = canvas.getBoundingClientRect();
              const pxPerCss = rect.width > 0 ? (canvas.width / rect.width) : 1;
              const sidebarPx = sidebarW * pxPerCss;
              if (canvas.width - sidebarPx >= 250 * pxPerCss) {
                targetCamX += (sidebarPx * 0.5) / Math.max(0.5, effectiveZoom);
              }
            }
          }

          state.camera.x += (targetCamX - state.camera.x) * 0.14;
          state.camera.y += (targetCamY - state.camera.y) * 0.14;

          ctx.save();
          ctx.translate(canvas.width / 2, canvas.height / 2);
          ctx.scale(effectiveZoom, effectiveZoom);
          ctx.translate(-state.camera.x, -state.camera.y);

          drawTexturedTrack(ctx, track);
          drawSkidmarks(ctx);
          drawParticles(ctx); // EFFECTS STRICTLY UNDER CARS!

          const allMinimapCars = [];
          Object.values(state.opponentCars).forEach(opp => {
            drawPlayerCar(ctx, opp, opp.color, opp.name, false);
            allMinimapCars.push({ x: opp.x, y: opp.y, color: opp.color, isMe: false });
          });

          drawPlayerCar(ctx, state.myCar, state.driverColor, state.driverName, true);
          allMinimapCars.push({ x: state.myCar.x, y: state.myCar.y, color: state.driverColor, isMe: true });

          // Bilene kjører under tretoppene!
          drawTreeCanopies(ctx, track);

          ctx.restore();

          drawMinimap(track, allMinimapCars);

          // Finish banner overlay for Solo / Online mode
          if (state.myCar.finished) {
            ctx.save();
            ctx.scale(viewScale, viewScale);
            const lcw = canvas.width / viewScale;
            const lch = canvas.height / viewScale;
            const bannerH = 76;
            const bannerY = (lch - bannerH) / 2;
            ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
            ctx.fillRect(0, bannerY, lcw, bannerH);
            ctx.strokeStyle = state.driverColor || "#38bdf8";
            ctx.lineWidth = 2;
            ctx.strokeRect(0, bannerY, lcw, bannerH);

            ctx.fillStyle = "#ffffff";
            ctx.font = "18px 'Press Start 2P', monospace";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("FINISH!", lcw / 2, bannerY + 26);

            ctx.font = "8px 'Press Start 2P', monospace";
            ctx.fillStyle = "#38bdf8";
            ctx.fillText(`TID: ${formatTime(state.myCar.finishTime)}   BESTE: ${formatTime(state.myCar.bestLap)}`, lcw / 2, bannerY + 54);
            ctx.restore();
          }
        }

        updateHUD(track);

        if (state.mode === "solo" && state.myCar.finished) {
          if (!state.soloFinishTimer) {
            state.soloFinishTimer = setTimeout(() => {
              state.soloFinishTimer = null;
              showGameOverPodium([
                { name: state.driverName, color: state.driverColor, finishTime: state.myCar.finishTime, bestLap: state.myCar.bestLap, lap: state.myCar.lap, finished: true },
              ]);
            }, 3500);
          }
        }
      }
    } catch (err) {
      console.error("Game loop error:", err);
    }

    state.animFrameId = requestAnimationFrame(gameLoop);
  }

  function startSimulation() {
    stopSimulation();
    lastTime = 0;
    state.animFrameId = requestAnimationFrame(gameLoop);
  }

  function stopSimulation() {
    if (state.animFrameId) {
      cancelAnimationFrame(state.animFrameId);
      state.animFrameId = null;
    }
  }

  // =========================================================================
  // MULTIDEVICE ROOM SYNC
  // =========================================================================

  async function syncTelemetryWithServer() {
    if (!state.roomCode || !state.playerId || state.roomStatus === "lobby") return;
    try {
      const resp = await fetch("/api/turbosladd/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: state.roomCode,
          playerId: state.playerId,
          telemetry: {
            x: state.myCar.x,
            y: state.myCar.y,
            angle: state.myCar.angle,
            vx: state.myCar.vx,
            vy: state.myCar.vy,
            speed: state.myCar.speed,
            isDrifting: state.myCar.isDrifting,
            driftCharge: Math.round((state.myCar.driftBoostCharge || 0) * 100),
            lap: state.myCar.lap,
            checkpoint: state.myCar.checkpoint,
            finished: state.myCar.finished,
            finishTime: state.myCar.finishTime,
            bestLap: state.myCar.bestLap,
          },
        }),
      });
      const data = await resp.json();
      if (data && data.ok) {
        handleServerStateUpdate(data);
      }
    } catch (e) {}
  }

  function handleServerStateUpdate(data) {
    const prevStatus = state.roomStatus;
    state.roomStatus = data.status;

    if (data.status === "countdown") {
      el.countdownOverlay.classList.remove("hidden");
      const rem = Math.ceil(data.countdownRemaining || 3);
      el.countdownText.textContent = rem > 0 ? String(rem) : "GO";
    } else if (data.status === "racing") {
      if (prevStatus === "countdown") {
        el.countdownText.textContent = "GO";
        playTone(880, 0.45, "triangle", 0.4);
        setTimeout(() => el.countdownOverlay.classList.add("hidden"), 700);
      } else {
        el.countdownOverlay.classList.add("hidden");
      }
    } else if (data.status === "finished") {
      stopRoomSync();
      const standings = (data.players || []).slice().sort((a, b) => {
        const aForfeit = !!(a.forfeit || a.left);
        const bForfeit = !!(b.forfeit || b.left);
        if (aForfeit && !bForfeit) return 1;
        if (!aForfeit && bForfeit) return -1;
        if (a.finished && b.finished) return (a.finishTime || 0) - (b.finishTime || 0);
        if (a.finished) return -1;
        if (b.finished) return 1;
        if ((a.lap || 1) !== (b.lap || 1)) return (b.lap || 1) - (a.lap || 1);
        return (b.checkpoint || 0) - (a.checkpoint || 0);
      });
      showGameOverPodium(standings);
    }

    (data.players || []).forEach(p => {
      if (p.id !== state.playerId) {
        const color = p.color || (p.avatar ? extractCharacterColor(p.avatar) : "#ef4444");
        if (!state.opponentCars[p.id]) {
          state.opponentCars[p.id] = {
            id: p.id,
            name: p.name,
            color: color,
            bodyId: 1,
            wheelId: p.wheelId || 1,
            accessories: p.accessories || [],
            x: p.x,
            y: p.y,
            angle: p.angle,
            targetX: p.x,
            targetY: p.y,
            targetAngle: p.angle,
            speed: p.speed,
            isDrifting: p.isDrifting,
            lap: p.lap,
            checkpoint: p.checkpoint,
            finished: p.finished,
            finishTime: p.finishTime,
          };
        } else {
          const opp = state.opponentCars[p.id];
          opp.color = color;
          opp.bodyId = 1;
          opp.wheelId = p.wheelId || opp.wheelId || 1;
          opp.accessories = p.accessories || opp.accessories || [];
          opp.targetX = p.x;
          opp.targetY = p.y;
          opp.targetAngle = p.angle;
          opp.speed = p.speed;
          opp.isDrifting = p.isDrifting;
          opp.lap = p.lap;
          opp.checkpoint = p.checkpoint;
          opp.finished = p.finished;
          opp.finishTime = p.finishTime;
        }
      }
    });
  }

  function startRoomSync() {
    stopRoomSync();
    state.syncTimerId = setInterval(syncTelemetryWithServer, 66); // 15 Hz
  }

  function stopRoomSync() {
    if (state.syncTimerId) {
      clearInterval(state.syncTimerId);
      state.syncTimerId = null;
    }
  }

  // =========================================================================
  // ROOM LOBBY POLLING & PRE-RACE STANDBY
  // =========================================================================

  let countdownTimer = null;
  function runCountdown(callback) {
    if (countdownTimer) clearInterval(countdownTimer);
    state.roomStatus = "countdown";
    state.isGaragePhase = false;
    if (el.viewGame) el.viewGame.classList.remove("pre-race-active");

    if (el.inGameGarage) el.inGameGarage.classList.add("hidden");
    if (el.inGameSplitGarage) el.inGameSplitGarage.classList.add("hidden");
    if (el.inGameStandbyBanner) el.inGameStandbyBanner.classList.add("hidden");

    if (el.countdownOverlay) el.countdownOverlay.classList.remove("hidden");
    let count = 3;
    if (el.countdownText) {
      el.countdownText.textContent = "3";
      el.countdownText.classList.remove("go");
      el.countdownText.classList.remove("pop");
      void el.countdownText.offsetWidth;
      el.countdownText.classList.add("pop");
    }
    playTone(440, 0.15, "triangle", 0.3);

    countdownTimer = setInterval(() => {
      count--;
      if (count > 0) {
        if (el.countdownText) {
          el.countdownText.textContent = String(count);
          el.countdownText.classList.remove("go");
          el.countdownText.classList.remove("pop");
          void el.countdownText.offsetWidth;
          el.countdownText.classList.add("pop");
        }
        playTone(440, 0.15, "triangle", 0.3);
      } else if (count === 0) {
        if (el.countdownText) {
          el.countdownText.textContent = "GO";
          el.countdownText.classList.add("go");
          el.countdownText.classList.remove("pop");
          void el.countdownText.offsetWidth;
          el.countdownText.classList.add("pop");
        }
        playTone(880, 0.45, "triangle", 0.4);
      } else {
        clearInterval(countdownTimer);
        countdownTimer = null;
        if (el.countdownOverlay) el.countdownOverlay.classList.add("hidden");
        state.roomStatus = "racing";
        if (callback) callback();
      }
    }, 900);
  }

  function updateInGameStandbyUI(players) {
    if (!el.inGameStandbyBanner) return;
    const active = (players || []).filter(p => !p.left && !p.forfeit);
    const readyCount = active.filter(p => p.isReady).length;
    const totalCount = active.length;

    if (el.standbyReadyCount) {
      el.standbyReadyCount.textContent = `${readyCount}/${totalCount} klare`;
    }
    if (el.standbyWaitingText) {
      if (readyCount === totalCount && totalCount > 0) {
        el.standbyWaitingText.textContent = "Alle er klare! Gjør deg klar til start...";
      } else {
        const notReady = totalCount - readyCount;
        el.standbyWaitingText.textContent = `Venter på at ${notReady} sjåfør${notReady > 1 ? 'er' : ''} velger bil...`;
      }
    }
    if (el.btnHostForceStart) {
      if (state.isHost && totalCount >= 1) {
        el.btnHostForceStart.classList.remove("hidden");
      } else {
        el.btnHostForceStart.classList.add("hidden");
      }
    }
  }

  function handleRaceCountdownStart(data) {
    if (state.roomStatus === "racing") return;
    state.roomStatus = data.status || "countdown";
    state.isGaragePhase = false;
    if (el.viewGame) el.viewGame.classList.remove("pre-race-active");

    if (el.inGameGarage) el.inGameGarage.classList.add("hidden");
    if (el.inGameSplitGarage) el.inGameSplitGarage.classList.add("hidden");
    if (el.inGameStandbyBanner) el.inGameStandbyBanner.classList.add("hidden");

    if (state.roomStatus === "countdown") {
      if (el.countdownOverlay) el.countdownOverlay.classList.remove("hidden");
      const rem = Math.ceil(data.countdownRemaining || 3);
      if (el.countdownText) {
        el.countdownText.textContent = rem > 0 ? String(rem) : "GO";
        if (rem === 0) el.countdownText.classList.add("go");
        else el.countdownText.classList.remove("go");
        el.countdownText.classList.remove("pop");
        void el.countdownText.offsetWidth;
        el.countdownText.classList.add("pop");
      }
      playTone(440, 0.15, "triangle", 0.3);

      const waitMs = Math.max(800, ((data.countdownRemaining || 3) * 1000) + 150);
      setTimeout(() => {
        if (state.roomStatus === "countdown") {
          state.roomStatus = "racing";
          if (el.countdownText) {
            el.countdownText.textContent = "GO";
            el.countdownText.classList.add("go");
            el.countdownText.classList.remove("pop");
            void el.countdownText.offsetWidth;
            el.countdownText.classList.add("pop");
          }
          playTone(880, 0.45, "triangle", 0.4);
          setTimeout(() => {
            if (el.countdownOverlay) el.countdownOverlay.classList.add("hidden");
          }, 750);
        }
      }, waitMs);
    } else {
      if (el.countdownOverlay) el.countdownOverlay.classList.add("hidden");
    }

    startRoomSync();
  }

  async function pollLobbyState() {
    if (!state.roomCode) return;
    try {
      const resp = await fetch(`/api/turbosladd/state?room=${encodeURIComponent(state.roomCode)}&player=${encodeURIComponent(state.playerId)}`);
      const data = await resp.json();
      if (data && data.ok) {
        state.isHost = Boolean(data.isHost);
        state.trackId = data.trackId || "rally_random";
        if (data.trackSeed) state.trackSeed = data.trackSeed;
        state.laps = data.laps || 3;
        state.maxPlayers = data.maxPlayers || 16;
        state.players = data.players || [];

        // Sync driver specs if server assigned or updated
        const me = (data.players || []).find(p => p.id === state.playerId);
        if (me) {
          if (me.color && me.color.toLowerCase() !== (state.driverColor || "").toLowerCase()) {
            state.driverColor = me.color;
            state.myCar.color = me.color;
            localStorage.setItem("ts_driver_color", me.color);
          }
          state.driverBodyId = 1;
          state.myCar.bodyId = 1;
          if (me.wheelId && me.wheelId !== state.driverWheelId) {
            state.driverWheelId = me.wheelId;
            state.myCar.wheelId = me.wheelId;
            localStorage.setItem("ts_driver_wheel_id", me.wheelId);
          }
          if (me.accessories) {
            state.driverAccessories = me.accessories;
            state.myCar.accessories = me.accessories;
            localStorage.setItem("ts_driver_accessories", JSON.stringify(me.accessories));
          }
          const isCurrentlyInGarage = el.inGameGarage && !el.inGameGarage.classList.contains("hidden");
          if (!isCurrentlyInGarage) {
            state.myCar.isReady = Boolean(me.isReady);
          }
        }

        // Sync opponent cars on startline
        const track = getTrack(state.trackId, state.trackSeed);
        const gridSlots = getStartGridSlots(track, 16);
        (data.players || []).forEach(p => {
          if (p.id !== state.playerId && !p.left && !p.forfeit) {
            const pSlot = gridSlots[(p.slot || 0) % 16];
            const pColor = p.color || (p.avatar ? extractCharacterColor(p.avatar) : "#ef4444");
            if (!state.opponentCars[p.id]) {
              state.opponentCars[p.id] = {
                id: p.id,
                name: p.name,
                color: pColor,
                bodyId: 1,
                wheelId: p.wheelId || 1,
                accessories: p.accessories || [],
                isReady: Boolean(p.isReady),
                x: (p.x !== 0 || p.y !== 0) ? p.x : pSlot.x,
                y: (p.x !== 0 || p.y !== 0) ? p.y : pSlot.y,
                angle: (p.x !== 0 || p.y !== 0) ? p.angle : pSlot.angle,
                targetX: (p.x !== 0 || p.y !== 0) ? p.x : pSlot.x,
                targetY: (p.x !== 0 || p.y !== 0) ? p.y : pSlot.y,
                targetAngle: (p.x !== 0 || p.y !== 0) ? p.angle : pSlot.angle,
                speed: p.speed || 0,
                isDrifting: Boolean(p.isDrifting),
                lap: p.lap || 1,
                checkpoint: p.checkpoint || 0,
                finished: Boolean(p.finished),
                finishTime: p.finishTime || 0,
              };
            } else {
              const opp = state.opponentCars[p.id];
              opp.name = p.name;
              opp.color = pColor;
              opp.bodyId = 1;
              opp.wheelId = p.wheelId || 1;
              opp.accessories = p.accessories || opp.accessories || [];
              opp.isReady = Boolean(p.isReady);
              if (state.roomStatus === "lobby") {
                opp.x = pSlot.x;
                opp.y = pSlot.y;
                opp.angle = pSlot.angle;
                opp.targetX = pSlot.x;
                opp.targetY = pSlot.y;
                opp.targetAngle = pSlot.angle;
              } else {
                opp.targetX = p.x;
                opp.targetY = p.y;
                opp.targetAngle = p.angle;
              }
            }
          }
        });

        updateInGameStandbyUI(data.players || []);
        renderLoungeRacers(data.players);
        renderLoungeCarPreview();
        updateLoungeSettingsUI();

        if (data.status === "countdown" || data.status === "racing") {
          handleRaceCountdownStart(data);
        }
      }
    } catch (e) {}
  }

  function startLobbyPolling() {
    stopLobbyPolling();
    pollLobbyState();
    state.lobbyPollTimerId = setInterval(pollLobbyState, 750);
  }

  function stopLobbyPolling() {
    if (state.lobbyPollTimerId) {
      clearInterval(state.lobbyPollTimerId);
      state.lobbyPollTimerId = null;
    }
  }

  function renderLoungeRacers(players) {
    if (!el.racersGrid) return;
    el.racersGrid.innerHTML = "";
    if (el.racersCountBadge) {
      el.racersCountBadge.textContent = `${players.length}/${state.maxPlayers || 16}`;
    }

    players.forEach((p, idx) => {
      const card = document.createElement("div");
      card.className = "racer-slot-card occupied" + (p.id === state.playerId ? " is-me" : "");
      const color = p.color || (p.avatar ? extractCharacterColor(p.avatar) : "#ef4444");
      const pWheelId = p.wheelId || 1;
      const pAccessories = p.accessories || [];

      const miniCanvas = document.createElement("canvas");
      miniCanvas.width = 44;
      miniCanvas.height = 44;
      miniCanvas.style.width = "40px";
      miniCanvas.style.height = "40px";
      miniCanvas.style.borderRadius = "8px";
      miniCanvas.style.background = "radial-gradient(circle, #1e293b 0%, #0b0f19 100%)";
      miniCanvas.style.border = `1.5px solid ${color}`;
      miniCanvas.style.boxShadow = `0 0 8px ${color}33`;
      drawCarPreviewOnCanvas(miniCanvas, pWheelId, pAccessories, color);

      const wheelDef = WHEEL_DEFS.find(w => w.id === pWheelId) || WHEEL_DEFS[0];
      const accCount = pAccessories.length;
      const accText = accCount > 0 ? `${accCount} utstyr` : "Standard";

      card.innerHTML = `
        <div class="racer-slot-num">${idx + 1}</div>
        <div class="racer-car-preview-slot" style="display:flex;align-items:center;"></div>
        <div class="racer-info-wrap">
          <div class="racer-name" style="display:flex;align-items:center;gap:0.4rem;">
            <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${color};box-shadow:0 0 6px ${color};"></span>
            <span>${escapeHtml(p.name)}${p.isHost ? " (Vert)" : ""}${p.id === state.playerId ? " (Deg)" : ""}</span>
          </div>
          <div class="racer-subtext">${escapeHtml(wheelDef.name)} • ${escapeHtml(accText)}</div>
        </div>
        <span class="racer-ready-tag ${p.isReady ? "ready" : "waiting"}">
          ${p.isReady ? "KLAR" : "VENTER..."}
        </span>
      `;
      card.querySelector(".racer-car-preview-slot").appendChild(miniCanvas);
      el.racersGrid.appendChild(card);
    });

    const maxSlots = Math.min(16, Math.max(state.maxPlayers || 4, players.length));
    for (let i = players.length; i < maxSlots; i++) {
      const emptyCard = document.createElement("div");
      emptyCard.className = "racer-slot-card empty";
      emptyCard.innerHTML = `
        <div class="racer-slot-num">${i + 1}</div>
        <div class="racer-subtext" style="color:#64748b;">Ledig startspor...</div>
      `;
      el.racersGrid.appendChild(emptyCard);
    }

    if (el.btnHostStartRace) {
      if (state.isHost) {
        el.btnHostStartRace.classList.remove("hidden");
      } else {
        el.btnHostStartRace.classList.add("hidden");
      }
    }
  }

  function launchSplitscreenRace() {
    state.mode = "splitscreen";
    state.roomStatus = "lobby";
    state.isGaragePhase = true;
    state.skidmarks = [];
    state.particles = [];
    state.splitFinishTriggered = false;
    state.splitFirstFinishTime = null;
    state.splitSecondFinishTime = null;
    state.splitPodiumShown = false;
    state.keysP1 = { up: false, down: false, left: false, right: false };
    state.keysP2 = { up: false, down: false, left: false, right: false };

    if (el.selectSplitTrack) {
      state.trackId = el.selectSplitTrack.value || state.trackId || "rally_random";
    }
    if (el.controlSplitLaps) {
      const activeBtn = el.controlSplitLaps.querySelector(".seg-btn.active");
      if (activeBtn && activeBtn.dataset.laps) {
        state.splitLaps = parseInt(activeBtn.dataset.laps, 10) || 3;
      }
    }
    state.laps = state.splitLaps || 3;

    const p1Name = (el.inputSplitP1Name && el.inputSplitP1Name.value.trim()) || "Spiller 1";
    const p2Name = (el.inputSplitP2Name && el.inputSplitP2Name.value.trim()) || "Spiller 2";
    state.splitP1.name = p1Name;
    state.splitP2.name = p2Name;
    if (el.splitP1GarageName) el.splitP1GarageName.textContent = p1Name;
    if (el.splitP2GarageName) el.splitP2GarageName.textContent = p2Name;

    const track = getTrack(state.trackId, state.trackSeed);
    state.car1 = createCarState(0, track, 1, state.splitP1.wheelId || 1, state.splitP1.color || "#f97316", state.splitP1.accessories || []);
    state.car2 = createCarState(1, track, 1, state.splitP2.wheelId || 2, state.splitP2.color || "#06b6d4", state.splitP2.accessories || []);
    state.car1.isReady = false;
    state.car2.isReady = false;
    state.cam1 = { x: state.car1.x, y: state.car1.y, zoom: 2.3 };
    state.cam2 = { x: state.car2.x, y: state.car2.y, zoom: 2.3 };

    const p1Col = document.querySelector(".split-garage-col.card-p1");
    const p2Col = document.querySelector(".split-garage-col.card-p2");
    if (p1Col) p1Col.classList.remove("ready-closed");
    if (p2Col) p2Col.classList.remove("ready-closed");
    const p1Reopen = document.getElementById("btnSplitP1Reopen");
    const p2Reopen = document.getElementById("btnSplitP2Reopen");
    if (p1Reopen) p1Reopen.classList.add("hidden");
    if (p2Reopen) p2Reopen.classList.add("hidden");

    if (el.btnSplitP1Ready) {
      el.btnSplitP1Ready.textContent = "KLAR";
      el.btnSplitP1Ready.classList.remove("ready-active");
    }
    if (el.btnSplitP2Ready) {
      el.btnSplitP2Ready.textContent = "KLAR";
      el.btnSplitP2Ready.classList.remove("ready-active");
    }

    showView("game");
    resizeCanvas();
    if (el.raceCanvas) el.raceCanvas.focus();

    if (el.inGameSplitGarage) el.inGameSplitGarage.classList.remove("hidden");
    if (el.inGameGarage) el.inGameGarage.classList.add("hidden");
    if (el.inGameStandbyBanner) el.inGameStandbyBanner.classList.add("hidden");
    if (el.countdownOverlay) el.countdownOverlay.classList.add("hidden");

    if (splitP1Customizer) splitP1Customizer.refresh();
    if (splitP2Customizer) splitP2Customizer.refresh();

    startSimulation();
  }

  function launchOnlineRace(data) {
    state.mode = "online";
    state.roomStatus = data.status || "lobby";
    state.isGaragePhase = (state.roomStatus === "lobby");
    state.opponentCars = {};
    state.skidmarks = [];
    state.particles = [];
    state.keys = { up: false, down: false, left: false, right: false };

    if (data.trackId) state.trackId = data.trackId;
    if (data.trackSeed) state.trackSeed = data.trackSeed;
    if (data.laps) state.laps = Number(data.laps) || state.laps || 3;

    const track = getTrack(state.trackId, state.trackSeed);
    let myPlayer = (data.players || []).find(p => p.id === state.playerId || p.isMe);
    if (!myPlayer && (data.isHost || state.isHost)) {
      myPlayer = (data.players || []).find(p => p.isHost) || (data.players || [])[0];
    }
    if (!myPlayer) {
      const myName = (state.driverName || "").toLowerCase();
      myPlayer = (data.players || []).find(p => (p.name || "").toLowerCase() === myName) || (data.players || [])[0];
    }
    const mySlot = myPlayer ? myPlayer.slot : 0;
    if (myPlayer) {
      state.playerId = myPlayer.id;
      if (myPlayer.wheelId) state.driverWheelId = myPlayer.wheelId;
      if (myPlayer.accessories) state.driverAccessories = myPlayer.accessories;
      if (myPlayer.color) {
        state.driverColor = myPlayer.color;
      } else if (myPlayer.avatar) {
        state.driverColor = extractCharacterColor(myPlayer.avatar, state.driverColor);
      }
      if (myPlayer.name) {
        state.driverName = myPlayer.name;
      }
      localStorage.setItem("ts_driver_color", state.driverColor);
      localStorage.setItem("ts_driver_wheel_id", state.driverWheelId);
      localStorage.setItem("ts_driver_accessories", JSON.stringify(state.driverAccessories));
    }

    // Always start unready in the pre-race lobby phase so the customize garage opens!
    if (state.roomStatus === "lobby") {
      state.myCar.isReady = false;
      if (state.mode === "online" && state.roomCode && state.playerId) {
        fetch("/api/turbosladd/ready", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ roomCode: state.roomCode, playerId: state.playerId, ready: false }),
        }).catch(() => {});
      }
    } else {
      state.myCar.isReady = myPlayer ? Boolean(myPlayer.isReady) : false;
    }

    state.myCar.bodyId = 1;
    state.myCar.wheelId = state.driverWheelId || 1;
    state.myCar.accessories = state.driverAccessories || [];
    state.myCar.color = state.driverColor || "#ef4444";

    resetCarToSlot(state.myCar, track, mySlot);

    // Place opponents at starting grid slots
    const gridSlots = getStartGridSlots(track, 16);
    (data.players || []).forEach(p => {
      if (p.id !== state.playerId && !p.left && !p.forfeit) {
        const pSlot = gridSlots[(p.slot || 0) % 16];
        const pColor = p.color || (p.avatar ? extractCharacterColor(p.avatar) : "#ef4444");
        state.opponentCars[p.id] = {
          id: p.id,
          name: p.name,
          color: pColor,
          bodyId: 1,
          wheelId: p.wheelId || 1,
          accessories: p.accessories || [],
          isReady: Boolean(p.isReady),
          x: (p.x !== 0 || p.y !== 0) ? p.x : pSlot.x,
          y: (p.x !== 0 || p.y !== 0) ? p.y : pSlot.y,
          angle: (p.x !== 0 || p.y !== 0) ? p.angle : pSlot.angle,
          targetX: (p.x !== 0 || p.y !== 0) ? p.x : pSlot.x,
          targetY: (p.x !== 0 || p.y !== 0) ? p.y : pSlot.y,
          targetAngle: (p.x !== 0 || p.y !== 0) ? p.angle : pSlot.angle,
          speed: p.speed || 0,
          isDrifting: Boolean(p.isDrifting),
          lap: p.lap || 1,
          checkpoint: p.checkpoint || 0,
          finished: Boolean(p.finished),
          finishTime: p.finishTime || 0,
        };
      }
    });

    showView("game");
    resizeCanvas();
    if (el.raceCanvas) el.raceCanvas.focus();

    if (state.roomStatus === "lobby") {
      state.isGaragePhase = true;
      state.camera.zoom = 2.75;
      if (el.viewGame) el.viewGame.classList.add("pre-race-active");
      if (state.myCar.isReady) {
        if (el.inGameGarage) el.inGameGarage.classList.add("hidden");
        if (el.inGameStandbyBanner) el.inGameStandbyBanner.classList.remove("hidden");
      } else {
        if (el.inGameGarage) el.inGameGarage.classList.remove("hidden");
        if (el.inGameStandbyBanner) el.inGameStandbyBanner.classList.add("hidden");
      }
      if (el.inGameSplitGarage) el.inGameSplitGarage.classList.add("hidden");

      if (state.roomCode && el.inGameRoomCodePill && el.inGameRoomCodeText) {
        el.inGameRoomCodePill.classList.remove("hidden");
        el.inGameRoomCodeText.textContent = state.roomCode;
      }

      updateInGameStandbyUI(data.players || []);
      if (inGameCustomizer) inGameCustomizer.refresh();
      startLobbyPolling();
    } else if (state.roomStatus === "countdown" || state.roomStatus === "racing") {
      if (el.inGameGarage) el.inGameGarage.classList.add("hidden");
      if (el.inGameSplitGarage) el.inGameSplitGarage.classList.add("hidden");
      if (el.inGameStandbyBanner) el.inGameStandbyBanner.classList.add("hidden");
      handleServerStateUpdate(data);
    }

    startSimulation();
    startRoomSync();
  }

  function launchSoloTimeTrial() {
    state.mode = "solo";
    state.roomStatus = "lobby";
    state.isGaragePhase = true;
    state.opponentCars = {};
    state.skidmarks = [];
    state.particles = [];
    state.keys = { up: false, down: false, left: false, right: false };

    if (state.soloFinishTimer) {
      clearTimeout(state.soloFinishTimer);
      state.soloFinishTimer = null;
    }

    // Explicitly synchronize track and laps from Solo UI
    if (el.selectSoloTrack) {
      state.trackId = el.selectSoloTrack.value || state.trackId || "rally_random";
    }
    if (el.controlSoloLaps) {
      const activeBtn = el.controlSoloLaps.querySelector(".seg-btn.active");
      if (activeBtn && activeBtn.dataset.laps) {
        state.laps = parseInt(activeBtn.dataset.laps, 10) || 3;
      }
    }

    state.myCar.isReady = false;
    state.isGaragePhase = true;
    state.camera.zoom = 2.75;
    if (el.viewGame) el.viewGame.classList.add("pre-race-active");
    state.myCar.finished = false;
    state.myCar.finishTime = 0;
    state.myCar.lap = 1;
    state.myCar.checkpoint = 0;
    state.myCar.speed = 0;
    state.myCar.vx = 0;
    state.myCar.vy = 0;
    state.myCar.bodyId = 1;
    state.myCar.wheelId = state.driverWheelId || 1;
    state.myCar.accessories = state.driverAccessories || [];
    state.myCar.color = state.driverColor || "#ef4444";

    const track = getTrack(state.trackId, state.trackSeed);
    resetCarToSlot(state.myCar, track, 0);

    showView("game");
    resizeCanvas();
    if (el.raceCanvas) el.raceCanvas.focus();

    if (el.inGameGarage) el.inGameGarage.classList.remove("hidden");
    if (el.inGameSplitGarage) el.inGameSplitGarage.classList.add("hidden");
    if (el.inGameStandbyBanner) el.inGameStandbyBanner.classList.add("hidden");
    if (el.inGameRoomCodePill) el.inGameRoomCodePill.classList.add("hidden");
    if (el.countdownOverlay) el.countdownOverlay.classList.add("hidden");

    if (inGameCustomizer) inGameCustomizer.refresh();

    startSimulation();
  }

  function showGameOverPodium(racers) {
    stopSimulation();
    stopRoomSync();
    stopEngineSound();

    el.podiumStandings.innerHTML = "";
    if (el.podiumDesc) {
      const allOthersGaveUp = racers.length >= 2 && racers.slice(1).every(r => r.forfeit || r.left);
      if (allOthersGaveUp) {
        el.podiumDesc.textContent = "Motstanderen ga opp! Du vant løpet!";
      } else {
        el.podiumDesc.textContent = "Løpet er fullført. Her er resultatlisten:";
      }
    }

    racers.forEach((r, idx) => {
      const row = document.createElement("div");
      row.className = "podium-row" + (idx === 0 ? " rank-1" : "");
      const medal = idx === 0 ? "1ST" : idx === 1 ? "2ND" : idx === 2 ? "3RD" : `${idx + 1}TH`;
      let timeText = "";
      if (r.forfeit || r.left) {
        timeText = "Ga opp";
      } else if (r.finished && r.finishTime > 0) {
        timeText = formatTime(r.finishTime);
      } else if (idx === 0) {
        timeText = "Vinner!";
      } else if (r.lap && r.lap > 1) {
        timeText = `Runde ${r.lap}`;
      } else {
        timeText = "Ikke i mål";
      }
      row.innerHTML = `
        <div class="podium-left">
          <span class="podium-medal">${medal}</span>
          <span class="podium-color-dot" style="background:${r.color || '#38bdf8'};"></span>
          <span class="podium-name">${escapeHtml(r.name)}</span>
        </div>
        <div class="podium-time">${timeText}</div>
      `;
      el.podiumStandings.appendChild(row);
    });

    el.modalPodium.classList.remove("hidden");
  }

  // =========================================================================
  // LOUNGE SETTINGS (Decided in lobby by host, synced to all players)
  // =========================================================================

  function updateLoungeSettingsUI() {
    const trackNames = {
      rally_random: "Tilfeldig Rallyetappe",
      grand_prix: "Skogsrally Grand Prix",
      fjord_drift: "Fjordsvingen Rally",
      fjellpasset: "Fjellpasset Rally",
    };
    if (el.loungeTrackName) {
      el.loungeTrackName.textContent = trackNames[state.trackId] || state.trackId;
    }
    if (el.loungeLapsBadge) {
      el.loungeLapsBadge.textContent = `${state.laps} runder`;
    }

    if (el.loungeSelectTrack) {
      el.loungeSelectTrack.value = state.trackId;
      el.loungeSelectTrack.disabled = !state.isHost;
      el.loungeSelectTrack.style.cursor = state.isHost ? "pointer" : "not-allowed";
      el.loungeSelectTrack.style.opacity = state.isHost ? "1" : "0.75";
    }

    if (el.loungeControlLaps) {
      const lapBtns = el.loungeControlLaps.querySelectorAll(".seg-btn");
      lapBtns.forEach(btn => {
        const btnLaps = parseInt(btn.dataset.laps, 10);
        btn.classList.toggle("active", btnLaps === state.laps);
        btn.disabled = !state.isHost;
        btn.style.opacity = state.isHost ? "1" : (btnLaps === state.laps ? "1" : "0.45");
        btn.style.cursor = state.isHost ? "pointer" : "not-allowed";
      });
    }

    if (el.loungeHostSettingsCard) {
      if (state.isHost) {
        el.loungeHostSettingsCard.classList.remove("hidden");
      } else {
        el.loungeHostSettingsCard.classList.add("hidden");
      }
    }

    if (el.loungeHostOnlyHint) {
      if (state.isHost) {
        el.loungeHostOnlyHint.textContent = "Du er romvert (du bestemmer bane & runder)";
        el.loungeHostOnlyHint.classList.add("is-host");
      } else {
        el.loungeHostOnlyHint.textContent = "Venter på romvertens valg";
        el.loungeHostOnlyHint.classList.remove("is-host");
      }
    }
  }

  async function sendLoungeSettingsUpdate(trackId, laps, trackSeed) {
    if (!state.isHost || !state.roomCode) return;
    try {
      const body = {
        roomCode: state.roomCode,
        playerId: state.playerId,
        trackId: trackId !== undefined ? trackId : state.trackId,
        laps: laps !== undefined ? laps : state.laps,
      };
      if (trackSeed !== undefined) body.trackSeed = trackSeed;

      const resp = await fetch("/api/turbosladd/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await resp.json();
      if (data && data.ok) {
        if (data.trackId) state.trackId = data.trackId;
        if (data.trackSeed) state.trackSeed = data.trackSeed;
        if (data.laps) state.laps = data.laps;
        updateLoungeSettingsUI();
      }
    } catch (err) {
      console.warn("Failed to update settings:", err);
    }
  }

  // =========================================================================
  // INPUT HANDLERS (Keys & Buttons)
  // =========================================================================

  function initInputHandlers() {
    function handleKey(e, isDown) {
      const k = e.key;
      const c = e.code;

      // In-game garage keyboard navigation
      if (el.inGameGarage && !el.inGameGarage.classList.contains("hidden") && isDown) {
        if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
        if (k === "ArrowLeft" || c === "ArrowLeft" || k === "a" || k === "A" || c === "KeyA") {
          if (el.btnInGameWheelPrev) { el.btnInGameWheelPrev.click(); e.preventDefault(); return; }
        } else if (k === "ArrowRight" || c === "ArrowRight" || k === "d" || k === "D" || c === "KeyD") {
          if (el.btnInGameWheelNext) { el.btnInGameWheelNext.click(); e.preventDefault(); return; }
        } else if (["1", "2", "3", "4", "5"].includes(k)) {
          const idx = parseInt(k, 10) - 1;
          const tiles = el.inGameAccessoriesGrid ? el.inGameAccessoriesGrid.querySelectorAll(".accessory-tile") : [];
          if (tiles[idx]) { tiles[idx].click(); e.preventDefault(); return; }
        } else if (k === "r" || k === "R" || c === "KeyR") {
          if (el.btnInGameRandomize) { el.btnInGameRandomize.click(); e.preventDefault(); return; }
        } else if (k === "Enter" || k === " ") {
          if (el.btnInGameReady) { el.btnInGameReady.click(); e.preventDefault(); return; }
        }
      }

      if (state.mode === "splitscreen") {
        let matched = false;
        // Player 1 controls (WASD keys for LEFT screen)
        if (k === "w" || k === "W" || c === "KeyW") { state.keysP1.up = isDown; matched = true; }
        if (k === "s" || k === "S" || c === "KeyS") { state.keysP1.down = isDown; matched = true; }
        if (k === "a" || k === "A" || c === "KeyA") { state.keysP1.left = isDown; matched = true; }
        if (k === "d" || k === "D" || c === "KeyD") { state.keysP1.right = isDown; matched = true; }

        // Player 2 controls (Arrow keys for RIGHT screen)
        if (k === "ArrowUp" || c === "ArrowUp") { state.keysP2.up = isDown; matched = true; }
        if (k === "ArrowDown" || c === "ArrowDown") { state.keysP2.down = isDown; matched = true; }
        if (k === "ArrowLeft" || c === "ArrowLeft") { state.keysP2.left = isDown; matched = true; }
        if (k === "ArrowRight" || c === "ArrowRight") { state.keysP2.right = isDown; matched = true; }

        if (matched && !el.viewGame.classList.contains("hidden")) {
          e.preventDefault();
        }
      } else {
        let matched = false;
        if (k === "ArrowUp" || c === "ArrowUp" || k === "w" || k === "W" || c === "KeyW" || k === "Up") {
          state.keys.up = isDown;
          matched = true;
        }
        if (k === "ArrowDown" || c === "ArrowDown" || k === "s" || k === "S" || c === "KeyS" || k === "Down") {
          state.keys.down = isDown;
          matched = true;
        }
        if (k === "ArrowLeft" || c === "ArrowLeft" || k === "a" || k === "A" || c === "KeyA" || k === "Left") {
          state.keys.left = isDown;
          matched = true;
        }
        if (k === "ArrowRight" || c === "ArrowRight" || k === "d" || k === "D" || c === "KeyD" || k === "Right") {
          state.keys.right = isDown;
          matched = true;
        }

        if (matched && !el.viewGame.classList.contains("hidden")) {
          e.preventDefault();
        }
      }
    }

    // Attach to both window and document so focus is never lost
    window.addEventListener("keydown", e => handleKey(e, true));
    window.addEventListener("keyup", e => handleKey(e, false));
    document.addEventListener("keydown", e => handleKey(e, true));
    document.addEventListener("keyup", e => handleKey(e, false));

    // Reset keys only when tab is actually hidden, not on internal DOM blurs
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        state.keys = { up: false, down: false, left: false, right: false };
        state.keysP1 = { up: false, down: false, left: false, right: false };
        state.keysP2 = { up: false, down: false, left: false, right: false };
      }
    });

    if (el.raceCanvas) {
      el.raceCanvas.addEventListener("pointerdown", () => {
        el.raceCanvas.focus();
      });
    }

    // Audio toggle
    el.btnAudioToggle.addEventListener("click", () => {
      state.soundEnabled = !state.soundEnabled;
      localStorage.setItem("ts_sound", String(state.soundEnabled));
      el.iconSoundOn.classList.toggle("hidden", !state.soundEnabled);
      el.iconSoundOff.classList.toggle("hidden", state.soundEnabled);
      if (state.soundEnabled) playTone(440, 0.1);
    });

    // Name inputs
    if (el.inputHostName) {
      el.inputHostName.value = state.driverName;
      el.inputHostName.addEventListener("input", () => {
        state.driverName = el.inputHostName.value.trim() || "Sjåfør 1";
        localStorage.setItem("ts_driver_name", state.driverName);
      });
    }
    if (el.inputJoinName) {
      el.inputJoinName.value = state.driverName === "Sjåfør 1" ? "Sjåfør 2" : state.driverName;
      el.inputJoinName.addEventListener("input", () => {
        state.driverName = el.inputJoinName.value.trim() || "Sjåfør 2";
        localStorage.setItem("ts_driver_name", state.driverName);
      });
    }

    // Lobby tabs
    const tabs = [
      { btn: el.tabOnline, panel: el.panelOnline },
      { btn: el.tabSplitscreen, panel: el.panelSplitscreen },
      { btn: el.tabSolo, panel: el.panelSolo },
    ];
    tabs.forEach(({ btn, panel }) => {
      if (!btn || !panel) return;
      btn.addEventListener("click", () => {
        tabs.forEach(t => {
          t.btn.classList.remove("active");
          t.btn.setAttribute("aria-selected", "false");
          t.panel.classList.add("hidden");
        });
        btn.classList.add("active");
        btn.setAttribute("aria-selected", "true");
        panel.classList.remove("hidden");
      });
    });

    if (el.btnGoToOnlineTab) el.btnGoToOnlineTab.addEventListener("click", () => el.tabOnline.click());

    // In-Lobby Lounge Race Settings (Controlled by host, synced to all guests)
    if (el.loungeSelectTrack) {
      el.loungeSelectTrack.addEventListener("change", () => {
        sendLoungeSettingsUpdate(el.loungeSelectTrack.value, undefined);
      });
    }

    if (el.loungeControlLaps) {
      el.loungeControlLaps.querySelectorAll(".seg-btn").forEach(btn => {
        btn.addEventListener("click", () => {
          if (!state.isHost) return;
          const laps = parseInt(btn.dataset.laps || "3", 10);
          sendLoungeSettingsUpdate(undefined, laps);
        });
      });
    }

    // Solo track & lap buttons
    if (el.btnRegenSoloTrack) {
      el.btnRegenSoloTrack.addEventListener("click", () => {
        state.trackSeed = Math.floor(Math.random() * 90000) + 10000;
        state.trackId = "rally_random";
        if (el.selectSoloTrack) el.selectSoloTrack.value = "rally_random";
        playTone(660, 0.1, "triangle", 0.2);
        el.btnRegenSoloTrack.textContent = "Generert!";
        setTimeout(() => { if (el.btnRegenSoloTrack) el.btnRegenSoloTrack.textContent = "Ny bane"; }, 750);
      });
    }

    if (el.btnRegenSplitTrack) {
      el.btnRegenSplitTrack.addEventListener("click", () => {
        state.trackSeed = Math.floor(Math.random() * 90000) + 10000;
        state.trackId = "rally_random";
        if (el.selectSplitTrack) el.selectSplitTrack.value = "rally_random";
        playTone(660, 0.1, "triangle", 0.2);
        el.btnRegenSplitTrack.textContent = "Generert!";
        setTimeout(() => { if (el.btnRegenSplitTrack) el.btnRegenSplitTrack.textContent = "Ny bane"; }, 750);
      });
    }

    if (el.controlSoloLaps) {
      el.controlSoloLaps.querySelectorAll(".seg-btn").forEach(btn => {
        btn.addEventListener("click", () => {
          el.controlSoloLaps.querySelectorAll(".seg-btn").forEach(b => b.classList.remove("active"));
          btn.classList.add("active");
          state.laps = parseInt(btn.dataset.laps || "3", 10);
        });
      });
    }

    if (el.controlSplitLaps) {
      el.controlSplitLaps.querySelectorAll(".seg-btn").forEach(btn => {
        btn.addEventListener("click", () => {
          el.controlSplitLaps.querySelectorAll(".seg-btn").forEach(b => b.classList.remove("active"));
          btn.classList.add("active");
          state.splitLaps = parseInt(btn.dataset.laps || "3", 10);
        });
      });
    }
    if (el.btnStartSplitscreen) {
      el.btnStartSplitscreen.addEventListener("click", () => {
        state.splitP1.name = (el.inputSplitP1Name && el.inputSplitP1Name.value.trim()) || "Spiller 1";
        state.splitP2.name = (el.inputSplitP2Name && el.inputSplitP2Name.value.trim()) || "Spiller 2";
        if (el.selectSplitTrack) state.trackId = el.selectSplitTrack.value;
        launchSplitscreenRace();
      });
    }

    if (el.selectSoloTrack) {
      el.selectSoloTrack.addEventListener("change", () => {
        state.trackId = el.selectSoloTrack.value;
      });
    }

    // Create Race (Host)
    if (el.btnCreateRace) {
      el.btnCreateRace.addEventListener("click", async () => {
        try {
          const hostName = (el.inputHostName && el.inputHostName.value.trim()) || state.driverName || "Sjåfør 1";
          state.driverName = hostName;
          localStorage.setItem("ts_driver_name", hostName);

          const resp = await fetch("/api/turbosladd/create", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              hostName: hostName,
              color: state.driverColor,
              bodyId: 1,
              wheelId: state.driverWheelId || 1,
              accessories: state.driverAccessories || [],
              avatar: selectedAvatarStr,
              trackId: state.trackId || "rally_random",
              trackSeed: state.trackSeed,
              laps: state.laps || 3,
              maxPlayers: 16,
            }),
          });
          const data = await resp.json();
          if (data.ok) {
            state.roomCode = data.roomCode;
            state.playerId = data.playerId;
            state.hostToken = data.hostToken;
            state.isHost = true;
            if (data.color) {
              state.driverColor = data.color;
              localStorage.setItem("ts_driver_color", data.color);
            }
            if (data.wheelId) state.driverWheelId = data.wheelId;
            if (data.accessories) state.driverAccessories = data.accessories;
            if (el.displayRoomCode) el.displayRoomCode.textContent = data.roomCode;
            launchOnlineRace({
              status: "lobby",
              trackId: state.trackId,
              trackSeed: state.trackSeed,
              laps: state.laps,
              players: [{
                id: data.playerId,
                name: state.driverName,
                color: state.driverColor,
                bodyId: 1,
                wheelId: state.driverWheelId || 1,
                accessories: state.driverAccessories || [],
                slot: 0,
                isHost: true,
                isReady: false,
              }],
            });
          } else {
            alert(data.error || "Kunne ikke opprette rom.");
          }
        } catch (err) {
          alert("Nettverksfeil ved oppretting av rom.");
        }
      });
    }

    // Join Race
    if (el.btnJoinRace) {
      el.btnJoinRace.addEventListener("click", async () => {
        const code = el.inputRoomCode ? el.inputRoomCode.value.trim().toUpperCase() : "";
        if (!code) {
          alert("Skriv inn en romkode.");
          return;
        }
        const playerName = (el.inputJoinName && el.inputJoinName.value.trim()) || state.driverName || "Sjåfør 2";
        state.driverName = playerName;
        localStorage.setItem("ts_driver_name", playerName);

        try {
          const resp = await fetch("/api/turbosladd/join", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              roomCode: code,
              playerName: playerName,
              color: state.driverColor,
              bodyId: 1,
              wheelId: state.driverWheelId || 1,
              accessories: state.driverAccessories || [],
              avatar: selectedAvatarStr,
            }),
          });
          const data = await resp.json();
          if (data.ok) {
            state.roomCode = data.roomCode;
            state.playerId = data.playerId;
            state.isHost = false;
            state.trackId = data.trackId || "rally_random";
            if (data.trackSeed) state.trackSeed = data.trackSeed;
            state.laps = data.laps || 3;
            if (data.color) {
              state.driverColor = data.color;
              localStorage.setItem("ts_driver_color", data.color);
            }
            if (data.wheelId) state.driverWheelId = data.wheelId;
            if (data.accessories) state.driverAccessories = data.accessories;
            if (el.displayRoomCode) el.displayRoomCode.textContent = data.roomCode;
            launchOnlineRace({
              status: "lobby",
              trackId: state.trackId,
              trackSeed: state.trackSeed,
              laps: state.laps,
              players: [],
            });
            pollLobbyState();
          } else {
            alert(data.error || "Kunne ikke koble til rom.");
          }
        } catch (err) {
          alert("Nettverksfeil ved tilkobling til rom.");
        }
      });
    }

    // Copy code buttons
    const handleCopyCode = () => {
      if (state.roomCode && el.displayRoomCode) {
        navigator.clipboard.writeText(state.roomCode);
        el.displayRoomCode.style.color = "#34d399";
        setTimeout(() => { if (el.displayRoomCode) el.displayRoomCode.style.color = "#38bdf8"; }, 800);
      }
    };
    if (el.btnCopyCode) el.btnCopyCode.addEventListener("click", handleCopyCode);
    if (el.btnCopyRoomCode && el.btnCopyRoomCode !== el.btnCopyCode) {
      el.btnCopyRoomCode.addEventListener("click", handleCopyCode);
    }

    // Leave lounge button in viewRoom
    if (el.btnLeaveLobbyRoom) {
      el.btnLeaveLobbyRoom.addEventListener("click", () => {
        handleForfeitAndLeave();
      });
    }

    // Toggle Ready
    if (el.btnToggleReady) {
      let isReady = false;
      el.btnToggleReady.addEventListener("click", async () => {
        isReady = !isReady;
        el.btnToggleReady.textContent = isReady ? "KLAR (VENTER)" : "JEG ER KLAR";
        el.btnToggleReady.classList.toggle("btn-orange-accent", isReady);
        try {
          await fetch("/api/turbosladd/ready", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ roomCode: state.roomCode, playerId: state.playerId, ready: isReady }),
          });
          pollLobbyState();
        } catch (e) {}
      });
    }

    // Host Start Race (from viewRoom if used)
    if (el.btnHostStartRace) {
      el.btnHostStartRace.addEventListener("click", async () => {
        try {
          const resp = await fetch("/api/turbosladd/start", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ roomCode: state.roomCode, playerId: state.playerId }),
          });
          const data = await resp.json();
          if (data.ok) {
            pollLobbyState();
          } else {
            alert(data.error || "Kunne ikke starte løpet.");
          }
        } catch (e) {}
      });
    }

    // In-game Single / Online Ready Confirmation
    if (el.btnInGameReady) {
      el.btnInGameReady.addEventListener("click", async () => {
        if (state.mode === "solo") {
          state.myCar.isReady = true;
          if (el.inGameGarage) el.inGameGarage.classList.add("hidden");
          playTone(520, 0.12, "triangle", 0.3);
          setTimeout(() => {
            runCountdown(() => {
              state.myCar.raceStartTime = performance.now();
              state.myCar.lapStartTime = performance.now();
            });
          }, 400);
        } else if (state.mode === "online") {
          state.myCar.isReady = true;
          if (el.inGameGarage) el.inGameGarage.classList.add("hidden");
          if (el.inGameStandbyBanner) el.inGameStandbyBanner.classList.remove("hidden");
          try {
            await fetch("/api/turbosladd/ready", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ roomCode: state.roomCode, playerId: state.playerId, ready: true }),
            });
            pollLobbyState();
          } catch (e) {}
        }
      });
    }

    // Reopen In-game Garage from Standby Banner
    if (el.btnReopenGarage) {
      el.btnReopenGarage.addEventListener("click", async () => {
        state.myCar.isReady = false;
        state.isGaragePhase = true;
        if (el.viewGame) el.viewGame.classList.add("pre-race-active");
        if (el.inGameGarage) el.inGameGarage.classList.remove("hidden");
        if (el.inGameStandbyBanner) el.inGameStandbyBanner.classList.add("hidden");
        if (inGameCustomizer) inGameCustomizer.refresh();
        if (state.mode === "online") {
          try {
            await fetch("/api/turbosladd/ready", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ roomCode: state.roomCode, playerId: state.playerId, ready: false }),
            });
            pollLobbyState();
          } catch (e) {}
        }
      });
    }

    // Host Force Start from In-game Standby Banner
    if (el.btnHostForceStart) {
      el.btnHostForceStart.addEventListener("click", async () => {
        try {
          const resp = await fetch("/api/turbosladd/start", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ roomCode: state.roomCode, playerId: state.playerId }),
          });
          const data = await resp.json();
          if (data.ok) {
            pollLobbyState();
          } else {
            alert(data.error || "Kunne ikke starte løpet.");
          }
        } catch (e) {}
      });
    }

    // In-game Splitscreen Ready Buttons
    function checkSplitscreenBothReady() {
      if (state.car1 && state.car2 && state.car1.isReady && state.car2.isReady) {
        const p1Reopen = document.getElementById("btnSplitP1Reopen");
        const p2Reopen = document.getElementById("btnSplitP2Reopen");
        if (p1Reopen) p1Reopen.classList.add("hidden");
        if (p2Reopen) p2Reopen.classList.add("hidden");
        setTimeout(() => {
          if (el.inGameSplitGarage) el.inGameSplitGarage.classList.add("hidden");
          runCountdown();
        }, 400);
      }
    }

    if (el.btnSplitP1Ready) {
      el.btnSplitP1Ready.addEventListener("click", () => {
        if (!state.car1) return;
        state.car1.isReady = true;
        const p1Col = document.querySelector(".split-garage-col.card-p1");
        if (p1Col) p1Col.classList.add("ready-closed");
        const p1Reopen = document.getElementById("btnSplitP1Reopen");
        if (p1Reopen) p1Reopen.classList.remove("hidden");
        playTone(520, 0.12, "triangle", 0.3);
        checkSplitscreenBothReady();
      });
    }

    const p1ReopenBtn = document.getElementById("btnSplitP1Reopen");
    if (p1ReopenBtn) {
      p1ReopenBtn.addEventListener("click", () => {
        if (!state.car1) return;
        state.car1.isReady = false;
        const p1Col = document.querySelector(".split-garage-col.card-p1");
        if (p1Col) p1Col.classList.remove("ready-closed");
        p1ReopenBtn.classList.add("hidden");
        playTone(420, 0.1, "sine", 0.2);
      });
    }

    if (el.btnSplitP2Ready) {
      el.btnSplitP2Ready.addEventListener("click", () => {
        if (!state.car2) return;
        state.car2.isReady = true;
        const p2Col = document.querySelector(".split-garage-col.card-p2");
        if (p2Col) p2Col.classList.add("ready-closed");
        const p2Reopen = document.getElementById("btnSplitP2Reopen");
        if (p2Reopen) p2Reopen.classList.remove("hidden");
        playTone(520, 0.12, "triangle", 0.3);
        checkSplitscreenBothReady();
      });
    }

    const p2ReopenBtn = document.getElementById("btnSplitP2Reopen");
    if (p2ReopenBtn) {
      p2ReopenBtn.addEventListener("click", () => {
        if (!state.car2) return;
        state.car2.isReady = false;
        const p2Col = document.querySelector(".split-garage-col.card-p2");
        if (p2Col) p2Col.classList.remove("ready-closed");
        p2ReopenBtn.classList.add("hidden");
        playTone(420, 0.1, "sine", 0.2);
      });
    }

    // Copy room code pill in in-game garage
    if (el.inGameRoomCodePill) {
      el.inGameRoomCodePill.addEventListener("click", () => {
        if (state.roomCode) {
          navigator.clipboard.writeText(state.roomCode);
          if (el.inGameRoomCodeText) {
            const old = el.inGameRoomCodeText.textContent;
            el.inGameRoomCodeText.textContent = "KOPIERT!";
            setTimeout(() => { if (el.inGameRoomCodeText) el.inGameRoomCodeText.textContent = state.roomCode; }, 1000);
          }
        }
      });
    }

    // Single Direct Exit/Forfeit Handler
    function handleForfeitAndLeave() {
      if (el.viewGame) el.viewGame.classList.remove("splitscreen-active");
      stopEngineSound();
      stopSimulation();
      stopRoomSync();
      stopLobbyPolling();

      const code = state.roomCode;
      const pid = state.playerId;

      if (code) {
        if (window.PartyBridge) {
          window.PartyBridge.leaveToLounge({
            roomCode: code,
            playerId: pid,
            beforeLeave: () => {
              try {
                fetch("/api/turbosladd/leave", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  keepalive: true,
                  body: JSON.stringify({ roomCode: code, playerId: pid, forfeit: true }),
                });
              } catch (_) {}
            },
          });
          return;
        }

        try {
          fetch("/api/turbosladd/leave", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            keepalive: true,
            body: JSON.stringify({ roomCode: code, playerId: pid, forfeit: true }),
          });
          fetch("/api/party/to-lounge", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            keepalive: true,
            body: JSON.stringify({ roomCode: code, playerId: pid }),
          });
        } catch (_) {}

        state.roomCode = "";
        state.playerId = "";

        try {
          window.history.replaceState({}, document.title, window.location.pathname);
        } catch (_) {}

        window.location.replace(`/party/?room=${encodeURIComponent(code)}&player=${encodeURIComponent(pid)}`);
        return;
      }

      showView("lobby");
    }

    function stopPhonePolling() {
      if (state.phonePollTimer) {
        clearInterval(state.phonePollTimer);
        state.phonePollTimer = null;
      }
    }

    function updateTsPhoneUi(connected) {
      state.phoneConnected = Boolean(connected);
      const btn = document.getElementById("btnTsPhonePair");
      const statusEl = document.getElementById("tsPhoneModalStatus");
      if (btn) {
        btn.classList.toggle("hidden", !(state.roomCode && state.playerId));
        btn.textContent = state.phoneConnected ? "Mobilratt klar" : "Mobilratt";
        btn.style.background = state.phoneConnected ? "rgba(16,185,129,0.22)" : "rgba(245,158,11,0.18)";
        btn.style.borderColor = state.phoneConnected ? "rgba(52,211,153,0.6)" : "rgba(251,191,36,0.5)";
        btn.style.color = state.phoneConnected ? "#6ee7b7" : "#fde68a";
      }
      if (statusEl) {
        statusEl.textContent = state.phoneConnected ? "Tilkoblet!" : "Venter på telefon…";
        statusEl.style.color = state.phoneConnected ? "#34d399" : "#fbbf24";
      }
    }

    function startPhonePolling() {
      if (state.phonePollTimer || !state.roomCode || !state.playerId) return;
      updateTsPhoneUi(state.phoneConnected);
      let inFlight = false;
      state.phonePollTimer = setInterval(async () => {
        if (inFlight || !state.roomCode || !state.playerId) return;
        inFlight = true;
        try {
          const r = await fetch(`/api/f1/controller/poll?room=${encodeURIComponent(state.roomCode)}&playerId=${encodeURIComponent(state.playerId)}`, { cache: "no-store" });
          const d = await r.json();
          if (d && d.ok) {
            state.phoneInput = d.input || null;
            if (Boolean(d.connected) !== state.phoneConnected) updateTsPhoneUi(Boolean(d.connected));
          }
        } catch (_) {} finally {
          inFlight = false;
        }
      }, 45);
    }

    const btnTsPhone = document.getElementById("btnTsPhonePair");
    const modalTsPhone = document.getElementById("modalTsPhonePair");
    if (btnTsPhone && modalTsPhone) {
      btnTsPhone.addEventListener("click", async () => {
        if (!state.roomCode || !state.playerId) return;
        modalTsPhone.classList.remove("hidden");
        const qrWrap = document.getElementById("tsPhoneQrWrap");
        const codeEl = document.getElementById("tsPhonePairCode");
        const urlEl = document.getElementById("tsPhonePairUrl");
        if (qrWrap) qrWrap.textContent = "Laster QR…";
        try {
          const r = await fetch("/api/f1/controller/create-pair", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ roomCode: state.roomCode, playerId: state.playerId, playerName: state.driverName || "Sjåfør" }),
          });
          const d = await r.json();
          if (d && d.ok) {
            const loc = window.location;
            const isLocal = loc.hostname === "localhost" || loc.hostname === "127.0.0.1" || loc.hostname === "0.0.0.0";
            const host = (isLocal && d.lanIp) ? d.lanIp : loc.hostname;
            const portPart = loc.port ? `:${loc.port}` : "";
            const url = `${loc.protocol}//${host}${portPart}/f1/controller.html?pair=${encodeURIComponent(d.pairCode)}`;
            if (codeEl) codeEl.textContent = d.pairCode;
            if (urlEl) urlEl.value = url;
            if (qrWrap && window.NTNUGamesQR) qrWrap.innerHTML = window.NTNUGamesQR.renderSvg(url, 180);
            updateTsPhoneUi(Boolean(d.connected));
          }
        } catch (_) {}
      });
      document.getElementById("btnCloseTsPhone")?.addEventListener("click", () => modalTsPhone.classList.add("hidden"));
      modalTsPhone.addEventListener("click", (e) => { if (e.target === modalTsPhone) modalTsPhone.classList.add("hidden"); });
      document.getElementById("btnCopyTsPhoneUrl")?.addEventListener("click", () => {
        const val = document.getElementById("tsPhonePairUrl")?.value;
        if (val) navigator.clipboard?.writeText(val).catch(() => {});
      });
    }

    if (el.btnHeaderLeave) {
      el.btnHeaderLeave.addEventListener("click", () => {
        stopPhonePolling();
        handleForfeitAndLeave();
      });
    }

    window.__tsStartPhonePolling = startPhonePolling;
    window.__tsStopPhonePolling = stopPhonePolling;

    if (el.btnHeaderBack) {
      el.btnHeaderBack.addEventListener("click", (e) => {
        if (el.viewGame && !el.viewGame.classList.contains("hidden")) {
          e.preventDefault();
          handleForfeitAndLeave();
        }
      });
    }

    // Start Solo Time-Trial
    if (el.btnStartSolo) {
      el.btnStartSolo.addEventListener("click", () => {
        launchSoloTimeTrial();
      });
    }

    // Podium: return to lobby
    if (el.btnPodiumReturnLobby) {
      el.btnPodiumReturnLobby.addEventListener("click", () => {
        if (el.modalPodium) el.modalPodium.classList.add("hidden");
        handleForfeitAndLeave();
      });
    }

    if (window.PartyConnect) {
      window.PartyConnect.init({
        gameId: "turbosladd",
        createBtnId: "btnCreatePartyRoom",
        joinBtnId: "btnJoinPartyRoom",
        hostInputId: "inputPartyHostName",
        joinInputId: "inputPartyJoinName",
        codeInputId: "inputPartyRoomCode",
      });
    }
  }

  function escapeHtml(str) {
    return String(str || "").replace(/[&<>"']/g, s => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[s]));
  }

  // =========================================================================
  // INITIALIZATION (Including Party Lounge Direct Bridge)
  // =========================================================================

  async function init() {
    initCharacterProfile();
    initAllCustomizers();
    renderProfileCarPreview();
    initInputHandlers();

    // Check URL parameters for Party Lounge / direct link
    const urlParams = new URLSearchParams(window.location.search);
    const roomParam = (urlParams.get("room") || urlParams.get("code") || "").trim().toUpperCase();
    const playerParam = (
      urlParams.get("player") ||
      urlParams.get("playerId") ||
      sessionStorage.getItem("party_player_id") ||
      localStorage.getItem("party_player_id") ||
      ""
    ).trim();

    if (roomParam) {
      state.roomCode = roomParam;
      state.playerId = playerParam;
      if (el.inputRoomCode) el.inputRoomCode.value = roomParam;
      if (el.displayRoomCode) el.displayRoomCode.textContent = roomParam;

      // Check if room already exists on server
      try {
        const resp = await fetch(`/api/turbosladd/state?room=${encodeURIComponent(roomParam)}&player=${encodeURIComponent(playerParam)}`);
        const data = await resp.json();
        if (data && data.ok) {
          state.isHost = Boolean(data.isHost);
          state.trackId = data.trackId || "rally_random";
          if (data.trackSeed) state.trackSeed = data.trackSeed;
          state.laps = data.laps || 3;
          state.maxPlayers = data.maxPlayers || 16;
          state.players = data.players || [];

          // If coming from Party Lounge, link Back button to party lounge
          if (el.btnHeaderBack) {
            el.btnHeaderBack.href = `/party/?room=${encodeURIComponent(roomParam)}`;
          }
          if (el.backBtnText) {
            el.backBtnText.textContent = "Lounge";
          }

          // Match player identity and assign car specs
          let myPlayer = (data.players || []).find(p => p.id === state.playerId || p.isMe);
          if (!myPlayer && (data.isHost || state.isHost)) {
            myPlayer = (data.players || []).find(p => p.isHost) || (data.players || [])[0];
          }
          if (!myPlayer) {
            const savedName = (state.driverName || "").toLowerCase();
            myPlayer = (data.players || []).find(p => (p.name || "").toLowerCase() === savedName) || (data.players || [])[0];
          }
          if (myPlayer) {
            state.playerId = myPlayer.id;
            state.driverBodyId = 1;
            if (myPlayer.wheelId) state.driverWheelId = myPlayer.wheelId;
            if (myPlayer.accessories) state.driverAccessories = myPlayer.accessories;
            if (myPlayer.color) {
              state.driverColor = myPlayer.color;
            } else if (myPlayer.avatar) {
              state.driverColor = extractCharacterColor(myPlayer.avatar, state.driverColor);
            }
            if (myPlayer.name) {
              state.driverName = myPlayer.name;
            }
            localStorage.setItem("ts_driver_color", state.driverColor);
            localStorage.setItem("ts_driver_wheel_id", state.driverWheelId);
            localStorage.setItem("ts_driver_accessories", JSON.stringify(state.driverAccessories));
          }

          if (data.status === "countdown" || data.status === "racing") {
            if (window.__tsStartPhonePolling) window.__tsStartPhonePolling();
            launchOnlineRace(data);
            return;
          } else if (data.status === "lobby") {
            if (window.__tsStartPhonePolling) window.__tsStartPhonePolling();
            launchOnlineRace(data);
            return;
          } else {
            // Room is in party lounge stage or finished - redirect to central party room!
            window.location.href = `/party/?room=${encodeURIComponent(roomParam)}`;
            return;
          }
        } else {
          // If room doesn't exist in turbosladd, redirect to party lounge
          window.location.href = `/party/?room=${encodeURIComponent(roomParam)}`;
          return;
        }
      } catch (e) {
        console.error("Init online room error:", e);
      }

      // If room didn't exist yet, open online tab with code prefilled
      if (el.tabOnline) el.tabOnline.click();
    }

    showView("lobby");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
