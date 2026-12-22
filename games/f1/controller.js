/**
 * F1 – Mobile Telemetry Steering Wheel Client
 * Portrait-lockable +90° rotated layout with gimbal-safe gyro steering,
 * rotated touch-steering fallback, auto-gas toggle, live RPM strip & haptics.
 */
(() => {
  "use strict";

  const ROT_STORAGE_KEY = "f1_ctrl_rotation";

  const state = {
    controllerToken: null,
    sessionId: null,
    roomCode: null,
    playerId: null,
    playerName: null,

    seq: 0,
    steerMode: "gyro", // gyro | touch
    rotatePref: localStorage.getItem(ROT_STORAGE_KEY) || "right", // right | left | auto
    activeRotation: "none", // right | left | none
    autoGas: true,
    steer: 0,
    gasDown: false,
    brakeDown: false,
    lookBackDown: false,

    gyroZero: 0,
    gyroReady: false,
    gyroBlocked: false,
    rawTiltDeg: 0,
    lastWheelTapAt: 0,

    lastHitSeq: 0,
    lastBoostSeq: 0,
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

    ctrlRpmStrip: document.getElementById("ctrlRpmStrip"),
    hudColorDot: document.getElementById("hudColorDot"),
    hudPlayerName: document.getElementById("hudPlayerName"),
    hudRank: document.getElementById("hudRank"),
    hudLap: document.getElementById("hudLap"),
    hudSpeed: document.getElementById("hudSpeed"),

    btnModeToggle: document.getElementById("btnModeToggle"),
    btnSettingsToggle: document.getElementById("btnSettingsToggle"),
    ctrlSettingsModal: document.getElementById("ctrlSettingsModal"),
    btnCloseSettings: document.getElementById("btnCloseSettings"),
    btnRotateMode: document.getElementById("btnRotateMode"),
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

    btnLookBack: document.getElementById("btnLookBack"),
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
  // VIEWPORT ROTATION (+90° right / -90° left / auto)
  // Lets players turn on OS Portrait Rotation Lock while holding phone sideways
  // ---------------------------------------------------------------------------
  function updateRotateButtonLabel() {
    if (!el.btnRotateMode) return;
    const labels = {
      right: "Retning: +90° (Lås portrett)",
      left: "Retning: -90° (Lås portrett)",
      auto: "Retning: Auto",
    };
    el.btnRotateMode.textContent = labels[state.rotatePref] || labels.right;
    el.btnRotateMode.classList.toggle("is-active", state.rotatePref !== "auto");
  }

  function applyViewportRotation() {
    if (!el.viewWheel) return;
    const visible = !el.viewWheel.classList.contains("hidden");
    const isPortraitViewport = window.innerHeight >= window.innerWidth;

    let active = "none";
    if (visible && isPortraitViewport) {
      if (state.rotatePref === "right") active = "right";
      else if (state.rotatePref === "left") active = "left";
    }
    state.activeRotation = active;
    el.viewWheel.classList.toggle("is-rotated-right", active === "right");
    el.viewWheel.classList.toggle("is-rotated-left", active === "left");
    updateRotateButtonLabel();
  }

  // ---------------------------------------------------------------------------
  // PAIRING
  // ---------------------------------------------------------------------------
  async function performPair(payload) {
    clearPairError();
    try {
      const resp = await fetch("/api/f1/controller/pair", {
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
      const resp = await fetch(`/api/f1/controller/room-players?room=${encodeURIComponent(roomCode)}`);
      const data = await resp.json();
      if (!data.ok || !data.players?.length) {
        showPairError(data.error || "Fant ingen aktive spillere i rommet.");
        return;
      }
      el.roomPlayersList.innerHTML = data.players.map((p) => `
        <button type="button" class="ctrl-pick-btn" data-pid="${esc(p.id)}">
          <span><span style="display:inline-block;width:10px;height:10px;border-radius:999px;background:${esc(p.color)};margin-right:8px;"></span>${esc(p.name)}${p.isHost ? " (Vert)" : ""}</span>
          <span style="font-size:0.78rem;color:#facc15;">Velg ›</span>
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
      updateHud(data.hud);
    }

    el.viewPair.classList.add("hidden");
    el.viewWheel.classList.remove("hidden");
    applyViewportRotation();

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
  // GIMBAL-SAFE GYROSCOPE & ROTATED TOUCH STEERING
  // ---------------------------------------------------------------------------
  function getScreenAngle() {
    if (window.screen && window.screen.orientation && typeof window.screen.orientation.angle === "number") {
      return window.screen.orientation.angle;
    }
    return typeof window.orientation === "number" ? window.orientation : 0;
  }

  // Continuously folds beta across +/-90° so tilting past vertical never gimbal-flips
  function foldBeta(deg) {
    const rad = (Number(deg) || 0) * (Math.PI / 180);
    return Math.asin(Math.max(-1, Math.min(1, Math.sin(rad)))) * (180 / Math.PI);
  }

  function onDeviceOrientation(e) {
    if (e.beta == null && e.gamma == null) return;
    state.gyroReady = true;
    state.gyroBlocked = false;
    el.sensorWarn?.classList.add("hidden");

    let tilt = 0;
    if (state.activeRotation === "right") {
      // Phone portrait-locked, rotated +90° clockwise visually (top of phone in left hand)
      tilt = foldBeta(e.beta);
    } else if (state.activeRotation === "left") {
      // Phone portrait-locked, rotated -90° counter-clockwise visually (top of phone in right hand)
      tilt = -foldBeta(e.beta);
    } else {
      const ang = ((getScreenAngle() % 360) + 360) % 360;
      if (ang === 90) {
        tilt = foldBeta(e.beta);
      } else if (ang === 270) {
        tilt = -foldBeta(e.beta);
      } else {
        tilt = e.gamma || 0;
      }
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
      el.btnModeToggle.classList.toggle("is-active", isGyro);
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
    if (el.hudRank) el.hudRank.textContent = `P${hud.rank || 1}`;
    if (el.hudLap) el.hudLap.textContent = `R ${Math.min(hud.totalLaps || 3, hud.lap || 1)}/${hud.totalLaps || 3}`;
    const kmh = Number(hud.speedKmh || 0);
    if (el.hudSpeed) el.hudSpeed.textContent = `${kmh} km/t`;

    if (el.ctrlRpmStrip) {
      const leds = el.ctrlRpmStrip.querySelectorAll(".ctrl-rpm-led");
      const lit = Math.round(Math.max(0, Math.min(1, kmh / 340)) * leds.length);
      leds.forEach((led, idx) => led.classList.toggle("is-lit", idx < lit));
    }

    if ((hud.hitSeq || 0) > state.lastHitSeq) {
      state.lastHitSeq = hud.hitSeq;
      vibrate([80, 40, 120]);
    }
    if ((hud.boostSeq || 0) > state.lastBoostSeq) {
      state.lastBoostSeq = hud.boostSeq;
      vibrate(45);
    }
  }

  async function sendControllerInput() {
    if (!state.controllerToken || state.sending) return;
    state.sending = true;
    state.seq += 1;

    const throttle = state.brakeDown ? 0.0 : (state.autoGas || state.gasDown ? 1.0 : 0.0);
    const brake = state.brakeDown ? 1.0 : 0.0;

    try {
      const resp = await fetch("/api/f1/controller/input", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          controllerToken: state.controllerToken,
          seq: state.seq,
          steer: Number(state.steer.toFixed(3)),
          throttle,
          brake,
          lookBack: state.lookBackDown,
          steerMode: state.steerMode,
        }),
      });
      const data = await resp.json();
      if (resp.status === 401 || data.disconnected) {
        clearInterval(state.sendTimer);
        state.sendTimer = null;
        state.controllerToken = null;
        state.activeRotation = "none";
        el.viewWheel.classList.remove("is-rotated-right", "is-rotated-left");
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
  window.addEventListener("resize", applyViewportRotation);
  window.addEventListener("orientationchange", applyViewportRotation);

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
    updateRotateButtonLabel();
    el.ctrlSettingsModal?.classList.remove("hidden");
  });
  el.btnCloseSettings?.addEventListener("click", () => {
    el.ctrlSettingsModal?.classList.add("hidden");
  });
  el.ctrlSettingsModal?.addEventListener("click", (e) => {
    if (e.target === el.ctrlSettingsModal) el.ctrlSettingsModal.classList.add("hidden");
  });

  el.btnRotateMode?.addEventListener("click", () => {
    const order = ["right", "left", "auto"];
    const nextIdx = (order.indexOf(state.rotatePref) + 1) % order.length;
    state.rotatePref = order[nextIdx];
    try { localStorage.setItem(ROT_STORAGE_KEY, state.rotatePref); } catch (_) {}
    applyViewportRotation();
    state.gyroZero = state.rawTiltDeg;
    state.steer = 0;
    updateWheelVisual(0);
    vibrate(20);
  });

  el.btnCalibrate?.addEventListener("click", () => {
    state.gyroZero = state.rawTiltDeg;
    state.steer = 0;
    updateWheelVisual(0);
    vibrate(30);
    el.ctrlSettingsModal?.classList.add("hidden");
  });

  // Quick double-tap on wheel visual re-centers gyro without opening settings
  el.gyroVisualWrap?.addEventListener("pointerdown", () => {
    const now = performance.now();
    if (now - state.lastWheelTapAt < 320) {
      state.gyroZero = state.rawTiltDeg;
      state.steer = 0;
      updateWheelVisual(0);
      vibrate([20, 30, 20]);
      state.lastWheelTapAt = 0;
    } else {
      state.lastWheelTapAt = now;
    }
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
    await fetch("/api/f1/controller/disconnect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ controllerToken: state.controllerToken }),
    }).catch(() => {});
    state.controllerToken = null;
    state.activeRotation = "none";
    el.viewWheel.classList.remove("is-rotated-right", "is-rotated-left");
    el.viewWheel.classList.add("hidden");
    el.viewPair.classList.remove("hidden");
  });

  // Touch Steering Pad multitouch (maps axes properly when rotated ±90°)
  if (el.touchSteerPad) {
    const updateTouchSteer = (e) => {
      const rect = el.touchSteerPad.getBoundingClientRect();
      let norm = 0;
      if (state.activeRotation === "right") {
        const center = rect.top + rect.height * 0.5;
        const half = Math.max(40, rect.height * 0.42);
        norm = Math.max(-1, Math.min(1, (e.clientY - center) / half));
      } else if (state.activeRotation === "left") {
        const center = rect.top + rect.height * 0.5;
        const half = Math.max(40, rect.height * 0.42);
        norm = Math.max(-1, Math.min(1, -((e.clientY - center) / half)));
      } else {
        const center = rect.left + rect.width * 0.5;
        const half = Math.max(40, rect.width * 0.42);
        norm = Math.max(-1, Math.min(1, (e.clientX - center) / half));
      }
      state.steer = norm;
      updateWheelVisual(norm);
    };
    el.touchSteerPad.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      state.touchSteerPtrId = e.pointerId;
      try { el.touchSteerPad.setPointerCapture(e.pointerId); } catch (_) {}
      updateTouchSteer(e);
    });
    el.touchSteerPad.addEventListener("pointermove", (e) => {
      if (state.touchSteerPtrId !== e.pointerId) return;
      updateTouchSteer(e);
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

  bindHoldButton(el.btnActBrake, (down) => { state.brakeDown = down; });
  bindHoldButton(el.btnActGas, (down) => { state.gasDown = down; });
  bindHoldButton(el.btnLookBack, (down) => { state.lookBackDown = down; });

  el.viewWheel?.addEventListener("selectstart", (e) => e.preventDefault());
  el.viewWheel?.addEventListener("contextmenu", (e) => e.preventDefault());

  updateRotateButtonLabel();

  // Auto-pair if ?pair=XXXX is in query string
  const params = new URLSearchParams(window.location.search);
  const autoPair = (params.get("pair") || "").trim().toUpperCase();
  if (autoPair) {
    if (el.inputPairCode) el.inputPairCode.value = autoPair;
    performPair({ pairCode: autoPair });
  }
})();
