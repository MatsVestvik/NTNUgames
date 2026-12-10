/**
 * Blokkskudd 3D – Client Game Loop, 3D Physics, Laptop Controls, AI Bots, Sound & HUD
 */
(function () {
  "use strict";

  const PLAYER_HALF_W = 0.36;
  const STAND_HEIGHT = 1.84;
  const CROUCH_HEIGHT = 1.26;
  const EYE_STAND = 1.58;
  const EYE_CROUCH = 1.08;
  const STEP_HEIGHT = 0.56;
  const GRAVITY = 26.0;
  const JUMP_VEL = 9.4;
  const BASE_MOVE_SPEED = 7.8;

  const PREFS_KEY = "blokkskudd_prefs_v1";

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          mouseSens: Math.max(0.2, Math.min(2.5, Number(parsed.mouseSens) || 1.0)),
          arrowSens: Math.max(0.4, Math.min(2.5, Number(parsed.arrowSens) || 1.0)),
          fov: Math.max(65, Math.min(105, Number(parsed.fov) || 80)),
          arrowAimAssist: parsed.arrowAimAssist !== false,
          sound: parsed.sound !== false,
        };
      }
    } catch (_) {}
    return { mouseSens: 1.0, arrowSens: 1.0, fov: 80, arrowAimAssist: true, sound: true };
  }

  function savePrefs(prefs) {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch (_) {}
  }

  function hexToRgb(hex) {
    const clean = String(hex || "#ffffff").replace("#", "");
    const full = clean.length === 3
      ? clean.split("").map((c) => c + c).join("")
      : clean.padEnd(6, "f");
    const num = parseInt(full, 16) || 0xffffff;
    return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
  }

  function uid() {
    return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  }

  // ---------------- WebAudio Procedural FPS Sounds ----------------
  class SoundFX {
    constructor() {
      this.ctx = null;
      this.enabled = true;
    }

    _ensure() {
      if (!this.enabled) return null;
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    _noiseBurst(dur, freq, q = 1.0, gainVal = 0.16) {
      const ctx = this._ensure();
      if (!ctx) return;
      const len = Math.floor(ctx.sampleRate * dur);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = freq;
      filter.Q.value = q;

      const gain = ctx.createGain();
      const t = ctx.currentTime;
      gain.gain.setValueAtTime(gainVal, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(t);
    }

    _tone(type, f0, f1, dur, gainVal = 0.12) {
      const ctx = this._ensure();
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = ctx.currentTime;
      osc.type = type;
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      gain.gain.setValueAtTime(gainVal, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + dur);
    }

    playShoot(weaponId) {
      if (!this.enabled) return;
      if (weaponId === "sniper") {
        this._noiseBurst(0.22, 650, 0.7, 0.25);
        this._tone("sawtooth", 190, 42, 0.2, 0.18);
      } else if (weaponId === "shotgun") {
        this._noiseBurst(0.18, 520, 0.6, 0.24);
        this._tone("triangle", 150, 38, 0.16, 0.16);
      } else if (weaponId === "smg") {
        this._noiseBurst(0.06, 1400, 1.2, 0.12);
        this._tone("square", 320, 90, 0.055, 0.07);
      } else if (weaponId === "revolver") {
        this._noiseBurst(0.13, 950, 1.0, 0.2);
        this._tone("sawtooth", 280, 65, 0.12, 0.13);
      } else if (weaponId === "laser") {
        this._tone("sine", 980, 260, 0.11, 0.14);
        this._tone("triangle", 520, 180, 0.09, 0.08);
      } else {
        this._noiseBurst(0.085, 1100, 0.9, 0.16);
        this._tone("sawtooth", 240, 75, 0.08, 0.10);
      }
    }

    playHit(headshot) {
      if (!this.enabled) return;
      if (headshot) {
        this._tone("sine", 1450, 1950, 0.075, 0.15);
        setTimeout(() => this._tone("sine", 1950, 2350, 0.08, 0.14), 45);
      } else {
        this._tone("triangle", 820, 440, 0.045, 0.11);
      }
    }

    playReload() {
      if (!this.enabled) return;
      this._tone("square", 460, 680, 0.045, 0.06);
    }

    playSlide() {
      if (!this.enabled) return;
      this._noiseBurst(0.14, 420, 1.4, 0.07);
    }

    playDamage() {
      if (!this.enabled) return;
      this._tone("sawtooth", 140, 60, 0.12, 0.14);
    }
  }

  // ---------------- 3D Geometry & AABB Physics Helpers ----------------
  function rayAabbDist(ox, oy, oz, dx, dy, dz, minX, minY, minZ, maxX, maxY, maxZ) {
    let tmin = 0.0;
    let tmax = 1e9;
    const axes = [
      [ox, dx, minX, maxX],
      [oy, dy, minY, maxY],
      [oz, dz, minZ, maxZ],
    ];
    for (let i = 0; i < 3; i++) {
      const o = axes[i][0];
      const d = axes[i][1];
      const bmin = axes[i][2];
      const bmax = axes[i][3];
      if (Math.abs(d) < 1e-8) {
        if (o < bmin || o > bmax) return null;
      } else {
        const inv = 1.0 / d;
        let t1 = (bmin - o) * inv;
        let t2 = (bmax - o) * inv;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return null;
      }
    }
    return tmin;
  }

  function raycastBoxes(boxes, ox, oy, oz, dx, dy, dz, maxDist = 140.0) {
    let best = null;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const hx = b.w * 0.5;
      const hz = b.d * 0.5;
      const d = rayAabbDist(
        ox, oy, oz, dx, dy, dz,
        b.x - hx, b.y, b.z - hz,
        b.x + hx, b.y + b.h, b.z + hz,
      );
      if (d !== null && d <= maxDist && (best === null || d < best)) {
        best = d;
      }
    }
    return best;
  }

  function aabbOverlapsBox(px, py, pz, height, box) {
    const hx = box.w * 0.5;
    const hz = box.d * 0.5;
    return (
      px + PLAYER_HALF_W > box.x - hx + 0.001 &&
      px - PLAYER_HALF_W < box.x + hx - 0.001 &&
      pz + PLAYER_HALF_W > box.z - hz + 0.001 &&
      pz - PLAYER_HALF_W < box.z + hz - 0.001 &&
      py + height > box.y + 0.001 &&
      py < box.y + box.h - 0.001
    );
  }

  function stepEntityPhysics(ent, mapData, wishX, wishZ, wantJump, wantCrouch, speedMult, dt) {
    const boxes = mapData?.boxes || [];
    const halfMapW = (mapData?.size?.w || 38) * 0.5 - PLAYER_HALF_W - 0.1;
    const halfMapD = (mapData?.size?.d || 38) * 0.5 - PLAYER_HALF_W - 0.1;

    // Slide-hop state management
    const horizSpeed = Math.hypot(ent.vx, ent.vz);
    if (wantCrouch && !ent.prevCrouch) {
      if (ent.grounded && horizSpeed > 4.2) {
        ent.slideTimer = 0.58;
        ent.vx *= 1.32;
        ent.vz *= 1.32;
        if (ent.isLocal) soundFx.playSlide();
      } else if (!ent.grounded) {
        ent.queuedSlide = true;
      }
    }
    if (!wantCrouch) {
      ent.queuedSlide = false;
      if (ent.slideTimer > 0) ent.slideTimer = Math.max(0, ent.slideTimer - dt * 2.5);
    }
    ent.prevCrouch = wantCrouch;

    if (ent.grounded && ent.queuedSlide) {
      ent.queuedSlide = false;
      if (Math.hypot(ent.vx, ent.vz) > 3.8) {
        ent.slideTimer = 0.62;
        ent.vx *= 1.34;
        ent.vz *= 1.34;
        if (ent.isLocal) soundFx.playSlide();
      }
    }

    if (ent.slideTimer > 0) {
      ent.slideTimer = Math.max(0, ent.slideTimer - dt);
    }

    const isSliding = ent.slideTimer > 0;
    const isCrouching = wantCrouch || isSliding;
    const bodyHeight = isCrouching ? CROUCH_HEIGHT : STAND_HEIGHT;

    const targetSpeed = BASE_MOVE_SPEED * speedMult * (isCrouching && !isSliding ? 0.62 : 1.0);
    if (isSliding) {
      // Low friction glide + slight steer
      const damp = Math.exp(-1.55 * dt);
      ent.vx = ent.vx * damp + wishX * 2.2 * dt;
      ent.vz = ent.vz * damp + wishZ * 2.2 * dt;
    } else if (ent.grounded) {
      const accel = 13.0;
      ent.vx += (wishX * targetSpeed - ent.vx) * Math.min(1, accel * dt);
      ent.vz += (wishZ * targetSpeed - ent.vz) * Math.min(1, accel * dt);
    } else {
      // Air strafe control while preserving bunnyhop speed
      const airAccel = 4.6;
      ent.vx += wishX * targetSpeed * airAccel * dt;
      ent.vz += wishZ * targetSpeed * airAccel * dt;
      const curAir = Math.hypot(ent.vx, ent.vz);
      const maxAir = Math.max(targetSpeed * 1.55, 11.2);
      if (curAir > maxAir) {
        const s = maxAir / curAir;
        ent.vx *= s;
        ent.vz *= s;
      }
    }

    if (wantJump && ent.grounded) {
      ent.vy = JUMP_VEL;
      ent.grounded = false;
      if (isSliding) {
        // Slide-hop preserve & tiny boost!
        ent.vx *= 1.06;
        ent.vz *= 1.06;
        ent.slideTimer = 0;
      }
    }

    ent.vy -= GRAVITY * dt;

    // Resolve X axis with auto-step onto stairs/crates <= STEP_HEIGHT
    ent.x += ent.vx * dt;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (!aabbOverlapsBox(ent.x, ent.y, ent.z, bodyHeight, b)) continue;
      const stepDelta = (b.y + b.h) - ent.y;
      if (stepDelta > 0 && stepDelta <= STEP_HEIGHT) {
        const blockedAbove = boxes.some((ob) => ob !== b && aabbOverlapsBox(ent.x, b.y + b.h + 0.01, ent.z, bodyHeight, ob));
        if (!blockedAbove) {
          ent.y = b.y + b.h + 0.001;
          continue;
        }
      }
      const hx = b.w * 0.5;
      if (ent.vx > 0) ent.x = b.x - hx - PLAYER_HALF_W - 0.002;
      else if (ent.vx < 0) ent.x = b.x + hx + PLAYER_HALF_W + 0.002;
      ent.vx = 0;
    }

    // Resolve Z axis with auto-step
    ent.z += ent.vz * dt;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (!aabbOverlapsBox(ent.x, ent.y, ent.z, bodyHeight, b)) continue;
      const stepDelta = (b.y + b.h) - ent.y;
      if (stepDelta > 0 && stepDelta <= STEP_HEIGHT) {
        const blockedAbove = boxes.some((ob) => ob !== b && aabbOverlapsBox(ent.x, b.y + b.h + 0.01, ent.z, bodyHeight, ob));
        if (!blockedAbove) {
          ent.y = b.y + b.h + 0.001;
          continue;
        }
      }
      const hz = b.d * 0.5;
      if (ent.vz > 0) ent.z = b.z - hz - PLAYER_HALF_W - 0.002;
      else if (ent.vz < 0) ent.z = b.z + hz + PLAYER_HALF_W + 0.002;
      ent.vz = 0;
    }

    // Clamp inside perimeter
    if (ent.x < -halfMapW) { ent.x = -halfMapW; ent.vx = 0; }
    if (ent.x > halfMapW) { ent.x = halfMapW; ent.vx = 0; }
    if (ent.z < -halfMapD) { ent.z = -halfMapD; ent.vz = 0; }
    if (ent.z > halfMapD) { ent.z = halfMapD; ent.vz = 0; }

    // Resolve Y axis (floor + boxes + ceiling)
    ent.y += ent.vy * dt;
    ent.grounded = false;
    if (ent.y <= 0.0) {
      ent.y = 0.0;
      ent.vy = 0.0;
      ent.grounded = true;
    }
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (!aabbOverlapsBox(ent.x, ent.y, ent.z, bodyHeight, b)) continue;
      if (ent.vy <= 0) {
        ent.y = b.y + b.h;
        ent.vy = 0.0;
        ent.grounded = true;
      } else {
        ent.y = b.y - bodyHeight - 0.002;
        ent.vy = 0.0;
      }
    }

    ent.crouching = isCrouching;
    ent.sliding = isSliding;
  }

  // ---------------- App State ----------------
  const qs = new URLSearchParams(window.location.search);
  const soundFx = new SoundFX();
  const prefs = loadPrefs();
  soundFx.enabled = prefs.sound;

  const state = {
    roomCode: (qs.get("room") || qs.get("code") || qs.get("roomcode") || "").trim().toUpperCase(),
    playerId: (qs.get("playerId") || qs.get("player") || "").trim(),
    room: null,
    maps: {},
    weapons: {},
    modes: [],
    activeMapId: null,
    renderer: null,

    // Local player 3D physics & weapon state
    local: {
      isLocal: true,
      x: 0, y: 0.1, z: 0,
      vx: 0, vy: 0, vz: 0,
      yaw: 0, pitch: 0,
      grounded: true,
      crouching: false,
      sliding: false,
      slideTimer: 0,
      queuedSlide: false,
      prevCrouch: false,
      ammo: 28,
      reloading: false,
      reloadEndAt: 0,
      fireCooldown: 0,
      recoilKick: 0,
      muzzleFlash: 0,
      adsAlpha: 0,
      bobPhase: 0,
      weaponId: "rifle",
      alive: true,
      lastKnownHealth: 100,
      damageSeq: 0,
      hitSeq: 0,
      headshotSeq: 0,
    },

    // Phone remote controller state
    phoneConnected: false,
    phoneModalOpen: false,
    phonePollTimer: null,
    phonePollActive: false,
    phoneInput: null,
    lastPhoneSessionId: null,
    lastPhoneTotalYaw: 0,
    lastPhoneTotalPitch: 0,
    lastPhoneReloadSeq: 0,

    // Interpolated remote players
    remoteInterp: {},
    // Host-side AI bot brains
    botBrains: {},
    // Visual effects
    tracers: [],
    particles: [],
    seenRemoteShotIds: new Set(),
    hitMarker: { timer: 0, headshot: false },
    damageFlash: 0,

    // Sync queues
    pendingShots: [],
    pendingHits: [],
    lastSyncAt: 0,
    syncInFlight: false,
    pollTimer: null,

    // Input flags
    keys: {},
    mouseLeftDown: false,
    mouseRightDown: false,
    dragLooking: false,
    lastPointerX: 0,
    lastPointerY: 0,
    arrowHoldTime: 0,
    pointerLocked: false,
    pauseOpen: false,
    tabDown: false,
  };

  // ---------------- DOM References ----------------
  const el = {
    viewLobby: document.getElementById("viewLobby"),
    viewArena: document.getElementById("viewArena"),
    dynamicBg: document.getElementById("dynamicParallaxBg"),
    btnHeaderBack: document.getElementById("btnHeaderBack"),
    lobbyRoomCode: document.getElementById("lobbyRoomCode"),
    btnCopyRoom: document.getElementById("btnCopyRoom"),
    hostBadge: document.getElementById("hostBadge"),
    modeSelector: document.getElementById("modeSelector"),
    mapSelector: document.getElementById("mapSelector"),
    scoreLimitWrap: document.getElementById("scoreLimitWrap"),
    scoreLimitLabel: document.getElementById("scoreLimitLabel"),
    selScoreLimit: document.getElementById("selScoreLimit"),
    selTimeLimit: document.getElementById("selTimeLimit"),
    selBotCount: document.getElementById("selBotCount"),
    selBotDiff: document.getElementById("selBotDiff"),
    teamPickerGroup: document.getElementById("teamPickerGroup"),
    btnJoinRed: document.getElementById("btnJoinRed"),
    btnJoinBlue: document.getElementById("btnJoinBlue"),
    lobbyPlayerCount: document.getElementById("lobbyPlayerCount"),
    lobbyPlayersList: document.getElementById("lobbyPlayersList"),
    btnReadyToggle: document.getElementById("btnReadyToggle"),
    btnStartMatch: document.getElementById("btnStartMatch"),
    weaponsGrid: document.getElementById("weaponsGrid"),
    selectedWeaponName: document.getElementById("selectedWeaponName"),

    glCanvas: document.getElementById("glCanvas"),
    hudCanvas: document.getElementById("hudCanvas"),
    hudModeLabel: document.getElementById("hudModeLabel"),
    hudHardpointInfo: document.getElementById("hudHardpointInfo"),
    hudTdmBar: document.getElementById("hudTdmBar"),
    hudRedScore: document.getElementById("hudRedScore"),
    hudBlueScore: document.getElementById("hudBlueScore"),
    hudTimer: document.getElementById("hudTimer"),
    btnToggleMute: document.getElementById("btnToggleMute"),
    btnOpenPause: document.getElementById("btnOpenPause"),
    hudKillFeed: document.getElementById("hudKillFeed"),
    hudSlideChip: document.getElementById("hudSlideChip"),
    hudTierChip: document.getElementById("hudTierChip"),
    hudStreakChip: document.getElementById("hudStreakChip"),
    hudHpNum: document.getElementById("hudHpNum"),
    hudHpBar: document.getElementById("hudHpBar"),
    hudWeaponName: document.getElementById("hudWeaponName"),
    hudAmmoCur: document.getElementById("hudAmmoCur"),
    hudAmmoMax: document.getElementById("hudAmmoMax"),
    hudReloadHint: document.getElementById("hudReloadHint"),
    hudLockHint: document.getElementById("hudLockHint"),
    hudCountdownBanner: document.getElementById("hudCountdownBanner"),
    hudCountdownNum: document.getElementById("hudCountdownNum"),
    hudRespawnBanner: document.getElementById("hudRespawnBanner"),
    hudRespawnText: document.getElementById("hudRespawnText"),

    overlayScoreboard: document.getElementById("overlayScoreboard"),
    sbModeMeta: document.getElementById("sbModeMeta"),
    scoreboardBody: document.getElementById("scoreboardBody"),
    overlayPause: document.getElementById("overlayPause"),
    valMouseSens: document.getElementById("valMouseSens"),
    rangeMouseSens: document.getElementById("rangeMouseSens"),
    valArrowSens: document.getElementById("valArrowSens"),
    rangeArrowSens: document.getElementById("rangeArrowSens"),
    valFov: document.getElementById("valFov"),
    rangeFov: document.getElementById("rangeFov"),
    chkArrowAssist: document.getElementById("chkArrowAssist"),
    chkSound: document.getElementById("chkSound"),
    btnResumePlay: document.getElementById("btnResumePlay"),
    btnHostToLobby: document.getElementById("btnHostToLobby"),
    btnLeaveArena: document.getElementById("btnLeaveArena"),

    overlayFinished: document.getElementById("overlayFinished"),
    finishTitle: document.getElementById("finishTitle"),
    finishReason: document.getElementById("finishReason"),
    finishPodium: document.getElementById("finishPodium"),
    btnPlayAgain: document.getElementById("btnPlayAgain"),
    btnFinishToLobby: document.getElementById("btnFinishToLobby"),
    btnFinishLounge: document.getElementById("btnFinishLounge"),

    btnLobbyPhone: document.getElementById("btnLobbyPhone"),
    phoneLobbyStatus: document.getElementById("phoneLobbyStatus"),
    btnPausePhone: document.getElementById("btnPausePhone"),
    modalPhonePair: document.getElementById("modalPhonePair"),
    btnClosePhoneModal: document.getElementById("btnClosePhoneModal"),
    phoneQrWrap: document.getElementById("phoneQrWrap"),
    phonePairCode: document.getElementById("phonePairCode"),
    phoneModalStatus: document.getElementById("phoneModalStatus"),
    phonePairUrl: document.getElementById("phonePairUrl"),
    btnCopyPhoneUrl: document.getElementById("btnCopyPhoneUrl"),
    phoneDisconnectWrap: document.getElementById("phoneDisconnectWrap"),
    btnDisconnectPhone: document.getElementById("btnDisconnectPhone"),
  };

  function esc(str) {
    return String(str || "").replace(/[&<>"']/g, (m) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
    }[m]));
  }

  async function apiGet(url) {
    const r = await fetch(url);
    return r.json();
  }

  async function apiPost(url, body) {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return r.json();
  }

  // ---------------- Lobby Rendering & Events ----------------
  function renderWeaponCards() {
    const list = Object.values(state.weapons);
    const me = getMe();
    const selId = me?.preferredWeapon || state.local.weaponId || "rifle";
    el.selectedWeaponName.textContent = state.weapons[selId]?.name || selId;

    el.weaponsGrid.innerHTML = list.map((w) => {
      const dmgPct = Math.min(100, Math.round((w.headDamage / 120) * 100));
      const ratePct = Math.min(100, Math.round((0.12 / Math.max(0.07, w.fireRate)) * 65));
      const spdPct = Math.min(100, Math.round((w.speedMult / 1.16) * 95));
      return `
        <button type="button" class="bs-weapon-card ${w.id === selId ? "active" : ""}" data-weapon="${esc(w.id)}">
          <div class="bs-w-top">
            <strong>${esc(w.name)}</strong>
            <span class="bs-w-role">${esc(w.role)}</span>
          </div>
          <p class="bs-w-desc">${esc(w.desc)}</p>
          <div class="bs-w-stats">
            <div>Skade<div class="bs-stat-bar"><span style="width:${dmgPct}%"></span></div></div>
            <div>Takt<div class="bs-stat-bar"><span style="width:${ratePct}%"></span></div></div>
            <div>Fart<div class="bs-stat-bar"><span style="width:${spdPct}%"></span></div></div>
          </div>
        </button>
      `;
    }).join("");

    el.weaponsGrid.querySelectorAll("[data-weapon]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const wId = btn.dataset.weapon;
        state.local.weaponId = wId;
        renderWeaponCards();
        await apiPost("/api/blokkskudd/weapon", {
          roomCode: state.roomCode,
          playerId: state.playerId,
          weapon: wId,
        });
        fetchStateOnce();
      });
    });
  }

  function renderMapCards(isHost, activeMapId) {
    const list = Object.values(state.maps);
    el.mapSelector.innerHTML = list.map((m) => `
      <button type="button" class="bs-pill-btn ${m.id === activeMapId ? "active" : ""}" data-map="${esc(m.id)}" ${!isHost ? "disabled" : ""}>
        <strong>${esc(m.name)}</strong>
        <span>${m.size?.w || 36}×${m.size?.d || 36}m</span>
      </button>
    `).join("");

    if (isHost) {
      el.mapSelector.querySelectorAll("[data-map]").forEach((btn) => {
        btn.addEventListener("click", () => pushSettings({ mapId: btn.dataset.map }));
      });
    }
  }

  async function pushSettings(patch) {
    const res = await apiPost("/api/blokkskudd/settings", {
      roomCode: state.roomCode,
      playerId: state.playerId,
      settings: patch,
    });
    if (res?.state) applyRoomState(res.state);
  }

  function getMe() {
    if (!state.room || !state.room.players) return null;
    return state.room.players.find((p) => p.id === state.playerId) || null;
  }

  function applyRoomState(room) {
    if (!room || !room.ok) return;
    const prevStatus = state.room?.status;
    state.room = room;
    if (!state.playerId && room.myId) state.playerId = room.myId;
    const isHost = room.hostId === state.playerId;
    const me = getMe();

    // Update lobby UI
    el.lobbyRoomCode.textContent = room.roomCode;
    el.hostBadge.classList.toggle("hidden", !isHost);
    el.btnStartMatch.classList.toggle("hidden", !isHost);

    el.modeSelector.querySelectorAll("[data-mode]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === room.mode);
      btn.disabled = !isHost;
    });
    renderMapCards(isHost, room.mapId);

    el.selScoreLimit.value = String(room.scoreLimit);
    el.selTimeLimit.value = String(room.timeLimit);
    el.selBotCount.value = String(room.botCount);
    el.selBotDiff.value = room.botDifficulty || "medium";
    el.selScoreLimit.disabled = !isHost || room.mode === "gungame";
    el.selTimeLimit.disabled = !isHost;
    el.selBotCount.disabled = !isHost;
    el.selBotDiff.disabled = !isHost;

    if (room.mode === "gungame") {
      el.scoreLimitLabel.textContent = "Mål (6 våpen)";
    } else if (room.mode === "hardpoint") {
      el.scoreLimitLabel.textContent = "Sonemål (×10p)";
    } else {
      el.scoreLimitLabel.textContent = "Elimineringer";
    }

    el.teamPickerGroup.classList.toggle("hidden", room.mode !== "tdm");
    if (me) {
      el.btnJoinRed.classList.toggle("active", me.team === "red");
      el.btnJoinBlue.classList.toggle("active", me.team === "blue");
      el.btnReadyToggle.classList.toggle("is-on", Boolean(me.isReady));
      el.btnReadyToggle.textContent = me.isReady ? "✓ Klar!" : "✓ Klar";
    }

    const players = room.players || [];
    el.lobbyPlayerCount.textContent = String(players.length);
    el.lobbyPlayersList.innerHTML = players.map((p) => {
      const wName = state.weapons[p.preferredWeapon || p.weapon]?.name || "Stormrifle";
      const teamTag = room.mode === "tdm"
        ? `<span style="color:${p.team === "red" ? "#f87171" : "#60a5fa"};font-weight:800;">${p.team === "red" ? "RØD" : "BLÅ"}</span>`
        : "";
      return `
        <div class="bs-player-row">
          <div class="bs-player-left">
            <span class="bs-color-dot" style="background:${esc(p.color)}"></span>
            <strong>${esc(p.name)}${p.id === state.playerId ? " (Deg)" : ""}</strong>
            ${p.isBot ? `<span class="bs-ready-tag is-wait">BOT</span>` : ""}
            ${p.isHost ? `<span class="bs-ready-tag is-ready">VERT</span>` : ""}
          </div>
          <div class="bs-player-tags">
            ${teamTag}
            <span>${esc(wName)}</span>
            <span class="bs-ready-tag ${p.isReady ? "is-ready" : "is-wait"}">${p.isReady ? "Klar" : "Venter"}</span>
          </div>
        </div>
      `;
    }).join("");

    // Load 3D map geometry if changed
    if (state.maps[room.mapId] && state.activeMapId !== room.mapId) {
      state.activeMapId = room.mapId;
      state.renderer?.loadMap(state.maps[room.mapId]);
    }

    // View transitions (lobby <-> arena)
    const inArena = room.status !== "lobby";
    el.viewLobby.classList.toggle("hidden", inArena);
    el.dynamicBg?.classList.toggle("hidden", inArena);
    el.viewArena.classList.toggle("hidden", !inArena);

    if (inArena && prevStatus === "lobby") {
      // Entering new match
      if (me) snapLocalToPlayer(me);
      state.botBrains = {};
      state.pauseOpen = false;
      el.overlayPause.classList.add("hidden");
      el.overlayFinished.classList.add("hidden");
      state.renderer?.resize();
    }

    if (me) {
      // Detect respawn or weapon tier change (Gun Game)
      if (!state.local.alive && me.alive) {
        snapLocalToPlayer(me);
      } else if (me.alive && room.mode === "gungame" && me.weapon !== state.local.weaponId) {
        state.local.weaponId = me.weapon;
        const wSpec = state.weapons[me.weapon];
        if (wSpec) {
          state.local.ammo = wSpec.magSize;
          state.local.reloading = false;
        }
      }
      if (me.alive && me.health < state.local.lastKnownHealth && room.status === "playing") {
        state.damageFlash = 0.45;
        state.local.damageSeq += 1;
        soundFx.playDamage();
      }
      state.local.lastKnownHealth = me.health;
      state.local.alive = Boolean(me.alive);
    }

    updatePhoneUi(Boolean(room.phoneControllerConnected));

    // Spawn tracers for remote shots
    for (const sh of room.recentShots || []) {
      if (sh.shooterId === state.playerId) continue;
      if (sh.id && state.seenRemoteShotIds.has(sh.id)) continue;
      if (sh.id) {
        state.seenRemoteShotIds.add(sh.id);
        if (state.seenRemoteShotIds.size > 300) {
          const first = state.seenRemoteShotIds.values().next().value;
          state.seenRemoteShotIds.delete(first);
        }
      }
      spawnTracer(sh.ox, sh.oy, sh.oz, sh.tx, sh.ty, sh.tz, sh.color || "#fbbf24");
    }

    updateArenaHudDom(room, me, isHost);
  }

  function snapLocalToPlayer(p) {
    state.local.x = p.x;
    state.local.y = p.y;
    state.local.z = p.z;
    state.local.yaw = p.yaw || 0;
    state.local.pitch = 0;
    state.local.vx = 0;
    state.local.vy = 0;
    state.local.vz = 0;
    state.local.slideTimer = 0;
    state.local.crouching = false;
    state.local.sliding = false;
    state.local.weaponId = p.weapon || state.local.weaponId || "rifle";
    const wSpec = state.weapons[state.local.weaponId] || { magSize: 28 };
    state.local.ammo = wSpec.magSize;
    state.local.reloading = false;
    state.local.lastKnownHealth = p.health;
    state.local.alive = Boolean(p.alive);
  }

  function updateArenaHudDom(room, me, isHost) {
    el.hudModeLabel.textContent = room.modeLabel || room.mode;
    const sec = Math.ceil(room.timeRemaining || 0);
    const mm = String(Math.floor(sec / 60)).padStart(2, "0");
    const ss = String(sec % 60).padStart(2, "0");
    el.hudTimer.textContent = `${mm}:${ss}`;

    el.hudTdmBar.classList.toggle("hidden", room.mode !== "tdm");
    if (room.mode === "tdm" && room.teamScores) {
      el.hudRedScore.textContent = String(room.teamScores.red || 0);
      el.hudBlueScore.textContent = String(room.teamScores.blue || 0);
    }

    if (room.mode === "hardpoint" && room.hardpoint?.zone) {
      el.hudHardpointInfo.classList.remove("hidden");
      const hp = room.hardpoint;
      let ownerTxt = "Nøytral";
      if (hp.owner === state.playerId) ownerTxt = "Du holder (+10p/s)";
      else if (hp.owner === "contested") ownerTxt = "Bestridt";
      else if (hp.owner) ownerTxt = "Fiende holder";
      el.hudHardpointInfo.textContent = `${hp.zone.label} (${hp.nextSwapIn}s) • ${ownerTxt}`;
    } else {
      el.hudHardpointInfo.classList.add("hidden");
    }

    // Killfeed
    el.hudKillFeed.innerHTML = (room.killFeed || []).slice(0, 5).map((k) => `
      <div class="hud-kf-item">
        <span style="color:${esc(k.killerColor)}">${esc(k.killerName)}</span>
        <span style="color:#94a3b8;font-weight:600;"> [${esc(k.weaponName)}${k.headshot ? " 🎯" : ""}] </span>
        <span style="color:${esc(k.victimColor)}">${esc(k.victimName)}</span>
      </div>
    `).join("");

    if (me) {
      const hpPct = Math.max(0, Math.min(100, Math.round((me.health / Math.max(1, me.maxHealth)) * 100)));
      el.hudHpNum.textContent = String(me.health);
      el.hudHpBar.style.width = `${hpPct}%`;
      el.hudHpBar.style.background = hpPct > 40 ? "linear-gradient(90deg, #10b981, #34d399)" : "linear-gradient(90deg, #ef4444, #f97316)";

      el.hudTierChip.classList.toggle("hidden", room.mode !== "gungame");
      if (room.mode === "gungame") {
        el.hudTierChip.textContent = `Våpen ${(me.weaponTier || 0) + 1}/${room.gungameTotalTiers || 6}`;
      }
      el.hudStreakChip.classList.toggle("hidden", (me.streak || 0) < 2);
      if ((me.streak || 0) >= 2) {
        el.hudStreakChip.textContent = `Streak ${me.streak}`;
      }
    }

    // Countdown & Respawn banners
    const isCd = room.status === "countdown";
    el.hudCountdownBanner.classList.toggle("hidden", !isCd);
    if (isCd) {
      el.hudCountdownNum.textContent = String(Math.max(1, Math.ceil(room.countdownRemaining || 1)));
    }

    const isDead = room.status === "playing" && me && !me.alive;
    el.hudRespawnBanner.classList.toggle("hidden", !isDead);
    if (isDead) {
      el.hudRespawnText.textContent = `Gjenoppstår om ${(me.respawnIn || 0).toFixed(1)}s`;
    }

    // Scoreboard rows
    el.sbModeMeta.textContent = `${room.modeLabel || ""} • ${state.maps[room.mapId]?.name || ""}`;
    el.scoreboardBody.innerHTML = (room.leaderboard || []).map((p, idx) => `
      <tr style="${p.id === state.playerId ? "background:rgba(249,115,22,0.14);" : ""}">
        <td>${idx + 1}</td>
        <td><span class="bs-color-dot" style="display:inline-block;margin-right:6px;background:${esc(p.color)}"></span>${esc(p.name)}${p.isBot ? " (BOT)" : ""}</td>
        <td>${p.kills}</td>
        <td>${p.deaths}</td>
        <td>${p.headshots}</td>
        <td><strong>${p.score}</strong></td>
      </tr>
    `).join("");

    // Pause host-only button
    el.btnHostToLobby.classList.toggle("hidden", !isHost);

    // Finished podium
    const isFin = room.status === "finished";
    el.overlayFinished.classList.toggle("hidden", !isFin);
    if (isFin) {
      if (document.pointerLockElement === el.glCanvas) {
        document.exitPointerLock?.();
      }
      if (room.mode === "tdm" && room.winnerTeam) {
        el.finishTitle.textContent = room.winnerTeam === "red" ? "Rødt lag vant!" : "Blått lag vant!";
      } else {
        const winP = (room.leaderboard || [])[0];
        el.finishTitle.textContent = winP ? `${winP.name} vant!` : "Kampen er ferdig";
      }
      el.finishReason.textContent = room.finishReason || "";
      el.finishPodium.innerHTML = (room.leaderboard || []).slice(0, 6).map((p, i) => `
        <div class="bs-podium-row ${i === 0 ? "is-top1" : ""}">
          <span><strong>#${i + 1}</strong> ${esc(p.name)}</span>
          <span>${p.kills} K / ${p.deaths} D &bull; <strong>${p.score} p</strong></span>
        </div>
      `).join("");
      el.btnPlayAgain.classList.toggle("hidden", !isHost);
      el.btnFinishToLobby.classList.toggle("hidden", !isHost);
    }
  }

  // ---------------- Weapon Firing & Hitscan ----------------
  function spawnTracer(ox, oy, oz, tx, ty, tz, color) {
    state.tracers.push({ ox, oy, oz, tx, ty, tz, color, ttl: 0.085 });
  }

  function spawnImpactSparks(x, y, z, colorHex, count = 5) {
    const rgb = hexToRgb(colorHex);
    for (let i = 0; i < count; i++) {
      state.particles.push({
        x, y, z,
        vx: (Math.random() - 0.5) * 5.0,
        vy: Math.random() * 4.0 + 1.0,
        vz: (Math.random() - 0.5) * 5.0,
        rgb,
        size: 0.06 + Math.random() * 0.05,
        rx: Math.random() * 3,
        ry: Math.random() * 3,
        ttl: 0.24 + Math.random() * 0.14,
      });
    }
  }

  function raycastShot(shooterId, shooterTeam, ox, oy, oz, dx, dy, dz, maxRange, boxes) {
    const wallDist = raycastBoxes(boxes, ox, oy, oz, dx, dy, dz, maxRange);
    const limit = wallDist !== null ? wallDist : maxRange;

    let hitPlayer = null;
    let hitDist = limit;
    let isHeadshot = false;

    const room = state.room;
    if (room && room.players) {
      for (const p of room.players) {
        if (!p.alive || p.id === shooterId) continue;
        if (room.mode === "tdm" && p.team === shooterTeam) continue;

        const cScale = (p.crouching || p.sliding) ? 0.72 : 1.0;
        // Head AABB
        const headY = p.y + 1.56 * cScale;
        const hd = rayAabbDist(
          ox, oy, oz, dx, dy, dz,
          p.x - 0.27, headY - 0.24, p.z - 0.27,
          p.x + 0.27, headY + 0.26, p.z + 0.27,
        );
        if (hd !== null && hd < hitDist) {
          hitDist = hd;
          hitPlayer = p;
          isHeadshot = true;
        }
        // Body AABB
        const bd = rayAabbDist(
          ox, oy, oz, dx, dy, dz,
          p.x - 0.36, p.y, p.z - 0.36,
          p.x + 0.36, p.y + 1.35 * cScale, p.z + 0.36,
        );
        if (bd !== null && bd < hitDist) {
          hitDist = bd;
          hitPlayer = p;
          isHeadshot = false;
        }
      }
    }

    return {
      dist: hitDist,
      tx: ox + dx * hitDist,
      ty: oy + dy * hitDist,
      tz: oz + dz * hitDist,
      hitPlayer,
      headshot: isHeadshot,
    };
  }

  function startReload() {
    const loc = state.local;
    const wSpec = state.weapons[loc.weaponId];
    if (!wSpec || loc.reloading || loc.ammo >= wSpec.magSize) return;
    loc.reloading = true;
    loc.reloadEndAt = performance.now() + wSpec.reloadTime * 1000;
    soundFx.playReload();
  }

  function tryFireLocal() {
    const room = state.room;
    const loc = state.local;
    if (!room || room.status !== "playing" || !loc.alive || loc.reloading || loc.fireCooldown > 0) return;

    const wSpec = state.weapons[loc.weaponId] || state.weapons.rifle;
    if (!wSpec) return;

    if (loc.ammo <= 0) {
      startReload();
      return;
    }

    loc.ammo -= 1;
    loc.fireCooldown = wSpec.fireRate;
    loc.recoilKick = Math.min(1.0, loc.recoilKick + 0.72);
    loc.muzzleFlash = 0.08;
    soundFx.playShoot(wSpec.id);

    const me = getMe();
    const eyeH = loc.crouching ? EYE_CROUCH : EYE_STAND;
    const ox = loc.x;
    const oy = loc.y + eyeH;
    const oz = loc.z;

    const cp = Math.cos(loc.pitch);
    const baseDx = Math.sin(loc.yaw) * cp;
    const baseDy = Math.sin(loc.pitch);
    const baseDz = -Math.cos(loc.yaw) * cp;

    // Shotgun impulse jump when shooting downwards in air
    if (wSpec.impulseJump && baseDy < -0.5) {
      loc.vy = Math.max(loc.vy + 7.0, 8.8);
      loc.vx -= baseDx * 3.8;
      loc.vz -= baseDz * 3.8;
      loc.grounded = false;
    }

    const boxes = state.maps[room.mapId]?.boxes || [];
    const spreadBase = wSpec.spread + (wSpec.adsSpread - wSpec.spread) * loc.adsAlpha + (!loc.grounded ? 0.012 : 0);

    // Aggregate shotgun pellets against same target so server receives one clean hit event per shot
    const dmgByTarget = {};
    const hsByTarget = {};

    for (let i = 0; i < (wSpec.pellets || 1); i++) {
      let dx = baseDx + (Math.random() - 0.5) * 2 * spreadBase;
      let dy = baseDy + (Math.random() - 0.5) * 2 * spreadBase;
      let dz = baseDz + (Math.random() - 0.5) * 2 * spreadBase;
      const len = Math.hypot(dx, dy, dz) || 1;
      dx /= len; dy /= len; dz /= len;

      const res = raycastShot(state.playerId, me?.team, ox, oy, oz, dx, dy, dz, wSpec.range || 95, boxes);

      // Visual tracer slightly offset from muzzle unless scoped
      const startOff = loc.adsAlpha > 0.7 ? 0.0 : 0.14;
      const sx = ox + Math.cos(loc.yaw) * startOff;
      const sy = oy - 0.08;
      const sz = oz + Math.sin(loc.yaw) * startOff;
      const shotId = uid();
      spawnTracer(sx, sy, sz, res.tx, res.ty, res.tz, wSpec.tracerColor);
      state.pendingShots.push({
        id: shotId,
        ox: +sx.toFixed(2), oy: +sy.toFixed(2), oz: +sz.toFixed(2),
        tx: +res.tx.toFixed(2), ty: +res.ty.toFixed(2), tz: +res.tz.toFixed(2),
        color: wSpec.tracerColor,
      });

      if (res.hitPlayer) {
        const tid = res.hitPlayer.id;
        const dmg = res.headshot ? wSpec.headDamage : wSpec.damage;
        dmgByTarget[tid] = (dmgByTarget[tid] || 0) + dmg;
        if (res.headshot) hsByTarget[tid] = true;
        spawnImpactSparks(res.tx, res.ty, res.tz, res.headshot ? "#fbbf24" : "#ef4444", 5);
      } else {
        spawnImpactSparks(res.tx, res.ty, res.tz, wSpec.tracerColor, 3);
      }
    }

    let anyHit = false;
    let anyHs = false;
    for (const [tid, totalDmg] of Object.entries(dmgByTarget)) {
      anyHit = true;
      if (hsByTarget[tid]) anyHs = true;
      state.pendingHits.push({
        eventId: uid(),
        targetId: tid,
        weapon: wSpec.id,
        headshot: Boolean(hsByTarget[tid]),
        damage: totalDmg,
      });
    }
    if (anyHit) {
      state.hitMarker = { timer: 0.16, headshot: anyHs };
      state.local.hitSeq += 1;
      if (anyHs) state.local.headshotSeq += 1;
      soundFx.playHit(anyHs);
    }

    // Apply subtle camera recoil kick
    loc.pitch = Math.min(1.42, loc.pitch + (wSpec.recoil || 0.02) * 0.45);
    if (loc.ammo <= 0) startReload();
  }

  // ---------------- Host-Authoritative 3D Bot AI ----------------
  function stepBots(dt) {
    const room = state.room;
    if (!room || room.hostId !== state.playerId || room.status !== "playing") return;
    const mapData = state.maps[room.mapId];
    if (!mapData) return;

    const diffCfg = {
      easy: { fireMult: 1.75, spread: 0.095, range: 24, turnSpd: 3.4, jumpChance: 0.002 },
      medium: { fireMult: 1.25, spread: 0.052, range: 34, turnSpd: 5.5, jumpChance: 0.008 },
      hard: { fireMult: 0.98, spread: 0.024, range: 46, turnSpd: 8.5, jumpChance: 0.018 },
    }[room.botDifficulty || "medium"];

    const boxes = mapData.boxes || [];
    const activeHp = room.mode === "hardpoint" ? room.hardpoint?.zone : null;

    for (const b of room.players) {
      if (!b.isBot) continue;
      if (!b.alive) {
        state.botBrains[b.id] = null;
        continue;
      }

      let brain = state.botBrains[b.id];
      if (!brain) {
        brain = {
          isLocal: false,
          x: b.x, y: b.y, z: b.z,
          vx: 0, vy: 0, vz: 0,
          yaw: b.yaw || 0, pitch: 0,
          grounded: true,
          crouching: false, sliding: false, slideTimer: 0, queuedSlide: false, prevCrouch: false,
          fireCooldown: 0.4 + Math.random() * 0.5,
          patrolYaw: Math.random() * Math.PI * 2,
          rethinkTimer: 0.5,
          strafeSign: Math.random() > 0.5 ? 1 : -1,
          shots: [],
          hits: [],
        };
        state.botBrains[b.id] = brain;
      }

      brain.fireCooldown = Math.max(0, brain.fireCooldown - dt);
      brain.rethinkTimer -= dt;

      // Find nearest living opponent
      let nearestEnemy = null;
      let nearestEnemyDist = 1e9;
      let hasLos = false;
      for (const other of room.players) {
        if (!other.alive || other.id === b.id) continue;
        if (room.mode === "tdm" && other.team === b.team) continue;
        const d = Math.hypot(other.x - brain.x, other.y - brain.y, other.z - brain.z);
        if (d < nearestEnemyDist) {
          nearestEnemyDist = d;
          nearestEnemy = other;
        }
      }

      if (nearestEnemy && nearestEnemyDist <= diffCfg.range) {
        const tx = nearestEnemy.x;
        const ty = nearestEnemy.y + 1.28;
        const tz = nearestEnemy.z;
        const dx = tx - brain.x;
        const dy = ty - (brain.y + 1.52);
        const dz = tz - brain.z;
        const len = Math.hypot(dx, dy, dz) || 1;
        const wallD = raycastBoxes(boxes, brain.x, brain.y + 1.52, brain.z, dx / len, dy / len, dz / len, len);
        hasLos = wallD === null || wallD >= len - 0.4;
      }

      let wishX = 0;
      let wishZ = 0;
      let wantJump = false;
      let wantSlide = false;

      if (hasLos && nearestEnemy) {
        const dx = nearestEnemy.x - brain.x;
        const dz = nearestEnemy.z - brain.z;
        const dy = (nearestEnemy.y + 1.25) - (brain.y + 1.52);
        const targetYaw = Math.atan2(dx, -dz);
        const targetPitch = Math.atan2(dy, Math.hypot(dx, dz));
        let dYaw = targetYaw - brain.yaw;
        while (dYaw > Math.PI) dYaw -= Math.PI * 2;
        while (dYaw < -Math.PI) dYaw += Math.PI * 2;
        brain.yaw += Math.max(-diffCfg.turnSpd * dt, Math.min(diffCfg.turnSpd * dt, dYaw));
        brain.pitch += (targetPitch - brain.pitch) * Math.min(1, 6.0 * dt);

        // Strafe & approach/maintain distance
        const fwdX = Math.sin(brain.yaw);
        const fwdZ = -Math.cos(brain.yaw);
        const rightX = Math.cos(brain.yaw);
        const rightZ = Math.sin(brain.yaw);
        const idealDist = b.weapon === "shotgun" ? 6.5 : 13.0;
        const moveFwd = nearestEnemyDist > idealDist ? 0.7 : (nearestEnemyDist < idealDist * 0.55 ? -0.45 : 0);
        wishX = fwdX * moveFwd + rightX * brain.strafeSign * 0.65;
        wishZ = fwdZ * moveFwd + rightZ * brain.strafeSign * 0.65;

        if (brain.rethinkTimer <= 0) {
          brain.strafeSign = -brain.strafeSign;
          brain.rethinkTimer = 0.7 + Math.random() * 0.8;
        }
        if (Math.random() < diffCfg.jumpChance && brain.grounded) wantJump = true;

        // Fire if roughly aimed
        if (Math.abs(dYaw) < 0.25 && brain.fireCooldown <= 0 && !nearestEnemy.spawnProtected) {
          const wSpec = state.weapons[b.weapon] || state.weapons.rifle;
          brain.fireCooldown = Math.max(0.14, wSpec.fireRate * diffCfg.fireMult);
          const ox = brain.x;
          const oy = brain.y + 1.52;
          const oz = brain.z;
          const cp = Math.cos(brain.pitch);
          let rx = Math.sin(brain.yaw) * cp + (Math.random() - 0.5) * diffCfg.spread * 2;
          let ry = Math.sin(brain.pitch) + (Math.random() - 0.5) * diffCfg.spread * 2;
          let rz = -Math.cos(brain.yaw) * cp + (Math.random() - 0.5) * diffCfg.spread * 2;
          const rlen = Math.hypot(rx, ry, rz) || 1;
          rx /= rlen; ry /= rlen; rz /= rlen;

          const shotRes = raycastShot(b.id, b.team, ox, oy, oz, rx, ry, rz, wSpec.range || 80, boxes);
          const sId = uid();
          spawnTracer(ox, oy - 0.08, oz, shotRes.tx, shotRes.ty, shotRes.tz, wSpec.tracerColor);
          brain.shots.push({
            id: sId,
            ox: +ox.toFixed(2), oy: +(oy - 0.08).toFixed(2), oz: +oz.toFixed(2),
            tx: +shotRes.tx.toFixed(2), ty: +shotRes.ty.toFixed(2), tz: +shotRes.tz.toFixed(2),
            color: wSpec.tracerColor,
          });
          if (shotRes.hitPlayer) {
            const pDmg = wSpec.id === "shotgun" ? wSpec.damage * 3 : (shotRes.headshot ? wSpec.headDamage : wSpec.damage);
            brain.hits.push({
              eventId: uid(),
              targetId: shotRes.hitPlayer.id,
              weapon: wSpec.id,
              headshot: shotRes.headshot,
              damage: pDmg,
            });
          }
        }
      } else {
        // Patrol toward Hardpoint or wander smoothly avoiding walls
        if (activeHp) {
          const dx = activeHp.x - brain.x;
          const dz = activeHp.z - brain.z;
          brain.patrolYaw = Math.atan2(dx, -dz) + Math.sin(performance.now() * 0.001 + b.slot) * 0.35;
        } else if (brain.rethinkTimer <= 0) {
          brain.patrolYaw += (Math.random() - 0.5) * 2.1;
          brain.rethinkTimer = 1.1 + Math.random() * 1.4;
        }
        // Check obstacle ahead; turn if wall closely blocking
        const px = Math.sin(brain.patrolYaw);
        const pz = -Math.cos(brain.patrolYaw);
        const ahead = raycastBoxes(boxes, brain.x, brain.y + 0.9, brain.z, px, 0, pz, 2.2);
        if (ahead !== null) {
          brain.patrolYaw += Math.PI * 0.55;
        }
        let dYaw = brain.patrolYaw - brain.yaw;
        while (dYaw > Math.PI) dYaw -= Math.PI * 2;
        while (dYaw < -Math.PI) dYaw += Math.PI * 2;
        brain.yaw += dYaw * Math.min(1, 4.5 * dt);
        brain.pitch *= Math.exp(-5.0 * dt);
        wishX = Math.sin(brain.yaw) * 0.85;
        wishZ = -Math.cos(brain.yaw) * 0.85;
      }

      const wSpec = state.weapons[b.weapon] || state.weapons.rifle;
      stepEntityPhysics(brain, mapData, wishX, wishZ, wantJump, wantSlide, wSpec.speedMult || 1.0, dt);
    }
  }

  // ---------------- Soft Aim Assist for Arrow Keys ----------------
  function applyArrowKeyAim(dt) {
    const k = state.keys;
    const left = Boolean(k.ArrowLeft);
    const right = Boolean(k.ArrowRight);
    const up = Boolean(k.ArrowUp);
    const down = Boolean(k.ArrowDown);

    const hDir = (right ? 1 : 0) - (left ? 1 : 0);
    const vDir = (up ? 1 : 0) - (down ? 1 : 0);

    if (hDir === 0 && vDir === 0) {
      state.arrowHoldTime = 0;
      return;
    }

    state.arrowHoldTime = Math.min(0.35, state.arrowHoldTime + dt);
    const ramp = 0.45 + 0.55 * (state.arrowHoldTime / 0.35);
    const baseRate = 2.9 * prefs.arrowSens * ramp;
    let dYaw = hDir * baseRate * dt;
    let dPitch = vDir * baseRate * 0.72 * dt;

    // Optional soft aim magnetism near enemies when turning with arrows
    if (prefs.arrowAimAssist && state.renderer?.supported && state.room?.players) {
      const cx = state.renderer.cssWidth * 0.5;
      const cy = state.renderer.cssHeight * 0.5;
      const me = getMe();
      const boxes = state.maps[state.room.mapId]?.boxes || [];
      let bestTarget = null;
      let bestPx = 48.0;

      for (const p of state.room.players) {
        if (!p.alive || p.id === state.playerId) continue;
        if (state.room.mode === "tdm" && p.team === me?.team) continue;
        const proj = state.renderer.projectToScreen(p.x, p.y + 1.25, p.z);
        if (!proj) continue;
        const pxDist = Math.hypot(proj.x - cx, proj.y - cy);
        if (pxDist < bestPx) {
          const dx = p.x - state.local.x;
          const dy = (p.y + 1.25) - (state.local.y + EYE_STAND);
          const dz = p.z - state.local.z;
          const len = Math.hypot(dx, dy, dz) || 1;
          const wall = raycastBoxes(boxes, state.local.x, state.local.y + EYE_STAND, state.local.z, dx / len, dy / len, dz / len, len);
          if (wall === null || wall >= len - 0.5) {
            bestPx = pxDist;
            bestTarget = proj;
          }
        }
      }
      if (bestTarget) {
        dYaw *= 0.54;
        dPitch *= 0.54;
        state.local.yaw += Math.max(-0.04, Math.min(0.04, (bestTarget.x - cx) * 0.015 * dt * 60));
        state.local.pitch += Math.max(-0.03, Math.min(0.03, (cy - bestTarget.y) * 0.012 * dt * 60));
      }
    }

    state.local.yaw += dYaw;
    state.local.pitch = Math.max(-1.46, Math.min(1.46, state.local.pitch + dPitch));
  }

  // ---------------- 2D Overlay HUD (Crosshair, Nametags, Minimap) ----------------
  function drawHudOverlay() {
    const hud = el.hudCanvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = hud.clientWidth || window.innerWidth;
    const h = hud.clientHeight || window.innerHeight;
    if (hud.width !== Math.floor(w * dpr) || hud.height !== Math.floor(h * dpr)) {
      hud.width = Math.floor(w * dpr);
      hud.height = Math.floor(h * dpr);
    }
    const ctx = hud.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const room = state.room;
    if (!room || room.status === "lobby") return;
    const me = getMe();
    const renderer = state.renderer;
    const boxes = state.maps[room.mapId]?.boxes || [];
    const loc = state.local;
    const eyeY = loc.y + (loc.crouching ? EYE_CROUCH : EYE_STAND);

    // 1. Floating player nametags & HP bars
    if (renderer?.supported) {
      for (const p of room.players || []) {
        if (!p.alive || p.id === state.playerId) continue;
        const isAlly = room.mode === "tdm" && p.team === me?.team;
        // Line of sight check for enemy nametags
        const dx = p.x - loc.x;
        const dy = (p.y + 1.45) - eyeY;
        const dz = p.z - loc.z;
        const dist = Math.hypot(dx, dy, dz) || 1;
        if (!isAlly) {
          if (dist > 34) continue;
          const wall = raycastBoxes(boxes, loc.x, eyeY, loc.z, dx / dist, dy / dist, dz / dist, dist);
          if (wall !== null && wall < dist - 0.5) continue;
        }
        const sp = renderer.projectToScreen(p.x, p.y + 2.08, p.z);
        if (!sp) continue;

        ctx.save();
        ctx.font = "700 12px system-ui, sans-serif";
        ctx.textAlign = "center";
        const tag = isAlly ? `${p.name}` : p.name;
        ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
        const tw = Math.max(54, ctx.measureText(tag).width + 14);
        ctx.fillRect(sp.x - tw * 0.5, sp.y - 24, tw, 17);
        ctx.fillStyle = isAlly ? "#60a5fa" : "#f8fafc";
        ctx.fillText(tag, sp.x, sp.y - 11);

        // HP bar
        const bw = 46;
        const hpFrac = Math.max(0, Math.min(1, p.health / Math.max(1, p.maxHealth)));
        ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
        ctx.fillRect(sp.x - bw * 0.5, sp.y - 5, bw, 5);
        ctx.fillStyle = isAlly ? "#3b82f6" : (hpFrac > 0.45 ? "#22c55e" : "#ef4444");
        ctx.fillRect(sp.x - bw * 0.5, sp.y - 5, bw * hpFrac, 5);
        ctx.restore();
      }

      // Hardpoint floating diamond beacon
      if (room.mode === "hardpoint" && room.hardpoint?.zone) {
        const hz = room.hardpoint.zone;
        const sp = renderer.projectToScreen(hz.x, hz.y + 2.5, hz.z);
        if (sp) {
          ctx.save();
          ctx.translate(sp.x, sp.y);
          ctx.fillStyle = room.hardpoint.owner === state.playerId ? "#10b981" : "#38bdf8";
          ctx.beginPath();
          ctx.moveTo(0, -10); ctx.lineTo(10, 0); ctx.lineTo(0, 10); ctx.lineTo(-10, 0); ctx.closePath();
          ctx.fill();
          ctx.font = "800 11px system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.fillStyle = "#ffffff";
          ctx.fillText(`${Math.round(sp.dist)}m`, 0, 22);
          ctx.restore();
        }
      }
    }

    // 2. Sniper Scope or Dynamic Crosshair
    const cx = w * 0.5;
    const cy = h * 0.5;
    const wSpec = state.weapons[loc.weaponId];
    const isScoped = Boolean(wSpec?.hasScope && loc.adsAlpha > 0.72);

    if (loc.alive && room.status === "playing") {
      if (isScoped) {
        ctx.save();
        const r = Math.min(w, h) * 0.36;
        ctx.fillStyle = "rgba(2, 6, 23, 0.94)";
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.arc(cx, cy, r, 0, Math.PI * 2, true);
        ctx.fill();
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = "rgba(15, 23, 42, 0.95)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy);
        ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r);
        ctx.stroke();
        ctx.fillStyle = "#ef4444";
        ctx.beginPath(); ctx.arc(cx, cy, 2.5, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else {
        const moveSpread = Math.min(10, Math.hypot(loc.vx, loc.vz) * 0.65);
        const gap = Math.max(2.5, (6.0 + moveSpread + loc.recoilKick * 9) * (1 - loc.adsAlpha * 0.55));
        const tick = 7;
        ctx.save();
        ctx.strokeStyle = "rgba(248, 250, 252, 0.92)";
        ctx.lineWidth = 2.2;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(cx - gap - tick, cy); ctx.lineTo(cx - gap, cy);
        ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + gap + tick, cy);
        ctx.moveTo(cx, cy - gap - tick); ctx.lineTo(cx, cy - gap);
        ctx.moveTo(cx, cy + gap); ctx.lineTo(cx, cy + gap + tick);
        ctx.stroke();
        ctx.fillStyle = "#f97316";
        ctx.beginPath(); ctx.arc(cx, cy, 1.8, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }

    // 3. Hitmarker X
    if (state.hitMarker.timer > 0) {
      const a = Math.min(1, state.hitMarker.timer / 0.14);
      ctx.save();
      ctx.strokeStyle = state.hitMarker.headshot ? `rgba(251, 191, 36, ${a})` : `rgba(255, 255, 255, ${a})`;
      ctx.lineWidth = state.hitMarker.headshot ? 3 : 2.2;
      const d1 = 6;
      const d2 = 14;
      ctx.beginPath();
      ctx.moveTo(cx - d2, cy - d2); ctx.lineTo(cx - d1, cy - d1);
      ctx.moveTo(cx + d2, cy - d2); ctx.lineTo(cx + d1, cy - d1);
      ctx.moveTo(cx - d2, cy + d2); ctx.lineTo(cx - d1, cy + d1);
      ctx.moveTo(cx + d2, cy + d2); ctx.lineTo(cx + d1, cy + d1);
      ctx.stroke();
      ctx.restore();
    }

    // 4. Damage vignette
    if (state.damageFlash > 0) {
      ctx.save();
      ctx.fillStyle = `rgba(239, 68, 68, ${state.damageFlash * 0.5})`;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // 5. Top-left Minimap
    const mSize = 118;
    const mx = 16;
    const my = 66;
    const mapCfg = state.maps[room.mapId];
    if (mapCfg && w > 540) {
      const worldW = mapCfg.size?.w || 38;
      const scale = mSize / worldW;
      ctx.save();
      ctx.fillStyle = "rgba(8, 15, 29, 0.76)";
      ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(mx, my, mSize, mSize, 10) : ctx.rect(mx, my, mSize, mSize);
      ctx.fill();
      ctx.stroke();

      const ox = mx + mSize * 0.5;
      const oy = my + mSize * 0.5;

      // Map obstacles
      ctx.fillStyle = "rgba(148, 163, 184, 0.32)";
      for (const b of mapCfg.boxes || []) {
        if (b.h < 0.7) continue;
        ctx.fillRect(
          ox + (b.x - b.w * 0.5) * scale,
          oy + (b.z - b.d * 0.5) * scale,
          Math.max(1.5, b.w * scale),
          Math.max(1.5, b.d * scale),
        );
      }

      // Hardpoint ring
      if (room.mode === "hardpoint" && room.hardpoint?.zone) {
        const hz = room.hardpoint.zone;
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(ox + hz.x * scale, oy + hz.z * scale, hz.r * scale, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Allies (always) + close/firing players
      for (const p of room.players || []) {
        if (!p.alive || p.id === state.playerId) continue;
        const isAlly = room.mode === "tdm" && p.team === me?.team;
        if (!isAlly && Math.hypot(p.vx, p.vz) < 1.2) continue;
        ctx.fillStyle = isAlly ? "#60a5fa" : "#f87171";
        ctx.beginPath();
        ctx.arc(ox + p.x * scale, oy + p.z * scale, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Local player triangle
      ctx.save();
      ctx.translate(ox + loc.x * scale, oy + loc.z * scale);
      ctx.rotate(loc.yaw);
      ctx.fillStyle = "#34d399";
      ctx.beginPath();
      ctx.moveTo(0, -5); ctx.lineTo(4, 4); ctx.lineTo(-4, 4); ctx.closePath();
      ctx.fill();
      ctx.restore();

      ctx.restore();
    }
  }

  // ---------------- Main 60fps Loop & Network Sync ----------------
  let lastFrameTime = performance.now();

  function tickFrame(nowMs) {
    requestAnimationFrame(tickFrame);
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameTime) / 1000));
    lastFrameTime = nowMs;

    const room = state.room;
    if (!room || room.status === "lobby") return;

    const mapData = state.maps[room.mapId];
    const loc = state.local;
    const wSpec = state.weapons[loc.weaponId] || state.weapons.rifle || {
      magSize: 28, fireRate: 0.12, speedMult: 1.0, adsFov: 62, tracerColor: "#fbbf24",
    };

    // Decay transient visuals
    loc.fireCooldown = Math.max(0, loc.fireCooldown - dt);
    loc.recoilKick = Math.max(0, loc.recoilKick - dt * 5.2);
    loc.muzzleFlash = Math.max(0, loc.muzzleFlash - dt);
    state.hitMarker.timer = Math.max(0, state.hitMarker.timer - dt);
    state.damageFlash = Math.max(0, state.damageFlash - dt * 1.4);

    if (loc.reloading && nowMs >= loc.reloadEndAt) {
      loc.reloading = false;
      loc.ammo = wSpec.magSize;
    }

    // Update tracers & particles
    for (let i = state.tracers.length - 1; i >= 0; i--) {
      state.tracers[i].ttl -= dt;
      if (state.tracers[i].ttl <= 0) state.tracers.splice(i, 1);
    }
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const pt = state.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.z += pt.vz * dt;
      pt.vy -= 14.0 * dt;
      pt.ttl -= dt;
      if (pt.ttl <= 0) state.particles.splice(i, 1);
    }

    // Controls when active and pause modal not open
    const activePlay = room.status === "playing" && !state.pauseOpen;
    const isMenuOpen = state.pauseOpen || room.status === "finished";

    if (activePlay && loc.alive) {
      applyArrowKeyAim(dt);

      // Consume wireless phone controller delta aim & inputs seamlessly
      const pIn = state.phoneConnected ? state.phoneInput : null;
      let pFwd = 0;
      let pStrafe = 0;
      let pJump = false;
      let pCrouch = false;
      let pAds = false;
      let pFire = false;
      if (pIn) {
        if (pIn.sessionId !== state.lastPhoneSessionId) {
          state.lastPhoneSessionId = pIn.sessionId;
          state.lastPhoneTotalYaw = Number(pIn.totalYaw) || 0;
          state.lastPhoneTotalPitch = Number(pIn.totalPitch) || 0;
          state.lastPhoneReloadSeq = Number(pIn.reloadSeq) || 0;
        } else {
          const dYaw = (Number(pIn.totalYaw) || 0) - state.lastPhoneTotalYaw;
          const dPitch = (Number(pIn.totalPitch) || 0) - state.lastPhoneTotalPitch;
          state.lastPhoneTotalYaw = Number(pIn.totalYaw) || 0;
          state.lastPhoneTotalPitch = Number(pIn.totalPitch) || 0;
          loc.yaw += dYaw;
          loc.pitch = Math.max(-1.46, Math.min(1.46, loc.pitch + dPitch));
        }
        if ((Number(pIn.reloadSeq) || 0) > state.lastPhoneReloadSeq) {
          state.lastPhoneReloadSeq = Number(pIn.reloadSeq) || 0;
          startReload();
        }
        pFwd = Math.max(-1, Math.min(1, Number(pIn.moveZ) || 0));
        pStrafe = Math.max(-1, Math.min(1, Number(pIn.moveX) || 0));
        pJump = Boolean(pIn.jump);
        pCrouch = Boolean(pIn.crouch);
        pAds = Boolean(pIn.ads);
        pFire = Boolean(pIn.fire);
      }

      const fwd = Math.max(-1, Math.min(1, ((state.keys.KeyW ? 1 : 0) - (state.keys.KeyS ? 1 : 0)) + pFwd));
      const strafe = Math.max(-1, Math.min(1, ((state.keys.KeyD ? 1 : 0) - (state.keys.KeyA ? 1 : 0)) + pStrafe));
      const fX = Math.sin(loc.yaw);
      const fZ = -Math.cos(loc.yaw);
      const rX = Math.cos(loc.yaw);
      const rZ = Math.sin(loc.yaw);

      let wishX = fX * fwd + rX * strafe;
      let wishZ = fZ * fwd + rZ * strafe;
      const wLen = Math.hypot(wishX, wishZ);
      if (wLen > 1) { wishX /= wLen; wishZ /= wLen; }

      const wantJump = Boolean(state.keys.Space || pJump);
      const wantCrouch = Boolean(state.keys.ShiftLeft || state.keys.ShiftRight || state.keys.KeyC || pCrouch);

      stepEntityPhysics(loc, mapData, wishX, wishZ, wantJump, wantCrouch, wSpec.speedMult || 1.0, dt);

      const wantAds = Boolean(state.mouseRightDown || state.keys.KeyQ || state.keys.KeyE || pAds);
      const adsTarget = wantAds ? 1.0 : 0.0;
      loc.adsAlpha += (adsTarget - loc.adsAlpha) * Math.min(1, 14.0 * dt);

      const speedHoriz = Math.hypot(loc.vx, loc.vz);
      if (loc.grounded && speedHoriz > 0.5 && !loc.sliding) {
        loc.bobPhase += dt * (7.5 + speedHoriz * 0.45);
      }

      const wantFire = Boolean(state.mouseLeftDown || state.keys.KeyF || state.keys.Enter || pFire);
      if (wantFire && (wSpec.auto || !state.firedSemiLatch)) {
        tryFireLocal();
        if (!wSpec.auto) state.firedSemiLatch = true;
      }
      if (!wantFire) state.firedSemiLatch = false;
    } else if (room.status === "playing" && !loc.alive && mapData) {
      // Gentle spectator camera orbit while dead
      loc.yaw += dt * 0.25;
    }

    // Step AI bots if host
    if (!isMenuOpen) {
      stepBots(dt);
    }

    // Update Weapon & Status HUD text
    el.hudWeaponName.textContent = wSpec.name || "Stormrifle";
    el.hudAmmoCur.textContent = String(loc.ammo);
    el.hudAmmoMax.textContent = String(wSpec.magSize);
    el.hudReloadHint.classList.toggle("hidden", !loc.reloading);
    el.hudSlideChip.classList.toggle("hidden", !loc.sliding);
    el.hudLockHint.classList.toggle("hidden", state.pointerLocked || state.pauseOpen || room.status !== "playing");

    // Interpolate remote players smoothly
    const renderPlayers = [];
    for (const p of room.players || []) {
      if (p.id === state.playerId) continue;
      let tx = p.x;
      let ty = p.y;
      let tz = p.z;
      let tyaw = p.yaw;
      let tpitch = p.pitch;
      // On host, use authoritative botBrains coordinates immediately for 60fps bot smoothness!
      if (p.isBot && state.botBrains[p.id]) {
        const bb = state.botBrains[p.id];
        tx = bb.x; ty = bb.y; tz = bb.z; tyaw = bb.yaw; tpitch = bb.pitch;
      }

      let interp = state.remoteInterp[p.id];
      if (!interp) {
        interp = { x: tx, y: ty, z: tz, yaw: tyaw, pitch: tpitch };
        state.remoteInterp[p.id] = interp;
      } else {
        const k = Math.min(1, 14.0 * dt);
        interp.x += (tx - interp.x) * k;
        interp.y += (ty - interp.y) * k;
        interp.z += (tz - interp.z) * k;
        interp.yaw += (tyaw - interp.yaw) * k;
        interp.pitch += (tpitch - interp.pitch) * k;
      }

      renderPlayers.push({
        id: p.id,
        slot: p.slot,
        alive: p.alive,
        color: p.color,
        teamColor: room.mode === "tdm" ? (p.team === "red" ? "#ef4444" : "#3b82f6") : null,
        x: interp.x,
        y: interp.y,
        z: interp.z,
        yaw: interp.yaw,
        pitch: interp.pitch,
        vx: p.vx,
        vz: p.vz,
        crouching: p.crouching,
        sliding: p.sliding,
      });
    }

    // Camera setup (with subtle FOV speed boost & ADS zoom)
    const speedHoriz = Math.hypot(loc.vx, loc.vz);
    const speedFovBoost = Math.min(6, Math.max(0, (speedHoriz - 6.5) * 0.9));
    const baseFov = prefs.fov + speedFovBoost;
    const curFov = baseFov + ((wSpec.adsFov || 62) - baseFov) * loc.adsAlpha;
    const eyeY = loc.y + (loc.crouching ? EYE_CROUCH : EYE_STAND) + (loc.alive ? 0 : 1.4);

    if (state.renderer?.supported) {
      state.renderer.render({
        timeSec: nowMs * 0.001,
        myId: state.playerId,
        camera: {
          x: loc.x,
          y: eyeY,
          z: loc.z,
          yaw: loc.yaw,
          pitch: loc.pitch,
          fov: curFov,
        },
        players: renderPlayers,
        hardpoint: room.mode === "hardpoint" ? room.hardpoint : null,
        tracers: state.tracers,
        particles: state.particles,
        viewmodel: loc.alive ? {
          weapon: wSpec.id,
          accentColor: getMe()?.color || "#f97316",
          tracerColor: wSpec.tracerColor,
          adsAlpha: loc.adsAlpha,
          recoil: loc.recoilKick,
          muzzleFlash: loc.muzzleFlash,
          reloadAlpha: loc.reloading ? Math.max(0, 1 - (loc.reloadEndAt - nowMs) / (wSpec.reloadTime * 1000)) : 0,
          bobX: Math.cos(loc.bobPhase * 0.5) * 0.012,
          bobY: Math.abs(Math.sin(loc.bobPhase)) * 0.012,
          slideTilt: loc.sliding ? 1.0 : 0.0,
          hidden: Boolean(wSpec.hasScope && loc.adsAlpha > 0.72),
        } : { hidden: true },
      });
    }

    drawHudOverlay();

    // 12Hz Sync (~83ms)
    if (nowMs - state.lastSyncAt >= 83 && !state.syncInFlight) {
      syncArenaState(nowMs);
    }
  }

  async function syncArenaState(nowMs) {
    state.lastSyncAt = nowMs;
    state.syncInFlight = true;
    try {
      const loc = state.local;
      const shots = state.pendingShots.splice(0, 12);
      const hits = state.pendingHits.splice(0, 24);
      let botStates = null;

      if (state.room?.hostId === state.playerId) {
        botStates = [];
        for (const p of state.room.players || []) {
          if (!p.isBot) continue;
          const bb = state.botBrains[p.id];
          if (!bb) continue;
          botStates.push({
            id: p.id,
            x: bb.x, y: bb.y, z: bb.z,
            yaw: bb.yaw, pitch: bb.pitch,
            vx: bb.vx, vy: bb.vy, vz: bb.vz,
            shots: bb.shots.splice(0, 6),
            hits: bb.hits.splice(0, 8),
          });
        }
      }

      const res = await apiPost("/api/blokkskudd/sync", {
        roomCode: state.roomCode,
        playerId: state.playerId,
        telemetry: {
          x: loc.x, y: loc.y, z: loc.z,
          yaw: loc.yaw, pitch: loc.pitch,
          vx: loc.vx, vy: loc.vy, vz: loc.vz,
          crouching: loc.crouching,
          sliding: loc.sliding,
          weapon: loc.weaponId,
          ammo: loc.ammo,
          magSize: (state.weapons[loc.weaponId]?.magSize) || 28,
          reloading: loc.reloading,
          damageSeq: loc.damageSeq,
          hitSeq: loc.hitSeq,
          headshotSeq: loc.headshotSeq,
        },
        shots,
        hits,
        botStates,
      });
      if (res?.ok) applyRoomState(res);
    } catch (_) {
      // Ignore transient hiccups
    } finally {
      state.syncInFlight = false;
    }
  }

  async function fetchStateOnce() {
    if (!state.roomCode) return;
    try {
      const res = await apiGet(`/api/blokkskudd/state?roomCode=${encodeURIComponent(state.roomCode)}&playerId=${encodeURIComponent(state.playerId)}`);
      if (res?.ok) applyRoomState(res);
    } catch (_) {}
  }

  function togglePauseMenu(forceVal) {
    state.pauseOpen = forceVal !== undefined ? forceVal : !state.pauseOpen;
    el.overlayPause.classList.toggle("hidden", !state.pauseOpen);
    if (state.pauseOpen && document.pointerLockElement === el.glCanvas) {
      document.exitPointerLock?.();
    }
  }

  // ---------------- Event Binding ----------------
  function bindInputs() {
    window.addEventListener("keydown", (e) => {
      const tag = (document.activeElement?.tagName || "").toUpperCase();
      const inInput = tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA";
      if (!inInput && state.room && state.room.status !== "lobby") {
        if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "Tab"].includes(e.code)) {
          e.preventDefault();
        }
      }
      state.keys[e.code] = true;

      if (e.code === "Tab" && state.room && state.room.status !== "lobby") {
        el.overlayScoreboard.classList.remove("hidden");
      }
      if (e.code === "Escape" && state.room && state.room.status !== "lobby" && state.room.status !== "finished") {
        togglePauseMenu();
      }
      if (e.code === "KeyR" && state.room?.status === "playing" && !state.pauseOpen) {
        startReload();
      }
    });

    window.addEventListener("keyup", (e) => {
      state.keys[e.code] = false;
      if (e.code === "Tab") {
        el.overlayScoreboard.classList.add("hidden");
      }
    });

    window.addEventListener("blur", () => {
      state.keys = {};
      state.mouseLeftDown = false;
      state.mouseRightDown = false;
      state.dragLooking = false;
    });

    document.addEventListener("pointerlockchange", () => {
      state.pointerLocked = document.pointerLockElement === el.glCanvas;
    });

    el.glCanvas.addEventListener("mousedown", (e) => {
      if (!state.room || state.room.status === "lobby" || state.pauseOpen || state.room.status === "finished") return;
      if (e.button === 0) {
        state.mouseLeftDown = true;
        state.dragLooking = !state.pointerLocked;
        state.lastPointerX = e.clientX;
        state.lastPointerY = e.clientY;
        if (!state.pointerLocked && el.glCanvas.requestPointerLock) {
          try { el.glCanvas.requestPointerLock(); } catch (_) {}
        }
      } else if (e.button === 2) {
        state.mouseRightDown = true;
      }
    });

    window.addEventListener("mouseup", (e) => {
      if (e.button === 0) {
        state.mouseLeftDown = false;
        state.dragLooking = false;
      } else if (e.button === 2) {
        state.mouseRightDown = false;
      }
    });

    el.glCanvas.addEventListener("contextmenu", (e) => e.preventDefault());

    window.addEventListener("mousemove", (e) => {
      if (!state.room || state.room.status !== "playing" || state.pauseOpen) return;
      let dx = 0;
      let dy = 0;
      if (state.pointerLocked) {
        dx = e.movementX || 0;
        dy = e.movementY || 0;
      } else if (state.dragLooking) {
        dx = e.clientX - state.lastPointerX;
        dy = e.clientY - state.lastPointerY;
        state.lastPointerX = e.clientX;
        state.lastPointerY = e.clientY;
      } else {
        return;
      }
      const mult = 0.0022 * prefs.mouseSens * (state.local.adsAlpha > 0.6 ? 0.58 : 1.0);
      state.local.yaw += dx * mult;
      state.local.pitch = Math.max(-1.46, Math.min(1.46, state.local.pitch - dy * mult));
    });

    // Lobby interactions
    el.btnCopyRoom.addEventListener("click", () => {
      navigator.clipboard?.writeText(state.roomCode).catch(() => {});
      el.btnCopyRoom.textContent = "Kopiert!";
      setTimeout(() => { el.btnCopyRoom.textContent = "Kopier"; }, 1400);
    });

    el.modeSelector.querySelectorAll("[data-mode]").forEach((btn) => {
      btn.addEventListener("click", () => pushSettings({ mode: btn.dataset.mode }));
    });
    el.selScoreLimit.addEventListener("change", () => pushSettings({ scoreLimit: Number(el.selScoreLimit.value) }));
    el.selTimeLimit.addEventListener("change", () => pushSettings({ timeLimit: Number(el.selTimeLimit.value) }));
    el.selBotCount.addEventListener("change", () => pushSettings({ botCount: Number(el.selBotCount.value) }));
    el.selBotDiff.addEventListener("change", () => pushSettings({ botDifficulty: el.selBotDiff.value }));

    el.btnJoinRed.addEventListener("click", async () => {
      await apiPost("/api/blokkskudd/team", { roomCode: state.roomCode, playerId: state.playerId, team: "red" });
      fetchStateOnce();
    });
    el.btnJoinBlue.addEventListener("click", async () => {
      await apiPost("/api/blokkskudd/team", { roomCode: state.roomCode, playerId: state.playerId, team: "blue" });
      fetchStateOnce();
    });

    el.btnReadyToggle.addEventListener("click", async () => {
      const me = getMe();
      await apiPost("/api/blokkskudd/ready", {
        roomCode: state.roomCode,
        playerId: state.playerId,
        ready: !(me?.isReady),
      });
      fetchStateOnce();
    });

    el.btnStartMatch.addEventListener("click", async () => {
      const res = await apiPost("/api/blokkskudd/start", { roomCode: state.roomCode, playerId: state.playerId });
      if (res?.state) applyRoomState(res.state);
    });

    // Pause / Settings sliders
    el.rangeMouseSens.value = String(prefs.mouseSens);
    el.valMouseSens.textContent = `${prefs.mouseSens.toFixed(1)}x`;
    el.rangeMouseSens.addEventListener("input", () => {
      prefs.mouseSens = Number(el.rangeMouseSens.value);
      el.valMouseSens.textContent = `${prefs.mouseSens.toFixed(1)}x`;
      savePrefs(prefs);
    });

    el.rangeArrowSens.value = String(prefs.arrowSens);
    el.valArrowSens.textContent = `${prefs.arrowSens.toFixed(1)}x`;
    el.rangeArrowSens.addEventListener("input", () => {
      prefs.arrowSens = Number(el.rangeArrowSens.value);
      el.valArrowSens.textContent = `${prefs.arrowSens.toFixed(1)}x`;
      savePrefs(prefs);
    });

    el.rangeFov.value = String(prefs.fov);
    el.valFov.textContent = `${prefs.fov}°`;
    el.rangeFov.addEventListener("input", () => {
      prefs.fov = Number(el.rangeFov.value);
      el.valFov.textContent = `${prefs.fov}°`;
      savePrefs(prefs);
    });

    el.chkArrowAssist.checked = prefs.arrowAimAssist;
    el.chkArrowAssist.addEventListener("change", () => {
      prefs.arrowAimAssist = el.chkArrowAssist.checked;
      savePrefs(prefs);
    });

    el.chkSound.checked = prefs.sound;
    el.btnToggleMute.textContent = prefs.sound ? "🔊" : "🔇";
    el.chkSound.addEventListener("change", () => {
      prefs.sound = el.chkSound.checked;
      soundFx.enabled = prefs.sound;
      el.btnToggleMute.textContent = prefs.sound ? "🔊" : "🔇";
      savePrefs(prefs);
    });
    el.btnToggleMute.addEventListener("click", () => {
      prefs.sound = !prefs.sound;
      soundFx.enabled = prefs.sound;
      el.chkSound.checked = prefs.sound;
      el.btnToggleMute.textContent = prefs.sound ? "🔊" : "🔇";
      savePrefs(prefs);
    });

    el.btnOpenPause.addEventListener("click", () => togglePauseMenu(true));
    el.btnResumePlay.addEventListener("click", () => togglePauseMenu(false));
    el.btnHostToLobby.addEventListener("click", async () => {
      togglePauseMenu(false);
      const res = await apiPost("/api/blokkskudd/reset_lobby", { roomCode: state.roomCode, playerId: state.playerId });
      if (res?.state) applyRoomState(res.state);
    });

    el.btnPlayAgain.addEventListener("click", async () => {
      const res = await apiPost("/api/blokkskudd/restart", { roomCode: state.roomCode, playerId: state.playerId });
      if (res?.state) applyRoomState(res.state);
    });
    el.btnFinishToLobby.addEventListener("click", async () => {
      const res = await apiPost("/api/blokkskudd/reset_lobby", { roomCode: state.roomCode, playerId: state.playerId });
      if (res?.state) applyRoomState(res.state);
    });

    const leaveHref = state.roomCode
      ? `/party/?room=${encodeURIComponent(state.roomCode)}${state.playerId ? `&player=${encodeURIComponent(state.playerId)}` : ""}`
      : "/party/";
    const handleReturnToLounge = (e) => {
      e.preventDefault();
      if (state.roomCode && state.playerId) {
        try {
          fetch("/api/blokkskudd/leave", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            keepalive: true,
            body: JSON.stringify({ roomCode: state.roomCode, playerId: state.playerId, forfeit: true }),
          });
          fetch("/api/party/to-lounge", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            keepalive: true,
            body: JSON.stringify({ roomCode: state.roomCode, playerId: state.playerId }),
          });
        } catch (_) {}
      }
      window.location.replace(leaveHref);
    };
    el.btnHeaderBack.href = leaveHref;
    el.btnLeaveArena.href = leaveHref;
    el.btnFinishLounge.href = leaveHref;
    el.btnHeaderBack.addEventListener("click", handleReturnToLounge);
    el.btnLeaveArena.addEventListener("click", handleReturnToLounge);
    el.btnFinishLounge.addEventListener("click", handleReturnToLounge);

    el.btnLobbyPhone?.addEventListener("click", openPhonePairingModal);
    el.btnPausePhone?.addEventListener("click", openPhonePairingModal);
    el.btnClosePhoneModal?.addEventListener("click", closePhonePairingModal);
    el.modalPhonePair?.addEventListener("click", (e) => {
      if (e.target === el.modalPhonePair) closePhonePairingModal();
    });
    el.btnCopyPhoneUrl?.addEventListener("click", () => {
      if (el.phonePairUrl?.value) {
        navigator.clipboard?.writeText(el.phonePairUrl.value).catch(() => {});
        el.btnCopyPhoneUrl.textContent = "Kopiert!";
        setTimeout(() => { el.btnCopyPhoneUrl.textContent = "Kopier"; }, 1200);
      }
    });
    el.btnDisconnectPhone?.addEventListener("click", async () => {
      await apiPost("/api/blokkskudd/controller/disconnect", {
        roomCode: state.roomCode,
        playerId: state.playerId,
      }).catch(() => {});
      state.phoneInput = null;
      updatePhoneUi(false);
    });
  }

  function updatePhoneUi(connected) {
    state.phoneConnected = connected;
    if (el.btnLobbyPhone) el.btnLobbyPhone.classList.toggle("is-on", connected);
    if (el.phoneLobbyStatus) el.phoneLobbyStatus.textContent = connected ? "Mobil tilkoblet" : "Mobilkontroller";
    if (el.btnPausePhone) el.btnPausePhone.textContent = connected ? "📱 Mobil tilkoblet" : "📱 Mobilkontroller";
    if (el.phoneModalStatus) {
      el.phoneModalStatus.textContent = connected ? "Tilkoblet!" : "Venter på telefon…";
      el.phoneModalStatus.style.color = connected ? "#34d399" : "#fbbf24";
    }
    el.phoneDisconnectWrap?.classList.toggle("hidden", !connected);

    if (connected || state.phoneModalOpen) {
      ensurePhonePollLoop();
    } else {
      state.phoneInput = null;
      state.lastPhoneSessionId = null;
    }
  }

  function buildPhonePairUrl(pairCode, lanIp) {
    const loc = window.location;
    const isLocalHost = loc.hostname === "localhost" || loc.hostname === "127.0.0.1" || loc.hostname === "0.0.0.0";
    const host = (isLocalHost && lanIp) ? lanIp : loc.hostname;
    const portPart = loc.port ? `:${loc.port}` : "";
    return `${loc.protocol}//${host}${portPart}/blokkskudd/controller.html?pair=${encodeURIComponent(pairCode)}`;
  }

  async function openPhonePairingModal() {
    if (!state.roomCode || !state.playerId) return;
    state.phoneModalOpen = true;
    el.modalPhonePair?.classList.remove("hidden");
    if (el.phoneQrWrap) el.phoneQrWrap.textContent = "Laster QR-kode…";
    if (document.pointerLockElement === el.glCanvas) {
      document.exitPointerLock?.();
    }
    ensurePhonePollLoop();

    try {
      const me = getMe();
      const data = await apiPost("/api/blokkskudd/controller/create-pair", {
        roomCode: state.roomCode,
        playerId: state.playerId,
        playerName: me?.name || "Spiller",
      });
      if (!data.ok) {
        if (el.phoneQrWrap) el.phoneQrWrap.textContent = data.error || "Feil ved paring.";
        return;
      }
      const url = buildPhonePairUrl(data.pairCode, data.lanIp);
      if (el.phonePairCode) el.phonePairCode.textContent = data.pairCode;
      if (el.phonePairUrl) el.phonePairUrl.value = url;
      if (el.phoneQrWrap && window.BlokkskuddQR) {
        el.phoneQrWrap.innerHTML = window.BlokkskuddQR.renderSvg(url, 188);
      }
      updatePhoneUi(Boolean(data.connected));
    } catch (_) {
      if (el.phoneQrWrap) el.phoneQrWrap.textContent = "Nettverksfeil ved opprettelse av paringskode.";
    }
  }

  function closePhonePairingModal() {
    state.phoneModalOpen = false;
    el.modalPhonePair?.classList.add("hidden");
  }

  function ensurePhonePollLoop() {
    if (state.phonePollActive) return;
    state.phonePollActive = true;

    async function pollStep() {
      if (!state.phoneConnected && !state.phoneModalOpen) {
        state.phonePollActive = false;
        return;
      }
      try {
        const res = await apiGet(`/api/blokkskudd/controller/poll?roomCode=${encodeURIComponent(state.roomCode)}&playerId=${encodeURIComponent(state.playerId)}`);
        if (res?.ok) {
          if (res.connected && res.input) {
            state.phoneInput = res.input;
            if (!state.phoneConnected) updatePhoneUi(true);
          } else if (state.phoneConnected) {
            state.phoneInput = null;
            updatePhoneUi(false);
          }
        }
      } catch (_) {}
      const delay = state.phoneConnected ? 35 : 350;
      state.phonePollTimer = setTimeout(pollStep, delay);
    }

    pollStep();
  }

  // ---------------- Boot ----------------
  async function init() {
    if (!state.roomCode) {
      window.location.href = "/party/?game=blokkskudd";
      return;
    }

    state.renderer = new window.BlokkskuddRenderer3D(el.glCanvas);
    if (!state.renderer.supported) {
      alert("Nettleseren din støtter ikke WebGL 3D-grafikk.");
    }

    const meta = await apiGet("/api/blokkskudd/maps");
    if (meta?.ok) {
      for (const m of meta.maps || []) state.maps[m.id] = m;
      for (const w of meta.weapons || []) state.weapons[w.id] = w;
      state.modes = meta.modes || [];
    }

    renderWeaponCards();
    bindInputs();
    await fetchStateOnce();

    state.pollTimer = setInterval(() => {
      if (!state.room || state.room.status === "lobby" || state.room.status === "finished") {
        fetchStateOnce();
      }
    }, 650);

    requestAnimationFrame(tickFrame);
  }

  init();
})();
