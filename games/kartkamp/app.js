/**
 * Kartkamp 3D - Client Game Loop, 60 FPS Kart Physics, Drift Mini-Turbo,
 * Phone Wheel Sync, 2D Minimap & Web Audio Synthesizer
 */
(() => {
  "use strict";

  const params = new URLSearchParams(window.location.search);
  const urlRoom = (params.get("room") || params.get("code") || "").trim().toUpperCase();
  const urlPlayer = (params.get("player") || "").trim();

  const state = {
    roomCode: urlRoom || "",
    playerId: urlPlayer || "",
    playerName: localStorage.getItem("party_player_name") || "Spiller 1",
    game: null,
    track: null,
    phoneConnected: false,
    phoneInput: null,
    soundEnabled: true,
    useItemSeq: 0,
    lastToastSeq: 0,
    lastHitSeq: 0,
    lastBoostSeq: 0,
    lastPickupSeq: 0,
    paused: false,
    syncInFlight: false,
    lastServerVersion: 0,
    leaving: false,
    phonePollTimer: null,
    syncTimer: null,
    lobbyPollTimer: null,
  };

  // Local driving physics state (zero-latency 60 FPS)
  const phys = {
    x: 0,
    y: 0,
    z: 68,
    yaw: 1.57,
    speed: 0,
    steer: 0,
    trackIdx: 0,
    driftDir: 0,      // -1 left, +1 right, 0 none
    driftTime: 0,
    driftTier: 0,     // 0..3
    prevShift: false,
    prevItemKey: false,
    prevPhoneItemSeq: 0,
    localBoostUntil: 0,
    pendingBoostNotify: false,
    rescueMsgUntil: 0,
  };

  const keys = {};
  let renderer = null;
  let audioCtx = null;
  let engineOsc = null;
  let engineGain = null;
  let lastFrameMs = performance.now();
  let lastCountdownNum = -1;

  const ITEMS_META = {
    mushroom: { emoji: "🍄", name: "Turbo-sopp" },
    triple_mushroom: { emoji: "🍄", name: "Trippel-sopp" },
    banana: { emoji: "🍌", name: "Bananskall" },
    green_shell: { emoji: "🐢", name: "Grønt skall" },
    red_shell: { emoji: "🎯", name: "Rødt skall" },
    blue_shell: { emoji: "💠", name: "Blått piggskall" },
    star: { emoji: "⭐", name: "Superstjerne" },
    lightning: { emoji: "⚡", name: "Lynnedslag" },
    shield: { emoji: "🛡️", name: "Bobleskjold" },
  };
  const ROULETTE_EMOJIS = ["🍄", "🍌", "🐢", "🎯", "💠", "⭐", "⚡", "🛡️"];

  const el = {
    viewLobby: document.getElementById("viewLobby"),
    viewRace: document.getElementById("viewRace"),
    lobbyRoomCode: document.getElementById("lobbyRoomCode"),
    hostBadge: document.getElementById("hostBadge"),
    trackSelector: document.getElementById("trackSelector"),
    selLaps: document.getElementById("selLaps"),
    selCcClass: document.getElementById("selCcClass"),
    selBotCount: document.getElementById("selBotCount"),
    selBotDiff: document.getElementById("selBotDiff"),
    lobbyPlayersList: document.getElementById("lobbyPlayersList"),
    lobbyPlayerCount: document.getElementById("lobbyPlayerCount"),
    btnStartRace: document.getElementById("btnStartRace"),
    btnLeaveLobby: document.getElementById("btnLeaveLobby"),
    btnCopyRoom: document.getElementById("btnCopyRoom"),

    btnLobbyPhone: document.getElementById("btnLobbyPhone"),
    phoneLobbyStatus: document.getElementById("phoneLobbyStatus"),
    phoneHeroState: document.getElementById("phoneHeroState"),
    btnOpenPhonePairSide: document.getElementById("btnOpenPhonePairSide"),

    modalPhonePair: document.getElementById("modalPhonePair"),
    btnClosePhoneModal: document.getElementById("btnClosePhoneModal"),
    phoneQrWrap: document.getElementById("phoneQrWrap"),
    phonePairCode: document.getElementById("phonePairCode"),
    phoneModalStatus: document.getElementById("phoneModalStatus"),
    phonePairUrl: document.getElementById("phonePairUrl"),
    btnCopyPhoneUrl: document.getElementById("btnCopyPhoneUrl"),
    phoneDisconnectWrap: document.getElementById("phoneDisconnectWrap"),
    btnDisconnectPhone: document.getElementById("btnDisconnectPhone"),

    kkCanvas: document.getElementById("kkCanvas"),
    kkNametags: document.getElementById("kkNametags"),
    kkMinimap: document.getElementById("kkMinimap"),
    hudRankNum: document.getElementById("hudRankNum"),
    hudRankTotal: document.getElementById("hudRankTotal"),
    hudLap: document.getElementById("hudLap"),
    hudTimer: document.getElementById("hudTimer"),
    hudItemBox: document.getElementById("hudItemBox"),
    hudItemEmoji: document.getElementById("hudItemEmoji"),
    hudItemCharges: document.getElementById("hudItemCharges"),
    hudItemName: document.getElementById("hudItemName"),
    hudCountdown: document.getElementById("hudCountdown"),
    hudEventToast: document.getElementById("hudEventToast"),
    hudSpeedNum: document.getElementById("hudSpeedNum"),
    hudDriftFill: document.getElementById("hudDriftFill"),
    hudDriftLabel: document.getElementById("hudDriftLabel"),
    btnRacePhone: document.getElementById("btnRacePhone"),
    hudPhoneState: document.getElementById("hudPhoneState"),
    btnSoundToggle: document.getElementById("btnSoundToggle"),
    btnPauseMenu: document.getElementById("btnPauseMenu"),

    modalPause: document.getElementById("modalPause"),
    btnResumeRace: document.getElementById("btnResumeRace"),
    btnPausePhone: document.getElementById("btnPausePhone"),
    btnHostRestartLobby: document.getElementById("btnHostRestartLobby"),
    btnQuitToParty: document.getElementById("btnQuitToParty"),

    modalFinish: document.getElementById("modalFinish"),
    finishTitle: document.getElementById("finishTitle"),
    finishSub: document.getElementById("finishSub"),
    finishStandings: document.getElementById("finishStandings"),
    btnFinishAgain: document.getElementById("btnFinishAgain"),
    btnFinishLounge: document.getElementById("btnFinishLounge"),
  };

  // ---------------------------------------------------------------------------
  // WEB AUDIO SYNTHESIZER
  // ---------------------------------------------------------------------------
  function ensureAudio() {
    if (!state.soundEnabled) return null;
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, dur = 0.12, type = "triangle", gainVal = 0.14) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, ctx.currentTime);
    g.gain.setValueAtTime(gainVal, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + dur);
  }

  function playBoostSound() {
    playTone(320, 0.14, "sawtooth", 0.14);
    setTimeout(() => playTone(480, 0.18, "sawtooth", 0.14), 60);
    setTimeout(() => playTone(660, 0.22, "triangle", 0.12), 120);
  }

  function playHitSound() {
    playTone(180, 0.25, "sawtooth", 0.20);
    setTimeout(() => playTone(110, 0.30, "square", 0.16), 80);
  }

  function playFanfare() {
    [523, 659, 784, 1046].forEach((f, i) => {
      setTimeout(() => playTone(f, 0.26, "triangle", 0.16), i * 110);
    });
  }

  function updateEngineSound(speedAbs, active) {
    if (!state.soundEnabled || !active) {
      if (engineGain && audioCtx) {
        engineGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.06);
      }
      return;
    }
    if (!audioCtx) return;
    if (!engineOsc) {
      engineOsc = audioCtx.createOscillator();
      engineGain = audioCtx.createGain();
      engineOsc.type = "sawtooth";
      engineOsc.frequency.value = 65;
      engineGain.gain.value = 0.0001;
      engineOsc.connect(engineGain);
      engineGain.connect(audioCtx.destination);
      engineOsc.start();
    }
    const targetFreq = 64 + Math.min(130, speedAbs * 2.2);
    engineOsc.frequency.setTargetAtTime(targetFreq, audioCtx.currentTime, 0.05);
    engineGain.gain.setTargetAtTime(0.032, audioCtx.currentTime, 0.08);
  }

  // ---------------------------------------------------------------------------
  // HELPERS
  // ---------------------------------------------------------------------------
  function showToast(msg) {
    if (!el.hudEventToast) return;
    el.hudEventToast.textContent = msg;
    el.hudEventToast.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => {
      el.hudEventToast.classList.add("hidden");
    }, 2600);
  }

  function formatRaceTime(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const mins = Math.floor(s / 60);
    const rem = s - mins * 60;
    const whole = Math.floor(rem);
    const tenths = Math.floor((rem - whole) * 10);
    return `${String(mins).padStart(2, "0")}:${String(whole).padStart(2, "0")}.${tenths}`;
  }

  function buildPhonePairUrl(pairCode, lanIp) {
    const loc = window.location;
    const isLocalHost = loc.hostname === "localhost" || loc.hostname === "127.0.0.1" || loc.hostname === "0.0.0.0";
    const host = (isLocalHost && lanIp) ? lanIp : loc.hostname;
    const portPart = loc.port ? `:${loc.port}` : "";
    return `${loc.protocol}//${host}${portPart}/kartkamp/controller.html?pair=${encodeURIComponent(pairCode)}`;
  }

  function updatePhoneBadgeUi(connected) {
    state.phoneConnected = Boolean(connected);
    if (el.btnLobbyPhone) el.btnLobbyPhone.classList.toggle("is-connected", state.phoneConnected);
    if (el.phoneLobbyStatus) el.phoneLobbyStatus.textContent = state.phoneConnected ? "Mobilratt klar ✓" : "Mobilratt";
    if (el.phoneHeroState) {
      el.phoneHeroState.textContent = state.phoneConnected ? "Tilkoblet ✓" : "Ikke tilkoblet";
      el.phoneHeroState.style.color = state.phoneConnected ? "#34d399" : "#fbbf24";
    }
    if (el.btnRacePhone) el.btnRacePhone.classList.toggle("is-connected", state.phoneConnected);
    if (el.hudPhoneState) el.hudPhoneState.textContent = state.phoneConnected ? "Ratt ✓" : "Mobil";
    if (el.phoneModalStatus) {
      el.phoneModalStatus.textContent = state.phoneConnected ? "Tilkoblet!" : "Venter på telefon…";
      el.phoneModalStatus.style.color = state.phoneConnected ? "#34d399" : "#fbbf24";
    }
    if (el.phoneDisconnectWrap) {
      el.phoneDisconnectWrap.classList.toggle("hidden", !state.phoneConnected);
    }
  }

  async function openPhonePairingModal() {
    if (!state.roomCode || !state.playerId || !el.modalPhonePair) return;
    el.modalPhonePair.classList.remove("hidden");
    if (el.phoneQrWrap) el.phoneQrWrap.textContent = "Laster QR-kode…";
    try {
      const resp = await fetch("/api/kartkamp/controller/create-pair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: state.roomCode,
          playerId: state.playerId,
          playerName: state.playerName || "Spiller",
        }),
      });
      const data = await resp.json();
      if (!data.ok) {
        if (el.phoneQrWrap) el.phoneQrWrap.textContent = data.error || "Kunne ikke opprette kode.";
        return;
      }
      const url = buildPhonePairUrl(data.pairCode, data.lanIp);
      if (el.phonePairCode) el.phonePairCode.textContent = data.pairCode;
      if (el.phonePairUrl) el.phonePairUrl.value = url;
      if (el.phoneQrWrap && window.BlokkskuddQR) {
        el.phoneQrWrap.innerHTML = window.BlokkskuddQR.renderSvg(url, 188);
      }
      updatePhoneBadgeUi(Boolean(data.connected));
    } catch (_) {
      if (el.phoneQrWrap) el.phoneQrWrap.textContent = "Feil ved opprettelse av paringskode.";
    }
  }

  // ---------------------------------------------------------------------------
  // SPLINE TRACK PROJECTION (CLIENT SIDE)
  // ---------------------------------------------------------------------------
  function projectPointLocal(track, x, z, hintIdx) {
    const pts = track.points;
    const n = pts.length;
    let bestIdx = 0;
    let bestD2 = 1e18;
    if (hintIdx != null && hintIdx >= 0 && hintIdx < n) {
      for (let off = -16; off <= 16; off++) {
        const idx = (hintIdx + off + n) % n;
        const p = pts[idx];
        const d2 = (x - p.x) ** 2 + (z - p.z) ** 2;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestIdx = idx;
        }
      }
    }
    if (bestD2 > 1300) {
      for (let idx = 0; idx < n; idx++) {
        const p = pts[idx];
        const d2 = (x - p.x) ** 2 + (z - p.z) ** 2;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestIdx = idx;
        }
      }
    }
    const p = pts[bestIdx];
    const dx = x - p.x;
    const dz = z - p.z;
    const lat = dx * p.nx + dz * p.nz;
    const along = dx * p.tx + dz * p.tz;
    // Smooth height interpolation with neighbor
    const nextIdx = (bestIdx + (along >= 0 ? 1 : -1) + n) % n;
    const nextP = pts[nextIdx];
    const segStep = track.length / n;
    const frac = Math.min(1, Math.max(0, Math.abs(along) / Math.max(1, segStep)));
    const y = p.y + (nextP.y - p.y) * frac * 0.5;
    return {
      idx: bestIdx,
      lat,
      y,
      tx: p.tx,
      tz: p.tz,
      nx: p.nx,
      nz: p.nz,
      width: p.width,
    };
  }

  // ---------------------------------------------------------------------------
  // LOBBY RENDERING & NETWORKING
  // ---------------------------------------------------------------------------
  function renderLobby(g) {
    state.game = g;
    if (g.track) state.track = g.track;
    if (el.lobbyRoomCode) el.lobbyRoomCode.textContent = g.roomCode;
    const isHost = Boolean(g.isHost);
    el.hostBadge?.classList.toggle("hidden", !isHost);
    el.btnStartRace?.classList.toggle("hidden", !isHost);

    // Track cards
    if (el.trackSelector && g.tracksSummary) {
      el.trackSelector.innerHTML = g.tracksSummary.map((t) => `
        <button type="button" class="kk-track-card ${t.id === g.trackId ? "active" : ""}" data-track-id="${t.id}" ${isHost ? "" : "disabled"}>
          <div class="kk-track-top">
            <div style="display:flex;align-items:center;gap:0.45rem;">
              <span class="kk-track-dot" style="background:${t.previewColor}"></span>
              <strong>${t.name}</strong>
            </div>
            <span class="kk-track-diff">${t.difficulty}</span>
          </div>
          <p>${t.subtitle}</p>
        </button>
      `).join("");

      if (isHost) {
        el.trackSelector.querySelectorAll("[data-track-id]").forEach((btn) => {
          btn.addEventListener("click", () => updateSettings({ trackId: btn.dataset.trackId }));
        });
      }
    }

    if (el.selLaps) { el.selLaps.value = String(g.laps); el.selLaps.disabled = !isHost; }
    if (el.selCcClass) { el.selCcClass.value = g.ccClass; el.selCcClass.disabled = !isHost; }
    if (el.selBotCount) { el.selBotCount.value = String(g.botCount); el.selBotCount.disabled = !isHost; }
    if (el.selBotDiff) { el.selBotDiff.value = g.botDifficulty; el.selBotDiff.disabled = !isHost; }

    // Players
    const racers = g.racers || [];
    if (el.lobbyPlayerCount) el.lobbyPlayerCount.textContent = String(racers.length);
    if (el.lobbyPlayersList) {
      el.lobbyPlayersList.innerHTML = racers.map((r) => `
        <div class="kk-player-row">
          <div class="kk-player-left">
            <span class="kk-color-swatch" style="background:${r.color}"></span>
            <span>${r.name}${r.id === state.playerId ? " (Deg)" : ""}</span>
          </div>
          <div style="display:flex;gap:0.35rem;align-items:center;">
            ${r.phoneConnected ? `<span class="kk-tag-badge is-phone">📱 Mobilratt</span>` : ""}
            ${r.isBot ? `<span class="kk-tag-badge is-bot">AI Bot</span>` : ""}
            ${r.isHost ? `<span class="kk-tag-badge">Vert</span>` : ""}
          </div>
        </div>
      `).join("");
    }

    if (g.me) {
      updatePhoneBadgeUi(Boolean(g.me.phoneConnected));
    }
  }

  async function updateSettings(patch) {
    if (!state.roomCode || !state.playerId) return;
    try {
      const resp = await fetch("/api/kartkamp/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomCode: state.roomCode, playerId: state.playerId, ...patch }),
      });
      const data = await resp.json();
      if (data.ok && data.state) {
        renderLobby(data.state);
      }
    } catch (_) {}
  }

  function enterRaceView(g) {
    el.viewLobby.classList.add("hidden");
    el.viewRace.classList.remove("hidden");
    el.modalFinish.classList.add("hidden");
    if (!renderer) {
      renderer = new window.KartkampRenderer3D(el.kkCanvas);
    }
    if (g.track) {
      state.track = g.track;
      renderer.setTrack(g.track);
    }
    const me = g.me || (g.racers || []).find((r) => r.id === state.playerId);
    if (me) {
      phys.x = me.x;
      phys.y = me.y;
      phys.z = me.z;
      phys.yaw = me.yaw;
      phys.speed = 0;
      phys.driftDir = 0;
      phys.driftTime = 0;
      phys.driftTier = 0;
      phys.trackIdx = 0;
      phys.localBoostUntil = 0;
      state.lastHitSeq = me.hitSeq || 0;
      state.lastBoostSeq = me.boostSeq || 0;
      state.lastPickupSeq = me.pickupSeq || 0;
    }
    renderer.camInit = false;
  }

  function enterLobbyView(g) {
    el.viewRace.classList.add("hidden");
    el.modalPause.classList.add("hidden");
    el.modalFinish.classList.add("hidden");
    el.viewLobby.classList.remove("hidden");
    updateEngineSound(0, false);
    renderLobby(g);
  }

  function showFinishModal(g) {
    el.modalPause.classList.add("hidden");
    el.modalFinish.classList.remove("hidden");
    updateEngineSound(0, false);
    playFanfare();
    const racers = g.racers || [];
    const me = racers.find((r) => r.id === state.playerId);
    if (el.finishTitle) {
      el.finishTitle.textContent = me && me.rank === 1 ? "🏆 1. plass – Seier!" : `🏁 Løpet er ferdig (${me ? me.rank + ". plass" : ""})`;
    }
    if (el.finishSub) {
      el.finishSub.textContent = state.track ? `${state.track.name} • ${g.ccClass}` : g.ccClass;
    }
    if (el.finishStandings) {
      el.finishStandings.innerHTML = racers.map((r) => `
        <div class="kk-podium-row ${r.id === state.playerId ? "is-me" : ""}">
          <div style="display:flex;align-items:center;gap:0.65rem;">
            <strong style="width:26px;color:#fde047;">${r.rank}.</strong>
            <span class="kk-color-swatch" style="background:${r.color}"></span>
            <strong>${r.name}${r.id === state.playerId ? " (Deg)" : ""}</strong>
            ${r.isBot ? `<span class="kk-tag-badge is-bot">Bot</span>` : ""}
          </div>
          <span style="font-variant-numeric:tabular-nums;font-weight:700;color:#bae6fd;">
            ${r.finishTime != null ? formatRaceTime(r.finishTime) : "Fullført"}
          </span>
        </div>
      `).join("");
    }
    el.btnFinishAgain?.classList.toggle("hidden", !g.isHost);
  }

  // ---------------------------------------------------------------------------
  // 60 FPS LOCAL KART PHYSICS
  // ---------------------------------------------------------------------------
  function stepLocalPhysics(dt) {
    const g = state.game;
    const track = state.track;
    if (!g || !track) return;

    const meServer = (g.racers || []).find((r) => r.id === state.playerId);
    const nowSec = performance.now() * 0.001;

    if (g.status === "finished") {
      phys.speed *= Math.exp(-3.0 * dt);
      phys.x += Math.sin(phys.yaw) * phys.speed * dt;
      phys.z += Math.cos(phys.yaw) * phys.speed * dt;
      const proj = projectPointLocal(track, phys.x, phys.z, phys.trackIdx);
      phys.trackIdx = proj.idx;
      phys.y = proj.y;
      updateEngineSound(0, false);
      return;
    }

    if (g.status !== "racing") {
      updateEngineSound(0, false);
      return;
    }

    if (meServer && meServer.finished) {
      // Gently cruise to a stop past finish line
      phys.speed *= Math.exp(-2.2 * dt);
      phys.x += Math.sin(phys.yaw) * phys.speed * dt;
      phys.z += Math.cos(phys.yaw) * phys.speed * dt;
      const proj = projectPointLocal(track, phys.x, phys.z, phys.trackIdx);
      phys.trackIdx = proj.idx;
      phys.y = proj.y;
      updateEngineSound(Math.abs(phys.speed), false);
      return;
    }

    // Merge Keyboard + Phone Wheel Inputs
    let kbThrottle = (keys["KeyW"] || keys["ArrowUp"]) ? 1 : 0;
    let kbBrake = (keys["KeyS"] || keys["ArrowDown"]) ? 1 : 0;
    let kbSteer = ((keys["KeyD"] || keys["ArrowRight"]) ? 1 : 0) - ((keys["KeyA"] || keys["ArrowLeft"]) ? 1 : 0);
    let kbDrift = Boolean(keys["ShiftLeft"] || keys["ShiftRight"]);
    let kbItem = Boolean(keys["Space"] || keys["KeyE"]);

    let phThrottle = 0, phBrake = 0, phSteer = 0, phDrift = false;
    if (state.phoneConnected && state.phoneInput) {
      phThrottle = Number(state.phoneInput.throttle || 0);
      phBrake = Number(state.phoneInput.brake || 0);
      phSteer = Number(state.phoneInput.steer || 0);
      phDrift = Boolean(state.phoneInput.drift);
    }

    const throttle = Math.max(kbThrottle, phThrottle);
    const brake = Math.max(kbBrake, phBrake);
    let steerIn = Math.abs(kbSteer) > Math.abs(phSteer) ? kbSteer : phSteer;
    steerIn = Math.max(-1, Math.min(1, steerIn));
    const holdingDrift = kbDrift || phDrift;

    // Trigger item via keyboard edge
    if (kbItem && !phys.prevItemKey) {
      state.useItemSeq += 1;
    }
    phys.prevItemKey = kbItem;

    // Spinout lock if hit by hazard
    const spinning = Boolean(meServer && meServer.spinActive);
    const starActive = Boolean(meServer && meServer.starActive);
    const shrinkActive = Boolean(meServer && meServer.shrinkActive);
    const serverBoost = Boolean(meServer && meServer.boostActive);
    const localBoost = nowSec < phys.localBoostUntil;
    const isBoosting = serverBoost || localBoost || starActive;

    const ccMax = (g.ccSpec && g.ccSpec.baseMaxSpeed) ? g.ccSpec.baseMaxSpeed : 37.0;
    let maxFwd = ccMax;
    if (starActive) maxFwd *= 1.28;
    else if (isBoosting) maxFwd *= 1.36;
    if (shrinkActive) maxFwd *= 0.72;

    const grip = track.grip || 1.0;

    if (spinning) {
      phys.speed *= Math.exp(-3.5 * dt);
      phys.driftDir = 0;
      phys.driftTime = 0;
      phys.driftTier = 0;
    } else {
      // Drift Mini-Turbo state machine
      if (holdingDrift && phys.speed > 13.0) {
        if (phys.driftDir === 0 && Math.abs(steerIn) > 0.12) {
          phys.driftDir = steerIn > 0 ? 1 : -1;
          phys.driftTime = 0;
          phys.driftTier = 0;
          playTone(260, 0.08, "sine", 0.08);
        }
        if (phys.driftDir !== 0) {
          // Charge faster when steering into the drift
          const chargeRate = (steerIn * phys.driftDir > 0) ? 1.25 : 0.72;
          phys.driftTime += dt * chargeRate;
          const prevTier = phys.driftTier;
          if (phys.driftTime >= 2.2) phys.driftTier = 3;
          else if (phys.driftTime >= 1.35) phys.driftTier = 2;
          else if (phys.driftTime >= 0.55) phys.driftTier = 1;
          if (phys.driftTier > prevTier) {
            playTone(420 + phys.driftTier * 140, 0.1, "triangle", 0.12);
          }
        }
      } else if (phys.driftDir !== 0) {
        // Released drift! Trigger Mini-Turbo if charged
        if (phys.driftTier > 0) {
          const boostDur = phys.driftTier === 1 ? 0.85 : (phys.driftTier === 2 ? 1.45 : 2.15);
          phys.localBoostUntil = Math.max(phys.localBoostUntil, nowSec + boostDur);
          phys.pendingBoostNotify = true;
          playBoostSound();
        }
        phys.driftDir = 0;
        phys.driftTime = 0;
        phys.driftTier = 0;
      }

      // Smooth visual steer
      phys.steer += (steerIn - phys.steer) * (1 - Math.exp(-14 * dt));

      // Turning rate (right steer = negative yaw change when forward = (+sin(yaw), +cos(yaw)))
      const speedTurnFactor = Math.min(1.0, Math.abs(phys.speed) / 9.0);
      const revSign = phys.speed < -0.5 ? -1 : 1;
      let turnRate = 0;
      if (phys.driftDir !== 0) {
        // Base curve in drift direction + counter/tighten control
        turnRate = -(phys.driftDir * 1.45 + steerIn * 0.85) * speedTurnFactor;
      } else {
        turnRate = -steerIn * (2.05 * (0.85 + 0.15 * grip)) * speedTurnFactor * revSign;
      }
      phys.yaw += turnRate * dt;

      // Forward / Reverse acceleration
      if (isBoosting) {
        phys.speed += (maxFwd - phys.speed) * (1 - Math.exp(-6.0 * dt));
      } else if (throttle > 0.05) {
        const accel = (30.0 + 12.0 * grip) * throttle;
        phys.speed = Math.min(maxFwd, phys.speed + accel * dt);
      } else if (brake > 0.05) {
        if (phys.speed > 1.0) {
          phys.speed = Math.max(0, phys.speed - 44.0 * brake * dt);
        } else {
          phys.speed = Math.max(-14.0, phys.speed - 22.0 * brake * dt);
        }
      } else {
        // Coasting drag
        phys.speed *= Math.exp(-(1.25 * grip) * dt);
      }
    }

    phys.x += Math.sin(phys.yaw) * phys.speed * dt;
    phys.z += Math.cos(phys.yaw) * phys.speed * dt;

    // Track projection, offroad, guardrails & Rainbow rescue
    const proj = projectPointLocal(track, phys.x, phys.z, phys.trackIdx);
    phys.trackIdx = proj.idx;
    phys.y = proj.y;
    const halfW = proj.width * 0.5;
    const absLat = Math.abs(proj.lat);

    if (absLat > halfW * 0.96 && !isBoosting && !starActive) {
      const slowCap = maxFwd * (track.offroadSlowdown || 0.62);
      if (phys.speed > slowCap) {
        phys.speed = Math.max(slowCap, phys.speed - 38.0 * dt);
      }
    }

    if (track.hasGuardrails) {
      const wallLimit = halfW + 0.75;
      if (absLat > wallLimit) {
        const clamped = Math.sign(proj.lat) * wallLimit;
        phys.x += proj.nx * (clamped - proj.lat);
        phys.z += proj.nz * (clamped - proj.lat);
        phys.speed *= 0.88;
        // Gently nudge heading back along track tangent
        const trackYaw = Math.atan2(proj.tx, proj.tz);
        let diff = trackYaw - phys.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        phys.yaw += diff * 0.25;
      }
    } else if (absLat > halfW + 2.6) {
      // Rainbow Road: fell off the sky track -> Lakitu-style rescue back to center!
      phys.x = track.points[proj.idx].x;
      phys.z = track.points[proj.idx].z;
      phys.y = track.points[proj.idx].y + 0.5;
      phys.yaw = Math.atan2(proj.tx, proj.tz);
      phys.speed = 6.0;
      phys.driftDir = 0;
      phys.driftTime = 0;
      phys.driftTier = 0;
      playHitSound();
      showToast("✨ Reddet tilbake på Regnbueveien!");
    }

    // Boost pads
    for (const pad of (track.boostPads || [])) {
      if ((phys.x - pad.x) ** 2 + (phys.z - pad.z) ** 2 <= pad.radius ** 2) {
        if (nowSec > phys.localBoostUntil - 0.5) {
          phys.localBoostUntil = Math.max(phys.localBoostUntil, nowSec + 1.25);
          phys.pendingBoostNotify = true;
          playBoostSound();
        }
        break;
      }
    }

    // Soft kart-to-kart bump
    for (const r of (g.racers || [])) {
      if (r.id === state.playerId) continue;
      const dx = phys.x - r.x;
      const dz = phys.z - r.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.05 && d < 2.2) {
        const push = (2.2 - d) * 0.55;
        phys.x += (dx / d) * push;
        phys.z += (dz / d) * push;
      }
    }

    updateEngineSound(Math.abs(phys.speed), true);
  }

  // ---------------------------------------------------------------------------
  // HUD & MINIMAP
  // ---------------------------------------------------------------------------
  function drawMinimap(g) {
    const c = el.kkMinimap;
    const track = state.track;
    if (!c || !track || !track.points || !track.points.length) return;
    const ctx = c.getContext("2d");
    const w = c.width;
    const h = c.height;
    ctx.clearRect(0, 0, w, h);

    const pts = track.points;
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const span = Math.max(maxX - minX, maxZ - minZ, 1);
    const pad = 16;
    const sc = (w - pad * 2) / span;
    const ox = (w - (maxX - minX) * sc) * 0.5;
    const oy = (h - (maxZ - minZ) * sc) * 0.5;
    const toMm = (px, pz) => [ox + (px - minX) * sc, oy + (pz - minZ) * sc];

    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(148, 163, 184, 0.55)";
    ctx.lineWidth = 7;
    ctx.beginPath();
    pts.forEach((p, i) => {
      const [mx, my] = toMm(p.x, p.z);
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    });
    ctx.closePath();
    ctx.stroke();

    // Start line marker
    const [sx, sy] = toMm(pts[0].x, pts[0].z);
    ctx.fillStyle = "#fde047";
    ctx.fillRect(sx - 3, sy - 3, 6, 6);

    // Racers dots
    for (const r of (g.racers || [])) {
      const rx = (r.id === state.playerId) ? phys.x : r.x;
      const rz = (r.id === state.playerId) ? phys.z : r.z;
      const [mx, my] = toMm(rx, rz);
      ctx.beginPath();
      ctx.arc(mx, my, r.id === state.playerId ? 5.5 : 3.8, 0, Math.PI * 2);
      ctx.fillStyle = r.color || "#ffffff";
      ctx.fill();
      if (r.id === state.playerId) {
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
      }
    }
  }

  function updateHud(g) {
    if (!g) return;
    const racers = g.racers || [];
    const me = racers.find((r) => r.id === state.playerId);

    if (me) {
      if (el.hudRankNum) el.hudRankNum.textContent = String(me.rank || 1);
      if (el.hudRankTotal) el.hudRankTotal.textContent = `/ ${racers.length}`;
      if (el.hudLap) el.hudLap.textContent = `${Math.min(g.laps, me.lap || 1)} / ${g.laps}`;

      // Sound cues on server seq increments
      if ((me.hitSeq || 0) > state.lastHitSeq) {
        state.lastHitSeq = me.hitSeq;
        playHitSound();
      }
      if ((me.boostSeq || 0) > state.lastBoostSeq) {
        state.lastBoostSeq = me.boostSeq;
        playBoostSound();
      }
      if ((me.pickupSeq || 0) > state.lastPickupSeq) {
        state.lastPickupSeq = me.pickupSeq;
        playTone(680, 0.1, "sine", 0.12);
      }

      // Item Roulette UI
      if (me.itemRolling) {
        el.hudItemBox?.classList.add("is-rolling");
        const tickIdx = Math.floor(performance.now() / 85) % ROULETTE_EMOJIS.length;
        if (el.hudItemEmoji) el.hudItemEmoji.textContent = ROULETTE_EMOJIS[tickIdx];
        if (el.hudItemName) el.hudItemName.textContent = "Trekker gjenstand...";
        el.hudItemCharges?.classList.add("hidden");
      } else if (me.item && ITEMS_META[me.item]) {
        el.hudItemBox?.classList.remove("is-rolling");
        const spec = ITEMS_META[me.item];
        if (el.hudItemEmoji) el.hudItemEmoji.textContent = spec.emoji;
        if (el.hudItemName) el.hudItemName.textContent = spec.name;
        if (el.hudItemCharges) {
          const ch = Number(me.itemCharges || 0);
          el.hudItemCharges.textContent = `×${ch}`;
          el.hudItemCharges.classList.toggle("hidden", ch <= 1);
        }
      } else {
        el.hudItemBox?.classList.remove("is-rolling");
        if (el.hudItemEmoji) el.hudItemEmoji.textContent = "—";
        if (el.hudItemName) el.hudItemName.textContent = "Ingen gjenstand";
        el.hudItemCharges?.classList.add("hidden");
      }
    }

    if (el.hudTimer) el.hudTimer.textContent = formatRaceTime(g.raceElapsed || 0);

    // Countdown banner
    if (g.status === "countdown") {
      const rem = Math.max(0, Number(g.countdownRemaining || 0));
      const num = Math.max(1, Math.ceil(rem));
      if (num !== lastCountdownNum) {
        lastCountdownNum = num;
        playTone(440, 0.14, "triangle", 0.16);
      }
      el.hudCountdown?.classList.remove("hidden");
      if (el.hudCountdown) el.hudCountdown.textContent = String(num);
    } else if (g.status === "racing" && (g.raceElapsed || 0) < 1.1) {
      if (lastCountdownNum !== 0) {
        lastCountdownNum = 0;
        playTone(880, 0.28, "triangle", 0.18);
      }
      el.hudCountdown?.classList.remove("hidden");
      if (el.hudCountdown) el.hudCountdown.textContent = "KJØR!";
    } else {
      el.hudCountdown?.classList.add("hidden");
    }

    // Event toasts
    for (const ev of (g.events || [])) {
      if (ev.seq > state.lastToastSeq) {
        state.lastToastSeq = ev.seq;
        if (ev.seq > 1) showToast(ev.text);
      }
    }

    // Speed & Drift bar
    const kmh = Math.max(0, Math.round(Math.abs(phys.speed) * 3.6));
    if (el.hudSpeedNum) el.hudSpeedNum.textContent = String(kmh);
    if (el.hudDriftFill && el.hudDriftLabel) {
      if (phys.driftDir !== 0) {
        const pct = Math.min(100, Math.round((phys.driftTime / 2.2) * 100));
        el.hudDriftFill.style.width = `${pct}%`;
        el.hudDriftFill.style.background = phys.driftTier === 3 ? "#c084fc" : (phys.driftTier === 2 ? "#f97316" : "#38bdf8");
        el.hudDriftLabel.textContent = phys.driftTier > 0 ? `MINI-TURBO NIVÅ ${phys.driftTier}!` : "Lader drift...";
      } else {
        el.hudDriftFill.style.width = "0%";
        el.hudDriftLabel.textContent = state.phoneConnected ? "MOBILRATT AKTIVT" : "SHIFT for å drifte";
      }
    }

    updatePhoneBadgeUi(state.phoneConnected);
    drawMinimap(g);
  }

  function updateNametags(g) {
    if (!renderer || !el.kkNametags || !g) return;
    const html = [];
    for (const r of (g.racers || [])) {
      if (r.id === state.playerId) continue;
      const p = renderer.projectToScreen(r.x, r.y + 2.35, r.z);
      if (!p || p.dist > 140) continue;
      html.push(
        `<div class="kk-nametag" style="left:${p.x.toFixed(1)}px;top:${p.y.toFixed(1)}px;border-color:${r.color};">${r.rank}. ${r.name}</div>`
      );
    }
    el.kkNametags.innerHTML = html.join("");
  }

  // ---------------------------------------------------------------------------
  // ANIMATION & SERVER SYNC LOOPS
  // ---------------------------------------------------------------------------
  function animationLoop(nowMs) {
    requestAnimationFrame(animationLoop);
    const dt = Math.min(0.05, Math.max(0.004, (nowMs - lastFrameMs) * 0.001));
    lastFrameMs = nowMs;

    if (!state.game || el.viewRace.classList.contains("hidden")) return;

    stepLocalPhysics(dt);
    const nowSec = nowMs * 0.001;
    const lookBack = Boolean(keys["KeyC"] || (state.phoneConnected && state.phoneInput && state.phoneInput.lookBack));
    const localPose = {
      x: phys.x,
      y: phys.y,
      z: phys.z,
      yaw: phys.yaw,
      steer: phys.steer,
      driftDir: phys.driftDir,
      driftTier: phys.driftTier,
      boostActive: nowSec < phys.localBoostUntil,
      spinActive: false,
    };

    renderer.render(state.game, state.playerId, localPose, { dt, lookBack });
    updateHud(state.game);
    updateNametags(state.game);
  }

  async function pollLobbyOrState() {
    if (!state.roomCode || state.leaving) return;
    try {
      const resp = await fetch(`/api/kartkamp/state?room=${encodeURIComponent(state.roomCode)}&player=${encodeURIComponent(state.playerId)}&track=1`);
      if (resp.status === 404) {
        state.leaving = true;
        clearInterval(state.lobbyPollTimer);
        clearInterval(state.syncTimer);
        clearTimeout(state.phonePollTimer);
        try { sessionStorage.setItem("party_just_left", state.roomCode); } catch (_) {}
        window.location.replace("/party/");
        return;
      }
      const data = await resp.json();
      if (!data.ok || state.leaving) return;
      if (typeof data.version === "number" && data.version < state.lastServerVersion) return;
      if (typeof data.version === "number") state.lastServerVersion = data.version;

      if (data.status === "lobby") {
        if (!el.viewRace.classList.contains("hidden")) {
          enterLobbyView(data);
        } else {
          renderLobby(data);
        }
      } else if (data.status === "countdown" || data.status === "racing") {
        state.game = data;
        if (el.viewRace.classList.contains("hidden")) {
          enterRaceView(data);
        }
      } else if (data.status === "finished") {
        state.game = data;
        if (el.viewRace.classList.contains("hidden")) {
          el.viewLobby.classList.add("hidden");
          el.viewRace.classList.remove("hidden");
        }
        if (el.modalFinish.classList.contains("hidden")) {
          showFinishModal(data);
        }
      }
    } catch (_) {}
  }

  async function syncRaceTelemetry() {
    if (!state.roomCode || !state.playerId || !state.game || state.leaving || state.syncInFlight) return;
    if (state.game.status !== "countdown" && state.game.status !== "racing") return;
    state.syncInFlight = true;
    try {
      const boostTrig = phys.pendingBoostNotify;
      phys.pendingBoostNotify = false;
      const resp = await fetch("/api/kartkamp/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: state.roomCode,
          playerId: state.playerId,
          x: phys.x,
          y: phys.y,
          z: phys.z,
          yaw: phys.yaw,
          speed: phys.speed,
          speedKmh: Math.round(Math.abs(phys.speed) * 3.6),
          steer: phys.steer,
          driftDir: phys.driftDir,
          driftTier: phys.driftTier,
          useItemSeq: state.useItemSeq,
          boostTriggered: boostTrig,
        }),
      });
      const data = await resp.json();
      if (!data.ok || !data.state || state.leaving) return;
      const st = data.state;
      if (typeof st.version === "number" && st.version < state.lastServerVersion) return;
      if (typeof st.version === "number") state.lastServerVersion = st.version;
      // Preserve loaded track on state object
      st.track = state.track;
      state.game = st;
      state.phoneConnected = Boolean(st.phoneConnected);
      if (st.phoneInput) state.phoneInput = st.phoneInput;

      if (st.status === "finished" && el.modalFinish.classList.contains("hidden")) {
        showFinishModal(st);
      } else if (st.status === "lobby") {
        enterLobbyView(st);
      }
    } catch (_) {
    } finally {
      state.syncInFlight = false;
    }
  }

  async function pollPhoneController() {
    if (!state.roomCode || !state.playerId) return;
    // During racing when already connected, syncRaceTelemetry already fetches phoneInput every 55ms,
    // so run extra phone poll during lobby / modal or at 30 Hz when connected in race.
    try {
      const resp = await fetch(`/api/kartkamp/controller/poll?room=${encodeURIComponent(state.roomCode)}&playerId=${encodeURIComponent(state.playerId)}`);
      const data = await resp.json();
      if (!data.ok) return;
      const wasConnected = state.phoneConnected;
      state.phoneConnected = Boolean(data.connected);
      if (data.input) state.phoneInput = data.input;
      if (wasConnected !== state.phoneConnected) {
        updatePhoneBadgeUi(state.phoneConnected);
      }
    } catch (_) {}
  }

  // ---------------------------------------------------------------------------
  // INIT & EVENT LISTENERS
  // ---------------------------------------------------------------------------
  async function init() {
    if (!state.roomCode) {
      // Create a room directly if navigated directly without room (rare fallback)
      const resp = await fetch("/api/kartkamp/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerName: state.playerName }),
      });
      const data = await resp.json();
      if (data.ok) {
        state.roomCode = data.roomCode;
        state.playerId = data.playerId;
        renderLobby(data.state);
      }
    } else if (!state.playerId) {
      const resp = await fetch("/api/kartkamp/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomCode: state.roomCode, playerName: state.playerName }),
      });
      const data = await resp.json();
      if (data.ok) {
        state.playerId = data.playerId;
        renderLobby(data.state);
      } else {
        try { sessionStorage.setItem("party_just_left", state.roomCode); } catch (_) {}
        window.location.replace("/party/");
        return;
      }
    } else {
      await pollLobbyOrState();
    }

    // Lobby controls
    el.selLaps?.addEventListener("change", () => updateSettings({ laps: Number(el.selLaps.value) }));
    el.selCcClass?.addEventListener("change", () => updateSettings({ ccClass: el.selCcClass.value }));
    el.selBotCount?.addEventListener("change", () => updateSettings({ botCount: Number(el.selBotCount.value) }));
    el.selBotDiff?.addEventListener("change", () => updateSettings({ botDifficulty: el.selBotDiff.value }));

    el.btnStartRace?.addEventListener("click", async () => {
      ensureAudio();
      const resp = await fetch("/api/kartkamp/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomCode: state.roomCode, playerId: state.playerId }),
      });
      const data = await resp.json();
      if (data.ok && data.state) {
        state.game = data.state;
        enterRaceView(data.state);
      }
    });

    const leaveToLounge = async () => {
      if (state.leaving) return;
      state.leaving = true;
      clearInterval(state.lobbyPollTimer);
      clearInterval(state.syncTimer);
      clearTimeout(state.phonePollTimer);
      const code = state.roomCode;
      const pid = state.playerId;
      try {
        if (code) sessionStorage.setItem("party_just_left", code);
      } catch (_) {}
      const leaveHref = code
        ? `/party/?room=${encodeURIComponent(code)}${pid ? `&player=${encodeURIComponent(pid)}` : ""}`
        : "/party/";
      if (code && pid) {
        await Promise.all([
          fetch("/api/kartkamp/leave", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            keepalive: true,
            body: JSON.stringify({ roomCode: code, playerId: pid }),
          }).catch(() => {}),
          fetch("/api/party/to-lounge", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            keepalive: true,
            body: JSON.stringify({ roomCode: code, playerId: pid }),
          }).catch(() => {}),
        ]);
      }
      window.location.replace(leaveHref);
    };
    el.btnLeaveLobby?.addEventListener("click", leaveToLounge);
    el.btnQuitToParty?.addEventListener("click", leaveToLounge);
    el.btnFinishLounge?.addEventListener("click", leaveToLounge);

    el.btnCopyRoom?.addEventListener("click", () => {
      navigator.clipboard?.writeText(state.roomCode).catch(() => {});
      if (el.btnCopyRoom) {
        el.btnCopyRoom.textContent = "Kopiert!";
        setTimeout(() => { el.btnCopyRoom.textContent = "Kopier"; }, 1200);
      }
    });

    // Phone pairing modal
    el.btnLobbyPhone?.addEventListener("click", openPhonePairingModal);
    el.btnOpenPhonePairSide?.addEventListener("click", openPhonePairingModal);
    el.btnRacePhone?.addEventListener("click", openPhonePairingModal);
    el.btnPausePhone?.addEventListener("click", () => {
      el.modalPause.classList.add("hidden");
      openPhonePairingModal();
    });
    el.btnClosePhoneModal?.addEventListener("click", () => el.modalPhonePair?.classList.add("hidden"));
    el.modalPhonePair?.addEventListener("click", (e) => {
      if (e.target === el.modalPhonePair) el.modalPhonePair.classList.add("hidden");
    });
    el.btnCopyPhoneUrl?.addEventListener("click", () => {
      if (el.phonePairUrl?.value) {
        navigator.clipboard?.writeText(el.phonePairUrl.value).catch(() => {});
      }
    });
    el.btnDisconnectPhone?.addEventListener("click", async () => {
      await fetch("/api/kartkamp/controller/disconnect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomCode: state.roomCode, playerId: state.playerId }),
      }).catch(() => {});
      updatePhoneBadgeUi(false);
    });

    // Race UI buttons
    el.hudItemBox?.addEventListener("click", () => { state.useItemSeq += 1; });
    el.btnSoundToggle?.addEventListener("click", () => {
      state.soundEnabled = !state.soundEnabled;
      if (el.btnSoundToggle) el.btnSoundToggle.textContent = state.soundEnabled ? "🔊" : "🔇";
      if (!state.soundEnabled) updateEngineSound(0, false);
    });
    el.btnPauseMenu?.addEventListener("click", () => {
      el.btnHostRestartLobby?.classList.toggle("hidden", !(state.game && state.game.isHost));
      el.modalPause?.classList.remove("hidden");
    });
    el.btnResumeRace?.addEventListener("click", () => el.modalPause?.classList.add("hidden"));

    const restartToLobby = async () => {
      const resp = await fetch("/api/kartkamp/restart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomCode: state.roomCode, playerId: state.playerId }),
      });
      const data = await resp.json();
      if (data.ok && data.state) {
        enterLobbyView(data.state);
      }
    };
    el.btnHostRestartLobby?.addEventListener("click", restartToLobby);
    el.btnFinishAgain?.addEventListener("click", restartToLobby);

    window.addEventListener("keydown", (e) => {
      keys[e.code] = true;
      if (e.code === "Escape" && !el.viewRace.classList.contains("hidden")) {
        el.modalPause?.classList.toggle("hidden");
      }
      if ((e.code === "Space" || e.code === "ArrowUp" || e.code === "ArrowDown") && !el.viewRace.classList.contains("hidden")) {
        e.preventDefault();
      }
    });
    window.addEventListener("keyup", (e) => {
      keys[e.code] = false;
    });

    // Loops
    state.lobbyPollTimer = setInterval(() => {
      if (state.leaving) return;
      if (!state.game || state.game.status === "lobby" || state.game.status === "countdown" || state.game.status === "finished") {
        pollLobbyOrState();
      }
    }, 550);

    state.syncTimer = setInterval(() => {
      if (state.game && (state.game.status === "racing" || state.game.status === "countdown")) {
        syncRaceTelemetry();
      }
    }, 55);

    function schedulePhonePoll() {
      const delay = state.phoneConnected ? 45 : 650;
      state.phonePollTimer = setTimeout(async () => {
        if (!state.game || state.game.status === "lobby" || state.phoneConnected) {
          await pollPhoneController();
        }
        schedulePhonePoll();
      }, delay);
    }
    schedulePhonePoll();

    requestAnimationFrame(animationLoop);
  }

  init();
})();
