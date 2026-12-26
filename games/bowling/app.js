/**
 * Resort Bowling – Wii Sports Resort–inspired 3D-perspective 10-pin bowling engine.
 * Features rigid-body pin collisions, hook physics, Web Audio synthesis,
 * phone motion controller polling (30Hz), keyboard fallback, and host-authoritative scoring.
 */
(function () {
  "use strict";

  // ---------------------------------------------------------------------------
  // CONSTANTS & LANE GEOMETRY (world meters, y = distance down lane, z = height)
  // ---------------------------------------------------------------------------
  let viewW = 1280;
  let viewH = 720;
  let dpr = 1;
  const LANE_HALF_W = 0.54;      // 1.08m playable maple lane width
  const GUTTER_W = 0.24;         // Each gutter width
  const TOTAL_DECK_HALF_W = LANE_HALF_W + GUTTER_W;
  const LANE_LENGTH = 18.29;     // Regulation 60 ft foul line to headpin (pin 0)
  const HEADPIN_Y = LANE_LENGTH;
  const PIN_ROW_SPACING = 0.27;  // Standard ~10.6 in row spacing
  const PIN_COL_SPACING = 0.305; // Standard 12 in center-to-center spacing
  const PIN_RADIUS = 0.062;
  const PIN_HEIGHT = 0.38;
  const BALL_RADIUS = 0.112;
  const PIN_DECK_END_Y = HEADPIN_Y + 1.55;
  const GRAVITY = 15.5;

  // Standard 10-pin equilateral rack (index 0 = headpin, row 4 = pins 6..9)
  const PIN_LAYOUT = (() => {
    const arr = [];
    let idx = 0;
    for (let row = 0; row < 4; row++) {
      const y = HEADPIN_Y + row * PIN_ROW_SPACING;
      const count = row + 1;
      for (let col = 0; col < count; col++) {
        const x = (col - (count - 1) * 0.5) * PIN_COL_SPACING;
        arr.push({ id: idx++, x, y, row });
      }
    }
    return arr;
  })();

  // ---------------------------------------------------------------------------
  // DOM REFERENCES
  // ---------------------------------------------------------------------------
  const el = {
    viewLobby: document.getElementById("viewLobby"),
    viewGame: document.getElementById("viewGame"),
    viewFinish: document.getElementById("viewFinish"),
    btnLobbyBack: document.getElementById("btnLobbyBack"),
    btnGameBack: document.getElementById("btnGameBack"),
    btnFinishLounge: document.getElementById("btnFinishLounge"),
    btnOpenPhonePair: document.getElementById("btnOpenPhonePair"),
    btnSidePairPhone: document.getElementById("btnSidePairPhone"),
    btnGamePhone: document.getElementById("btnGamePhone"),
    lobbyPhoneLabel: document.getElementById("lobbyPhoneLabel"),
    gamePhoneLabel: document.getElementById("gamePhoneLabel"),
    heroPhoneStatus: document.getElementById("heroPhoneStatus"),
    lobbyRoomCode: document.getElementById("lobbyRoomCode"),
    hostChip: document.getElementById("hostChip"),
    frameSelector: document.getElementById("frameSelector"),
    lobbyPlayerCount: document.getElementById("lobbyPlayerCount"),
    lobbyWaitingHint: document.getElementById("lobbyWaitingHint"),
    lobbyPlayersList: document.getElementById("lobbyPlayersList"),
    btnStartBowling: document.getElementById("btnStartBowling"),
    guestWaitText: document.getElementById("guestWaitText"),
    bowlScoreboard: document.getElementById("bowlScoreboard"),
    bowlCanvas: document.getElementById("bowlCanvas"),
    turnColorDot: document.getElementById("turnColorDot"),
    turnPlayerName: document.getElementById("turnPlayerName"),
    turnMeta: document.getElementById("turnMeta"),
    turnInputChip: document.getElementById("turnInputChip"),
    bowlCallout: document.getElementById("bowlCallout"),
    bowlCalloutTitle: document.getElementById("bowlCalloutTitle"),
    bowlCalloutSub: document.getElementById("bowlCalloutSub"),
    btnToggleMute: document.getElementById("btnToggleMute"),
    muteLabel: document.getElementById("muteLabel"),
    iconAudioOn: document.getElementById("iconAudioOn"),
    iconAudioOff: document.getElementById("iconAudioOff"),
    btnGameSettings: document.getElementById("btnGameSettings"),
    gameSettingsPopover: document.getElementById("gameSettingsPopover"),
    btnToggleHints: document.getElementById("btnToggleHints"),
    hintsLabel: document.getElementById("hintsLabel"),
    btnSettingsRematch: document.getElementById("btnSettingsRematch"),
    bowlLegend: document.getElementById("bowlLegend"),
    legendPhoneHint: document.getElementById("legendPhoneHint"),
    finishTitle: document.getElementById("finishTitle"),
    finishSubtitle: document.getElementById("finishSubtitle"),
    finishStandings: document.getElementById("finishStandings"),
    btnRematch: document.getElementById("btnRematch"),
    finishGuestWait: document.getElementById("finishGuestWait"),
    modalPhonePair: document.getElementById("modalPhonePair"),
    btnClosePhoneModal: document.getElementById("btnClosePhoneModal"),
    pairPlayerTabs: document.getElementById("pairPlayerTabs"),
    phoneQrWrap: document.getElementById("phoneQrWrap"),
    phonePairCode: document.getElementById("phonePairCode"),
    phonePairStatus: document.getElementById("phonePairStatus"),
    phonePairUrl: document.getElementById("phonePairUrl"),
    btnCopyPairUrl: document.getElementById("btnCopyPairUrl"),
  };

  const ctx = el.bowlCanvas.getContext("2d");

  // ---------------------------------------------------------------------------
  // STATE
  // ---------------------------------------------------------------------------
  const state = {
    roomCode: "",
    playerId: "",
    playerName: "Vert",
    avatar: "",
    color: "#0ea5e9",
    isHost: false,
    server: null,
    lastRollSeqSeen: 0,
    pairingTargetId: "",
    pairingTargetName: "",
    muted: false,
    controllers: {},       // latest poll-room map
    lastSwingSeq: {},      // per-player seen swingSeq so old swings never misfire
    inFlightState: false,
    inFlightCtrl: false,
  };

  // Physics & phase state for the current turn
  const lane = {
    phase: "aim",          // "aim" | "rolling" | "settling" | "sweep" | "paused"
    phaseTimer: 0,
    turnKey: "",           // `${playerId}:${currentFrame}:${currentRoll}`
    submittedForThrow: false,
    aimX: 0.0,             // -LANE_HALF_W+0.12 .. +LANE_HALF_W-0.12
    aimAngle: 0.0,         // radians (-0.18 .. +0.18)
    aimSpin: 0.0,          // -1.0 .. +1.0 (negative = left hook, positive = right hook)
    charging: false,
    chargePower: 0.0,      // 0..1 oscillating or holding
    chargeDir: 1,
    phoneHoldActive: false,
    ball: {
      active: false,
      x: 0,
      y: 0,
      z: BALL_RADIUS,
      vx: 0,
      vy: 0,
      vz: 0,
      spin: 0,
      rotAngle: 0,
      inGutter: false,
      color: "#0ea5e9",
      trail: [],
    },
    pins: [],              // 10 pin objects
    standingBeforeRoll: new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
    sweepProgress: 0,      // 0 = up/hidden, 1 = down sweeping
    cameraShake: 0,
    rollSoundHandle: null,
    particles: [],
    // Live interpolated phone motion telemetry for the active bowler
    phoneLive: {
      connected: false,
      pitch: 0,
      roll: 0,
      yaw: 0,
      energy: 0,
      swingArm: 0,
      hold: false,
      targetPitch: 0,
      targetRoll: 0,
      targetYaw: 0,
      targetEnergy: 0,
      targetSwingArm: 0,
    },
  };

  function resizeCanvas() {
    if (!el.bowlCanvas) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewW = Math.max(320, window.innerWidth || 1280);
    viewH = Math.max(240, window.innerHeight || 720);
    el.bowlCanvas.width = Math.round(viewW * dpr);
    el.bowlCanvas.height = Math.round(viewH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const avatarImgCache = new Map();
  function getAvatarImg(av) {
    const key = String(av || "__default__");
    if (avatarImgCache.has(key)) return avatarImgCache.get(key);
    let src = "";
    try {
      if (window.CharacterCreator && typeof window.CharacterCreator.getAvatarImgSrc === "function") {
        src = window.CharacterCreator.getAvatarImgSrc(av || undefined);
      }
    } catch (_) {
      src = "";
    }
    if (!src) {
      avatarImgCache.set(key, null);
      return null;
    }
    const img = new Image();
    img.src = src;
    avatarImgCache.set(key, img);
    return img;
  }

  const keys = Object.create(null);

  // ---------------------------------------------------------------------------
  // WEB AUDIO SYNTHESIZER
  // ---------------------------------------------------------------------------
  let audioCtx = null;
  let noiseBuf = null;

  function ensureAudio() {
    if (state.muted) return null;
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
      const len = audioCtx.sampleRate * 2;
      noiseBuf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function startRollRumble() {
    stopRollRumble();
    const ac = ensureAudio();
    if (!ac || !noiseBuf) return;
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;

    const filter = ac.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 145;
    filter.Q.value = 1.2;

    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.01, ac.currentTime);
    gain.gain.linearRampToValueAtTime(0.18, ac.currentTime + 0.14);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ac.destination);
    src.start();
    lane.rollSoundHandle = { src, gain, filter };
  }

  function stopRollRumble() {
    if (!lane.rollSoundHandle) return;
    try {
      const { src, gain } = lane.rollSoundHandle;
      if (audioCtx) {
        gain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.06);
        src.stop(audioCtx.currentTime + 0.2);
      } else {
        src.stop();
      }
    } catch (_) {}
    lane.rollSoundHandle = null;
  }

  function playPinImpact(intensity = 0.7) {
    const ac = ensureAudio();
    if (!ac || !noiseBuf) return;
    const now = ac.currentTime;
    const vol = Math.min(0.45, Math.max(0.06, intensity * 0.34));

    // Crisp wooden clack burst
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ac.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(1100 + Math.random() * 650, now);
    bp.Q.value = 2.6;
    const g = ac.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    src.connect(bp);
    bp.connect(g);
    g.connect(ac.destination);
    src.start(now);
    src.stop(now + 0.15);

    // Resonant pin hollow tone
    const osc = ac.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(480 + Math.random() * 240, now);
    osc.frequency.exponentialRampToValueAtTime(180, now + 0.1);
    const og = ac.createGain();
    og.gain.setValueAtTime(vol * 0.55, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(og);
    og.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  function playCalloutSound(type) {
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    if (type === "STRIKE" || type === "DOUBLE" || type === "TURKEY") {
      const notes = type === "TURKEY" ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = "triangle";
        const t = now + i * 0.085;
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.18, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
        osc.connect(g);
        g.connect(ac.destination);
        osc.start(t);
        osc.stop(t + 0.6);
      });
    } else if (type === "SPARE") {
      [587.33, 739.99, 880.0].forEach((freq, i) => {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = "sine";
        const t = now + i * 0.09;
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.15, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
        osc.connect(g);
        g.connect(ac.destination);
        osc.start(t);
        osc.stop(t + 0.45);
      });
    } else if (type === "GUTTER") {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.exponentialRampToValueAtTime(68, now + 0.42);
      g.gain.setValueAtTime(0.09, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.connect(g);
      g.connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.48);
    }
  }

  function playGutterDrop() {
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.16);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  // ---------------------------------------------------------------------------
  // HELPERS
  // ---------------------------------------------------------------------------
  function escapeHtml(str) {
    return String(str || "").replace(/[&<>"']/g, (s) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[s]));
  }

  function avatarMarkup(player, size = 40) {
    const color = player.color || "#0ea5e9";
    let src = "";
    try {
      if (window.CharacterCreator && typeof window.CharacterCreator.getAvatarImgSrc === "function" && player.avatar) {
        src = window.CharacterCreator.getAvatarImgSrc(player.avatar);
      }
    } catch (_) {}
    if (src) {
      return `<div class="bowl-avatar-wrap" style="width:${size}px;height:${size}px;border-color:${escapeHtml(color)}"><img src="${escapeHtml(src)}" alt="" /></div>`;
    }
    const initials = (player.name || "S").trim().slice(0, 2).toUpperCase();
    return `<div class="bowl-avatar-wrap" style="width:${size}px;height:${size}px;border-color:${escapeHtml(color)};background:${escapeHtml(color)}"><span class="bowl-avatar-initials">${escapeHtml(initials)}</span></div>`;
  }

  function buildPhonePairUrl(pairCode, lanIp) {
    const loc = window.location;
    const isLocalHost = loc.hostname === "localhost" || loc.hostname === "127.0.0.1" || loc.hostname === "0.0.0.0";
    const host = (isLocalHost && lanIp) ? lanIp : loc.hostname;
    const portPart = loc.port ? `:${loc.port}` : "";
    return `${loc.protocol}//${host}${portPart}/f1/controller.html?pair=${encodeURIComponent(pairCode)}`;
  }

  function currentPlayer() {
    if (!state.server || !state.server.currentPlayerId) return null;
    return (state.server.players || []).find((p) => p.id === state.server.currentPlayerId) || null;
  }

  function showCallout(type, knockedCount) {
    if (!el.bowlCallout) return;
    const map = {
      STRIKE: { title: "STRIKE!", sub: "Alle 10 kjegler nede!", cls: "is-strike" },
      DOUBLE: { title: "DOUBLE!", sub: "To striker på rad!", cls: "is-strike" },
      TURKEY: { title: "TURKEY!", sub: "Tre eller flere striker på rad!", cls: "is-strike" },
      SPARE: { title: "SPARE!", sub: "Ryddet rent på andre kast!", cls: "is-spare" },
      GUTTER: { title: "RENNE", sub: "Ingen kjegler truffet", cls: "is-gutter" },
      OPEN: { title: `${knockedCount} KJEGLE${knockedCount === 1 ? "" : "R"}`, sub: knockedCount >= 8 ? "Nært på!" : "Bra kast", cls: "" },
    };
    const info = map[type] || map.OPEN;
    el.bowlCallout.className = `bowl-callout ${info.cls}`;
    el.bowlCalloutTitle.textContent = info.title;
    el.bowlCalloutSub.textContent = info.sub;
    el.bowlCallout.classList.remove("hidden");
    // Re-trigger animation
    void el.bowlCallout.offsetWidth;
    playCalloutSound(type);
    clearTimeout(showCallout._t);
    showCallout._t = setTimeout(() => {
      el.bowlCallout.classList.add("hidden");
    }, type === "OPEN" ? 1350 : 2100);
  }

  // ---------------------------------------------------------------------------
  // PIN RACK INITIALIZATION & PHYSICS
  // ---------------------------------------------------------------------------
  function resetPinsFromSet(standingIds) {
    const standingSet = new Set(standingIds);
    lane.standingBeforeRoll = new Set(standingIds);
    lane.pins = PIN_LAYOUT.map((spec) => {
      const alive = standingSet.has(spec.id);
      return {
        id: spec.id,
        x: spec.x,
        y: spec.y,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        standing: alive,
        removed: !alive,
        knocked: false,
        tilt: 0,          // 0 = upright, PI/2 = flat on lane
        tiltDirX: 0,      // direction pin falls toward
        tiltDirY: 1,
        tiltVel: 0,
        spinZ: 0,
        yaw: 0,
        hitPlayed: false,
      };
    });
  }

  function prepareTurnFromServer(forceReset = false) {
    const p = currentPlayer();
    if (!p) return;
    const key = `${p.id}:${p.currentFrame}:${p.currentRoll}`;
    if (!forceReset && key === lane.turnKey) return;

    lane.turnKey = key;
    lane.phase = "aim";
    lane.phaseTimer = 0;
    lane.submittedForThrow = false;
    lane.charging = false;
    lane.chargePower = 0;
    lane.phoneHoldActive = false;
    lane.sweepProgress = 0;
    lane.ball.active = false;
    lane.ball.x = lane.aimX;
    lane.ball.y = 0;
    lane.ball.z = BALL_RADIUS;
    lane.ball.vx = 0;
    lane.ball.vy = 0;
    lane.ball.vz = 0;
    lane.ball.inGutter = false;
    lane.ball.trail = [];
    lane.ball.color = p.color || "#0ea5e9";
    lane.particles = [];
    resetPinsFromSet(p.standingPins || [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  }

  function spawnImpactSparks(x, y, z, color = "#fef08a", count = 8) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 3.0;
      lane.particles.push({
        x, y, z,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd * 0.7,
        vz: 1.5 + Math.random() * 3.2,
        life: 0.28 + Math.random() * 0.25,
        maxLife: 0.5,
        color,
        size: 2.5 + Math.random() * 3,
      });
    }
  }

  function launchBall(powerNorm, spinNorm, angleRad) {
    if (lane.phase !== "aim") return;
    const p = currentPlayer();
    if (!p) return;

    const pwr = Math.max(0.32, Math.min(1.0, powerNorm));
    const speed = 7.2 + pwr * 7.4; // 7.2 .. 14.6 m/s (crisp Wii Resort pace)
    const ang = Math.max(-0.22, Math.min(0.22, angleRad));
    const spn = Math.max(-1.0, Math.min(1.0, spinNorm));

    lane.ball.active = true;
    lane.ball.x = lane.aimX;
    lane.ball.y = 0.05;
    lane.ball.z = BALL_RADIUS;
    lane.ball.vx = Math.sin(ang) * speed;
    lane.ball.vy = Math.cos(ang) * speed;
    lane.ball.vz = 0;
    lane.ball.spin = spn;
    lane.ball.inGutter = false;
    lane.ball.color = p.color || "#0ea5e9";
    lane.ball.trail = [];
    lane.phase = "rolling";
    lane.phaseTimer = 0;
    lane.charging = false;
    lane.phoneHoldActive = false;
    lane.submittedForThrow = false;
    startRollRumble();

    // Optional throw telemetry notification
    if (state.isHost) {
      fetch("/api/bowling/throw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: state.roomCode,
          playerId: p.id,
          aim: lane.aimX / (LANE_HALF_W - 0.1),
          spin: spn,
          power: pwr,
        }),
      }).catch(() => {});
    }
  }

  function knockPin(pin, impX, impY, impZ) {
    pin.standing = false;
    pin.knocked = true;
    pin.vx += impX;
    pin.vy += impY;
    pin.vz = Math.max(pin.vz, impZ);
    const mag = Math.hypot(pin.vx, pin.vy) || 1;
    pin.tiltDirX = pin.vx / mag;
    pin.tiltDirY = pin.vy / mag;
    pin.tiltVel = Math.max(pin.tiltVel, Math.min(14, 4.2 + mag * 1.45));
    pin.spinZ += (Math.random() - 0.5) * 14;
  }

  function stepPhysics(dt) {
    // Camera shake decay
    lane.cameraShake = Math.max(0, lane.cameraShake - dt * 18);

    // Smoothly interpolate live phone motion telemetry at 60fps
    const pl = lane.phoneLive;
    const lerpK = Math.min(1, dt * 14);
    pl.pitch += (pl.targetPitch - pl.pitch) * lerpK;
    pl.roll += (pl.targetRoll - pl.roll) * lerpK;
    pl.yaw += (pl.targetYaw - pl.yaw) * lerpK;
    pl.energy += (pl.targetEnergy - pl.energy) * Math.min(1, dt * 16);
    pl.swingArm += (pl.targetSwingArm - pl.swingArm) * lerpK;
    pl.targetEnergy *= Math.pow(0.92, dt * 60);
    pl.targetSwingArm *= Math.pow(0.90, dt * 60);

    // Particles
    for (let i = lane.particles.length - 1; i >= 0; i--) {
      const pt = lane.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.z += pt.vz * dt;
      pt.vz -= GRAVITY * 0.65 * dt;
      if (pt.z < 0) pt.z = 0;
      pt.life -= dt;
      if (pt.life <= 0) lane.particles.splice(i, 1);
    }

    if (lane.phase === "aim") {
      // Keyboard aiming adjustments
      const moveSpd = 0.88;
      if (keys.ArrowLeft) lane.aimX -= moveSpd * dt;
      if (keys.ArrowRight) lane.aimX += moveSpd * dt;
      lane.aimX = Math.max(-LANE_HALF_W + 0.1, Math.min(LANE_HALF_W - 0.1, lane.aimX));

      if (keys.KeyA) lane.aimAngle -= 0.42 * dt;
      if (keys.KeyD) lane.aimAngle += 0.42 * dt;
      lane.aimAngle = Math.max(-0.18, Math.min(0.18, lane.aimAngle));

      if (keys.KeyQ) lane.aimSpin -= 1.8 * dt;
      if (keys.KeyE) lane.aimSpin += 1.8 * dt;
      if (pl.connected && !keys.KeyQ && !keys.KeyE) {
        // Twisting phone left/right visibly bends the live hook trajectory!
        const targetSpin = Math.max(-1, Math.min(1, pl.roll * 1.15));
        lane.aimSpin += (targetSpin - lane.aimSpin) * Math.min(1, dt * 7.5);
      }
      lane.aimSpin = Math.max(-1.0, Math.min(1.0, lane.aimSpin));

      if (lane.charging) {
        lane.chargePower += lane.chargeDir * dt * 1.35;
        if (lane.chargePower >= 1.0) {
          lane.chargePower = 1.0;
          lane.chargeDir = -1;
        } else if (lane.chargePower <= 0.18) {
          lane.chargePower = 0.18;
          lane.chargeDir = 1;
        }
      }
      lane.ball.x = lane.aimX;
      lane.ball.y = 0;
      return;
    }

    if (lane.phase === "rolling" || lane.phase === "settling") {
      lane.phaseTimer += dt;
      const b = lane.ball;

      if (b.active) {
        // Curved hook acceleration ramps up past oil pattern (dry backend!)
        if (!b.inGutter) {
          const dryFactor = b.y < 6.0 ? 0.35 : (b.y < 12.0 ? 1.05 : 1.7);
          const hookAccel = b.spin * 1.65 * dryFactor;
          b.vx += hookAccel * dt;
          // Gentle lane friction
          b.vx *= Math.pow(0.992, dt * 60);
          b.vy *= Math.pow(0.997, dt * 60);
        } else {
          // Inside gutter channel
          const side = b.x < 0 ? -1 : 1;
          const gutterCenter = side * (LANE_HALF_W + GUTTER_W * 0.52);
          b.vx += (gutterCenter - b.x) * 28 * dt;
          b.vx *= Math.pow(0.75, dt * 60);
          b.vy *= Math.pow(0.985, dt * 60);
          b.z = Math.max(BALL_RADIUS - 0.06, b.z - dt * 1.2);
        }

        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.rotAngle += Math.hypot(b.vx, b.vy) * dt * 4.5;

        // Track trail
        if (b.y > 0.4 && b.y < PIN_DECK_END_Y) {
          b.trail.push({ x: b.x, y: b.y });
          if (b.trail.length > 26) b.trail.shift();
        }

        // Check gutter drop
        if (!b.inGutter && Math.abs(b.x) > LANE_HALF_W + 0.015) {
          b.inGutter = true;
          stopRollRumble();
          playGutterDrop();
        }

        // Update rumble pitch/filter
        if (lane.rollSoundHandle && audioCtx && !b.inGutter) {
          const spd = Math.hypot(b.vx, b.vy);
          lane.rollSoundHandle.filter.frequency.setTargetAtTime(100 + spd * 8, audioCtx.currentTime, 0.05);
        }

        // Ball-to-pin collisions
        if (!b.inGutter) {
          for (const pin of lane.pins) {
            if (pin.removed) continue;
            const dx = pin.x - b.x;
            const dy = pin.y - b.y;
            const dist = Math.hypot(dx, dy);
            const minDist = BALL_RADIUS + PIN_RADIUS;
            if (dist < minDist && dist > 0.0001) {
              const nx = dx / dist;
              const ny = dy / dist;
              const relVx = b.vx - pin.vx;
              const relVy = b.vy - pin.vy;
              const impactSpd = relVx * nx + relVy * ny;
              if (impactSpd > -0.2) {
                const effSpd = Math.max(2.6, Math.abs(impactSpd) + Math.hypot(b.vx, b.vy) * 0.25);
                const push = effSpd * 1.18;
                // Add slight spin deflection
                const latBias = b.spin * 1.15;
                knockPin(pin, nx * push + latBias * 0.5, ny * push, 1.8 + effSpd * 0.24);

                // Heavy bowling ball retains most momentum (deflects slightly)
                b.vx -= nx * effSpd * 0.14;
                b.vy -= ny * effSpd * 0.09;

                // Separate pin slightly to prevent sticky overlap
                const overlap = minDist - dist;
                pin.x += nx * overlap * 0.88;
                pin.y += ny * overlap * 0.88;

                if (!pin.hitPlayed || Math.random() < 0.35) {
                  pin.hitPlayed = true;
                  playPinImpact(Math.min(1, effSpd / 10));
                }
                lane.cameraShake = Math.max(lane.cameraShake, Math.min(7.5, effSpd * 0.55));
                spawnImpactSparks(pin.x, pin.y, 0.2, "#fef08a", 6);
              }
            }
          }
        }

        // Ball exits back pit
        if (b.y > PIN_DECK_END_Y + 0.6 || (Math.hypot(b.vx, b.vy) < 0.6 && b.y > 2.0)) {
          b.active = false;
          stopRollRumble();
          lane.phase = "settling";
          lane.phaseTimer = 0;
        }
      }

      // Pin rigid-body integration & tilt physics
      for (const pin of lane.pins) {
        if (pin.removed) continue;
        if (pin.knocked || !pin.standing) {
          pin.x += pin.vx * dt;
          pin.y += pin.vy * dt;
          pin.z += pin.vz * dt;
          pin.vz -= GRAVITY * dt;
          if (pin.z <= 0) {
            pin.z = 0;
            if (pin.vz < -1.1) {
              pin.vz = -pin.vz * 0.32;
              playPinImpact(0.22);
            } else {
              pin.vz = 0;
            }
            pin.vx *= Math.pow(0.84, dt * 60);
            pin.vy *= Math.pow(0.84, dt * 60);
          } else {
            pin.vx *= Math.pow(0.985, dt * 60);
            pin.vy *= Math.pow(0.985, dt * 60);
          }

          // Toppling angle
          pin.tilt += pin.tiltVel * dt;
          if (pin.tilt >= Math.PI * 0.5) {
            pin.tilt = Math.PI * 0.5;
            pin.tiltVel = -pin.tiltVel * 0.22;
            if (Math.abs(pin.tiltVel) < 0.6) pin.tiltVel = 0;
          } else if (pin.tilt < 0.08) {
            pin.tiltVel += 5.5 * dt;
          }
          pin.yaw += pin.spinZ * dt;
          pin.spinZ *= Math.pow(0.94, dt * 60);

          // Side deck walls bounce
          if (Math.abs(pin.x) > LANE_HALF_W + GUTTER_W - 0.06) {
            pin.x = Math.sign(pin.x) * (LANE_HALF_W + GUTTER_W - 0.06);
            pin.vx = -pin.vx * 0.45;
          }
          // Back pit drop
          if (pin.y > PIN_DECK_END_Y + 0.55) {
            pin.vx *= 0.8;
            pin.vy *= 0.8;
            pin.z = Math.max(-0.6, pin.z - dt * 1.4);
          }
        }
      }

      // Pin-to-pin collisions (domino chain reaction!)
      for (let i = 0; i < lane.pins.length; i++) {
        const a = lane.pins[i];
        if (a.removed) continue;
        for (let j = i + 1; j < lane.pins.length; j++) {
          const c = lane.pins[j];
          if (c.removed) continue;
          if (a.standing && c.standing) continue;
          const dx = c.x - a.x;
          const dy = c.y - a.y;
          const dist = Math.hypot(dx, dy);
          // Slightly larger hit radius when a pin is tilting over
          const hitRad = (a.knocked && c.standing) || (c.knocked && a.standing)
            ? PIN_RADIUS * 2.55
            : PIN_RADIUS * 2.05;
          if (dist < hitRad && dist > 0.0001) {
            const nx = dx / dist;
            const ny = dy / dist;
            const rvx = a.vx - c.vx;
            const rvy = a.vy - c.vy;
            const vn = rvx * nx + rvy * ny;
            if (vn > 0.15) {
              const jImp = vn * 0.82;
              if (c.standing) {
                knockPin(c, nx * jImp + a.vx * 0.35, ny * jImp + a.vy * 0.35, 1.0 + vn * 0.16);
                playPinImpact(Math.min(0.85, vn / 8.5));
                spawnImpactSparks((a.x + c.x) * 0.5, (a.y + c.y) * 0.5, 0.18, "#ffffff", 4);
              } else {
                c.vx += nx * jImp * 0.5;
                c.vy += ny * jImp * 0.5;
              }
              if (a.standing) {
                knockPin(a, -nx * jImp + c.vx * 0.35, -ny * jImp + c.vy * 0.35, 1.0 + vn * 0.16);
                playPinImpact(Math.min(0.85, vn / 8.5));
              } else {
                a.vx -= nx * jImp * 0.5;
                a.vy -= ny * jImp * 0.5;
              }
              const overlap = (hitRad - dist) * 0.45;
              a.x -= nx * overlap;
              a.y -= ny * overlap;
              c.x += nx * overlap;
              c.y += ny * overlap;
            }
          }
        }
      }

      // Check settle condition
      if (lane.phase === "settling") {
        let anyMoving = false;
        for (const pin of lane.pins) {
          if (pin.removed || pin.standing) continue;
          const spd = Math.hypot(pin.vx, pin.vy, pin.vz);
          if (spd > 0.25 && pin.y <= PIN_DECK_END_Y + 0.45) {
            anyMoving = true;
            break;
          }
        }
        if ((!anyMoving && lane.phaseTimer > 0.72) || lane.phaseTimer > 2.15) {
          onPinsSettled();
        }
      }
      return;
    }

    if (lane.phase === "sweep") {
      lane.phaseTimer += dt;
      if (lane.phaseTimer < 0.42) {
        lane.sweepProgress = lane.phaseTimer / 0.42;
      } else if (lane.phaseTimer < 0.62) {
        lane.sweepProgress = 1;
        // Clear knocked pins behind the sweep bar
        for (const pin of lane.pins) {
          if (!pin.standing) pin.removed = true;
        }
      } else if (lane.phaseTimer < 1.05) {
        lane.sweepProgress = 1 - (lane.phaseTimer - 0.62) / 0.43;
      } else {
        lane.sweepProgress = 0;
        prepareTurnFromServer(true);
      }
    }
  }

  async function onPinsSettled() {
    if (lane.submittedForThrow) return;
    lane.submittedForThrow = true;

    const knockedPins = [];
    for (const pin of lane.pins) {
      if (lane.standingBeforeRoll.has(pin.id) && (!pin.standing || pin.knocked || pin.tilt > 0.42)) {
        knockedPins.push(pin.id);
      }
    }

    lane.phase = "sweep";
    lane.phaseTimer = 0;

    // Host-authoritative submission to prevent duplicate roll records
    const cur = currentPlayer();
    const shouldSubmit = state.isHost || (cur && cur.id === state.playerId && !state.server?.players?.some((p) => p.isHost));
    if (shouldSubmit && cur) {
      try {
        const resp = await fetch("/api/bowling/roll-result", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            roomCode: state.roomCode,
            playerId: state.playerId,
            targetPlayerId: cur.id,
            knockedPins,
          }),
        });
        const data = await resp.json();
        if (data && data.ok) {
          if (data.state) {
            state.server = data.state;
            renderAllFromState();
          }
          if (data.callout) {
            const seq = data.state?.lastRollEvent?.seq || 0;
            if (seq > state.lastRollSeqSeen) {
              state.lastRollSeqSeen = seq;
              showCallout(data.callout, data.knockedCount || knockedPins.length);
            }
          }
        }
      } catch (_) {}
    } else {
      // Non-host spectator falls back to showing local feedback immediately
      if (knockedPins.length === 10 && lane.standingBeforeRoll.size === 10) {
        showCallout("STRIKE", 10);
      } else if (knockedPins.length === lane.standingBeforeRoll.size && lane.standingBeforeRoll.size < 10) {
        showCallout("SPARE", knockedPins.length);
      } else if (knockedPins.length === 0) {
        showCallout("GUTTER", 0);
      } else {
        showCallout("OPEN", knockedPins.length);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 3D PERSPECTIVE PROJECTION & RESORT GRAPHICS OVERHAUL
  // ---------------------------------------------------------------------------
  function project(wx, wy, wz) {
    // Dynamic camera smoothly follows ball down the lane!
    const camTrack = lane.ball.active ? Math.min(lane.ball.y * 0.56, 11.4) : 0;
    const camX = lane.ball.active ? lane.ball.x * 0.34 : lane.aimX * 0.3;
    const camY = -2.55 + camTrack;
    const camZ = 1.52 - Math.min(camTrack * 0.032, 0.34);
    const depth = wy - camY;
    if (depth < 0.25) return null;

    const focal = Math.min(viewW * 0.88, viewH * 1.52);
    const horizonY = viewH * 0.29;
    const sx = viewW * 0.5 + ((wx - camX) / depth) * focal;
    const sy = horizonY + ((camZ - wz) / depth) * focal;
    const scale = focal / depth;
    return { x: sx, y: sy, s: scale, d: depth };
  }

  function drawSidePalm(ox, oy, dir, t) {
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(dir, 1);
    const sway = Math.sin(t * 0.9 + ox * 0.01) * 0.035;
    ctx.fillStyle = "#5c3415";
    ctx.beginPath();
    ctx.moveTo(-14, 18);
    ctx.quadraticCurveTo(18, -viewH * 0.14, 48, -viewH * 0.27);
    ctx.lineTo(62, -viewH * 0.26);
    ctx.quadraticCurveTo(32, -viewH * 0.12, 12, 18);
    ctx.closePath();
    ctx.fill();
    ctx.translate(54, -viewH * 0.26);
    const angles = [-1.15, -0.62, -0.1, 0.42, 0.92];
    for (const a of angles) {
      ctx.save();
      ctx.rotate(a + sway);
      const fg = ctx.createLinearGradient(0, 0, 145, 0);
      fg.addColorStop(0, "#047857");
      fg.addColorStop(1, "#10b981");
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(68, -28, 148, 16);
      ctx.quadraticCurveTo(72, 2, 0, 0);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawResortBackdrop() {
    const t = performance.now() * 0.001;
    const horizonY = viewH * 0.29;
    const oceanTop = viewH * 0.22;

    // 1. Sunlit tropical sky gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY + 30);
    skyGrad.addColorStop(0, "#0284c7");
    skyGrad.addColorStop(0.45, "#38bdf8");
    skyGrad.addColorStop(0.85, "#bae6fd");
    skyGrad.addColorStop(1, "#fef3c7");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, viewW, oceanTop + 4);

    // Warm sun + subtle rotating god-rays
    const sunX = viewW * 0.77;
    const sunY = viewH * 0.12;
    ctx.save();
    ctx.translate(sunX, sunY);
    ctx.rotate(t * 0.04);
    for (let i = 0; i < 8; i++) {
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = "rgba(254, 249, 195, 0.09)";
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-18, -viewW * 0.32);
      ctx.lineTo(18, -viewW * 0.32);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    const sunGlow = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, Math.max(150, viewH * 0.26));
    sunGlow.addColorStop(0, "rgba(255, 253, 214, 0.98)");
    sunGlow.addColorStop(0.28, "rgba(253, 224, 71, 0.45)");
    sunGlow.addColorStop(1, "rgba(253, 224, 71, 0)");
    ctx.fillStyle = sunGlow;
    ctx.beginPath();
    ctx.arc(sunX, sunY, Math.max(150, viewH * 0.26), 0, Math.PI * 2);
    ctx.fill();

    // Volumetric drifting clouds
    const drawCloud = (cx, cy, sc) => {
      ctx.save();
      ctx.fillStyle = "rgba(255, 255, 255, 0.76)";
      ctx.beginPath();
      ctx.arc(cx, cy, 24 * sc, 0, Math.PI * 2);
      ctx.arc(cx + 22 * sc, cy - 8 * sc, 22 * sc, 0, Math.PI * 2);
      ctx.arc(cx + 46 * sc, cy + 1 * sc, 18 * sc, 0, Math.PI * 2);
      ctx.arc(cx - 20 * sc, cy + 5 * sc, 16 * sc, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    drawCloud(((t * 7 + 160) % (viewW + 220)) - 110, viewH * 0.11, 1.15);
    drawCloud(((t * 5 + viewW * 0.45) % (viewW + 220)) - 110, viewH * 0.08, 0.85);
    drawCloud(((t * 6 + viewW * 0.82) % (viewW + 220)) - 110, viewH * 0.14, 1.0);

    // 2. Turquoise resort ocean
    const oceanGrad = ctx.createLinearGradient(0, oceanTop, 0, horizonY + viewH * 0.12);
    oceanGrad.addColorStop(0, "#0284c7");
    oceanGrad.addColorStop(0.5, "#06b6d4");
    oceanGrad.addColorStop(1, "#67e8f9");
    ctx.fillStyle = oceanGrad;
    ctx.fillRect(0, oceanTop, viewW, viewH * 0.19);

    // Distant volcanic Wuhu-style islands + white lighthouse
    ctx.fillStyle = "#0e7490";
    ctx.beginPath();
    ctx.moveTo(0, oceanTop + 14);
    ctx.quadraticCurveTo(viewW * 0.11, oceanTop - 44, viewW * 0.24, oceanTop + 14);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#0f766e";
    ctx.beginPath();
    ctx.moveTo(viewW * 0.68, oceanTop + 14);
    ctx.quadraticCurveTo(viewW * 0.82, oceanTop - 52, viewW * 0.96, oceanTop + 14);
    ctx.closePath();
    ctx.fill();
    // Tiny white lighthouse
    const lhX = viewW * 0.15;
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(lhX - 3, oceanTop - 26, 6, 18);
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(lhX - 3.5, oceanTop - 20, 7, 4);
    ctx.fillStyle = "#facc15";
    ctx.beginPath();
    ctx.arc(lhX, oceanTop - 28, 3, 0, Math.PI * 2);
    ctx.fill();

    // Sparkling ocean waves
    ctx.fillStyle = "rgba(255, 253, 224, 0.5)";
    for (let i = 0; i < 16; i++) {
      const rw = 20 + Math.sin(t * 2.1 + i * 1.4) * 14;
      const ry = oceanTop + 7 + (i % 6) * 7;
      const rx = ((i * 117 + t * 8) % viewW);
      ctx.fillRect(rx, ry, rw, 2.2);
    }

    // Two drifting sailboats
    for (const sb of [{ x0: 0.34, spd: 5.5, sc: 1 }, { x0: 0.62, spd: -4.2, sc: 0.8 }]) {
      const sx = ((viewW * sb.x0 + t * sb.spd) % viewW + viewW) % viewW;
      const sy = oceanTop + 16 + Math.sin(t * 1.8 + sb.x0 * 10) * 1.6;
      ctx.fillStyle = "#f8fafc";
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx, sy - 16 * sb.sc);
      ctx.lineTo(sx + 10 * sb.sc, sy - 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#7c2d12";
      ctx.fillRect(sx - 6 * sb.sc, sy, 15 * sb.sc, 3.2 * sb.sc);
    }

    // 3. Resort coastal pavilion interior floor & wooden surround
    const floorGrad = ctx.createLinearGradient(0, horizonY, 0, viewH);
    floorGrad.addColorStop(0, "#0b3b54");
    floorGrad.addColorStop(0.28, "#0f4c64");
    floorGrad.addColorStop(1, "#08293a");
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, horizonY, viewW, viewH - horizonY);

    // Subtle sunlight window sheen on interior floor
    const glowGrad = ctx.createLinearGradient(0, horizonY, 0, viewH * 0.65);
    glowGrad.addColorStop(0, "rgba(186, 230, 253, 0.22)");
    glowGrad.addColorStop(1, "rgba(186, 230, 253, 0)");
    ctx.fillStyle = glowGrad;
    ctx.fillRect(0, horizonY, viewW, viewH * 0.38);

    // Swaying coastal palms framing left & right edges
    drawSidePalm(0, viewH * 0.38, 1, t);
    drawSidePalm(viewW, viewH * 0.38, -1, t);

    // Overhead wooden resort canopy beam + warm pendant lights
    ctx.fillStyle = "#6b3410";
    ctx.fillRect(0, 0, viewW, 18);
    ctx.fillStyle = "#854d0e";
    ctx.fillRect(0, 14, viewW, 5);
    const lampCount = 5;
    for (let i = 0; i < lampCount; i++) {
      const bx = (viewW / (lampCount + 0.4)) * (i + 0.7);
      ctx.fillStyle = "#451a03";
      ctx.fillRect(bx - 1.5, 16, 3, 28);
      const lg = ctx.createRadialGradient(bx, 48, 2, bx, 48, 26);
      lg.addColorStop(0, "rgba(254, 249, 195, 0.96)");
      lg.addColorStop(0.35, "rgba(253, 224, 71, 0.32)");
      lg.addColorStop(1, "rgba(253, 224, 71, 0)");
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(bx, 48, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fef3c7";
      ctx.beginPath();
      ctx.arc(bx, 46, 6.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawQuad(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3, fill) {
    const p0 = project(x0, y0, z0);
    const p1 = project(x1, y1, z1);
    const p2 = project(x2, y2, z2);
    const p3 = project(x3, y3, z3);
    if (!p0 || !p1 || !p2 || !p3) return;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.closePath();
    ctx.fill();
  }

  function drawLane() {
    const yNear = -1.2;
    const yFar = PIN_DECK_END_Y + 0.35;

    // Neighboring left & right lanes for edge-to-edge resort bowling alley depth
    for (const side of [-1, 1]) {
      const off = side * 2.18;
      const gOff = side * (LANE_HALF_W + GUTTER_W);
      drawQuad(off - LANE_HALF_W, yNear, -0.01, off + LANE_HALF_W, yNear, -0.01, off + LANE_HALF_W, yFar, -0.01, off - LANE_HALF_W, yFar, -0.01, "rgba(217, 159, 72, 0.42)");
      drawQuad(off - TOTAL_DECK_HALF_W, yNear, -0.07, off - LANE_HALF_W, yNear, -0.07, off - LANE_HALF_W, yFar, -0.07, off - TOTAL_DECK_HALF_W, yFar, -0.07, "rgba(15, 23, 42, 0.55)");
      drawQuad(off + LANE_HALF_W, yNear, -0.07, off + TOTAL_DECK_HALF_W, yNear, -0.07, off + TOTAL_DECK_HALF_W, yFar, -0.07, off + LANE_HALF_W, yFar, -0.07, "rgba(15, 23, 42, 0.55)");
      // Subtle ball return divider ridge
      drawQuad(gOff + side * 0.22, yNear, 0.06, gOff + side * 0.48, yNear, 0.06, gOff + side * 0.48, yFar, 0.06, gOff + side * 0.22, yFar, 0.06, "#78350f");
      // Neighboring pinsetter dark recess
      drawQuad(off - TOTAL_DECK_HALF_W, HEADPIN_Y + 0.95, 0, off + TOTAL_DECK_HALF_W, HEADPIN_Y + 0.95, 0, off + TOTAL_DECK_HALF_W, HEADPIN_Y + 0.95, 0.95, off - TOTAL_DECK_HALF_W, HEADPIN_Y + 0.95, 0.95, "rgba(15, 23, 42, 0.65)");
    }

    // Outer wooden walkway shoulders (resort boardwalk style)
    drawQuad(-TOTAL_DECK_HALF_W - 0.55, yNear, 0.04, -TOTAL_DECK_HALF_W, yNear, 0.04, -TOTAL_DECK_HALF_W, yFar, 0.04, -TOTAL_DECK_HALF_W - 0.55, yFar, 0.04, "#a16207");
    drawQuad(TOTAL_DECK_HALF_W, yNear, 0.04, TOTAL_DECK_HALF_W + 0.55, yNear, 0.04, TOTAL_DECK_HALF_W + 0.55, yFar, 0.04, TOTAL_DECK_HALF_W, yFar, 0.04, "#a16207");

    // Recessed gutters
    drawQuad(-TOTAL_DECK_HALF_W, yNear, -0.06, -LANE_HALF_W, yNear, -0.06, -LANE_HALF_W, yFar, -0.06, -TOTAL_DECK_HALF_W, yFar, -0.06, "#0f172a");
    drawQuad(LANE_HALF_W, yNear, -0.06, TOTAL_DECK_HALF_W, yNear, -0.06, TOTAL_DECK_HALF_W, yFar, -0.06, LANE_HALF_W, yFar, -0.06, "#0f172a");

    // Glowing cyan LED gutter inner trim lip
    drawQuad(-LANE_HALF_W - 0.025, yNear, 0.015, -LANE_HALF_W, yNear, 0.015, -LANE_HALF_W, yFar, 0.015, -LANE_HALF_W - 0.025, yFar, 0.015, "#38bdf8");
    drawQuad(LANE_HALF_W, yNear, 0.015, LANE_HALF_W + 0.025, yNear, 0.015, LANE_HALF_W + 0.025, yFar, 0.015, LANE_HALF_W, yFar, 0.015, "#38bdf8");

    // Main sunlit maple wood lane base
    const pNearL = project(-LANE_HALF_W, yNear, 0);
    const pFarL = project(-LANE_HALF_W, yFar, 0);
    const woodGrad = ctx.createLinearGradient(0, pFarL ? pFarL.y : 200, 0, pNearL ? pNearL.y : viewH);
    woodGrad.addColorStop(0, "#fae1a6");
    woodGrad.addColorStop(0.45, "#ebc074");
    woodGrad.addColorStop(1, "#d5963e");
    drawQuad(-LANE_HALF_W, yNear, 0, LANE_HALF_W, yNear, 0, LANE_HALF_W, yFar, 0, -LANE_HALF_W, yFar, 0, woodGrad);

    // Individual maple planks for crisp perspective depth
    const boardCount = 19;
    const bw = (LANE_HALF_W * 2) / boardCount;
    for (let i = 0; i < boardCount; i++) {
      const bx0 = -LANE_HALF_W + i * bw;
      const bx1 = bx0 + bw;
      const shade = i % 2 === 0 ? "rgba(255, 248, 224, 0.19)" : "rgba(120, 53, 15, 0.08)";
      drawQuad(bx0, yNear, 0.001, bx1, yNear, 0.001, bx1, yFar, 0.001, bx0, yFar, 0.001, shade);
    }

    // Center glossy oil sheen reflection
    drawQuad(-0.22, 0.1, 0.002, 0.22, 0.1, 0.002, 0.14, HEADPIN_Y, 0.002, -0.14, HEADPIN_Y, 0.002, "rgba(255, 255, 255, 0.22)");

    // Subtle live inverted translucent pin reflections on the polished lane wood!
    for (const pin of lane.pins) {
      if (pin.removed || !pin.standing) continue;
      const pRef = project(pin.x, pin.y - 0.18, 0.003);
      if (!pRef) continue;
      const rh = Math.max(8, pRef.s * 0.26);
      const rw = Math.max(2, pRef.s * 0.044);
      const rg = ctx.createLinearGradient(pRef.x, pRef.y, pRef.x, pRef.y + rh);
      rg.addColorStop(0, "rgba(255, 255, 255, 0.22)");
      rg.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = rg;
      ctx.fillRect(pRef.x - rw * 0.5, pRef.y, rw, rh);
    }

    // Glowing foul line at y = 0.0
    drawQuad(-LANE_HALF_W, -0.04, 0.003, LANE_HALF_W, -0.04, 0.003, LANE_HALF_W, 0.04, 0.003, -LANE_HALF_W, 0.04, 0.003, "#ef4444");
    drawQuad(-LANE_HALF_W, -0.015, 0.004, LANE_HALF_W, -0.015, 0.004, LANE_HALF_W, 0.015, 0.004, -LANE_HALF_W, 0.015, 0.004, "#fecaca");

    // 7 triangular aiming chevrons (arranged in classic V arrow formation)
    for (let i = -3; i <= 3; i++) {
      const cx = i * 0.135;
      const cy = 4.65 - Math.abs(i) * 0.24;
      const pTip = project(cx, cy + 0.55, 0.004);
      const pL = project(cx - 0.032, cy, 0.004);
      const pR = project(cx + 0.032, cy, 0.004);
      if (pTip && pL && pR) {
        ctx.fillStyle = Math.abs(i) === 0 ? "#0284c7" : "#78350f";
        ctx.beginPath();
        ctx.moveTo(pTip.x, pTip.y);
        ctx.lineTo(pL.x, pL.y);
        ctx.lineTo(pR.x, pR.y);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Approach dots near foul line
    for (let i = -2; i <= 2; i++) {
      const p = project(i * 0.15, -0.32, 0.004);
      if (p) {
        ctx.fillStyle = "#451a03";
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, 4.5, 2.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Pinsetter dark pit & illuminated overhead scoreboard hood
    const hoodY = HEADPIN_Y + 0.95;
    drawQuad(-TOTAL_DECK_HALF_W, hoodY, 0, TOTAL_DECK_HALF_W, hoodY, 0, TOTAL_DECK_HALF_W, hoodY, 0.96, -TOTAL_DECK_HALF_W, hoodY, 0.96, "#0f172a");
    drawQuad(-TOTAL_DECK_HALF_W - 0.16, hoodY - 0.1, 0.85, TOTAL_DECK_HALF_W + 0.16, hoodY - 0.1, 0.85, TOTAL_DECK_HALF_W + 0.16, hoodY - 0.1, 1.38, -TOTAL_DECK_HALF_W - 0.16, hoodY - 0.1, 1.38, "#0284c7");
    drawQuad(-LANE_HALF_W, hoodY - 0.08, 0.82, LANE_HALF_W, hoodY - 0.08, 0.82, LANE_HALF_W, hoodY - 0.08, 0.86, -LANE_HALF_W, hoodY - 0.08, 0.86, "#7dd3fc");

    // Live overhead pin-deck diamond readout
    const pBoard = project(0, hoodY - 0.12, 1.12);
    if (pBoard) {
      const cur = currentPlayer();
      const standing = lane.pins.filter((p) => !p.removed && p.standing).length;
      const bw2 = Math.max(96, pBoard.s * 0.98);
      const bh2 = Math.max(32, pBoard.s * 0.34);
      ctx.save();
      ctx.fillStyle = "rgba(15, 23, 42, 0.86)";
      ctx.beginPath();
      ctx.roundRect(pBoard.x - bw2 * 0.5, pBoard.y - bh2 * 0.5, bw2, bh2, 6);
      ctx.fill();
      ctx.strokeStyle = "#7dd3fc";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = "#fef08a";
      ctx.font = `800 ${Math.max(10, Math.round(bh2 * 0.42))}px "JetBrains Mono", monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const f = cur ? Math.min(state.server?.totalFrames || 5, cur.currentFrame + 1) : 1;
      ctx.fillText(`F${f} • ${standing}/10`, pBoard.x, pBoard.y);
      ctx.restore();
    }
  }

  function drawAimGuide() {
    if (lane.phase !== "aim") return;

    // Simulate predicted hook path
    let sx = lane.aimX;
    let sy = 0.1;
    const speed = 11.2;
    let svx = Math.sin(lane.aimAngle) * speed;
    let svy = Math.cos(lane.aimAngle) * speed;
    const dt = 0.055;
    const pts = [];
    for (let i = 0; i < 28; i++) {
      const dryFactor = sy < 6.0 ? 0.35 : (sy < 12.0 ? 1.05 : 1.7);
      svx += lane.aimSpin * 1.65 * dryFactor * dt;
      sx += svx * dt;
      sy += svy * dt;
      if (sy > HEADPIN_Y - 0.25 || Math.abs(sx) > LANE_HALF_W + 0.08) break;
      const p = project(sx, sy, 0.008);
      if (p) pts.push(p);
    }

    if (pts.length > 2) {
      ctx.save();
      ctx.strokeStyle = "rgba(14, 165, 233, 0.78)";
      ctx.lineWidth = 4;
      ctx.setLineDash([12, 10]);
      ctx.lineDashOffset = -performance.now() * 0.04;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
      ctx.restore();

      const last = pts[pts.length - 1];
      ctx.fillStyle = "rgba(14, 165, 233, 0.85)";
      ctx.beginPath();
      ctx.arc(last.x, last.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Power charge gauge (vertical bar right of the viewport when charging)
    if (lane.charging || lane.phoneHoldActive) {
      const pct = lane.charging ? lane.chargePower : Math.max(0.35, Math.min(1, 0.55 + lane.phoneLive.energy * 0.45));
      const gx = viewW - 58;
      const gy = Math.max(110, viewH * 0.25);
      const gw = 24;
      const gh = Math.min(240, viewH * 0.36);
      ctx.save();
      ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
      ctx.beginPath();
      ctx.roundRect(gx - 8, gy - 26, gw + 16, gh + 54, 16);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.28)";
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = "rgba(255,255,255,0.16)";
      ctx.beginPath();
      ctx.roundRect(gx, gy, gw, gh, 10);
      ctx.fill();

      const fillH = gh * pct;
      const barGrad = ctx.createLinearGradient(0, gy + gh, 0, gy);
      barGrad.addColorStop(0, "#10b981");
      barGrad.addColorStop(0.55, "#facc15");
      barGrad.addColorStop(1, "#ef4444");
      ctx.fillStyle = barGrad;
      ctx.beginPath();
      ctx.roundRect(gx, gy + gh - fillH, gw, fillH, 10);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.font = "800 13px Outfit, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("KRAFT", gx + gw * 0.5, gy - 9);
      ctx.fillText(`${Math.round(pct * 100)}%`, gx + gw * 0.5, gy + gh + 19);
      ctx.restore();
    }

    // Spin indicator pill bottom-left
    const spinBarX = 24;
    const spinBarY = viewH - 40;
    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.68)";
    ctx.beginPath();
    ctx.roundRect(spinBarX, spinBarY - 18, 176, 36, 18);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.72)";
    ctx.font = "700 12px Outfit, sans-serif";
    ctx.fillText("SKRU", spinBarX + 14, spinBarY + 4);
    // Track bar
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    ctx.fillRect(spinBarX + 60, spinBarY - 3, 98, 6);
    const markerX = spinBarX + 109 + lane.aimSpin * 46;
    ctx.fillStyle = "#38bdf8";
    ctx.beginPath();
    ctx.arc(markerX, spinBarY, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  function drawPin(pin) {
    if (pin.removed) return;
    const pBase = project(pin.x, pin.y, pin.z);
    if (!pBase) return;

    // Ground shadow
    const pShadow = project(pin.x, pin.y, 0.005);
    if (pShadow) {
      const shW = Math.max(3, pShadow.s * 0.075 * (1 + pin.tilt * 0.7));
      ctx.fillStyle = "rgba(15, 23, 42, 0.34)";
      ctx.beginPath();
      ctx.ellipse(pShadow.x, pShadow.y, shW, shW * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Compute pin top in 3D space based on tilt angle
    const sinT = Math.sin(pin.tilt);
    const cosT = Math.cos(pin.tilt);
    const topX = pin.x + pin.tiltDirX * PIN_HEIGHT * sinT;
    const topY = pin.y + pin.tiltDirY * PIN_HEIGHT * sinT;
    const topZ = pin.z + PIN_HEIGHT * cosT;
    const pTop = project(topX, topY, Math.max(0.02, topZ));
    if (!pTop) return;

    const dx = pTop.x - pBase.x;
    const dy = pTop.y - pBase.y;
    const len = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx) + Math.PI * 0.5;
    const h = Math.max(8, len);
    const w = Math.max(4, pBase.s * 0.064);

    ctx.save();
    ctx.translate(pBase.x, pBase.y);
    ctx.rotate(angle);

    // Sculpted white pin body silhouette
    const bodyGrad = ctx.createLinearGradient(-w, 0, w, 0);
    bodyGrad.addColorStop(0, "#cbd5e1");
    bodyGrad.addColorStop(0.35, "#ffffff");
    bodyGrad.addColorStop(0.75, "#f8fafc");
    bodyGrad.addColorStop(1, "#94a3b8");
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(-w * 0.62, 0);
    ctx.bezierCurveTo(-w * 1.1, -h * 0.25, -w * 1.0, -h * 0.52, -w * 0.42, -h * 0.72);
    ctx.bezierCurveTo(-w * 0.38, -h * 0.85, -w * 0.54, -h * 0.94, 0, -h);
    ctx.bezierCurveTo(w * 0.54, -h * 0.94, w * 0.38, -h * 0.85, w * 0.42, -h * 0.72);
    ctx.bezierCurveTo(w * 1.0, -h * 0.52, w * 1.1, -h * 0.25, w * 0.62, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(15, 23, 42, 0.22)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Classic twin red neck stripes
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(-w * 0.46, -h * 0.76, w * 0.92, Math.max(1.5, h * 0.065));
    ctx.fillRect(-w * 0.42, -h * 0.65, w * 0.84, Math.max(1.5, h * 0.055));
    ctx.restore();
  }

  function drawBall() {
    const b = lane.ball;
    // Draw glowing roll trail
    if (b.active && b.trail.length > 2) {
      ctx.save();
      for (let i = 1; i < b.trail.length; i++) {
        const p0 = project(b.trail[i - 1].x, b.trail[i - 1].y, 0.01);
        const p1 = project(b.trail[i].x, b.trail[i].y, 0.01);
        if (!p0 || !p1) continue;
        const alpha = (i / b.trail.length) * 0.32;
        ctx.strokeStyle = b.color;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = Math.max(2, p1.s * 0.14 * (i / b.trail.length));
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    const p = project(b.x, b.y, b.z);
    if (!p) return;
    const pShadow = project(b.x, b.y, 0.005);
    const r = Math.max(8, p.s * BALL_RADIUS);

    if (pShadow) {
      ctx.fillStyle = "rgba(15, 23, 42, 0.4)";
      ctx.beginPath();
      ctx.ellipse(pShadow.x, pShadow.y, r * 1.02, r * 0.36, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3D shaded glossy sphere
    ctx.save();
    ctx.translate(p.x, p.y);
    const grad = ctx.createRadialGradient(-r * 0.32, -r * 0.34, r * 0.12, 0, 0, r);
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(0.28, b.color);
    grad.addColorStop(0.88, b.color);
    grad.addColorStop(1, "#0f172a");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    // Subtle dark vignette rim
    ctx.strokeStyle = "rgba(15, 23, 42, 0.25)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Rotating 3 finger holes for clear roll feedback
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.96, 0, Math.PI * 2);
    ctx.clip();
    const holeOffsetY = Math.sin(b.rotAngle) * r * 0.68;
    const holeVis = Math.cos(b.rotAngle) > -0.25;
    if (holeVis) {
      ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
      const hr = Math.max(1.8, r * 0.11);
      ctx.beginPath();
      ctx.arc(-r * 0.18, holeOffsetY - r * 0.1, hr, 0, Math.PI * 2);
      ctx.arc(r * 0.18, holeOffsetY - r * 0.1, hr, 0, Math.PI * 2);
      ctx.arc(0, holeOffsetY + r * 0.22, hr * 1.15, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Glossy specular shine
    ctx.fillStyle = "rgba(255, 255, 255, 0.42)";
    ctx.beginPath();
    ctx.ellipse(-r * 0.34, -r * 0.34, r * 0.24, r * 0.14, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawSweepBar() {
    if (lane.sweepProgress <= 0.01) return;
    const ySweep = HEADPIN_Y - 0.38 + (lane.sweepProgress > 0.75 ? (lane.sweepProgress - 0.75) * 1.4 : 0);
    const zBot = (1 - lane.sweepProgress) * 0.92;
    drawQuad(-LANE_HALF_W - 0.08, ySweep, zBot, LANE_HALF_W + 0.08, ySweep, zBot, LANE_HALF_W + 0.08, ySweep, zBot + 0.22, -LANE_HALF_W - 0.08, ySweep, zBot + 0.22, "#1e293b");
    drawQuad(-LANE_HALF_W - 0.08, ySweep - 0.01, zBot + 0.02, LANE_HALF_W + 0.08, ySweep - 0.01, zBot + 0.02, LANE_HALF_W + 0.08, ySweep - 0.01, zBot + 0.07, -LANE_HALF_W - 0.08, ySweep - 0.01, zBot + 0.07, "#38bdf8");
  }

  function drawParticles() {
    for (const pt of lane.particles) {
      const p = project(pt.x, pt.y, pt.z);
      if (!p) continue;
      ctx.save();
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawBowlerAndPhoneMotion() {
    if (lane.phase !== "aim") return;
    const cur = currentPlayer();
    if (!cur) return;
    const pl = lane.phoneLive;
    const base = project(lane.aimX, -0.15, 0);
    if (!base) return;
    const bx = base.x;
    const by = Math.min(viewH - 28, base.y + 42);
    const sc = Math.max(0.85, Math.min(1.45, viewH / 640));

    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(pl.connected ? pl.roll * 0.14 : 0);

    // Kinetic aura when phone is moving
    if (pl.connected && pl.energy > 0.08) {
      const ag = ctx.createRadialGradient(0, -56 * sc, 10, 0, -56 * sc, 96 * sc);
      ag.addColorStop(0, `rgba(56, 189, 248, ${Math.min(0.45, pl.energy * 0.55)})`);
      ag.addColorStop(1, "rgba(56, 189, 248, 0)");
      ctx.fillStyle = ag;
      ctx.beginPath();
      ctx.arc(0, -56 * sc, 96 * sc, 0, Math.PI * 2);
      ctx.fill();
    }

    // Translucent Wii-style bowler torso from behind so the lane remains crystal clear
    ctx.save();
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = cur.color || "#0ea5e9";
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-24 * sc, -96 * sc, 48 * sc, 64 * sc, 14 * sc);
    ctx.fill();
    ctx.stroke();

    // Party pixel avatar / head badge on bowler
    const img = getAvatarImg(cur.avatar);
    const hr = 22 * sc;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(0, -118 * sc, hr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = cur.color || "#0ea5e9";
    ctx.lineWidth = 3;
    ctx.stroke();
    if (img && img.complete && img.naturalWidth > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, -118 * sc, hr - 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, -(hr - 2), -118 * sc - (hr - 2), (hr - 2) * 2, (hr - 2) * 2);
      ctx.restore();
    }
    ctx.restore();

    // Articulated right bowling arm & ball reacting LIVE to phonePitch, phoneRoll & swingArm!
    const armAngle = pl.connected
      ? (-0.18 + pl.roll * 0.45)
      : (lane.aimSpin * 0.25);
    const armReach = pl.connected
      ? (44 + (pl.hold ? 20 : 0) + pl.pitch * 26 - pl.swingArm * 18) * sc
      : 46 * sc;
    const armY = pl.connected
      ? (-50 - pl.pitch * 30 + pl.swingArm * 20) * sc
      : -48 * sc;
    const handX = (32 * sc) + Math.sin(armAngle) * armReach * 0.55;
    const handY = armY + Math.cos(armAngle) * 18 * sc;

    ctx.strokeStyle = "#fde68a";
    ctx.lineWidth = 11 * sc;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(20 * sc, -82 * sc);
    ctx.lineTo(handX, handY);
    ctx.stroke();

    // Live-tilting bowling ball gripped at the hand
    const br = (20 + (pl.hold ? 3 : 0)) * sc;
    ctx.save();
    ctx.translate(handX, handY);
    ctx.rotate(pl.connected ? pl.roll * 0.9 : lane.aimSpin * 0.5);
    const bg = ctx.createRadialGradient(-br * 0.3, -br * 0.3, br * 0.1, 0, 0, br);
    bg.addColorStop(0, "#ffffff");
    bg.addColorStop(0.28, cur.color || "#0ea5e9");
    bg.addColorStop(0.9, cur.color || "#0ea5e9");
    bg.addColorStop(1, "#0f172a");
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(0, 0, br, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(15, 23, 42, 0.35)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Finger holes rotating live with phone pitch/roll
    ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
    const hy = (pl.connected ? pl.pitch : 0) * br * 0.3;
    ctx.beginPath();
    ctx.arc(-br * 0.18, hy - br * 0.18, br * 0.11, 0, Math.PI * 2);
    ctx.arc(br * 0.18, hy - br * 0.18, br * 0.11, 0, Math.PI * 2);
    ctx.arc(0, hy + br * 0.14, br * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }

  function drawPhoneMotionMirror() {
    const pl = lane.phoneLive;
    if (!pl.connected) return;
    const pad = 18;
    const w = 132;
    const h = 112;
    const x = viewW - w - pad;
    const y = viewH - h - pad;

    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.66)";
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 16);
    ctx.fill();
    ctx.strokeStyle = pl.hold ? "#38bdf8" : "rgba(255, 255, 255, 0.24)";
    ctx.lineWidth = pl.hold ? 2.5 : 1.4;
    ctx.stroke();

    ctx.fillStyle = "#bae6fd";
    ctx.font = '800 10px "JetBrains Mono", monospace';
    ctx.textAlign = "center";
    ctx.fillText(pl.hold ? "HOLD & SVING" : "MOBIL LIVE", x + w * 0.5, y + 16);

    // Live-tilting mini phone silhouette
    const cx = x + w * 0.5;
    const cy = y + 58;
    ctx.save();
    ctx.translate(cx, cy + pl.pitch * 9);
    ctx.rotate(pl.roll * 0.85);
    const pw = 30;
    const ph = 50 - Math.abs(pl.pitch) * 14;
    ctx.fillStyle = "#1e293b";
    ctx.strokeStyle = pl.energy > 0.2 ? "#bef264" : "#38bdf8";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(-pw * 0.5, -ph * 0.5, pw, ph, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = pl.hold ? "#38bdf8" : "#0ea5e9";
    ctx.fillRect(-pw * 0.32, -ph * 0.34, pw * 0.64, ph * 0.56);
    ctx.restore();

    // Motion energy bar
    const bw = w - 24;
    const bx = x + 12;
    const by = y + h - 16;
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, 6, 3);
    ctx.fill();
    const fillW = Math.max(4, bw * Math.min(1, pl.energy));
    ctx.fillStyle = pl.energy > 0.65 ? "#facc15" : "#38bdf8";
    ctx.beginPath();
    ctx.roundRect(bx, by, fillW, 6, 3);
    ctx.fill();
    ctx.restore();
  }

  function renderCanvas() {
    ctx.save();
    if (lane.cameraShake > 0.15) {
      ctx.translate(
        (Math.random() - 0.5) * lane.cameraShake * 1.8,
        (Math.random() - 0.5) * lane.cameraShake * 1.4
      );
    }

    drawResortBackdrop();
    drawLane();
    drawAimGuide();

    // Sort pins far-to-near for crisp painter's order
    const sortedPins = [...lane.pins].sort((a, b) => b.y - a.y);
    for (const pin of sortedPins) drawPin(pin);

    drawSweepBar();
    drawBall();
    drawBowlerAndPhoneMotion();
    drawParticles();
    drawPhoneMotionMirror();
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // UI RENDERING
  // ---------------------------------------------------------------------------
  function renderLobby() {
    if (!state.server) return;
    el.lobbyRoomCode.textContent = state.server.roomCode || state.roomCode;
    el.hostChip.classList.toggle("hidden", !state.isHost);
    el.btnStartBowling.classList.toggle("hidden", !state.isHost);
    el.guestWaitText.classList.toggle("hidden", state.isHost);

    const tf = Number(state.server.totalFrames || 5);
    el.frameSelector.querySelectorAll(".bowl-frame-btn").forEach((btn) => {
      const val = Number(btn.dataset.frames);
      btn.classList.toggle("is-active", val === tf);
      btn.disabled = !state.isHost;
    });

    const players = state.server.players || [];
    el.lobbyPlayerCount.textContent = String(players.length);
    el.lobbyWaitingHint.textContent = state.isHost
      ? "Velg runder og trykk Start!"
      : "Venter på vert…";

    const phoneIcon = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="2.5" width="10" height="19" rx="2.4" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="12" cy="18.2" r="1.2" fill="currentColor"/></svg>`;
    el.lobbyPlayersList.innerHTML = players.map((p) => {
      const hostTag = p.isHost ? `<span class="bowl-badge-host">Vert</span>` : "";
      const phoneTag = p.phoneConnected ? `<span class="bowl-badge-phone">${phoneIcon}Mobil</span>` : "";
      return `
        <div class="bowl-player-tile">
          ${avatarMarkup(p, 40)}
          <div class="bowl-player-info">
            <div class="bowl-player-name">${escapeHtml(p.name)}</div>
            <div class="bowl-player-badges">${hostTag}${phoneTag}</div>
          </div>
        </div>
      `;
    }).join("");

    const anyPhone = players.some((p) => p.phoneConnected);
    const myPhone = players.find((p) => p.id === state.playerId)?.phoneConnected;
    el.btnOpenPhonePair.classList.toggle("is-connected", Boolean(myPhone || anyPhone));
    el.lobbyPhoneLabel.textContent = myPhone ? "Mobil klar" : (anyPhone ? "Mobil tilkoblet" : "Koble til mobil");
    el.heroPhoneStatus.textContent = anyPhone ? "Telefon tilkoblet" : "Klar til paring";
  }

  function renderScoreboard() {
    if (!state.server) return;
    const players = state.server.players || [];
    const totalFrames = Number(state.server.totalFrames || 5);
    const curId = state.server.currentPlayerId;

    el.bowlScoreboard.innerHTML = players.map((p) => {
      const isActive = p.id === curId;
      const framesHtml = [];
      for (let f = 0; f < totalFrames; f++) {
        const fr = (p.frames && p.frames[f]) || { display: f === totalFrames - 1 ? ["", "", ""] : ["", ""], total: null };
        const isFinal = f === totalFrames - 1;
        const isCur = isActive && f === Number(p.currentFrame || 0);
        const rolls = (fr.display || []).map((sym) => {
          const cls = sym === "X" ? "is-strike" : (sym === "/" ? "is-spare" : "");
          return `<span class="${cls}">${escapeHtml(sym || " ")}</span>`;
        }).join("");
        const totText = fr.total !== null && fr.total !== undefined ? String(fr.total) : "";
        framesHtml.push(`
          <div class="bowl-sc-frame ${isFinal ? "is-final" : ""} ${isCur ? "is-cur" : ""}">
            <div class="bowl-sc-rolls">${rolls}</div>
            <div class="bowl-sc-tot">${totText}</div>
          </div>
        `);
      }

      return `
        <div class="bowl-score-card ${isActive ? "is-active" : ""}">
          <div class="bowl-sc-who">
            <span class="bowl-sc-dot" style="background:${escapeHtml(p.color || "#0ea5e9")}"></span>
            <span class="bowl-sc-name">${escapeHtml(p.name)}</span>
          </div>
          <div class="bowl-sc-frames">${framesHtml.join("")}</div>
          <div class="bowl-sc-grand">${Number(p.totalScore || 0)}</div>
        </div>
      `;
    }).join("");

    // Turn banner
    const cur = currentPlayer();
    if (cur) {
      el.turnColorDot.style.background = cur.color || "#0ea5e9";
      el.turnPlayerName.textContent = cur.name;
      el.turnMeta.textContent = `Frame ${Math.min(totalFrames, Number(cur.currentFrame || 0) + 1)} av ${totalFrames} • Kast ${Number(cur.currentRoll || 0) + 1}`;
      const connected = Boolean(cur.phoneConnected || state.controllers[cur.id]?.connected);
      el.turnInputChip.textContent = connected ? "Mobilkontroll" : "Tastatur";
      el.turnInputChip.classList.toggle("is-phone", connected);
    }

    const anyPhone = players.some((p) => p.phoneConnected || state.controllers[p.id]?.connected);
    el.btnGamePhone.classList.toggle("is-connected", anyPhone);
    el.gamePhoneLabel.textContent = anyPhone ? "Mobil klar" : "Mobil";
  }

  function renderFinish() {
    if (!state.server) return;
    const standings = state.server.standings || [];
    const winner = standings[0];
    el.finishTitle.textContent = winner ? `${winner.name} vinner!` : "Kampen er over!";
    el.finishSubtitle.textContent = `${state.server.totalFrames} runder spilt`;

    el.finishStandings.innerHTML = standings.map((p, idx) => `
      <div class="bowl-podium-row ${idx === 0 ? "is-first" : ""}">
        <span class="bowl-podium-rank">${idx + 1}.</span>
        ${avatarMarkup(p, 42)}
        <div class="bowl-podium-meta">
          <strong>${escapeHtml(p.name)}</strong>
          <small>${p.strikes || 0} striker • ${p.spares || 0} spares</small>
        </div>
        <span class="bowl-podium-score">${p.totalScore || 0}</span>
      </div>
    `).join("");

    el.btnRematch.classList.toggle("hidden", !state.isHost);
    el.finishGuestWait.classList.toggle("hidden", state.isHost);
  }

  function renderAllFromState() {
    if (!state.server) return;
    state.isHost = Boolean(state.playerId && state.server.hostId === state.playerId);

    const status = state.server.status;
    el.viewLobby.classList.toggle("hidden", status !== "lobby");
    el.viewGame.classList.toggle("hidden", status !== "playing");
    el.viewFinish.classList.toggle("hidden", status !== "finished");

    if (status === "lobby") {
      stopRollRumble();
      renderLobby();
    } else if (status === "playing") {
      resizeCanvas();
      renderScoreboard();
      prepareTurnFromServer(false);
    } else if (status === "finished") {
      stopRollRumble();
      renderFinish();
    } else if (status === "returned") {
      stopRollRumble();
      if (window.PartyBridge && typeof window.PartyBridge.leaveToLounge === "function") {
        window.PartyBridge.leaveToLounge({ roomCode: state.roomCode, playerId: state.playerId });
      }
    }

    // Show callout for newly arrived roll events from other clients
    const ev = state.server.lastRollEvent;
    if (ev && ev.seq > state.lastRollSeqSeen && status === "playing") {
      state.lastRollSeqSeen = ev.seq;
      if (!lane.submittedForThrow) {
        showCallout(ev.callout, ev.knockedCount);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // NETWORKING: ROOM INIT, STATE POLL & 30HZ CONTROLLER POLL
  // ---------------------------------------------------------------------------
  const fromLivingRoom = new URLSearchParams(window.location.search).get("from") === "livingroom";

  async function returnToLivingRoom() {
    stopRollRumble();
    if (state.roomCode) {
      await fetch("/api/quizshow/host-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomCode: state.roomCode, action: "return_lobby" }),
      }).catch(() => {});
      window.location.href = `/quizshow/?room=${encodeURIComponent(state.roomCode)}`;
    } else {
      window.location.href = "/quizshow/";
    }
  }

  async function initRoomSession() {
    const params = new URLSearchParams(window.location.search);
    const bridgeSess = (window.PartyBridge && typeof window.PartyBridge.getSession === "function")
      ? window.PartyBridge.getSession()
      : {};
    state.roomCode = (params.get("room") || params.get("code") || bridgeSess.roomCode || sessionStorage.getItem("party_room_code") || "").trim().toUpperCase();
    state.playerId = (params.get("player") || params.get("playerId") || bridgeSess.playerId || sessionStorage.getItem("party_player_id") || "").trim();
    state.playerName = (params.get("name") || bridgeSess.playerName || localStorage.getItem("spillhjornet_player_name") || "Vert").trim();
    state.avatar = (window.CharacterCreator && typeof window.CharacterCreator.getSavedConfigString === "function")
      ? window.CharacterCreator.getSavedConfigString()
      : (localStorage.getItem("party_avatar") || "");

    try {
      if (fromLivingRoom && state.roomCode) {
        const resp = await fetch(`/api/bowling/state?room=${encodeURIComponent(state.roomCode)}&playerId=${encodeURIComponent(state.playerId)}`, { cache: "no-store" });
        const data = await resp.json();
        if (data && data.ok) {
          state.server = data;
          state.isHost = true;
          if (data.status === "playing") {
            prepareTurnFromServer(true);
          }
        }
      } else if (state.roomCode) {
        const resp = await fetch("/api/bowling/join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            roomCode: state.roomCode,
            playerId: state.playerId || undefined,
            playerName: state.playerName,
            avatar: state.avatar,
          }),
        });
        const data = await resp.json();
        if (data && data.ok) {
          state.roomCode = data.roomCode;
          state.playerId = data.playerId;
          state.server = data.state;
        }
      } else {
        const resp = await fetch("/api/bowling/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            playerName: state.playerName,
            avatar: state.avatar,
            totalFrames: 5,
          }),
        });
        const data = await resp.json();
        if (data && data.ok) {
          state.roomCode = data.roomCode;
          state.playerId = data.playerId;
          state.server = data.state;
        }
      }
    } catch (err) {
      console.error("Bowling init error:", err);
    }

    if (state.server) {
      state.lastRollSeqSeen = state.server.lastRollEvent?.seq || 0;
      renderAllFromState();
    }
  }

  async function pollGameState() {
    if (!state.roomCode || state.inFlightState) return;
    state.inFlightState = true;
    try {
      const url = `/api/bowling/state?room=${encodeURIComponent(state.roomCode)}&playerId=${encodeURIComponent(state.playerId)}`;
      const resp = await fetch(url, { cache: "no-store" });
      if (!resp.ok) return;
      const data = await resp.json();
      if (data && data.ok) {
        const prevTurn = state.server?.currentPlayerId;
        state.server = data;
        if (data.status === "playing" && prevTurn !== data.currentPlayerId && lane.phase === "aim") {
          prepareTurnFromServer(true);
        }
        renderAllFromState();
        updateModalPhoneStatus();
      }
    } catch (_) {
    } finally {
      state.inFlightState = false;
    }
  }

  async function pollControllers() {
    if (!state.roomCode || !state.server || state.server.status !== "playing" || state.inFlightCtrl) return;
    state.inFlightCtrl = true;
    try {
      const resp = await fetch(`/api/f1/controller/poll-room?room=${encodeURIComponent(state.roomCode)}`, { cache: "no-store" });
      if (!resp.ok) return;
      const data = await resp.json();
      if (!data || !data.ok) return;
      state.controllers = data.controllers || {};

      const cur = currentPlayer();
      if (!cur) return;
      const ctrl = state.controllers[cur.id];
      if (!ctrl || !ctrl.connected || !ctrl.input) {
        lane.phoneLive.connected = false;
        return;
      }

      const inp = ctrl.input;
      lane.phoneLive.connected = true;
      lane.phoneLive.targetPitch = Number(inp.phonePitch || 0);
      lane.phoneLive.targetRoll = Number(inp.phoneRoll || 0);
      lane.phoneLive.targetYaw = Number(inp.phoneYaw || 0);
      lane.phoneLive.targetEnergy = Math.max(lane.phoneLive.targetEnergy, Number(inp.motionEnergy || 0));
      lane.phoneLive.targetSwingArm = Number(inp.swingArm || 0);
      lane.phoneLive.hold = Boolean(inp.bowlingHold);
      const seq = Number(inp.swingSeq || 0);
      if (!(cur.id in state.lastSwingSeq)) {
        // Seed baseline on first sight so a stale swing doesn't misfire immediately
        state.lastSwingSeq[cur.id] = seq;
      }

      if (lane.phase === "aim") {
        // Live aim position or angle based on phone mode
        const aimVal = Number(inp.aim || 0);
        if (inp.bowlingMode === "angle") {
          lane.aimAngle = aimVal * 0.18;
        } else {
          lane.aimX = aimVal * (LANE_HALF_W - 0.11);
        }

        // Backswing charge visual while holding trigger on phone
        const hold = Boolean(inp.bowlingHold);
        if (hold && !lane.phoneHoldActive) {
          lane.phoneHoldActive = true;
          lane.charging = true;
          lane.chargePower = 0.45;
          lane.chargeDir = 1;
        } else if (!hold && lane.phoneHoldActive) {
          lane.phoneHoldActive = false;
          lane.charging = false;
        }

        // Trigger throw on swingSeq increment!
        if (seq > state.lastSwingSeq[cur.id]) {
          state.lastSwingSeq[cur.id] = seq;
          const pwr = Math.max(0.35, Math.min(1.0, Number(inp.swingPower || 0.78)));
          const spn = Math.max(-1.0, Math.min(1.0, Number(inp.swingSpin || 0.0)));
          const dir = Math.max(-1.0, Math.min(1.0, Number(inp.swingDir || 0.0)));
          lane.aimSpin = spn;
          launchBall(pwr, spn, lane.aimAngle + dir * 0.11);
        }
      } else if (seq > state.lastSwingSeq[cur.id]) {
        // Consume stray swing while ball is rolling so it won't auto-throw next turn
        state.lastSwingSeq[cur.id] = seq;
      }
    } catch (_) {
    } finally {
      state.inFlightCtrl = false;
    }
  }

  // ---------------------------------------------------------------------------
  // PHONE PAIRING MODAL (Uses /api/f1/controller/create-pair)
  // ---------------------------------------------------------------------------
  function updateModalPhoneStatus() {
    if (el.modalPhonePair.classList.contains("hidden")) return;
    const p = (state.server?.players || []).find((x) => x.id === state.pairingTargetId);
    const connected = Boolean(p?.phoneConnected || state.controllers[state.pairingTargetId]?.connected);
    el.phonePairStatus.textContent = connected ? "Tilkoblet!" : "Venter…";
    el.phonePairStatus.style.color = connected ? "#047857" : "#0369a1";
  }

  async function requestPairCodeFor(pid, pname) {
    state.pairingTargetId = pid;
    state.pairingTargetName = pname || "Spiller";
    el.phoneQrWrap.textContent = "Laster QR-kode…";

    // Highlight active tab
    el.pairPlayerTabs.querySelectorAll(".bowl-pair-tab").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.pid === pid);
    });

    try {
      const resp = await fetch("/api/f1/controller/create-pair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: state.roomCode,
          playerId: pid,
          playerName: pname,
        }),
      });
      const data = await resp.json();
      if (!data || !data.ok) {
        el.phoneQrWrap.textContent = data?.error || "Kunne ikke opprette paringskode.";
        return;
      }
      const url = buildPhonePairUrl(data.pairCode, data.lanIp);
      el.phonePairCode.textContent = data.pairCode;
      el.phonePairUrl.value = url;
      if (window.NTNUGamesQR && typeof window.NTNUGamesQR.renderSvg === "function") {
        el.phoneQrWrap.innerHTML = window.NTNUGamesQR.renderSvg(url, 188);
      } else {
        el.phoneQrWrap.textContent = url;
      }
      updateModalPhoneStatus();
    } catch (_) {
      el.phoneQrWrap.textContent = "Nettverksfeil ved opprettelse av QR.";
    }
  }

  function openPhoneModal() {
    if (!state.roomCode) return;
    const players = state.server?.players || [];
    const defaultTarget = currentPlayer() || players.find((p) => p.id === state.playerId) || players[0];
    if (!defaultTarget) return;

    el.pairPlayerTabs.innerHTML = players.map((p) => `
      <button type="button" class="bowl-pair-tab ${p.id === defaultTarget.id ? "is-active" : ""}" data-pid="${escapeHtml(p.id)}" data-pname="${escapeHtml(p.name)}">
        ${escapeHtml(p.name)}
      </button>
    `).join("");

    el.pairPlayerTabs.querySelectorAll(".bowl-pair-tab").forEach((btn) => {
      btn.addEventListener("click", () => requestPairCodeFor(btn.dataset.pid, btn.dataset.pname));
    });

    el.modalPhonePair.classList.remove("hidden");
    requestPairCodeFor(defaultTarget.id, defaultTarget.name);
  }

  // ---------------------------------------------------------------------------
  // EVENT BINDINGS
  // ---------------------------------------------------------------------------
  function bindEvents() {
    // Back / Leave buttons (Living Room Games vs Party Lounge)
    if (fromLivingRoom) {
      if (el.btnLobbyBack) {
        el.btnLobbyBack.textContent = "← Living Room";
        el.btnLobbyBack.addEventListener("click", returnToLivingRoom);
      }
      if (el.btnGameBack) {
        const lbl = el.btnGameBack.querySelector("span");
        if (lbl) lbl.textContent = "Tilbake til Living Room";
        else el.btnGameBack.textContent = "Tilbake til Living Room";
        el.btnGameBack.addEventListener("click", returnToLivingRoom);
      }
      if (el.btnFinishLounge) {
        el.btnFinishLounge.textContent = "Tilbake til Living Room";
        el.btnFinishLounge.addEventListener("click", returnToLivingRoom);
      }
    } else {
      const leaveOpts = { beforeLeave: () => stopRollRumble() };
      if (window.PartyBridge && typeof window.PartyBridge.bindLeaveButton === "function") {
        window.PartyBridge.bindLeaveButton(el.btnLobbyBack, leaveOpts);
        window.PartyBridge.bindLeaveButton(el.btnGameBack, leaveOpts);
        window.PartyBridge.bindLeaveButton(el.btnFinishLounge, {
          beforeLeave: () => {
            stopRollRumble();
            if (state.isHost && state.roomCode) {
              fetch("/api/bowling/return-lounge", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                keepalive: true,
                body: JSON.stringify({ roomCode: state.roomCode, playerId: state.playerId }),
              }).catch(() => {});
            }
          },
        });
      } else {
        [el.btnLobbyBack, el.btnGameBack, el.btnFinishLounge].forEach((btn) => {
          if (btn) btn.addEventListener("click", () => { window.location.href = "/party/"; });
        });
      }
    }

    // Frame selector (host)
    el.frameSelector.querySelectorAll(".bowl-frame-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!state.isHost || !state.roomCode) return;
        const frames = Number(btn.dataset.frames);
        const resp = await fetch("/api/bowling/settings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ roomCode: state.roomCode, playerId: state.playerId, totalFrames: frames }),
        });
        const data = await resp.json();
        if (data && data.ok && data.state) {
          state.server = data.state;
          renderAllFromState();
        }
      });
    });

    // Start game
    el.btnStartBowling.addEventListener("click", async () => {
      if (!state.isHost || !state.roomCode) return;
      ensureAudio();
      const resp = await fetch("/api/bowling/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomCode: state.roomCode, playerId: state.playerId }),
      });
      const data = await resp.json();
      if (data && data.ok && data.state) {
        state.server = data.state;
        prepareTurnFromServer(true);
        renderAllFromState();
      }
    });

    // Rematch
    el.btnRematch.addEventListener("click", async () => {
      if (!state.isHost || !state.roomCode) return;
      ensureAudio();
      const resp = await fetch("/api/bowling/rematch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomCode: state.roomCode, playerId: state.playerId }),
      });
      const data = await resp.json();
      if (data && data.ok && data.state) {
        state.server = data.state;
        prepareTurnFromServer(true);
        renderAllFromState();
      }
    });

    // Phone modal
    [el.btnOpenPhonePair, el.btnSidePairPhone, el.btnGamePhone].forEach((btn) => {
      if (btn) btn.addEventListener("click", openPhoneModal);
    });
    el.btnClosePhoneModal.addEventListener("click", () => el.modalPhonePair.classList.add("hidden"));
    el.modalPhonePair.addEventListener("click", (e) => {
      if (e.target === el.modalPhonePair) el.modalPhonePair.classList.add("hidden");
    });
    el.btnCopyPairUrl.addEventListener("click", () => {
      navigator.clipboard?.writeText(el.phonePairUrl.value).catch(() => {});
      const old = el.btnCopyPairUrl.textContent;
      el.btnCopyPairUrl.textContent = "Kopiert!";
      setTimeout(() => { el.btnCopyPairUrl.textContent = old; }, 1200);
    });

    // Mute toggle
    el.btnToggleMute.addEventListener("click", () => {
      state.muted = !state.muted;
      el.iconAudioOn.classList.toggle("hidden", state.muted);
      el.iconAudioOff.classList.toggle("hidden", !state.muted);
      if (el.muteLabel) el.muteLabel.textContent = state.muted ? "Lyd: Av" : "Lyd: På";
      if (state.muted) stopRollRumble();
    });

    // Settings gear popover
    const closeSettings = () => {
      el.gameSettingsPopover?.classList.add("hidden");
      el.btnGameSettings?.setAttribute("aria-expanded", "false");
    };
    el.btnGameSettings?.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = el.gameSettingsPopover?.classList.contains("hidden");
      el.gameSettingsPopover?.classList.toggle("hidden", !willOpen);
      el.btnGameSettings?.setAttribute("aria-expanded", willOpen ? "true" : "false");
    });
    document.addEventListener("click", (e) => {
      if (!el.gameSettingsPopover || el.gameSettingsPopover.classList.contains("hidden")) return;
      if (!el.gameSettingsPopover.contains(e.target) && !el.btnGameSettings?.contains(e.target)) {
        closeSettings();
      }
    });
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeSettings();
    });
    el.btnToggleHints?.addEventListener("click", () => {
      const hidden = el.bowlLegend?.classList.toggle("hidden");
      if (el.hintsLabel) el.hintsLabel.textContent = hidden ? "Tastaturtips: Av" : "Tastaturtips: På";
    });
    el.btnSettingsRematch?.addEventListener("click", async () => {
      closeSettings();
      if (!state.isHost || !state.roomCode) return;
      ensureAudio();
      const resp = await fetch("/api/bowling/rematch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomCode: state.roomCode, playerId: state.playerId }),
      });
      const data = await resp.json();
      if (data && data.ok && data.state) {
        state.server = data.state;
        prepareTurnFromServer(true);
        renderAllFromState();
      }
    });
    window.addEventListener("resize", resizeCanvas);

    // Keyboard controls
    window.addEventListener("keydown", (e) => {
      if (["ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
        if (state.server?.status === "playing") e.preventDefault();
      }
      if (keys[e.code]) return;
      keys[e.code] = true;

      if (e.code === "Space" && state.server?.status === "playing" && lane.phase === "aim" && !lane.charging) {
        ensureAudio();
        lane.charging = true;
        lane.chargePower = 0.25;
        lane.chargeDir = 1;
      }
    });

    window.addEventListener("keyup", (e) => {
      keys[e.code] = false;
      if (e.code === "Space" && lane.charging && lane.phase === "aim" && !lane.phoneHoldActive) {
        const pwr = lane.chargePower;
        lane.charging = false;
        launchBall(pwr, lane.aimSpin, lane.aimAngle);
      }
    });
  }

  // ---------------------------------------------------------------------------
  // MAIN ANIMATION LOOP
  // ---------------------------------------------------------------------------
  let lastFrameMs = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameMs) / 1000));
    lastFrameMs = now;
    if (state.server?.status === "playing") {
      stepPhysics(dt);
      renderCanvas();
    }
    requestAnimationFrame(frame);
  }

  // Boot
  resizeCanvas();
  resetPinsFromSet([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  bindEvents();
  initRoomSession();
  setInterval(pollGameState, 900);
  setInterval(pollControllers, 33);
  requestAnimationFrame(frame);
})();
