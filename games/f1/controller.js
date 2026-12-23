/**
 * Unified Party Mobile Controller Client
 * Pairs once to a Party Lounge room (or standalone game) and automatically switches
 * layout as the host moves between Pause Lounge, F1, Turbosladd, and Stridsvogn.
 * Portrait-lockable +90° rotation with gimbal-safe gyro & rotated twin-stick math.
 */
(() => {
  "use strict";

  const ROT_STORAGE_KEY = "f1_ctrl_rotation";
  const GAME_MODES_ROTATABLE = new Set(["f1", "turbosladd", "kuleregn"]);

  const state = {
    controllerToken: null,
    sessionId: null,
    roomCode: null,
    playerId: null,
    playerName: null,

    activeGame: "lounge", // lounge | other | f1 | turbosladd | kuleregn
    seq: 0,
    steerMode: "gyro", // gyro | touch
    rotatePref: localStorage.getItem(ROT_STORAGE_KEY) || "right", // right | left | auto
    activeRotation: "none", // right | left | none
    autoGas: true,

    // Driving (F1 & Turbosladd)
    steer: 0,
    gasDown: false,
    brakeDown: false,
    lookBackDown: false,

    // Stridsvogn (twin-stick)
    moveX: 0,
    moveY: 0,
    aimX: 0,
    aimY: 0,
    shootDown: false,
    alignDown: false,
    movePtrId: null,
    aimPtrId: null,

    gyroZero: 0,
    gyroReady: false,
    gyroPermissionState: "unknown", // unknown | prompt | granted | denied | unsupported
    gyroListenerAttached: false,
    gyroCheckTimer: null,
    rawTiltDeg: 0,
    lastWheelTapAt: 0,

    lastHitSeq: 0,
    lastBoostSeq: 0,
    sending: false,
    sendTimer: null,
    pollIntervalMs: 350,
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

    ctrlStandbyView: document.getElementById("ctrlStandbyView"),
    standbyColorDot: document.getElementById("standbyColorDot"),
    standbyPlayerName: document.getElementById("standbyPlayerName"),
    standbyRoomCode: document.getElementById("standbyRoomCode"),
    standbyTitle: document.getElementById("standbyTitle"),
    standbyDesc: document.getElementById("standbyDesc"),
    btnStandbyEnableGyro: document.getElementById("btnStandbyEnableGyro"),
    btnStandbySettings: document.getElementById("btnStandbySettings"),
    btnStandbyDisconnect: document.getElementById("btnStandbyDisconnect"),

    ctrlGameHudBar: document.getElementById("ctrlGameHudBar"),
    ctrlRpmStrip: document.getElementById("ctrlRpmStrip"),
    hudColorDot: document.getElementById("hudColorDot"),
    hudGameTag: document.getElementById("hudGameTag"),
    hudStatPrimary: document.getElementById("hudStatPrimary"),
    hudStatSecondary: document.getElementById("hudStatSecondary"),
    hudStatTertiary: document.getElementById("hudStatTertiary"),
    hudPlayerName: document.getElementById("hudPlayerName"),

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

    ctrlDrivingCockpit: document.getElementById("ctrlDrivingCockpit"),
    gyroVisualWrap: document.getElementById("gyroVisualWrap"),
    wheelSvg: document.getElementById("wheelSvg"),
    wheelStripeL: document.getElementById("wheelStripeL"),
    wheelStripeR: document.getElementById("wheelStripeR"),
    gyroSteerFill: document.getElementById("gyroSteerFill"),
    touchSteerPad: document.getElementById("touchSteerPad"),
    touchSteerKnob: document.getElementById("touchSteerKnob"),
    btnLookBack: document.getElementById("btnLookBack"),
    btnActBrake: document.getElementById("btnActBrake"),
    btnActGas: document.getElementById("btnActGas"),

    ctrlTankCockpit: document.getElementById("ctrlTankCockpit"),
    tankMovePad: document.getElementById("tankMovePad"),
    tankMoveKnob: document.getElementById("tankMoveKnob"),
    tankAimPad: document.getElementById("tankAimPad"),
    tankAimKnob: document.getElementById("tankAimKnob"),
    btnTankFire: document.getElementById("btnTankFire"),
    btnTankAlign: document.getElementById("btnTankAlign"),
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
  // Rotates ONLY when inside F1, Turbosladd, or Stridsvogn on a portrait viewport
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
    const wantsRotate = visible && isPortraitViewport && GAME_MODES_ROTATABLE.has(state.activeGame);

    let active = "none";
    if (wantsRotate) {
      if (state.rotatePref === "right") active = "right";
      else if (state.rotatePref === "left") active = "left";
    }
    state.activeRotation = active;
    el.viewWheel.classList.toggle("is-rotated-right", active === "right");
    el.viewWheel.classList.toggle("is-rotated-left", active === "left");
    updateRotateButtonLabel();
  }

  // Convert physical pointer vector (dx, dy) into rotated visual joystick vector (vx, vy)
  // where vx: -1 left..+1 right, vy: -1 up..+1 down in the player's held orientation
  function mapJoystickVec(activeRotation, dx, dy) {
    if (activeRotation === "right") {
      return { vx: dy, vy: -dx };
    }
    if (activeRotation === "left") {
      return { vx: -dy, vy: dx };
    }
    return { vx: dx, vy: dy };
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
      enterConnectedView(data);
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
        btn.addEventListener("click", () => {
          if (needsGyroPermission()) requestGyroPermission();
          performPair({ roomCode: data.roomCode, playerId: btn.dataset.pid });
        });
      });
    } catch (_) {
      showPairError("Kunne ikke hente spillere i rommet.");
    }
  }

  function setPollingRate(ms) {
    if (state.sendTimer && state.pollIntervalMs === ms) return;
    if (state.sendTimer) clearInterval(state.sendTimer);
    state.pollIntervalMs = ms;
    state.sendTimer = setInterval(sendControllerInput, ms);
  }

  function enterConnectedView(data) {
    state.controllerToken = data.controllerToken;
    state.sessionId = data.sessionId;
    state.roomCode = data.roomCode;
    state.playerId = data.playerId;
    state.playerName = data.playerName;
    state.seq = 0;

    el.viewPair.classList.add("hidden");
    el.viewWheel.classList.remove("hidden");

    if (data.hud) {
      state.lastHitSeq = Number(data.hud.hitSeq || 0);
      state.lastBoostSeq = Number(data.hud.boostSeq || 0);
      applyActiveGameMode(data.hud.activeGame || "lounge", data.hud);
      updateHud(data.hud);
    } else {
      applyActiveGameMode("lounge", null);
    }

    if (navigator.wakeLock && navigator.wakeLock.request) {
      navigator.wakeLock.request("screen").catch(() => {});
    }

    initGyro();
    vibrate(40);
  }

  function applyActiveGameMode(game, hud) {
    const mode = game || "lounge";
    const changed = state.activeGame !== mode;
    state.activeGame = mode;

    const isStandby = !GAME_MODES_ROTATABLE.has(mode);
    const isTank = mode === "kuleregn";
    const isDriving = mode === "f1" || mode === "turbosladd";

    el.ctrlStandbyView?.classList.toggle("hidden", !isStandby);
    el.ctrlGameHudBar?.classList.toggle("hidden", isStandby);
    el.ctrlDrivingCockpit?.classList.toggle("hidden", !isDriving);
    el.ctrlTankCockpit?.classList.toggle("hidden", !isTank);

    if (isStandby || isTank) {
      el.sensorWarn?.classList.add("hidden");
    }

    el.btnModeToggle?.classList.toggle("hidden", !isDriving);
    el.btnAutoGas?.classList.toggle("hidden", !isDriving);
    el.btnCalibrate?.classList.toggle("hidden", !isDriving);
    el.btnLookBack?.classList.toggle("hidden", mode !== "f1");

    if (el.hudGameTag) {
      el.hudGameTag.classList.remove("is-ts", "is-kr");
      if (mode === "turbosladd") {
        el.hudGameTag.textContent = "TURBOSLADD";
        el.hudGameTag.classList.add("is-ts");
      } else if (mode === "kuleregn") {
        el.hudGameTag.textContent = "STRIDSVOGN";
        el.hudGameTag.classList.add("is-kr");
      } else {
        el.hudGameTag.textContent = "F1";
      }
    }

    if (el.wheelStripeL && el.wheelStripeR) {
      const stripe = mode === "turbosladd" ? "#f97316" : "#e10600";
      el.wheelStripeL.setAttribute("fill", stripe);
      el.wheelStripeR.setAttribute("fill", stripe);
    }

    if (changed) {
      // Reset transient button states when switching between games
      state.brakeDown = false;
      state.gasDown = false;
      state.lookBackDown = false;
      state.shootDown = false;
      state.alignDown = false;
      state.moveX = 0;
      state.moveY = 0;
      state.aimX = 0;
      state.aimY = 0;
      updateJoystickKnob(el.tankMoveKnob, 0, 0);
      updateJoystickKnob(el.tankAimKnob, 0, 0);
      if (isDriving) {
        state.gyroZero = state.rawTiltDeg;
        state.steer = 0;
        updateWheelVisual(0);
      }
      if (!isStandby) vibrate([35, 35, 50]);
    }

    applyViewportRotation();
    setPollingRate(isStandby ? 350 : 33);
    syncGyroBanner();
    if (hud && isStandby) updateStandbyCard(hud);
  }

  function updateStandbyCard(hud) {
    if (el.standbyPlayerName) el.standbyPlayerName.textContent = hud.playerName || state.playerName || "Spiller";
    if (el.standbyColorDot && hud.color) el.standbyColorDot.style.background = hud.color;
    if (el.standbyRoomCode) el.standbyRoomCode.textContent = hud.roomCode || state.roomCode || "----";
    if (hud.activeGame === "other") {
      if (el.standbyTitle) el.standbyTitle.textContent = hud.gameTitle || "Pågående spill";
      if (el.standbyDesc) el.standbyDesc.textContent = "Dette spillet spilles på skjermen. Kontrolleren aktiveres automatisk i F1, Turbosladd og Stridsvogn.";
    } else {
      const cnt = hud.playerCount ? `${hud.playerCount} spiller(e) i rommet` : "Klar i rommet";
      if (el.standbyTitle) el.standbyTitle.textContent = "Pause Lounge";
      if (el.standbyDesc) el.standbyDesc.textContent = `${cnt}. Venter på at verten starter neste spill.`;
    }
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

  function foldBeta(deg) {
    const rad = (Number(deg) || 0) * (Math.PI / 180);
    return Math.asin(Math.max(-1, Math.min(1, Math.sin(rad)))) * (180 / Math.PI);
  }

  function onDeviceOrientation(e) {
    if (e.beta == null && e.gamma == null) return;
    const wasReady = state.gyroReady;
    state.gyroReady = true;
    state.gyroPermissionState = "granted";
    if (!wasReady) syncGyroBanner();

    let tilt = 0;
    if (state.activeRotation === "right") {
      tilt = foldBeta(e.beta);
    } else if (state.activeRotation === "left") {
      tilt = -foldBeta(e.beta);
    } else {
      const ang = ((getScreenAngle() % 360) + 360) % 360;
      if (ang === 90) tilt = foldBeta(e.beta);
      else if (ang === 270) tilt = -foldBeta(e.beta);
      else tilt = e.gamma || 0;
    }
    state.rawTiltDeg = tilt;

    if (state.steerMode !== "gyro") return;
    if (state.activeGame !== "f1" && state.activeGame !== "turbosladd") return;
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

  function needsGyroPermission() {
    return (
      typeof DeviceOrientationEvent !== "undefined" &&
      typeof DeviceOrientationEvent.requestPermission === "function" &&
      state.gyroPermissionState !== "granted"
    );
  }

  function attachGyroListener() {
    if (state.gyroListenerAttached) return;
    window.addEventListener("deviceorientation", onDeviceOrientation);
    state.gyroListenerAttached = true;
  }

  function syncGyroBanner() {
    if (state.gyroCheckTimer) {
      clearTimeout(state.gyroCheckTimer);
      state.gyroCheckTimer = null;
    }
    const isDriving = state.activeGame === "f1" || state.activeGame === "turbosladd";
    el.btnStandbyEnableGyro?.classList.toggle("hidden", isDriving || state.gyroPermissionState !== "prompt");

    if (!isDriving) {
      el.sensorWarn?.classList.add("hidden");
      return;
    }

    if (state.gyroPermissionState === "unsupported") {
      el.sensorWarn?.classList.remove("hidden");
      el.btnEnableGyro?.classList.add("hidden");
      if (el.sensorWarnText) el.sensorWarnText.textContent = "Nettleseren mangler gyrosensor – Touch-ratt er aktivert.";
      return;
    }

    if (
      state.gyroPermissionState === "prompt" ||
      (state.gyroPermissionState === "denied" && state.steerMode === "gyro")
    ) {
      el.sensorWarn?.classList.remove("hidden");
      el.btnEnableGyro?.classList.remove("hidden");
      if (el.sensorWarnText) el.sensorWarnText.textContent = "iOS krever tillatelse for Gyro-ratt:";
      return;
    }

    if (state.steerMode === "gyro" && !state.gyroReady) {
      el.btnEnableGyro?.classList.add("hidden");
      el.sensorWarn?.classList.add("hidden");
      state.gyroCheckTimer = setTimeout(() => {
        state.gyroCheckTimer = null;
        const stillDriving = state.activeGame === "f1" || state.activeGame === "turbosladd";
        if (stillDriving && !state.gyroReady && state.steerMode === "gyro") {
          el.sensorWarn?.classList.remove("hidden");
          if (el.sensorWarnText) {
            el.sensorWarnText.textContent = "Mottok ingen gyrosensor (krever HTTPS på noen telefoner). Bruk Touch-ratt eller kalibrer.";
          }
        }
      }, 1400);
      return;
    }

    el.sensorWarn?.classList.add("hidden");
  }

  async function requestGyroPermission() {
    if (typeof DeviceOrientationEvent === "undefined") {
      state.gyroPermissionState = "unsupported";
      setSteerMode("touch");
      syncGyroBanner();
      return false;
    }

    if (typeof DeviceOrientationEvent.requestPermission !== "function") {
      state.gyroPermissionState = "granted";
      attachGyroListener();
      syncGyroBanner();
      return true;
    }

    try {
      const res = await DeviceOrientationEvent.requestPermission();
      if (res === "granted") {
        state.gyroPermissionState = "granted";
        attachGyroListener();
        setSteerMode("gyro");
        syncGyroBanner();
        return true;
      }
      state.gyroPermissionState = "denied";
      setSteerMode("touch");
      syncGyroBanner();
      return false;
    } catch (_) {
      state.gyroPermissionState = "denied";
      setSteerMode("touch");
      syncGyroBanner();
      return false;
    }
  }

  function initGyro() {
    if (typeof DeviceOrientationEvent === "undefined") {
      state.gyroPermissionState = "unsupported";
      setSteerMode("touch");
    } else if (typeof DeviceOrientationEvent.requestPermission === "function") {
      if (state.gyroPermissionState !== "granted") {
        state.gyroPermissionState = "prompt";
      }
    } else {
      state.gyroPermissionState = "granted";
      attachGyroListener();
    }
    syncGyroBanner();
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
    syncGyroBanner();
  }

  function updateWheelVisual(norm) {
    const deg = Math.round(norm * 55);
    if (el.wheelSvg) el.wheelSvg.style.transform = `rotate(${deg}deg)`;
    if (el.gyroSteerFill) el.gyroSteerFill.style.left = `${50 + norm * 42}%`;
    if (el.touchSteerKnob) el.touchSteerKnob.style.left = `${50 + norm * 42}%`;
  }

  function updateJoystickKnob(knobEl, vx, vy) {
    if (!knobEl) return;
    knobEl.style.left = `${50 + vx * 34}%`;
    knobEl.style.top = `${50 + vy * 34}%`;
  }

  // ---------------------------------------------------------------------------
  // HUD & SYNC
  // ---------------------------------------------------------------------------
  function updateHud(hud) {
    if (!hud) return;
    const g = hud.activeGame || state.activeGame || "lounge";
    if (g !== state.activeGame) {
      applyActiveGameMode(g, hud);
    }

    if (g === "lounge" || g === "other") {
      updateStandbyCard(hud);
      return;
    }

    if (el.hudPlayerName) el.hudPlayerName.textContent = hud.playerName || state.playerName || "Spiller";
    if (el.hudColorDot && hud.color) el.hudColorDot.style.background = hud.color;

    if (g === "kuleregn") {
      const hp = Number(hud.health ?? 100);
      const maxHp = Math.max(1, Number(hud.maxHealth ?? 100));
      const tankMap = { light: "LETT", medium: "MIDDELS", heavy: "TUNG" };
      if (el.hudStatPrimary) el.hudStatPrimary.textContent = `HP ${hp}`;
      if (el.hudStatSecondary) el.hudStatSecondary.textContent = `K: ${Number(hud.kills || 0)}`;
      if (el.hudStatTertiary) el.hudStatTertiary.textContent = tankMap[hud.tank] || "TANK";
      if (el.ctrlRpmStrip) {
        const leds = el.ctrlRpmStrip.querySelectorAll(".ctrl-rpm-led");
        const lit = Math.round(Math.max(0, Math.min(1, hp / maxHp)) * leds.length);
        leds.forEach((led, idx) => led.classList.toggle("is-lit", idx < lit));
      }
      return;
    }

    // F1 or Turbosladd
    if (el.hudStatPrimary) el.hudStatPrimary.textContent = `P${hud.rank || 1}`;
    if (el.hudStatSecondary) el.hudStatSecondary.textContent = `R ${Math.min(hud.totalLaps || 3, hud.lap || 1)}/${hud.totalLaps || 3}`;
    const kmh = Number(hud.speedKmh || 0);
    if (el.hudStatTertiary) el.hudStatTertiary.textContent = `${kmh} km/t`;

    if (el.ctrlRpmStrip) {
      const leds = el.ctrlRpmStrip.querySelectorAll(".ctrl-rpm-led");
      const ratio = g === "turbosladd"
        ? Math.max(0, Math.min(1, Number(hud.driftCharge || 0) / 100))
        : Math.max(0, Math.min(1, kmh / 340));
      const lit = Math.round(ratio * leds.length);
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
          moveX: Number(state.moveX.toFixed(3)),
          moveY: Number(state.moveY.toFixed(3)),
          aimX: Number(state.aimX.toFixed(3)),
          aimY: Number(state.aimY.toFixed(3)),
          shoot: state.shootDown,
          alignTurret: state.alignDown,
        }),
      });
      const data = await resp.json();
      if (resp.status === 401 || data.disconnected) {
        disconnectLocal();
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

  function disconnectLocal() {
    if (state.sendTimer) {
      clearInterval(state.sendTimer);
      state.sendTimer = null;
    }
    if (state.gyroCheckTimer) {
      clearTimeout(state.gyroCheckTimer);
      state.gyroCheckTimer = null;
    }
    state.controllerToken = null;
    state.activeRotation = "none";
    el.viewWheel.classList.remove("is-rotated-right", "is-rotated-left");
    el.viewWheel.classList.add("hidden");
    el.viewPair.classList.remove("hidden");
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

  function bindJoystick(padEl, knobEl, ptrKey, onVec) {
    if (!padEl) return;
    const calc = (e) => {
      const rect = padEl.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const radius = Math.max(36, Math.min(rect.width, rect.height) * 0.42);
      const rawDx = (e.clientX - cx) / radius;
      const rawDy = (e.clientY - cy) / radius;
      let { vx, vy } = mapJoystickVec(state.activeRotation, rawDx, rawDy);
      const mag = Math.hypot(vx, vy);
      if (mag > 1) {
        vx /= mag;
        vy /= mag;
      }
      updateJoystickKnob(knobEl, vx, vy);
      onVec(vx, vy);
    };
    padEl.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      state[ptrKey] = e.pointerId;
      try { padEl.setPointerCapture(e.pointerId); } catch (_) {}
      calc(e);
    });
    padEl.addEventListener("pointermove", (e) => {
      if (state[ptrKey] !== e.pointerId) return;
      calc(e);
    });
    const release = (e) => {
      if (state[ptrKey] !== e.pointerId) return;
      state[ptrKey] = null;
      updateJoystickKnob(knobEl, 0, 0);
      onVec(0, 0);
    };
    padEl.addEventListener("pointerup", release);
    padEl.addEventListener("pointercancel", release);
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
    if (needsGyroPermission()) requestGyroPermission();
    performPair({ pairCode: code });
  });

  el.formRoomLookup?.addEventListener("submit", (e) => {
    e.preventDefault();
    const code = (el.inputRoomCode?.value || "").trim().toUpperCase();
    if (!code) return showPairError("Skriv inn romkoden.");
    lookupRoomPlayers(code);
  });

  el.btnModeToggle?.addEventListener("click", async () => {
    if (state.steerMode === "touch") {
      if (needsGyroPermission()) {
        const granted = await requestGyroPermission();
        if (!granted) return;
      }
      setSteerMode("gyro");
    } else {
      setSteerMode("touch");
    }
  });

  el.btnSwitchTouch?.addEventListener("click", () => {
    setSteerMode("touch");
    el.sensorWarn?.classList.add("hidden");
  });

  el.btnEnableGyro?.addEventListener("click", async () => {
    await requestGyroPermission();
  });
  el.btnStandbyEnableGyro?.addEventListener("click", async () => {
    await requestGyroPermission();
  });

  const openSettings = () => {
    updateRotateButtonLabel();
    el.ctrlSettingsModal?.classList.remove("hidden");
  };
  el.btnSettingsToggle?.addEventListener("click", openSettings);
  el.btnStandbySettings?.addEventListener("click", openSettings);
  el.btnCloseSettings?.addEventListener("click", () => el.ctrlSettingsModal?.classList.add("hidden"));
  el.ctrlSettingsModal?.addEventListener("click", (e) => {
    if (e.target === el.ctrlSettingsModal) el.ctrlSettingsModal.classList.add("hidden");
  });

  el.btnRotateMode?.addEventListener("click", () => {
    const order = ["right", "left", "auto"];
    state.rotatePref = order[(order.indexOf(state.rotatePref) + 1) % order.length];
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

  el.gyroVisualWrap?.addEventListener("pointerdown", () => {
    if (needsGyroPermission()) {
      requestGyroPermission();
      return;
    }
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

  const doDisconnect = async () => {
    el.ctrlSettingsModal?.classList.add("hidden");
    const tok = state.controllerToken;
    disconnectLocal();
    await fetch("/api/f1/controller/disconnect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ controllerToken: tok }),
    }).catch(() => {});
  };
  el.btnDisconnect?.addEventListener("click", doDisconnect);
  el.btnStandbyDisconnect?.addEventListener("click", doDisconnect);

  // Touch Steering Pad (F1 & Turbosladd)
  if (el.touchSteerPad) {
    const updateTouchSteer = (e) => {
      const rect = el.touchSteerPad.getBoundingClientRect();
      let norm = 0;
      if (state.activeRotation === "right") {
        norm = Math.max(-1, Math.min(1, (e.clientY - (rect.top + rect.height * 0.5)) / Math.max(40, rect.height * 0.42)));
      } else if (state.activeRotation === "left") {
        norm = Math.max(-1, Math.min(1, -((e.clientY - (rect.top + rect.height * 0.5)) / Math.max(40, rect.height * 0.42))));
      } else {
        norm = Math.max(-1, Math.min(1, (e.clientX - (rect.left + rect.width * 0.5)) / Math.max(40, rect.width * 0.42)));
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

  // Twin-stick tank controls (Stridsvogn)
  bindJoystick(el.tankMovePad, el.tankMoveKnob, "movePtrId", (vx, vy) => {
    state.moveX = vx;
    // Pushing joystick UP gives negative visual vy -> positive forward throttle (+1)
    state.moveY = -vy;
  });
  bindJoystick(el.tankAimPad, el.tankAimKnob, "aimPtrId", (vx, vy) => {
    state.aimX = vx;
    state.aimY = vy;
  });

  bindHoldButton(el.btnActBrake, (down) => { state.brakeDown = down; });
  bindHoldButton(el.btnActGas, (down) => { state.gasDown = down; });
  bindHoldButton(el.btnLookBack, (down) => { state.lookBackDown = down; });
  bindHoldButton(el.btnTankFire, (down) => { state.shootDown = down; if (down) vibrate(20); });
  bindHoldButton(el.btnTankAlign, (down) => { state.alignDown = down; });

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
