/**
 * Kartkamp 3D – Mobile Steering Wheel Client
 * Supports pairing via ?pair=XXXX or roomCode + player lookup,
 * landscape gyro steering wheel + analog touch-wheel fallback,
 * auto-gas toggle, multi-touch drift/item/brake/gas pedals, and haptic vibrations.
 */
(() => {
  "use strict";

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

  const state = {
    controllerToken: null,
    sessionId: null,
    roomCode: null,
    playerId: null,
    playerName: null,

    seq: 0,
    steerMode: "gyro", // gyro | touch
    autoGas: true,
    steer: 0,
    gasDown: false,
    brakeDown: false,
    driftDown: false,
    lookBackDown: false,
    itemSeq: 0,

    gyroZero: 0,
    gyroReady: false,
    gyroBlocked: false,
    rawTiltDeg: 0,

    lastHitSeq: 0,
    lastBoostSeq: 0,
    lastPickupSeq: 0,
    sending: false,
    sendTimer: null,
    touchSteerPtrId: null,
  };

  const el = {
    viewPair: document.getElementById("viewPair"),
    viewWheel: document.getElementById("viewWheel"),
    formPairCode: document.getElementById("formPairCode"),
    inputPairCode: document.getElementById("inputPairCode"),
    formRoomLookup: document.getElementById("formRoomLookup"),
    inputRoomCode: document.getElementById("inputRoomCode"),
    roomPlayersWrap: document.getElementById("roomPlayersWrap"),
    roomPlayersList: document.getElementById("roomPlayersList"),
    pairError: document.getElementById("pairError"),

    hudColorDot: document.getElementById("hudColorDot"),
    hudPlayerName: document.getElementById("hudPlayerName"),
    hudRank: document.getElementById("hudRank"),
    hudLap: document.getElementById("hudLap"),

    btnModeToggle: document.getElementById("btnModeToggle"),
    btnSettingsToggle: document.getElementById("btnSettingsToggle"),
    ctrlSettingsModal: document.getElementById("ctrlSettingsModal"),
    btnCloseSettings: document.getElementById("btnCloseSettings"),
    btnAutoGas: document.getElementById("btnAutoGas"),
    btnCalibrate: document.getElementById("btnCalibrate"),
    btnDisconnect: document.getElementById("btnDisconnect"),

    sensorWarn: document.getElementById("sensorWarn"),
    sensorWarnText: document.getElementById("sensorWarnText"),
    btnEnableGyro: document.getElementById("btnEnableGyro"),
    btnSwitchTouch: document.getElementById("btnSwitchTouch"),

    gyroVisualWrap: document.getElementById("gyroVisualWrap"),
    wheelSvg: document.getElementById("wheelSvg"),
    gyroSteerFill: document.getElementById("gyroSteerFill"),

    touchSteerPad: document.getElementById("touchSteerPad"),
    touchSteerKnob: document.getElementById("touchSteerKnob"),

    ctrlItemEmoji: document.getElementById("ctrlItemEmoji"),
    ctrlItemName: document.getElementById("ctrlItemName"),
    ctrlItemCharges: document.getElementById("ctrlItemCharges"),
    btnLookBack: document.getElementById("btnLookBack"),

    btnActItem: document.getElementById("btnActItem"),
    btnActDrift: document.getElementById("btnActDrift"),
    lblDriftTier: document.getElementById("lblDriftTier"),
    btnActBrake: document.getElementById("btnActBrake"),
    btnActGas: document.getElementById("btnActGas"),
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

  // ---------------------------------------------------------------------------
  // PAIRING
  // ---------------------------------------------------------------------------
  async function performPair(payload) {
    clearPairError();
    try {
      const resp = await fetch("/api/kartkamp/controller/pair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!data.ok) {
        showPairError(data.error || "Kunne ikke koble til.");
        return;
      }
      enterWheelView(data);
    } catch (_) {
      showPairError("Nettverksfeil mot serveren.");
    }
  }

  async function lookupRoomPlayers(roomCode) {
    clearPairError();
    el.roomPlayersWrap.classList.add("hidden");
    try {
      const resp = await fetch(`/api/kartkamp/controller/room-players?room=${encodeURIComponent(roomCode)}`);
      const data = await resp.json();
      if (!data.ok || !data.players?.length) {
        showPairError(data.error || "Fant ingen aktive spillere i rommet.");
        return;
      }
      el.roomPlayersList.innerHTML = data.players.map((p) => `
        <button type="button" class="ctrl-pick-btn" data-pid="${esc(p.id)}">
          <span><span style="display:inline-block;width:10px;height:10px;border-radius:999px;background:${esc(p.color)};margin-right:8px;"></span>${esc(p.name)}${p.isHost ? " (Vert)" : ""}</span>
          <span style="font-size:0.76rem;color:#fde047;">Velg ›</span>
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

  function enterWheelView(data) {
    state.controllerToken = data.controllerToken;
    state.sessionId = data.sessionId;
    state.roomCode = data.roomCode;
    state.playerId = data.playerId;
    state.playerName = data.playerName;
    state.seq = 0;

    if (data.hud) {
      state.lastHitSeq = Number(data.hud.hitSeq || 0);
      state.lastBoostSeq = Number(data.hud.boostSeq || 0);
      state.lastPickupSeq = Number(data.hud.pickupSeq || 0);
      updateHud(data.hud);
    }

    el.viewPair.classList.add("hidden");
    el.viewWheel.classList.remove("hidden");

    if (navigator.wakeLock && navigator.wakeLock.request) {
      navigator.wakeLock.request("screen").catch(() => {});
    }

    initGyro();
    if (!state.sendTimer) {
      state.sendTimer = setInterval(sendControllerInput, 33);
    }
    vibrate(40);
  }

  // ---------------------------------------------------------------------------
  // GYROSCOPE & TOUCH STEERING
  // ---------------------------------------------------------------------------
  function getScreenAngle() {
    if (window.screen && window.screen.orientation && typeof window.screen.orientation.angle === "number") {
      return window.screen.orientation.angle;
    }
    return typeof window.orientation === "number" ? window.orientation : 0;
  }

  function onDeviceOrientation(e) {
    if (e.beta == null && e.gamma == null) return;
    state.gyroReady = true;
    state.gyroBlocked = false;
    el.sensorWarn?.classList.add("hidden");

    // Extract steering wheel tilt depending on screen orientation
    const ang = ((getScreenAngle() % 360) + 360) % 360;
    let tilt = 0;
    if (ang === 90) {
      tilt = e.beta || 0;
    } else if (ang === 270) {
      tilt = -(e.beta || 0);
    } else {
      tilt = e.gamma || 0;
    }
    state.rawTiltDeg = tilt;

    if (state.steerMode !== "gyro") return;
    const rel = tilt - state.gyroZero;
    const deadzone = 4.0;
    const maxTilt = 36.0;
    let norm = 0;
    if (Math.abs(rel) > deadzone) {
      const sign = rel > 0 ? 1 : -1;
      norm = sign * Math.min(1, (Math.abs(rel) - deadzone) / (maxTilt - deadzone));
    }
    state.steer = norm;
    updateWheelVisual(norm);
  }

  function initGyro() {
    if (typeof DeviceOrientationEvent === "undefined") {
      setSteerMode("touch");
      el.sensorWarn?.classList.remove("hidden");
      if (el.sensorWarnText) el.sensorWarnText.textContent = "Nettleseren mangler gyrosensor – Touch-ratt er aktivert.";
      return;
    }

    if (typeof DeviceOrientationEvent.requestPermission === "function") {
      el.sensorWarn?.classList.remove("hidden");
      el.btnEnableGyro?.classList.remove("hidden");
      if (el.sensorWarnText) el.sensorWarnText.textContent = "iOS krever tillatelse for Gyro-ratt:";
    } else {
      window.addEventListener("deviceorientation", onDeviceOrientation);
      setTimeout(() => {
        if (!state.gyroReady && state.steerMode === "gyro") {
          el.sensorWarn?.classList.remove("hidden");
          if (el.sensorWarnText) {
            el.sensorWarnText.textContent = "Mottok ingen gyrosensor (krever HTTPS på noen telefoner). Bruk Touch-ratt eller kalibrer.";
          }
        }
      }, 1400);
    }
  }

  function setSteerMode(mode) {
    state.steerMode = mode === "touch" ? "touch" : "gyro";
    const isGyro = state.steerMode === "gyro";
    el.gyroVisualWrap?.classList.toggle("hidden", !isGyro);
    el.touchSteerPad?.classList.toggle("hidden", isGyro);
    if (el.btnModeToggle) {
      el.btnModeToggle.textContent = isGyro ? "Gyro" : "Touch";
    }
    if (!isGyro) {
      state.steer = 0;
      updateWheelVisual(0);
    }
  }

  function updateWheelVisual(norm) {
    const deg = Math.round(norm * 55);
    if (el.wheelSvg) {
      el.wheelSvg.style.transform = `rotate(${deg}deg)`;
    }
    if (el.gyroSteerFill) {
      el.gyroSteerFill.style.left = `${50 + norm * 42}%`;
    }
    if (el.touchSteerKnob) {
      el.touchSteerKnob.style.left = `${50 + norm * 42}%`;
    }
  }

  // ---------------------------------------------------------------------------
  // HUD & SYNC
  // ---------------------------------------------------------------------------
  function updateHud(hud) {
    if (!hud) return;
    if (el.hudPlayerName) el.hudPlayerName.textContent = hud.playerName || state.playerName || "Spiller";
    if (el.hudColorDot && hud.color) el.hudColorDot.style.background = hud.color;
    if (el.hudRank) el.hudRank.textContent = `${hud.rank || 1}.`;
    if (el.hudLap) el.hudLap.textContent = `R ${Math.min(hud.totalLaps || 3, hud.lap || 1)}/${hud.totalLaps || 3}`;

    // Haptics for hits, boosts, item pickups
    if ((hud.hitSeq || 0) > state.lastHitSeq) {
      state.lastHitSeq = hud.hitSeq;
      vibrate([80, 40, 120]);
    }
    if ((hud.boostSeq || 0) > state.lastBoostSeq) {
      state.lastBoostSeq = hud.boostSeq;
      vibrate(45);
    }
    if ((hud.pickupSeq || 0) > state.lastPickupSeq) {
      state.lastPickupSeq = hud.pickupSeq;
      vibrate([30, 30, 30]);
    }

    // Drift tier indicator on Drift button
    const tier = Number(hud.driftTier || 0);
    if (el.btnActDrift) {
      el.btnActDrift.classList.toggle("is-tier-1", tier === 1);
      el.btnActDrift.classList.toggle("is-tier-2", tier === 2);
      el.btnActDrift.classList.toggle("is-tier-3", tier >= 3);
    }
    if (el.lblDriftTier) {
      el.lblDriftTier.textContent = tier > 0 ? `Mini-Turbo Nivå ${tier}!` : "Hold i sving";
    }

    // Item UI
    if (hud.itemRolling) {
      if (el.ctrlItemEmoji) el.ctrlItemEmoji.textContent = "❓";
      if (el.ctrlItemName) el.ctrlItemName.textContent = "Trekker...";
      el.ctrlItemCharges?.classList.add("hidden");
      el.btnActItem?.classList.add("has-item");
    } else if (hud.item && ITEMS_META[hud.item]) {
      const spec = ITEMS_META[hud.item];
      if (el.ctrlItemEmoji) el.ctrlItemEmoji.textContent = spec.emoji;
      if (el.ctrlItemName) el.ctrlItemName.textContent = spec.name;
      el.btnActItem?.classList.add("has-item");
      const ch = Number(hud.itemCharges || 0);
      if (el.ctrlItemCharges) {
        el.ctrlItemCharges.textContent = `×${ch}`;
        el.ctrlItemCharges.classList.toggle("hidden", ch <= 1);
      }
    } else {
      if (el.ctrlItemEmoji) el.ctrlItemEmoji.textContent = "—";
      if (el.ctrlItemName) el.ctrlItemName.textContent = "Ingen gjenstand";
      el.btnActItem?.classList.remove("has-item");
      el.ctrlItemCharges?.classList.add("hidden");
    }
  }

  async function sendControllerInput() {
    if (!state.controllerToken || state.sending) return;
    state.sending = true;
    state.seq += 1;

    const throttle = state.brakeDown ? 0.0 : (state.autoGas || state.gasDown ? 1.0 : 0.0);
    const brake = state.brakeDown ? 1.0 : 0.0;

    try {
      const resp = await fetch("/api/kartkamp/controller/input", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          controllerToken: state.controllerToken,
          seq: state.seq,
          steer: Number(state.steer.toFixed(3)),
          throttle,
          brake,
          drift: state.driftDown,
          itemSeq: state.itemSeq,
          lookBack: state.lookBackDown,
          steerMode: state.steerMode,
        }),
      });
      const data = await resp.json();
      if (resp.status === 401 || data.disconnected) {
        clearInterval(state.sendTimer);
        state.sendTimer = null;
        state.controllerToken = null;
        el.viewWheel.classList.add("hidden");
        el.viewPair.classList.remove("hidden");
        showPairError(data.error || "Tilkoblingen ble avsluttet.");
        return;
      }
      if (data.ok && data.hud) {
        updateHud(data.hud);
      }
    } catch (_) {
    } finally {
      state.sending = false;
    }
  }

  function triggerItem() {
    state.itemSeq += 1;
    vibrate(25);
    sendControllerInput();
  }

  function bindHoldButton(btn, onChange) {
    if (!btn) return;
    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      try { btn.setPointerCapture(e.pointerId); } catch (_) {}
      btn.classList.add("is-down");
      onChange(true);
    });
    const up = (e) => {
      e.preventDefault();
      btn.classList.remove("is-down");
      onChange(false);
    };
    btn.addEventListener("pointerup", up);
    btn.addEventListener("pointercancel", up);
  }

  // ---------------------------------------------------------------------------
  // EVENT WIRING
  // ---------------------------------------------------------------------------
  el.formPairCode?.addEventListener("submit", (e) => {
    e.preventDefault();
    const code = (el.inputPairCode?.value || "").trim().toUpperCase();
    if (!code) return showPairError("Skriv inn paringskoden.");
    performPair({ pairCode: code });
  });

  el.formRoomLookup?.addEventListener("submit", (e) => {
    e.preventDefault();
    const code = (el.inputRoomCode?.value || "").trim().toUpperCase();
    if (!code) return showPairError("Skriv inn romkoden.");
    lookupRoomPlayers(code);
  });

  el.btnModeToggle?.addEventListener("click", () => {
    setSteerMode(state.steerMode === "gyro" ? "touch" : "gyro");
  });

  el.btnSwitchTouch?.addEventListener("click", () => {
    setSteerMode("touch");
    el.sensorWarn?.classList.add("hidden");
  });

  el.btnEnableGyro?.addEventListener("click", async () => {
    if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
      try {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res === "granted") {
          window.addEventListener("deviceorientation", onDeviceOrientation);
          el.sensorWarn?.classList.add("hidden");
        } else {
          setSteerMode("touch");
        }
      } catch (_) {
        setSteerMode("touch");
      }
    }
  });

  el.btnSettingsToggle?.addEventListener("click", () => {
    el.ctrlSettingsModal?.classList.remove("hidden");
  });
  el.btnCloseSettings?.addEventListener("click", () => {
    el.ctrlSettingsModal?.classList.add("hidden");
  });
  el.ctrlSettingsModal?.addEventListener("click", (e) => {
    if (e.target === el.ctrlSettingsModal) el.ctrlSettingsModal.classList.add("hidden");
  });

  el.btnCalibrate?.addEventListener("click", () => {
    state.gyroZero = state.rawTiltDeg;
    state.steer = 0;
    updateWheelVisual(0);
    vibrate(30);
    el.ctrlSettingsModal?.classList.add("hidden");
  });

  el.btnAutoGas?.addEventListener("click", () => {
    state.autoGas = !state.autoGas;
    el.btnAutoGas.textContent = `Auto-gass: ${state.autoGas ? "PÅ" : "AV"}`;
    el.btnAutoGas.classList.toggle("is-active", state.autoGas);
    el.btnActGas?.classList.toggle("hidden", state.autoGas);
  });

  el.btnDisconnect?.addEventListener("click", async () => {
    el.ctrlSettingsModal?.classList.add("hidden");
    if (state.sendTimer) {
      clearInterval(state.sendTimer);
      state.sendTimer = null;
    }
    await fetch("/api/kartkamp/controller/disconnect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ controllerToken: state.controllerToken }),
    }).catch(() => {});
    state.controllerToken = null;
    el.viewWheel.classList.add("hidden");
    el.viewPair.classList.remove("hidden");
  });

  // Touch Steering Pad multitouch
  if (el.touchSteerPad) {
    const updateTouchSteer = (clientX) => {
      const rect = el.touchSteerPad.getBoundingClientRect();
      const center = rect.left + rect.width * 0.5;
      const half = Math.max(40, rect.width * 0.42);
      const norm = Math.max(-1, Math.min(1, (clientX - center) / half));
      state.steer = norm;
      updateWheelVisual(norm);
    };
    el.touchSteerPad.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      state.touchSteerPtrId = e.pointerId;
      try { el.touchSteerPad.setPointerCapture(e.pointerId); } catch (_) {}
      updateTouchSteer(e.clientX);
    });
    el.touchSteerPad.addEventListener("pointermove", (e) => {
      if (state.touchSteerPtrId !== e.pointerId) return;
      updateTouchSteer(e.clientX);
    });
    const releaseSteer = (e) => {
      if (state.touchSteerPtrId !== e.pointerId) return;
      state.touchSteerPtrId = null;
      state.steer = 0;
      updateWheelVisual(0);
    };
    el.touchSteerPad.addEventListener("pointerup", releaseSteer);
    el.touchSteerPad.addEventListener("pointercancel", releaseSteer);
  }

  bindHoldButton(el.btnActDrift, (down) => {
    state.driftDown = down;
    sendControllerInput();
  });
  bindHoldButton(el.btnActBrake, (down) => { state.brakeDown = down; });
  bindHoldButton(el.btnActGas, (down) => { state.gasDown = down; });
  bindHoldButton(el.btnLookBack, (down) => { state.lookBackDown = down; });

  el.btnActItem?.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    el.btnActItem.classList.add("is-down");
    triggerItem();
  });
  el.btnActItem?.addEventListener("pointerup", () => el.btnActItem.classList.remove("is-down"));
  el.btnActItem?.addEventListener("pointercancel", () => el.btnActItem.classList.remove("is-down"));

  // Auto-pair if ?pair=XXXX is in query string
  const params = new URLSearchParams(window.location.search);
  const autoPair = (params.get("pair") || "").trim().toUpperCase();
  if (autoPair) {
    if (el.inputPairCode) el.inputPairCode.value = autoPair;
    performPair({ pairCode: autoPair });
  }
})();

