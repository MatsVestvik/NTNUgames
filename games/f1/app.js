/**
 * F1 - First-Person Formula 1 & Splitscreen Client
 * 60 FPS High-Grip F1 Physics, Cockpit Wheel HUD, Dual Phone Wheel Sync & Minimap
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
    p2Id: null,
    game: null,
    track: null,
    phoneConnected: false,
    phoneInput: null,
    p2PhoneConnected: false,
    p2PhoneInput: null,
    pairingTargetId: null,
    pairingTargetName: "",
    soundEnabled: true,
    lastToastSeq: 0,
    lastHitSeq: 0,
    lastBoostSeq: 0,
    lastP2BoostSeq: 0,
    paused: false,
    syncInFlight: false,
    lastServerVersion: 0,
    leaving: false,
    phonePollTimer: null,
    syncTimer: null,
    lobbyPollTimer: null,
  };

  function createCarPhys() {
    return {
      x: 0,
      y: 0,
      z: 68,
      yaw: 1.57,
      speed: 0,
      steer: 0,
      throttle: 0,
      brake: 0,
      boostActive: false,
      trackIdx: 0,
      localBoostUntil: 0,
      pendingBoostNotify: false,
      rescueMsgUntil: 0,
    };
  }

  const phys1 = createCarPhys();
  const phys2 = createCarPhys();

  const keys = {};
  let renderer = null;
  let audioCtx = null;
  let engineOsc = null;
  let engineGain = null;
  let lastFrameMs = performance.now();
  let lastCountdownStage = -1;
  let lastTimingKey = "";
  let lastTimingAt = 0;

  const el = {
    viewLobby: document.getElementById("viewLobby"),
    viewRace: document.getElementById("viewRace"),
    lobbyRoomCode: document.getElementById("lobbyRoomCode"),
    hostBadge: document.getElementById("hostBadge"),
    trackSelector: document.getElementById("trackSelector"),
    selLaps: document.getElementById("selLaps"),
    selCcClass: document.getElementById("selCcClass"),
    selSplitscreen: document.getElementById("selSplitscreen"),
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
    btnOpenPhonePairP2: document.getElementById("btnOpenPhonePairP2"),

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
    kkHud: document.getElementById("kkHud"),
    kkMinimap: document.getElementById("kkMinimap"),
    hudSingle: document.getElementById("hudSingle"),
    hudSplit: document.getElementById("hudSplit"),
    hudWheelSingle: document.getElementById("hudWheelSingle"),
    hudWheelP1: document.getElementById("hudWheelP1"),
    hudWheelP2: document.getElementById("hudWheelP2"),
    hudRankNum: document.getElementById("hudRankNum"),
    hudRankTotal: document.getElementById("hudRankTotal"),
    hudLap: document.getElementById("hudLap"),
    hudTimer: document.getElementById("hudTimer"),
    hudP1Rank: document.getElementById("hudP1Rank"),
    hudP1Total: document.getElementById("hudP1Total"),
    hudP1Lap: document.getElementById("hudP1Lap"),
    hudP1Timer: document.getElementById("hudP1Timer"),
    hudP2Rank: document.getElementById("hudP2Rank"),
    hudP2Total: document.getElementById("hudP2Total"),
    hudP2Lap: document.getElementById("hudP2Lap"),
    hudCountdown: document.getElementById("hudCountdown"),
    hudCountdownLabel: document.getElementById("hudCountdownLabel"),
    hudTimingTower: document.getElementById("hudTimingTower"),
    hudSpeedVignette: document.getElementById("hudSpeedVignette"),
    hudMinimapLabel: document.getElementById("hudMinimapLabel"),
    hudEventToast: document.getElementById("hudEventToast"),
    btnRacePhone: document.getElementById("btnRacePhone"),
    hudPhoneState: document.getElementById("hudPhoneState"),
    btnRacePhoneP2: document.getElementById("btnRacePhoneP2"),
    hudPhoneStateP2: document.getElementById("hudPhoneStateP2"),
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
    btnFinishNext: document.getElementById("btnFinishNext"),
    finishWaitingHost: document.getElementById("finishWaitingHost"),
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
    return `${loc.protocol}//${host}${portPart}/f1/controller.html?pair=${encodeURIComponent(pairCode)}`;
  }

  function mountF1WheelHud(mountEl, accentColor = "#e10600") {
    if (!mountEl) return;
    const ledX = [44, 56, 68, 80, 92, 108, 120, 132, 144, 156, 172, 184, 196, 208, 220];
    const ledColors = [
      "#22c55e", "#22c55e", "#22c55e", "#22c55e", "#22c55e",
      "#ef4444", "#ef4444", "#ef4444", "#ef4444", "#ef4444",
      "#c084fc", "#c084fc", "#c084fc", "#c084fc", "#c084fc",
    ];
    const ledsSvg = ledX.map((cx, i) =>
      `<circle class="f1-rpm-led" data-led="${i}" cx="${cx}" cy="24" r="3.6" fill="${ledColors[i]}" color="${ledColors[i]}" />`
    ).join("");

    mountEl.innerHTML = `
      <div class="f1-wheel-shell">
        <svg class="f1-wheel-svg" viewBox="0 0 264 138" aria-hidden="true">
          <!-- Carbon Fiber F1 Yoke Body -->
          <path d="M 32 34 L 78 13 L 186 13 L 232 34 L 246 78 L 226 128 L 178 128 L 166 98 L 98 98 L 86 128 L 38 128 L 18 78 Z"
                fill="#0b0f19" stroke="#334155" stroke-width="3.2" stroke-linejoin="round" />
          <!-- Side Alcantara Grips -->
          <rect x="24" y="42" width="22" height="74" rx="10" fill="#182032" stroke="#475569" stroke-width="2" />
          <rect x="218" y="42" width="22" height="74" rx="10" fill="#182032" stroke="#475569" stroke-width="2" />
          <!-- Top Accent Stripes -->
          <rect x="38" y="34" width="26" height="4.5" rx="2.2" fill="${accentColor}" />
          <rect x="200" y="34" width="26" height="4.5" rx="2.2" fill="${accentColor}" />
          <!-- 15 Shift RPM LEDs -->
          ${ledsSvg}
          <!-- Center Telemetry OLED Display -->
          <rect x="74" y="35" width="116" height="58" rx="8" fill="#02050b" stroke="#334155" stroke-width="2" />
          <!-- Brake Bar (left inside OLED) -->
          <rect x="81" y="43" width="6" height="42" rx="2" fill="#1e293b" />
          <rect x="81" y="85" width="6" height="0" rx="2" fill="#ef4444" class="f1-bar-brake" />
          <!-- Throttle Bar (right inside OLED) -->
          <rect x="177" y="43" width="6" height="42" rx="2" fill="#1e293b" />
          <rect x="177" y="85" width="6" height="0" rx="2" fill="#22c55e" class="f1-bar-gas" />
          <!-- Gear & Speed -->
          <text x="108" y="71" text-anchor="middle" fill="#facc15" font-family="'JetBrains Mono',monospace" font-weight="800" font-size="25" class="f1-gear-txt">N</text>
          <line x1="126" y1="43" x2="126" y2="85" stroke="#1e293b" stroke-width="1.5" />
          <text x="152" y="65" text-anchor="middle" fill="#f8fafc" font-family="'JetBrains Mono',monospace" font-weight="800" font-size="20" class="f1-kmh-txt">0</text>
          <text x="152" y="79" text-anchor="middle" fill="#94a3b8" font-family="'JetBrains Mono',monospace" font-weight="700" font-size="8">KM/T</text>
          <!-- Boost Indicator Lamp -->
          <rect x="111" y="85" width="42" height="5" rx="2.5" fill="#38bdf8" class="f1-boost-lamp" />
          <!-- Rotary Dials -->
          <circle cx="59" cy="72" r="8" fill="#182032" stroke="#e10600" stroke-width="2" />
          <circle cx="205" cy="72" r="8" fill="#182032" stroke="#38bdf8" stroke-width="2" />
        </svg>
      </div>
    `;
  }

  function updateF1WheelHud(mountEl, p, maxRefSpeed) {
    if (!mountEl) return;
    const shell = mountEl.querySelector(".f1-wheel-shell");
    const gearEl = mountEl.querySelector(".f1-gear-txt");
    const kmhEl = mountEl.querySelector(".f1-kmh-txt");
    const gasBar = mountEl.querySelector(".f1-bar-gas");
    const brakeBar = mountEl.querySelector(".f1-bar-brake");
    const boostLamp = mountEl.querySelector(".f1-boost-lamp");
    const leds = mountEl.querySelectorAll(".f1-rpm-led");
    if (shell) {
      const deg = Math.max(-40, Math.min(40, (p.steer || 0) * 38));
      shell.style.transform = `rotate(${deg.toFixed(1)}deg)`;
    }
    const spdAbs = Math.abs(p.speed || 0);
    const kmh = Math.round(spdAbs * 5.2);
    if (kmhEl) kmhEl.textContent = String(kmh);
    let gear = "N";
    let rpmRatio = 0;
    if (p.speed < -0.5) {
      gear = "R";
      rpmRatio = Math.min(1, spdAbs / 14);
    } else if (kmh >= 4) {
      const ratio = Math.min(1.18, spdAbs / Math.max(20, maxRefSpeed));
      const gNum = Math.min(8, Math.max(1, Math.ceil(ratio * 7.2)));
      gear = String(gNum);
      const gearStart = (gNum - 1) / 7.2;
      const gearSpan = 1 / 7.2;
      rpmRatio = Math.min(1, Math.max(0.22, (ratio - gearStart) / gearSpan));
    }
    if (gearEl) gearEl.textContent = gear;
    const litCount = Math.round(rpmRatio * leds.length);
    leds.forEach((led, idx) => {
      led.classList.toggle("is-lit", idx < litCount);
    });
    if (gasBar) {
      const h = Math.round(Math.max(0, Math.min(1, p.throttle || 0)) * 42);
      gasBar.setAttribute("y", String(85 - h));
      gasBar.setAttribute("height", String(h));
    }
    if (brakeBar) {
      const h = Math.round(Math.max(0, Math.min(1, p.brake || 0)) * 42);
      brakeBar.setAttribute("y", String(85 - h));
      brakeBar.setAttribute("height", String(h));
    }
    if (boostLamp) {
      boostLamp.classList.toggle("is-lit", Boolean(p.boostActive));
    }
  }

  function updatePhoneBadgeUi(connected, p2Connected = state.p2PhoneConnected) {
    state.phoneConnected = Boolean(connected);
    state.p2PhoneConnected = Boolean(p2Connected);
    if (el.btnLobbyPhone) el.btnLobbyPhone.classList.toggle("is-connected", state.phoneConnected);
    if (el.phoneLobbyStatus) el.phoneLobbyStatus.textContent = state.phoneConnected ? "Mobilratt klar" : "Mobilratt";
    if (el.phoneHeroState) {
      el.phoneHeroState.textContent = state.phoneConnected ? "P1 tilkoblet" : "Ikke tilkoblet";
      el.phoneHeroState.style.color = state.phoneConnected ? "#34d399" : "#fbbf24";
    }
    if (el.btnRacePhone) el.btnRacePhone.classList.toggle("is-connected", state.phoneConnected);
    if (el.hudPhoneState) el.hudPhoneState.textContent = state.phoneConnected ? "P1 Ratt" : "P1 Mobil";
    if (el.btnRacePhoneP2) el.btnRacePhoneP2.classList.toggle("is-connected", state.p2PhoneConnected);
    if (el.hudPhoneStateP2) el.hudPhoneStateP2.textContent = state.p2PhoneConnected ? "P2 Ratt" : "P2 Mobil";
    const modalConn = (state.pairingTargetId && state.pairingTargetId === state.p2Id)
      ? state.p2PhoneConnected
      : state.phoneConnected;
    if (el.phoneModalStatus) {
      el.phoneModalStatus.textContent = modalConn ? "Tilkoblet!" : "Venter på telefon…";
      el.phoneModalStatus.style.color = modalConn ? "#34d399" : "#fbbf24";
    }
    if (el.phoneDisconnectWrap) {
      el.phoneDisconnectWrap.classList.toggle("hidden", !modalConn);
    }
  }

  async function openPhonePairingModal(targetPlayerId = null, targetPlayerName = null) {
    const pid = targetPlayerId || state.playerId;
    const pname = targetPlayerName || state.playerName || "Spiller 1";
    if (!state.roomCode || !pid || !el.modalPhonePair) return;
    state.pairingTargetId = pid;
    state.pairingTargetName = pname;
    el.modalPhonePair.classList.remove("hidden");
    if (el.phoneQrWrap) el.phoneQrWrap.textContent = "Laster QR-kode…";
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
      if (!data.ok) {
        if (el.phoneQrWrap) el.phoneQrWrap.textContent = data.error || "Kunne ikke opprette kode.";
        return;
      }
      const url = buildPhonePairUrl(data.pairCode, data.lanIp);
      if (el.phonePairCode) el.phonePairCode.textContent = data.pairCode;
      if (el.phonePairUrl) el.phonePairUrl.value = url;
      if (el.phoneQrWrap && window.NTNUGamesQR) {
        el.phoneQrWrap.innerHTML = window.NTNUGamesQR.renderSvg(url, 188);
      }
      if (pid === state.p2Id) {
        updatePhoneBadgeUi(state.phoneConnected, Boolean(data.connected));
      } else {
        updatePhoneBadgeUi(Boolean(data.connected), state.p2PhoneConnected);
      }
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
    if (el.selSplitscreen) {
      el.selSplitscreen.value = g.splitscreen ? "split" : "single";
      el.selSplitscreen.disabled = !isHost;
    }
    if (el.selBotCount) { el.selBotCount.value = String(g.botCount); el.selBotCount.disabled = !isHost; }
    if (el.selBotDiff) { el.selBotDiff.value = g.botDifficulty; el.selBotDiff.disabled = !isHost; }

    state.p2Id = g.localP2Id || null;
    el.btnOpenPhonePairP2?.classList.toggle("hidden", !(g.splitscreen && g.localP2Id));

    // Players
    const racers = g.racers || [];
    if (el.lobbyPlayerCount) el.lobbyPlayerCount.textContent = String(racers.length);
    if (el.lobbyPlayersList) {
      el.lobbyPlayersList.innerHTML = racers.map((r) => `
        <div class="kk-player-row">
          <div class="kk-player-left">
            <span class="kk-color-swatch" style="background:${r.color}"></span>
            <span>${r.name}${r.id === state.playerId ? " (Deg)" : (r.id === state.p2Id ? " (P2)" : "")}</span>
          </div>
          <div style="display:flex;gap:0.35rem;align-items:center;">
            ${r.phoneConnected ? `<span class="kk-tag-badge is-phone">Mobilratt</span>` : ""}
            ${r.isBot ? `<span class="kk-tag-badge is-bot">AI Bot</span>` : ""}
            ${r.isHost ? `<span class="kk-tag-badge">Vert</span>` : ""}
          </div>
        </div>
      `).join("");
    }

    const p2Obj = g.p2 || racers.find((r) => r.id === state.p2Id);
    updatePhoneBadgeUi(
      Boolean(g.me && g.me.phoneConnected),
      Boolean(p2Obj && p2Obj.phoneConnected)
    );
  }

  async function updateSettings(patch) {
    if (!state.roomCode || !state.playerId) return;
    try {
      const resp = await fetch("/api/f1/settings", {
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

  function resetCarPhysFromRacer(p, racer) {
    if (!racer) return;
    p.x = racer.x;
    p.y = racer.y;
    p.z = racer.z;
    p.yaw = racer.yaw;
    p.speed = 0;
    p.steer = 0;
    p.trackIdx = 0;
    p.localBoostUntil = 0;
    p.pendingBoostNotify = false;
  }

  function enterRaceView(g) {
    el.viewLobby.classList.add("hidden");
    el.viewRace.classList.remove("hidden");
    el.modalFinish.classList.add("hidden");
    if (!renderer) {
      renderer = new window.F1Renderer3D(el.kkCanvas);
    }
    if (g.track) {
      state.track = g.track;
      renderer.setTrack(g.track);
      if (el.hudMinimapLabel) el.hudMinimapLabel.textContent = g.track.name || "";
    }
    lastCountdownStage = -1;
    lastTimingKey = "";
    state.p2Id = g.localP2Id || null;
    const isSplit = Boolean(g.splitscreen && state.p2Id);
    el.hudSingle?.classList.toggle("hidden", isSplit);
    el.hudSplit?.classList.toggle("hidden", !isSplit);
    el.kkHud?.classList.toggle("is-splitscreen", isSplit);
    el.btnRacePhoneP2?.classList.toggle("hidden", !isSplit);

    const me = g.me || (g.racers || []).find((r) => r.id === state.playerId);
    if (me) {
      resetCarPhysFromRacer(phys1, me);
      state.lastHitSeq = me.hitSeq || 0;
      state.lastBoostSeq = me.boostSeq || 0;
    }
    const p2 = g.p2 || (state.p2Id ? (g.racers || []).find((r) => r.id === state.p2Id) : null);
    if (p2) {
      resetCarPhysFromRacer(phys2, p2);
      state.lastP2BoostSeq = p2.boostSeq || 0;
    }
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
      el.finishTitle.textContent = me && me.rank === 1 ? "1. plass – Seier!" : `Løpet er ferdig (${me ? me.rank + ". plass" : ""})`;
    }
    if (el.finishSub) {
      el.finishSub.textContent = state.track ? `${state.track.name} • ${g.ccClass}` : g.ccClass;
    }
    if (el.finishStandings) {
      const sorted = [...racers].sort((a, b) => (a.rank || 99) - (b.rank || 99));
      const winTime = sorted[0] && sorted[0].finishTime != null ? Number(sorted[0].finishTime) : null;
      el.finishStandings.innerHTML = sorted.map((r) => {
        const rankCls = r.rank === 1 ? "rank-1" : r.rank === 2 ? "rank-2" : r.rank === 3 ? "rank-3" : "";
        let timeText = "Fullført";
        if (r.finishTime != null) {
          if (r.rank === 1 || winTime == null) {
            timeText = `${formatRaceTime(r.finishTime)} • Vinner`;
          } else {
            const diff = Math.max(0, Number(r.finishTime) - winTime);
            timeText = `${formatRaceTime(r.finishTime)} (+${diff.toFixed(1)}s)`;
          }
        }
        return `
        <div class="kk-podium-row ${rankCls} ${r.id === state.playerId ? "is-me" : ""}">
          <div style="display:flex;align-items:center;gap:0.65rem;">
            <strong style="width:28px;font-family:'JetBrains Mono',monospace;color:#facc15;">P${r.rank}</strong>
            <span class="kk-color-swatch" style="background:${r.color}"></span>
            <strong>${r.name}${r.id === state.playerId ? " (Deg)" : ""}</strong>
            ${r.isBot ? `<span class="kk-tag-badge is-bot">Bot</span>` : ""}
          </div>
          <span style="font-family:'JetBrains Mono',monospace;font-variant-numeric:tabular-nums;font-weight:700;font-size:0.84rem;color:#bae6fd;">
            ${timeText}
          </span>
        </div>
      `;
      }).join("");
    }
    el.btnFinishNext?.classList.toggle("hidden", !g.isHost);
    el.finishWaitingHost?.classList.toggle("hidden", Boolean(g.isHost));
  }

  // ---------------------------------------------------------------------------
  // 60 FPS LOCAL F1 PHYSICS (SINGLE & SPLITSCREEN)
  // ---------------------------------------------------------------------------
  function readPlayerInput(slot, isSplitscreen) {
    let kbThrottle = 0;
    let kbBrake = 0;
    let kbSteer = 0;
    let kbLookBack = false;

    if (slot === 1) {
      kbThrottle = (keys["KeyW"] || (!isSplitscreen && keys["ArrowUp"])) ? 1 : 0;
      kbBrake = (keys["KeyS"] || (!isSplitscreen && keys["ArrowDown"])) ? 1 : 0;
      const right = Boolean(keys["KeyD"] || (!isSplitscreen && keys["ArrowRight"]));
      const left = Boolean(keys["KeyA"] || (!isSplitscreen && keys["ArrowLeft"]));
      kbSteer = (right ? 1 : 0) - (left ? 1 : 0);
      kbLookBack = Boolean(keys["KeyC"]);
    } else {
      kbThrottle = keys["ArrowUp"] ? 1 : 0;
      kbBrake = keys["ArrowDown"] ? 1 : 0;
      kbSteer = (keys["ArrowRight"] ? 1 : 0) - (keys["ArrowLeft"] ? 1 : 0);
      kbLookBack = Boolean(keys["KeyM"] || keys["Enter"] || keys["Numpad0"]);
    }

    const phoneConn = slot === 1 ? state.phoneConnected : state.p2PhoneConnected;
    const phoneIn = slot === 1 ? state.phoneInput : state.p2PhoneInput;
    let phThrottle = 0, phBrake = 0, phSteer = 0, phLookBack = false;
    if (phoneConn && phoneIn) {
      phThrottle = Number(phoneIn.throttle || 0);
      phBrake = Number(phoneIn.brake || 0);
      phSteer = Number(phoneIn.steer || 0);
      phLookBack = Boolean(phoneIn.lookBack);
    }

    return {
      throttle: Math.max(kbThrottle, phThrottle),
      brake: Math.max(kbBrake, phBrake),
      steerIn: Math.max(-1, Math.min(1, Math.abs(kbSteer) > Math.abs(phSteer) ? kbSteer : phSteer)),
      lookBack: kbLookBack || phLookBack,
    };
  }

  function stepCarPhysics(phys, g, meServer, otherId, otherPhys, track, dt, nowSec, input) {
    if (g.status === "finished") {
      phys.speed *= Math.exp(-3.2 * dt);
      phys.x += Math.sin(phys.yaw) * phys.speed * dt;
      phys.z += Math.cos(phys.yaw) * phys.speed * dt;
      const proj = projectPointLocal(track, phys.x, phys.z, phys.trackIdx);
      phys.trackIdx = proj.idx;
      phys.y = proj.y;
      return;
    }

    if (g.status !== "racing") {
      return;
    }

    if (meServer && meServer.finished) {
      phys.speed *= Math.exp(-2.4 * dt);
      phys.x += Math.sin(phys.yaw) * phys.speed * dt;
      phys.z += Math.cos(phys.yaw) * phys.speed * dt;
      const proj = projectPointLocal(track, phys.x, phys.z, phys.trackIdx);
      phys.trackIdx = proj.idx;
      phys.y = proj.y;
      return;
    }

    const { throttle, brake, steerIn } = input;
    const serverBoost = Boolean(meServer && meServer.boostActive);
    const localBoost = nowSec < phys.localBoostUntil;
    const isBoosting = serverBoost || localBoost;
    phys.throttle = throttle;
    phys.brake = brake;
    phys.boostActive = isBoosting;

    const ccMax = (g.ccSpec && g.ccSpec.baseMaxSpeed) ? g.ccSpec.baseMaxSpeed : 45.0;
    const maxFwd = isBoosting ? ccMax * 1.28 : ccMax;
    const grip = track.grip || 1.0;

    // Crisp F1 steering response
    phys.steer += (steerIn - phys.steer) * (1 - Math.exp(-16 * dt));

    const speedTurnFactor = Math.min(1.0, Math.abs(phys.speed) / 8.0);
    const revSign = phys.speed < -0.5 ? -1 : 1;
    const turnRate = -steerIn * (2.32 * (0.90 + 0.10 * grip)) * speedTurnFactor * revSign;
    phys.yaw += turnRate * dt;

    // High-grip F1 acceleration (gradual diminishing curve up to higher top speed) & carbon-ceramic braking
    if (isBoosting) {
      phys.speed += (maxFwd - phys.speed) * (1 - Math.exp(-4.5 * dt));
    } else if (throttle > 0.05) {
      const speedFrac = Math.max(0, Math.min(1, phys.speed / Math.max(1, maxFwd)));
      const taper = Math.pow(1 - speedFrac, 1.85);
      const baseLaunchAccel = (24.0 + 6.0 * grip) * throttle;
      const minTopAccel = 1.6 * throttle;
      const accel = minTopAccel + (baseLaunchAccel - minTopAccel) * taper;
      phys.speed = Math.min(maxFwd, phys.speed + accel * dt);
    } else if (brake > 0.05) {
      if (phys.speed > 1.0) {
        phys.speed = Math.max(0, phys.speed - 62.0 * brake * dt);
      } else {
        phys.speed = Math.max(-15.0, phys.speed - 24.0 * brake * dt);
      }
    } else {
      phys.speed *= Math.exp(-(1.35 * grip) * dt);
    }

    // Sharp cornering speed scrub (tires scrub lateral energy in hard turns)
    if (phys.speed > 6.0 && Math.abs(phys.steer) > 0.18) {
      const turnIntensity = Math.min(1.0, (Math.abs(phys.steer) - 0.18) / 0.82);
      const spdFrac = Math.min(1.25, phys.speed / Math.max(1, ccMax));
      const cornerDrag = (turnIntensity * turnIntensity) * (0.62 + 0.55 * spdFrac) * (1.12 - 0.12 * grip);
      const boostRelief = isBoosting ? 0.45 : 1.0;
      phys.speed = Math.max(6.0, phys.speed * Math.exp(-cornerDrag * boostRelief * dt));
    }

    phys.x += Math.sin(phys.yaw) * phys.speed * dt;
    phys.z += Math.cos(phys.yaw) * phys.speed * dt;

    // Track projection, offroad, guardrails & Rainbow rescue
    const proj = projectPointLocal(track, phys.x, phys.z, phys.trackIdx);
    phys.trackIdx = proj.idx;
    phys.y = proj.y;
    const halfW = proj.width * 0.5;
    const absLat = Math.abs(proj.lat);

    if (absLat > halfW * 0.96 && !isBoosting) {
      const slowCap = maxFwd * (track.offroadSlowdown || 0.68);
      if (phys.speed > slowCap) {
        phys.speed = Math.max(slowCap, phys.speed - 40.0 * dt);
      }
    }

    if (track.hasGuardrails) {
      const wallLimit = halfW + 0.75;
      if (absLat > wallLimit) {
        const clamped = Math.sign(proj.lat) * wallLimit;
        phys.x += proj.nx * (clamped - proj.lat);
        phys.z += proj.nz * (clamped - proj.lat);
        phys.speed *= 0.90;
        const trackYaw = Math.atan2(proj.tx, proj.tz);
        let diff = trackYaw - phys.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        phys.yaw += diff * 0.28;
      }
    } else if (absLat > halfW + 2.6) {
      phys.x = track.points[proj.idx].x;
      phys.z = track.points[proj.idx].z;
      phys.y = track.points[proj.idx].y + 0.5;
      phys.yaw = Math.atan2(proj.tx, proj.tz);
      phys.speed = 8.0;
      playHitSound();
      showToast("Reddet tilbake på Regnbueveien!");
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

    // Soft F1 wheel-to-wheel bump
    const myId = meServer ? meServer.id : null;
    for (const r of (g.racers || [])) {
      if (r.id === myId) continue;
      const rx = (otherId && r.id === otherId && otherPhys) ? otherPhys.x : r.x;
      const rz = (otherId && r.id === otherId && otherPhys) ? otherPhys.z : r.z;
      const dx = phys.x - rx;
      const dz = phys.z - rz;
      const d = Math.hypot(dx, dz);
      if (d > 0.05 && d < 2.2) {
        const push = (2.2 - d) * 0.55;
        phys.x += (dx / d) * push;
        phys.z += (dz / d) * push;
      }
    }
  }

  function stepLocalPhysics(dt) {
    const g = state.game;
    const track = state.track;
    if (!g || !track) return;

    const nowSec = performance.now() * 0.001;
    const isSplit = Boolean(g.splitscreen && state.p2Id);
    const racers = g.racers || [];
    const me1 = racers.find((r) => r.id === state.playerId);
    const me2 = isSplit ? racers.find((r) => r.id === state.p2Id) : null;

    const in1 = readPlayerInput(1, isSplit);
    stepCarPhysics(phys1, g, me1, state.p2Id, isSplit ? phys2 : null, track, dt, nowSec, in1);

    if (isSplit && me2) {
      const in2 = readPlayerInput(2, true);
      stepCarPhysics(phys2, g, me2, state.playerId, phys1, track, dt, nowSec, in2);
    }

    const engineActive = g.status === "racing" && (!me1 || !me1.finished || (isSplit && (!me2 || !me2.finished)));
    const maxEngSpd = isSplit
      ? Math.max(Math.abs(phys1.speed), Math.abs(phys2.speed))
      : Math.abs(phys1.speed);
    updateEngineSound(maxEngSpd, engineActive);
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
    // Outer track border
    ctx.strokeStyle = "rgba(15, 23, 42, 0.9)";
    ctx.lineWidth = 10;
    ctx.beginPath();
    pts.forEach((p, i) => {
      const [mx, my] = toMm(p.x, p.z);
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    });
    ctx.closePath();
    ctx.stroke();

    // Inner asphalt surface
    ctx.strokeStyle = "rgba(148, 163, 184, 0.62)";
    ctx.lineWidth = 5.5;
    ctx.stroke();

    // Checkered start/finish marker
    const [sx, sy] = toMm(pts[0].x, pts[0].z);
    ctx.fillStyle = "#e10600";
    ctx.fillRect(sx - 4, sy - 4, 8, 8);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(sx - 4, sy - 4, 4, 4);
    ctx.fillRect(sx, sy, 4, 4);

    // Racers dots
    const isSplit = Boolean(g.splitscreen && state.p2Id);
    for (const r of (g.racers || [])) {
      let rx = r.x, rz = r.z;
      const isMe = r.id === state.playerId;
      const isP2 = isSplit && r.id === state.p2Id;
      if (isMe) { rx = phys1.x; rz = phys1.z; }
      else if (isP2) { rx = phys2.x; rz = phys2.z; }
      const [mx, my] = toMm(rx, rz);
      if (isMe || isP2) {
        ctx.beginPath();
        ctx.arc(mx, my, 8.5, 0, Math.PI * 2);
        ctx.fillStyle = isMe ? "rgba(250, 204, 21, 0.28)" : "rgba(56, 189, 248, 0.28)";
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(mx, my, (isMe || isP2) ? 5.2 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = r.color || "#ffffff";
      ctx.fill();
      if (isMe || isP2) {
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
      }
    }
  }

  function updateHud(g) {
    if (!g) return;
    const racers = g.racers || [];
    const isSplit = Boolean(g.splitscreen && state.p2Id);
    const me = racers.find((r) => r.id === state.playerId);
    const p2 = isSplit ? racers.find((r) => r.id === state.p2Id) : null;
    const ccMax = (g.ccSpec && g.ccSpec.baseMaxSpeed) ? g.ccSpec.baseMaxSpeed : 45.0;

    if (me) {
      if (el.hudRankNum) el.hudRankNum.textContent = String(me.rank || 1);
      if (el.hudRankTotal) el.hudRankTotal.textContent = `/ ${racers.length}`;
      if (el.hudLap) el.hudLap.textContent = `${Math.min(g.laps, me.lap || 1)} / ${g.laps}`;

      if (el.hudP1Rank) el.hudP1Rank.textContent = `${me.rank || 1}.`;
      if (el.hudP1Total) el.hudP1Total.textContent = `/ ${racers.length}`;
      if (el.hudP1Lap) el.hudP1Lap.textContent = `${Math.min(g.laps, me.lap || 1)} / ${g.laps}`;

      if ((me.hitSeq || 0) > state.lastHitSeq) {
        state.lastHitSeq = me.hitSeq;
        playHitSound();
      }
      if ((me.boostSeq || 0) > state.lastBoostSeq) {
        state.lastBoostSeq = me.boostSeq;
        playBoostSound();
      }
    }

    if (p2) {
      if (el.hudP2Rank) el.hudP2Rank.textContent = `${p2.rank || 2}.`;
      if (el.hudP2Total) el.hudP2Total.textContent = `/ ${racers.length}`;
      if (el.hudP2Lap) el.hudP2Lap.textContent = `${Math.min(g.laps, p2.lap || 1)} / ${g.laps}`;
      if ((p2.boostSeq || 0) > state.lastP2BoostSeq) {
        state.lastP2BoostSeq = p2.boostSeq;
        playBoostSound();
      }
    }

    const timerText = formatRaceTime(g.raceElapsed || 0);
    if (el.hudTimer) el.hudTimer.textContent = timerText;
    if (el.hudP1Timer) el.hudP1Timer.textContent = timerText;

    // F1 5-Red-Lights Starting Gantry
    if (g.status === "countdown") {
      const rem = Math.max(0, Number(g.countdownRemaining || 0));
      const litPods = rem > 2.0 ? 2 : rem > 1.0 ? 4 : 5;
      if (litPods !== lastCountdownStage) {
        lastCountdownStage = litPods;
        playTone(440, 0.14, "triangle", 0.16);
      }
      el.hudCountdown?.classList.remove("hidden", "is-go");
      el.hudCountdown?.querySelectorAll(".f1-start-pod").forEach((pod, idx) => {
        pod.classList.toggle("is-lit", idx < litPods);
      });
      if (el.hudCountdownLabel) el.hudCountdownLabel.textContent = "KLAR";
    } else if (g.status === "racing" && (g.raceElapsed || 0) < 1.1) {
      if (lastCountdownStage !== 99) {
        lastCountdownStage = 99;
        playTone(880, 0.28, "triangle", 0.18);
      }
      el.hudCountdown?.classList.remove("hidden");
      el.hudCountdown?.classList.add("is-go");
      el.hudCountdown?.querySelectorAll(".f1-start-pod").forEach((pod) => pod.classList.remove("is-lit"));
      if (el.hudCountdownLabel) el.hudCountdownLabel.textContent = "KJØR!";
    } else {
      el.hudCountdown?.classList.add("hidden");
      el.hudCountdown?.classList.remove("is-go");
    }

    // Live F1 Broadcast Timing Tower (singleplayer, throttled ~120ms)
    if (!isSplit && el.hudTimingTower) {
      const nowPerf = performance.now();
      if (nowPerf - lastTimingAt >= 120) {
        lastTimingAt = nowPerf;
        const sorted = [...racers].sort((a, b) => (a.rank || 99) - (b.rank || 99));
        const leader = sorted[0];
        const rows = sorted.slice(0, 8).map((r, i) => {
          let gapText = "LEDER";
          if (i > 0 && leader) {
            if (r.finished && leader.finishTime != null && r.finishTime != null) {
              gapText = `+${Math.max(0, Number(r.finishTime) - Number(leader.finishTime)).toFixed(1)}s`;
            } else {
              const distGap = Math.max(0, Number(leader.trackProgress || 0) - Number(r.trackProgress || 0));
              const secGap = distGap / Math.max(25, ccMax);
              gapText = `+${secGap.toFixed(1)}s`;
            }
          }
          return `<div class="f1-tt-row ${r.id === state.playerId ? "is-me" : ""}">
            <span class="f1-tt-pos">${r.rank || (i + 1)}</span>
            <span class="f1-tt-bar" style="background:${r.color || "#94a3b8"}"></span>
            <span class="f1-tt-name">${r.name || "Kjører"}</span>
            <span class="f1-tt-gap ${i === 0 ? "is-leader" : ""}">${gapText}</span>
          </div>`;
        }).join("");
        const towerHtml = `<div class="f1-tt-head"><span>LIVE</span><span>${g.ccClass ? g.ccClass.toUpperCase() : "F1"}</span></div>${rows}`;
        if (towerHtml !== lastTimingKey) {
          lastTimingKey = towerHtml;
          el.hudTimingTower.innerHTML = towerHtml;
        }
      }
    }

    // Dynamic speed / boost vignette
    if (el.hudSpeedVignette) {
      const refPhys = isSplit ? (phys1.boostActive ? phys1 : phys2.boostActive ? phys2 : phys1) : phys1;
      const spdRatio = Math.max(0, Math.min(1.2, Math.abs(refPhys.speed || 0) / Math.max(20, ccMax)));
      const vigOpacity = refPhys.boostActive
        ? 0.9
        : spdRatio > 0.72
          ? Math.min(0.65, (spdRatio - 0.72) * 1.45)
          : 0;
      el.hudSpeedVignette.classList.toggle("is-boost", Boolean(refPhys.boostActive));
      el.hudSpeedVignette.style.opacity = vigOpacity.toFixed(2);
    }

    // Event toasts
    for (const ev of (g.events || [])) {
      if (ev.seq > state.lastToastSeq) {
        state.lastToastSeq = ev.seq;
        if (ev.seq > 1) showToast(ev.text);
      }
    }

    // F1 Cockpit Steering Wheels + Gear + RPM LEDs + Speed
    if (isSplit) {
      updateF1WheelHud(el.hudWheelP1, phys1, ccMax);
      updateF1WheelHud(el.hudWheelP2, phys2, ccMax);
    } else {
      updateF1WheelHud(el.hudWheelSingle, phys1, ccMax);
    }

    updatePhoneBadgeUi(state.phoneConnected, state.p2PhoneConnected);
    drawMinimap(g);
  }

  function updateNametags(g, views) {
    if (!renderer || !el.kkNametags || !g) return;
    const html = [];
    for (let vi = 0; vi < views.length; vi++) {
      const viewerId = views[vi].playerId;
      for (const r of (g.racers || [])) {
        if (r.id === viewerId) continue;
        let rx = r.x, ry = r.y, rz = r.z;
        if (r.id === state.playerId) { rx = phys1.x; ry = phys1.y; rz = phys1.z; }
        else if (r.id === state.p2Id) { rx = phys2.x; ry = phys2.y; rz = phys2.z; }
        const p = renderer.projectWorldToScreen(rx, ry + 1.85, rz, vi);
        if (!p || p.dist > 140) continue;
        html.push(
          `<div class="kk-nametag" style="left:${p.x.toFixed(1)}px;top:${p.y.toFixed(1)}px;border-color:${r.color};">${r.rank}. ${r.name}</div>`
        );
      }
    }
    el.kkNametags.innerHTML = html.join("");
  }

  // ---------------------------------------------------------------------------
  // ANIMATION & SERVER SYNC LOOPS
  // ---------------------------------------------------------------------------
  function buildLocalPose(p, nowSec) {
    return {
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      speed: p.speed,
      steer: p.steer,
      boostActive: nowSec < p.localBoostUntil,
    };
  }

  function animationLoop(nowMs) {
    requestAnimationFrame(animationLoop);
    const dt = Math.min(0.05, Math.max(0.004, (nowMs - lastFrameMs) * 0.001));
    lastFrameMs = nowMs;

    if (!state.game || el.viewRace.classList.contains("hidden")) return;

    stepLocalPhysics(dt);
    const nowSec = nowMs * 0.001;
    const isSplit = Boolean(state.game.splitscreen && state.p2Id);
    const lookBack1 = Boolean(keys["KeyC"] || (state.phoneConnected && state.phoneInput && state.phoneInput.lookBack));
    const views = [
      { playerId: state.playerId, localPose: buildLocalPose(phys1, nowSec), lookBack: lookBack1 },
    ];
    if (isSplit) {
      const lookBack2 = Boolean(
        keys["KeyM"] || keys["Enter"] || keys["Numpad0"]
        || (state.p2PhoneConnected && state.p2PhoneInput && state.p2PhoneInput.lookBack)
      );
      views.push({
        playerId: state.p2Id,
        localPose: buildLocalPose(phys2, nowSec),
        lookBack: lookBack2,
      });
    }

    renderer.render(state.game, views, { dt });
    updateHud(state.game);
    updateNametags(state.game, views);
  }

  async function pollLobbyOrState() {
    if (!state.roomCode || state.leaving) return;
    try {
      const resp = await fetch(`/api/f1/state?room=${encodeURIComponent(state.roomCode)}&player=${encodeURIComponent(state.playerId)}&track=1`);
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

      if (data.returnedToLounge || data.status === "returned") {
        redirectToPartyLounge();
        return;
      }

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
        } else {
          el.btnFinishNext?.classList.toggle("hidden", !data.isHost);
          el.finishWaitingHost?.classList.toggle("hidden", Boolean(data.isHost));
        }
      }
    } catch (_) {}
  }

  async function syncRaceTelemetry() {
    if (!state.roomCode || !state.playerId || !state.game || state.leaving || state.syncInFlight) return;
    if (state.game.status !== "countdown" && state.game.status !== "racing") return;
    state.syncInFlight = true;
    try {
      const boostTrig1 = phys1.pendingBoostNotify;
      phys1.pendingBoostNotify = false;
      const bodyPayload = {
        roomCode: state.roomCode,
        playerId: state.playerId,
        x: phys1.x,
        y: phys1.y,
        z: phys1.z,
        yaw: phys1.yaw,
        speed: phys1.speed,
        speedKmh: Math.round(Math.abs(phys1.speed) * 5.2),
        steer: phys1.steer,
        boostTriggered: boostTrig1,
      };
      if (state.game.splitscreen && state.p2Id) {
        const boostTrig2 = phys2.pendingBoostNotify;
        phys2.pendingBoostNotify = false;
        bodyPayload.p2 = {
          x: phys2.x,
          y: phys2.y,
          z: phys2.z,
          yaw: phys2.yaw,
          speed: phys2.speed,
          speedKmh: Math.round(Math.abs(phys2.speed) * 5.2),
          steer: phys2.steer,
          boostTriggered: boostTrig2,
        };
      }
      const resp = await fetch("/api/f1/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload),
      });
      const data = await resp.json();
      if (!data.ok || !data.state || state.leaving) return;
      const st = data.state;
      if (typeof st.version === "number" && st.version < state.lastServerVersion) return;
      if (typeof st.version === "number") state.lastServerVersion = st.version;
      // Preserve loaded track on state object
      st.track = state.track;
      state.game = st;
      state.p2Id = st.localP2Id || state.p2Id;
      state.phoneConnected = Boolean(st.phoneConnected);
      if (st.phoneInput) state.phoneInput = st.phoneInput;
      state.p2PhoneConnected = Boolean(st.p2PhoneConnected);
      if (st.p2PhoneInput) state.p2PhoneInput = st.p2PhoneInput;

      if (st.returnedToLounge || st.status === "returned") {
        redirectToPartyLounge();
        return;
      }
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
    try {
      const reqs = [
        fetch(`/api/f1/controller/poll?room=${encodeURIComponent(state.roomCode)}&playerId=${encodeURIComponent(state.playerId)}`)
          .then((r) => r.json())
          .catch(() => null),
      ];
      if (state.game && state.game.splitscreen && state.p2Id) {
        reqs.push(
          fetch(`/api/f1/controller/poll?room=${encodeURIComponent(state.roomCode)}&playerId=${encodeURIComponent(state.p2Id)}`)
            .then((r) => r.json())
            .catch(() => null)
        );
      }
      const [d1, d2] = await Promise.all(reqs);
      let changed = false;
      if (d1 && d1.ok) {
        if (state.phoneConnected !== Boolean(d1.connected)) changed = true;
        state.phoneConnected = Boolean(d1.connected);
        if (d1.input) state.phoneInput = d1.input;
      }
      if (d2 && d2.ok) {
        if (state.p2PhoneConnected !== Boolean(d2.connected)) changed = true;
        state.p2PhoneConnected = Boolean(d2.connected);
        if (d2.input) state.p2PhoneInput = d2.input;
      }
      if (changed) {
        updatePhoneBadgeUi(state.phoneConnected, state.p2PhoneConnected);
      }
    } catch (_) {}
  }

  // ---------------------------------------------------------------------------
  // INIT & EVENT LISTENERS
  // ---------------------------------------------------------------------------
  async function init() {
    if (!state.roomCode) {
      // Create a room directly if navigated directly without room (rare fallback)
      const resp = await fetch("/api/f1/create", {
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
      const resp = await fetch("/api/f1/join", {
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

    mountF1WheelHud(el.hudWheelSingle, "#ef4444");
    mountF1WheelHud(el.hudWheelP1, "#ef4444");
    mountF1WheelHud(el.hudWheelP2, "#38bdf8");

    // Lobby controls
    el.selLaps?.addEventListener("change", () => updateSettings({ laps: Number(el.selLaps.value) }));
    el.selCcClass?.addEventListener("change", () => updateSettings({ ccClass: el.selCcClass.value }));
    el.selSplitscreen?.addEventListener("change", () => updateSettings({ splitscreen: el.selSplitscreen.value === "split" }));
    el.selBotCount?.addEventListener("change", () => updateSettings({ botCount: Number(el.selBotCount.value) }));
    el.selBotDiff?.addEventListener("change", () => updateSettings({ botDifficulty: el.selBotDiff.value }));

    el.btnStartRace?.addEventListener("click", async () => {
      ensureAudio();
      const resp = await fetch("/api/f1/start", {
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

    function redirectToPartyLounge() {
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
      window.location.replace(leaveHref);
    }

    const leaveToLounge = async () => {
      if (state.leaving) return;
      const code = state.roomCode;
      const pid = state.playerId;
      if (code && pid) {
        await Promise.all([
          fetch("/api/f1/leave", {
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
      redirectToPartyLounge();
    };
    el.btnLeaveLobby?.addEventListener("click", leaveToLounge);
    el.btnQuitToParty?.addEventListener("click", leaveToLounge);
    el.btnFinishNext?.addEventListener("click", async () => {
      if (!state.game?.isHost || state.leaving) return;
      el.btnFinishNext.disabled = true;
      try {
        await fetch("/api/f1/return-to-lounge", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ roomCode: state.roomCode, playerId: state.playerId }),
        });
      } catch (_) {}
      redirectToPartyLounge();
    });

    el.btnCopyRoom?.addEventListener("click", () => {
      navigator.clipboard?.writeText(state.roomCode).catch(() => {});
      if (el.btnCopyRoom) {
        el.btnCopyRoom.textContent = "Kopiert!";
        setTimeout(() => { el.btnCopyRoom.textContent = "Kopier"; }, 1200);
      }
    });

    // Phone pairing modal
    const openP1Modal = () => openPhonePairingModal(state.playerId, state.playerName || "Spiller 1");
    const openP2Modal = () => {
      if (state.p2Id) openPhonePairingModal(state.p2Id, "Spiller 2");
    };
    el.btnLobbyPhone?.addEventListener("click", openP1Modal);
    el.btnOpenPhonePairSide?.addEventListener("click", openP1Modal);
    el.btnOpenPhonePairP2?.addEventListener("click", openP2Modal);
    el.btnRacePhone?.addEventListener("click", openP1Modal);
    el.btnRacePhoneP2?.addEventListener("click", openP2Modal);
    el.btnPausePhone?.addEventListener("click", () => {
      el.modalPause.classList.add("hidden");
      openP1Modal();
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
      const targetPid = state.pairingTargetId || state.playerId;
      await fetch("/api/f1/controller/disconnect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomCode: state.roomCode, playerId: targetPid }),
      }).catch(() => {});
      if (targetPid === state.p2Id) {
        updatePhoneBadgeUi(state.phoneConnected, false);
      } else {
        updatePhoneBadgeUi(false, state.p2PhoneConnected);
      }
    });

    // Race UI buttons
    el.btnSoundToggle?.addEventListener("click", () => {
      state.soundEnabled = !state.soundEnabled;
      if (el.btnSoundToggle) el.btnSoundToggle.textContent = state.soundEnabled ? "Lyd: På" : "Lyd: Av";
      if (!state.soundEnabled) updateEngineSound(0, false);
    });
    el.btnPauseMenu?.addEventListener("click", () => {
      el.btnHostRestartLobby?.classList.toggle("hidden", !(state.game && state.game.isHost));
      el.modalPause?.classList.remove("hidden");
    });
    el.btnResumeRace?.addEventListener("click", () => el.modalPause?.classList.add("hidden"));

    const restartToLobby = async () => {
      const resp = await fetch("/api/f1/restart", {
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
      const anyPhone = state.phoneConnected || state.p2PhoneConnected;
      const delay = anyPhone ? 45 : 650;
      state.phonePollTimer = setTimeout(async () => {
        if (!state.game || state.game.status === "lobby" || anyPhone) {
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
