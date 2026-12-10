/**
 * Blokkskudd 3D – Phone Remote Controller Client
 * Supports multi-touch floating stick, aim touch-pad, action buttons,
 * optional gyroscope aiming, and real-time HUD / haptic feedback.
 */
(function () {
  "use strict";

  const SENS_STORAGE = "blokkskudd_ctrl_prefs_v1";

  function loadSens() {
    try {
      const p = JSON.parse(localStorage.getItem(SENS_STORAGE) || "{}");
      return {
        touch: Math.max(0.4, Math.min(2.5, Number(p.touch) || 1.0)),
        gyro: Math.max(0.4, Math.min(2.5, Number(p.gyro) || 1.0)),
      };
    } catch (_) {
      return { touch: 1.0, gyro: 1.0 };
    }
  }

  function saveSens(s) {
    try { localStorage.setItem(SENS_STORAGE, JSON.stringify(s)); } catch (_) {}
  }

  const sens = loadSens();

  const state = {
    controllerToken: null,
    sessionId: null,
    roomCode: null,
    playerId: null,
    playerName: null,

    seq: 0,
    moveX: 0,
    moveZ: 0,
    totalYaw: 0,
    totalPitch: 0,
    fire: false,
    ads: false,
    jump: false,
    crouch: false,
    reloadSeq: 0,

    // Multi-touch trackers
    stickTouchId: null,
    stickOriginX: 0,
    stickOriginY: 0,
    aimTouchId: null,
    aimLastX: 0,
    aimLastY: 0,
    btnTouches: {}, // touchId -> actName

    // Gyroscope
    gyroEnabled: false,
    lastAlpha: null,
    lastBeta: null,
    lastGamma: null,

    // Sync & haptic seq trackers
    lastHud: null,
    lastDamageSeq: 0,
    lastHitSeq: 0,
    lastHeadshotSeq: 0,
    sending: false,
    lastSentAt: 0,
    sendTimer: null,
    rotateDismissed: false,
  };

  const el = {
    viewPair: document.getElementById("viewPair"),
    viewGamepad: document.getElementById("viewGamepad"),
    formPairCode: document.getElementById("formPairCode"),
    inputPairCode: document.getElementById("inputPairCode"),
    formRoomLookup: document.getElementById("formRoomLookup"),
    inputRoomCode: document.getElementById("inputRoomCode"),
    roomPlayersWrap: document.getElementById("roomPlayersWrap"),
    roomPlayersList: document.getElementById("roomPlayersList"),
    pairError: document.getElementById("pairError"),

    hudConnDot: document.getElementById("hudConnDot"),
    hudPlayerName: document.getElementById("hudPlayerName"),
    hudLocation: document.getElementById("hudLocation"),
    hudHpText: document.getElementById("hudHpText"),
    hudHpFill: document.getElementById("hudHpFill"),
    hudWeaponPill: document.getElementById("hudWeaponPill"),
    lblReloadAmmo: document.getElementById("lblReloadAmmo"),

    btnGyro: document.getElementById("btnGyro"),
    btnSensMenu: document.getElementById("btnSensMenu"),
    btnDisconnect: document.getElementById("btnDisconnect"),
    sensDrawer: document.getElementById("sensDrawer"),
    valTouchSens: document.getElementById("valTouchSens"),
    rangeTouchSens: document.getElementById("rangeTouchSens"),
    valGyroSens: document.getElementById("valGyroSens"),
    rangeGyroSens: document.getElementById("rangeGyroSens"),

    moveZone: document.getElementById("moveZone"),
    stickBase: document.getElementById("stickBase"),
    stickKnob: document.getElementById("stickKnob"),
    aimZone: document.getElementById("aimZone"),
    btnActReload: document.getElementById("btnActReload"),
    damageFlash: document.getElementById("damageFlash"),
    rotateBanner: document.getElementById("rotateBanner"),
    btnDismissRotate: document.getElementById("btnDismissRotate"),
  };

  function vibrate(pattern) {
    try {
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch (_) {}
  }

  function showPairError(msg) {
    el.pairError.textContent = msg;
    el.pairError.classList.remove("hidden");
  }

  function clearPairError() {
    el.pairError.classList.add("hidden");
  }

  function esc(str) {
    return String(str || "").replace(/[&<>"']/g, (m) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
    }[m]));
  }

  // ---------------- Pairing ----------------
  async function performPair(payload) {
    clearPairError();
    try {
      const resp = await fetch("/api/blokkskudd/controller/pair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!data.ok) {
        showPairError(data.error || "Kunne ikke koble til.");
        return;
      }
      enterGamepad(data);
    } catch (_) {
      showPairError("Nettverksfeil mot serveren.");
    }
  }

  async function lookupRoomPlayers(roomCode) {
    clearPairError();
    el.roomPlayersWrap.classList.add("hidden");
    try {
      const resp = await fetch(`/api/blokkskudd/controller/room-players?roomCode=${encodeURIComponent(roomCode)}`);
      const data = await resp.json();
      if (!data.ok || !data.players?.length) {
        showPairError(data.error || "Fant ingen aktive spillere i rommet.");
        return;
      }
      el.roomPlayersList.innerHTML = data.players.map((p) => `
        <button type="button" class="ctrl-pick-btn" data-pid="${esc(p.id)}">
          <span><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${esc(p.color)};margin-right:8px;"></span>${esc(p.name)}${p.isHost ? " (Vert)" : ""}</span>
          <span style="font-size:0.75rem;color:#38bdf8;">Velg ›</span>
        </button>
      `).join("");
      el.roomPlayersWrap.classList.remove("hidden");
      el.roomPlayersList.querySelectorAll("[data-pid]").forEach((btn) => {
        btn.addEventListener("click", () => performPair({ roomCode: data.roomCode, playerId: btn.dataset.pid }));
      });
    } catch (_) {
      showPairError("Kunne ikke hente spillere i rommet.");
    }
  }

  function enterGamepad(data) {
    state.controllerToken = data.controllerToken;
    state.sessionId = data.sessionId;
    state.roomCode = data.roomCode;
    state.playerId = data.playerId;
    state.playerName = data.playerName;
    state.totalYaw = 0;
    state.totalPitch = 0;
    state.seq = 0;
    state.lastDamageSeq = data.hud?.damageSeq || 0;
    state.lastHitSeq = data.hud?.hitSeq || 0;
    state.lastHeadshotSeq = data.hud?.headshotSeq || 0;

    el.hudPlayerName.textContent = state.playerName || "Spiller";
    updateHud(data.hud);

    el.viewPair.classList.add("hidden");
    el.viewGamepad.classList.remove("hidden");
    checkOrientation();

    try {
      if (screen.orientation?.lock) {
        screen.orientation.lock("landscape").catch(() => {});
      }
    } catch (_) {}

    vibrate(35);
    scheduleSendLoop();
  }

  function exitGamepad(msg) {
    if (state.sendTimer) {
      clearTimeout(state.sendTimer);
      state.sendTimer = null;
    }
    state.controllerToken = null;
    state.fire = false;
    state.ads = false;
    state.jump = false;
    state.crouch = false;
    state.moveX = 0;
    state.moveZ = 0;
    el.viewGamepad.classList.add("hidden");
    el.viewPair.classList.remove("hidden");
    if (msg) showPairError(msg);
  }

  function updateHud(hud) {
    if (!hud) return;
    state.lastHud = hud;

    const locMap = {
      party: "Pause Lounge",
      lobby: "Blokkskudd Lobby",
      countdown: "Nedtelling...",
      playing: "I kamp!",
      finished: "Kamp ferdig",
    };
    const locKey = hud.location || "party";
    el.hudLocation.textContent = locMap[locKey] || (locKey.startsWith("party:") ? "Annet partyspill" : locKey);

    const hp = Math.max(0, hud.hp ?? 100);
    const maxHp = Math.max(1, hud.maxHp ?? 100);
    const pct = Math.min(100, Math.round((hp / maxHp) * 100));
    el.hudHpText.textContent = `${hp} HP`;
    el.hudHpFill.style.width = `${pct}%`;

    const ammo = hud.ammo ?? hud.magSize ?? 28;
    el.hudWeaponPill.textContent = hud.reloading
      ? `${hud.weaponName || "Våpen"} • Lader...`
      : `${hud.weaponName || "Våpen"} • ${ammo}`;
    el.lblReloadAmmo.textContent = hud.reloading ? "..." : String(ammo);

    if ((hud.damageSeq || 0) > state.lastDamageSeq) {
      state.lastDamageSeq = hud.damageSeq;
      vibrate([45, 25, 45]);
      el.damageFlash.classList.remove("hidden");
      setTimeout(() => el.damageFlash.classList.add("hidden"), 180);
    }
    if ((hud.headshotSeq || 0) > state.lastHeadshotSeq) {
      state.lastHeadshotSeq = hud.headshotSeq;
      vibrate([25, 20, 45]);
    } else if ((hud.hitSeq || 0) > state.lastHitSeq) {
      state.lastHitSeq = hud.hitSeq;
      vibrate(16);
    }
  }

  // ---------------- Network Loop ----------------
  function scheduleSendLoop() {
    if (!state.controllerToken) return;
    const isPlaying = state.lastHud?.location === "playing" || state.lastHud?.location === "countdown";
    const intervalMs = isPlaying ? 35 : 260;

    state.sendTimer = setTimeout(async () => {
      await sendInputNow();
      scheduleSendLoop();
    }, intervalMs);
  }

  async function sendInputNow() {
    if (!state.controllerToken || state.sending) return;
    state.sending = true;
    state.seq += 1;
    try {
      const resp = await fetch("/api/blokkskudd/controller/input", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          controllerToken: state.controllerToken,
          seq: state.seq,
          moveX: +state.moveX.toFixed(3),
          moveZ: +state.moveZ.toFixed(3),
          totalYaw: +state.totalYaw.toFixed(4),
          totalPitch: +state.totalPitch.toFixed(4),
          fire: state.fire,
          ads: state.ads,
          jump: state.jump,
          crouch: state.crouch,
          reloadSeq: state.reloadSeq,
          gyroActive: state.gyroEnabled,
        }),
      });
      const data = await resp.json();
      if (!data.ok) {
        if (data.disconnected || resp.status === 401) {
          exitGamepad(data.error || "Tilkoblingen ble avsluttet.");
        }
        return;
      }
      updateHud(data.hud);
    } catch (_) {
      // Transient drop
    } finally {
      state.sending = false;
    }
  }

  // ---------------- Multi-Touch Virtual Stick & Aim ----------------
  const MAX_STICK_R = 44;

  function updateStickPosition(tx, ty) {
    let dx = tx - state.stickOriginX;
    let dy = ty - state.stickOriginY;
    const dist = Math.hypot(dx, dy);
    if (dist > MAX_STICK_R) {
      dx = (dx / dist) * MAX_STICK_R;
      dy = (dy / dist) * MAX_STICK_R;
    }
    el.stickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    // +X = strafe right, +Y down on screen = move backward (so forward is negative dy -> moveZ = -dy/R)
    state.moveX = dx / MAX_STICK_R;
    state.moveZ = -dy / MAX_STICK_R;
  }

  function resetStick() {
    state.stickTouchId = null;
    state.moveX = 0;
    state.moveZ = 0;
    el.stickBase.classList.add("hidden");
    el.stickKnob.style.transform = "translate(0px, 0px)";
  }

  el.moveZone.addEventListener("touchstart", (e) => {
    e.preventDefault();
    if (state.stickTouchId !== null) return;
    const t = e.changedTouches[0];
    if (!t) return;
    state.stickTouchId = t.identifier;
    const rect = el.moveZone.getBoundingClientRect();
    state.stickOriginX = t.clientX;
    state.stickOriginY = t.clientY;
    el.stickBase.style.left = `${t.clientX - rect.left}px`;
    el.stickBase.style.top = `${t.clientY - rect.top}px`;
    el.stickBase.classList.remove("hidden");
    updateStickPosition(t.clientX, t.clientY);
  }, { passive: false });

  el.moveZone.addEventListener("touchmove", (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier === state.stickTouchId) {
        updateStickPosition(t.clientX, t.clientY);
      }
    }
  }, { passive: false });

  const endStickHandler = (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier === state.stickTouchId) resetStick();
    }
  };
  el.moveZone.addEventListener("touchend", endStickHandler, { passive: false });
  el.moveZone.addEventListener("touchcancel", endStickHandler, { passive: false });

  // Aim zone (only touches that didn't hit a button!)
  el.aimZone.addEventListener("touchstart", (e) => {
    if (e.target.closest(".ctrl-act-btn")) return;
    e.preventDefault();
    if (state.aimTouchId !== null) return;
    const t = e.changedTouches[0];
    if (!t) return;
    state.aimTouchId = t.identifier;
    state.aimLastX = t.clientX;
    state.aimLastY = t.clientY;
  }, { passive: false });

  el.aimZone.addEventListener("touchmove", (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === state.aimTouchId) {
        e.preventDefault();
        const dx = t.clientX - state.aimLastX;
        const dy = t.clientY - state.aimLastY;
        state.aimLastX = t.clientX;
        state.aimLastY = t.clientY;
        const mult = 0.0052 * sens.touch * (state.ads ? 0.55 : 1.0);
        state.totalYaw += dx * mult;
        state.totalPitch -= dy * mult;
      }
    }
  }, { passive: false });

  const endAimHandler = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === state.aimTouchId) state.aimTouchId = null;
    }
  };
  el.aimZone.addEventListener("touchend", endAimHandler);
  el.aimZone.addEventListener("touchcancel", endAimHandler);

  // Action buttons (support pressing Fire while dragging Aim or holding Move!)
  function setActionPressed(act, down) {
    const btn = document.querySelector(`.ctrl-act-btn[data-act="${act}"]`);
    if (btn) btn.classList.toggle("is-pressed", down);
    state[act] = down;
    if (down && act === "fire") vibrate(12);
  }

  document.querySelectorAll(".ctrl-act-btn[data-act]").forEach((btn) => {
    const act = btn.dataset.act;
    btn.addEventListener("touchstart", (e) => {
      e.preventDefault();
      e.stopPropagation();
      for (const t of e.changedTouches) {
        state.btnTouches[t.identifier] = act;
      }
      setActionPressed(act, true);
    }, { passive: false });

    const releaseBtn = (e) => {
      e.preventDefault();
      e.stopPropagation();
      for (const t of e.changedTouches) {
        delete state.btnTouches[t.identifier];
      }
      const stillHeld = Object.values(state.btnTouches).includes(act);
      if (!stillHeld) setActionPressed(act, false);
    };
    btn.addEventListener("touchend", releaseBtn, { passive: false });
    btn.addEventListener("touchcancel", releaseBtn, { passive: false });

    // Desktop mouse test fallback
    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      setActionPressed(act, true);
    });
    window.addEventListener("mouseup", () => {
      if (state[act]) setActionPressed(act, false);
    });
  });

  el.btnActReload.addEventListener("touchstart", (e) => {
    e.preventDefault();
    e.stopPropagation();
    state.reloadSeq += 1;
    el.btnActReload.classList.add("is-pressed");
    vibrate(15);
    setTimeout(() => el.btnActReload.classList.remove("is-pressed"), 140);
  }, { passive: false });
  el.btnActReload.addEventListener("click", () => {
    state.reloadSeq += 1;
  });

  // ---------------- Optional Gyroscope Aiming ----------------
  function onDeviceOrientation(e) {
    if (!state.gyroEnabled || e.alpha == null || e.beta == null) return;
    if (state.lastAlpha === null) {
      state.lastAlpha = e.alpha;
      state.lastBeta = e.beta;
      state.lastGamma = e.gamma;
      return;
    }
    let dAlpha = e.alpha - state.lastAlpha;
    if (dAlpha > 180) dAlpha -= 360;
    if (dAlpha < -180) dAlpha += 360;
    const isLandscape = window.innerWidth > window.innerHeight;
    const dPitchRaw = isLandscape ? ((e.gamma || 0) - (state.lastGamma || 0)) : (e.beta - state.lastBeta);

    state.lastAlpha = e.alpha;
    state.lastBeta = e.beta;
    state.lastGamma = e.gamma;

    // Ignore erratic jumps > 25 deg in one sample
    if (Math.abs(dAlpha) > 25 || Math.abs(dPitchRaw) > 25) return;
    const radScale = (Math.PI / 180) * sens.gyro * (state.ads ? 0.6 : 1.0);
    state.totalYaw -= dAlpha * radScale;
    state.totalPitch += dPitchRaw * radScale * 0.8;
  }

  async function toggleGyro() {
    if (state.gyroEnabled) {
      state.gyroEnabled = false;
      window.removeEventListener("deviceorientation", onDeviceOrientation);
      el.btnGyro.textContent = "Gyro: Av";
      el.btnGyro.classList.remove("is-active");
      return;
    }
    try {
      if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
        const perm = await DeviceOrientationEvent.requestPermission();
        if (perm !== "granted") return;
      }
      state.lastAlpha = null;
      state.lastBeta = null;
      state.lastGamma = null;
      state.gyroEnabled = true;
      window.addEventListener("deviceorientation", onDeviceOrientation);
      el.btnGyro.textContent = "Gyro: På";
      el.btnGyro.classList.add("is-active");
    } catch (_) {}
  }

  function checkOrientation() {
    if (state.rotateDismissed) {
      el.rotateBanner.classList.add("hidden");
      return;
    }
    const isPortrait = window.innerHeight > window.innerWidth;
    el.rotateBanner.classList.toggle("hidden", !isPortrait);
  }

  // ---------------- Bind UI Events ----------------
  el.formPairCode.addEventListener("submit", (e) => {
    e.preventDefault();
    const pcode = el.inputPairCode.value.trim().toUpperCase();
    if (pcode.length < 3) {
      showPairError("Skriv inn paringskoden fra laptopen.");
      return;
    }
    performPair({ pairCode: pcode });
  });

  el.formRoomLookup.addEventListener("submit", (e) => {
    e.preventDefault();
    const rc = el.inputRoomCode.value.trim().toUpperCase();
    if (rc.length < 3) {
      showPairError("Skriv inn Party-romkoden (f.eks. 4 bokstaver).");
      return;
    }
    lookupRoomPlayers(rc);
  });

  el.btnGyro.addEventListener("click", toggleGyro);
  el.btnSensMenu.addEventListener("click", () => el.sensDrawer.classList.toggle("hidden"));
  el.btnDisconnect.addEventListener("click", async () => {
    const tok = state.controllerToken;
    exitGamepad();
    if (tok) {
      fetch("/api/blokkskudd/controller/disconnect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ controllerToken: tok }),
      }).catch(() => {});
    }
  });

  el.rangeTouchSens.value = String(sens.touch);
  el.valTouchSens.textContent = `${sens.touch.toFixed(1)}x`;
  el.rangeTouchSens.addEventListener("input", () => {
    sens.touch = Number(el.rangeTouchSens.value);
    el.valTouchSens.textContent = `${sens.touch.toFixed(1)}x`;
    saveSens(sens);
  });

  el.rangeGyroSens.value = String(sens.gyro);
  el.valGyroSens.textContent = `${sens.gyro.toFixed(1)}x`;
  el.rangeGyroSens.addEventListener("input", () => {
    sens.gyro = Number(el.rangeGyroSens.value);
    el.valGyroSens.textContent = `${sens.gyro.toFixed(1)}x`;
    saveSens(sens);
  });

  el.btnDismissRotate.addEventListener("click", () => {
    state.rotateDismissed = true;
    el.rotateBanner.classList.add("hidden");
  });
  window.addEventListener("resize", checkOrientation);

  // Auto-pair if ?pair=XXXX (or ?room=XXXX&player=YYYY) is in URL
  const qs = new URLSearchParams(window.location.search);
  const autoPair = (qs.get("pair") || "").trim().toUpperCase();
  const autoRoom = (qs.get("room") || "").trim().toUpperCase();
  const autoPlayer = (qs.get("player") || qs.get("playerId") || "").trim();

  if (autoPair) {
    el.inputPairCode.value = autoPair;
    performPair({ pairCode: autoPair });
  } else if (autoRoom && autoPlayer) {
    el.inputRoomCode.value = autoRoom;
    performPair({ roomCode: autoRoom, playerId: autoPlayer });
  } else if (autoRoom) {
    el.inputRoomCode.value = autoRoom;
    lookupRoomPlayers(autoRoom);
  }
})();

