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
    avatar: "",

    joinRoomCode: "",
    joinTab: "new",
    joinCharWidget: null,
    standbyCharWidget: null,
    roomPlayersCache: [],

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

    // Wii Sports Resort (Bowling & Tennis)
    aim: 0,
    bowlingMode: "move", // move | angle
    bowlingHold: false,
    swingSeq: 0,
    swingPower: 0,
    swingSpin: 0,
    swingDir: 0,
    swingType: "normal",
    motionListenerAttached: false,
    lastMotionSwingAt: 0,
    bowlPeakAccel: 0,
    bowlPeakRot: 0,
    bowlLastGamma: 0,
    bowlHoldStartAt: 0,
    bowlHoldStartY: 0,
    bowlHoldStartX: 0,
    bowlHoldMidX: 0,
    // Live continuous phone motion telemetry
    phonePitch: 0,
    phoneRoll: 0,
    phoneYaw: 0,
    motionEnergy: 0,
    swingArm: 0,
    yawBaseAlpha: null,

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
    altRoomDetails: document.getElementById("altRoomDetails"),
    roomJoinPanel: document.getElementById("roomJoinPanel"),
    joinPanelRoomCode: document.getElementById("joinPanelRoomCode"),
    btnCloseJoinPanel: document.getElementById("btnCloseJoinPanel"),
    tabJoinNew: document.getElementById("tabJoinNew"),
    tabJoinExisting: document.getElementById("tabJoinExisting"),
    paneJoinNew: document.getElementById("paneJoinNew"),
    paneJoinExisting: document.getElementById("paneJoinExisting"),
    inputPhoneNewName: document.getElementById("inputPhoneNewName"),
    phoneJoinCharCreator: document.getElementById("phoneJoinCharCreator"),
    btnJoinNewFromPhone: document.getElementById("btnJoinNewFromPhone"),
    roomPlayersWrap: document.getElementById("roomPlayersWrap"),
    roomPlayersList: document.getElementById("roomPlayersList"),
    pairError: document.getElementById("pairError"),

    ctrlStandbyView: document.getElementById("ctrlStandbyView"),
    standbyColorDot: document.getElementById("standbyColorDot"),
    standbyAvatarImg: document.getElementById("standbyAvatarImg"),
    standbyPlayerName: document.getElementById("standbyPlayerName"),
    standbyRoomCode: document.getElementById("standbyRoomCode"),
    standbyTitle: document.getElementById("standbyTitle"),
    standbyDesc: document.getElementById("standbyDesc"),
    btnStandbyCustomize: document.getElementById("btnStandbyCustomize"),
    btnStandbyEnableGyro: document.getElementById("btnStandbyEnableGyro"),
    btnStandbySettings: document.getElementById("btnStandbySettings"),
    btnStandbyDisconnect: document.getElementById("btnStandbyDisconnect"),
    ctrlCharModal: document.getElementById("ctrlCharModal"),
    btnCloseCharModal: document.getElementById("btnCloseCharModal"),
    phoneStandbyCharCreator: document.getElementById("phoneStandbyCharCreator"),
    charModalError: document.getElementById("charModalError"),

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

    ctrlBowlingCockpit: document.getElementById("ctrlBowlingCockpit"),
    bowlTurnBanner: document.getElementById("bowlTurnBanner"),
    btnBowlAimMode: document.getElementById("btnBowlAimMode"),
    bowlAimVal: document.getElementById("bowlAimVal"),
    btnBowlLeft: document.getElementById("btnBowlLeft"),
    btnBowlRight: document.getElementById("btnBowlRight"),
    bowlAimSlider: document.getElementById("bowlAimSlider"),
    bowlSwingPad: document.getElementById("bowlSwingPad"),
    bowlPadTitle: document.getElementById("bowlPadTitle"),

    ctrlTennisCockpit: document.getElementById("ctrlTennisCockpit"),
    tennisPromptBanner: document.getElementById("tennisPromptBanner"),
    tennisSwingPad: document.getElementById("tennisSwingPad"),
    tennisPadTitle: document.getElementById("tennisPadTitle"),
    btnTennisLob: document.getElementById("btnTennisLob"),
    btnTennisSmash: document.getElementById("btnTennisSmash"),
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

  function getAvatarSrc(avatar) {
    if (window.CharacterCreator && typeof window.CharacterCreator.getAvatarImgSrc === "function") {
      try {
        const src = window.CharacterCreator.getAvatarImgSrc(avatar);
        if (src) return src;
      } catch (_) {}
    }
    if (!avatar) return "/assets/mons/charbear.png";
    if (String(avatar).startsWith("/") || String(avatar).startsWith("data:")) return avatar;
    return "/assets/mons/charbear.png";
  }

  function getInitialPhoneAvatar() {
    if (window.CharacterCreator && typeof window.CharacterCreator.getSavedConfigString === "function") {
      try {
        return window.CharacterCreator.getSavedConfigString();
      } catch (_) {}
    }
    return "char:h1:c_00b4d8:r1:e1:m1";
  }

  function updateStandbyAvatar(avatar) {
    if (!el.standbyAvatarImg) return;
    const src = getAvatarSrc(avatar || state.avatar);
    if (src) el.standbyAvatarImg.src = src;
  }

  function destroyJoinWidget() {
    if (state.joinCharWidget && typeof state.joinCharWidget.destroy === "function") {
      state.joinCharWidget.destroy();
    }
    state.joinCharWidget = null;
    if (el.phoneJoinCharCreator) el.phoneJoinCharCreator.innerHTML = "";
  }

  function destroyStandbyWidget() {
    if (state.standbyCharWidget && typeof state.standbyCharWidget.destroy === "function") {
      state.standbyCharWidget.destroy();
    }
    state.standbyCharWidget = null;
    if (el.phoneStandbyCharCreator) el.phoneStandbyCharCreator.innerHTML = "";
  }

  function getTakenColorsMap(players) {
    const taken = {};
    (players || []).forEach((p) => {
      if (p.id !== state.playerId && p.color) {
        taken[String(p.color).toLowerCase()] = p.name || "en annen spiller";
      }
    });
    return taken;
  }

  function initJoinCharWidget() {
    if (!el.phoneJoinCharCreator || !window.CharacterCreator || state.joinCharWidget) return;
    const initial = state.avatar || getInitialPhoneAvatar();
    state.joinCharWidget = window.CharacterCreator.renderSkribblWidget(el.phoneJoinCharCreator, {
      initialConfig: initial,
      showRandomize: false,
      showConfirmButton: false,
      autoSave: false,
    });
    if (state.joinCharWidget && typeof state.joinCharWidget.setDisabledColors === "function") {
      state.joinCharWidget.setDisabledColors(getTakenColorsMap(state.roomPlayersCache));
    }
  }

  function setJoinTab(tab) {
    const isNew = tab !== "existing";
    state.joinTab = isNew ? "new" : "existing";
    el.tabJoinNew?.classList.toggle("is-active", isNew);
    el.tabJoinNew?.setAttribute("aria-selected", isNew ? "true" : "false");
    el.tabJoinExisting?.classList.toggle("is-active", !isNew);
    el.tabJoinExisting?.setAttribute("aria-selected", !isNew ? "true" : "false");
    el.paneJoinNew?.classList.toggle("hidden", !isNew);
    el.paneJoinExisting?.classList.toggle("hidden", isNew);
    if (isNew) initJoinCharWidget();
  }

  function renderRoomPlayersList() {
    if (!el.roomPlayersList) return;
    const players = state.roomPlayersCache || [];
    if (!players.length) {
      el.roomPlayersList.innerHTML = `<div class="ctrl-empty-players">Ingen spillere funnet i rommet ennå.</div>`;
      return;
    }
    el.roomPlayersList.innerHTML = players.map((p) => `
      <button type="button" class="ctrl-pick-btn" data-pid="${esc(p.id)}">
        <span class="ctrl-pick-left">
          <img class="ctrl-pick-avatar" src="${esc(getAvatarSrc(p.avatar))}" alt="" />
          <span class="ctrl-pick-dot" style="background:${esc(p.color || "#f59e0b")};"></span>
          <span class="ctrl-pick-name">${esc(p.name)}${p.isHost ? " (Vert)" : ""}</span>
        </span>
        <span class="ctrl-pick-right">
          ${p.phoneConnected ? '<span class="ctrl-pick-phone-pill">Mobil</span>' : ""}
          <span class="ctrl-pick-arrow">Velg ›</span>
        </span>
      </button>
    `).join("");
    el.roomPlayersList.querySelectorAll("[data-pid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (needsGyroPermission()) requestGyroPermission();
        performPair({ roomCode: state.joinRoomCode, playerId: btn.dataset.pid });
      });
    });
  }

  function openStandbyCharModal() {
    if (!el.ctrlCharModal || !el.phoneStandbyCharCreator || !window.CharacterCreator) return;
    el.charModalError?.classList.add("hidden");
    el.ctrlCharModal.classList.remove("hidden");
    destroyStandbyWidget();
    state.standbyCharWidget = window.CharacterCreator.renderSkribblWidget(el.phoneStandbyCharCreator, {
      initialConfig: state.avatar || getInitialPhoneAvatar(),
      showRandomize: false,
      showConfirmButton: true,
      autoSave: false,
      onConfirm: async (encoded) => {
        el.charModalError?.classList.add("hidden");
        const resp = await fetch("/api/f1/controller/update-avatar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            controllerToken: state.controllerToken,
            avatar: encoded,
          }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) {
          if (el.charModalError) {
            el.charModalError.textContent = data.error || "Kunne ikke lagre figuren.";
            el.charModalError.classList.remove("hidden");
          }
          throw new Error(data.error || "Kunne ikke lagre figuren.");
        }
        state.avatar = data.avatar || encoded;
        try {
          localStorage.setItem("party_avatar", state.avatar);
          localStorage.setItem("party_character", state.avatar);
        } catch (_) {}
        updateStandbyAvatar(state.avatar);
        if (data.hud) updateStandbyCard(data.hud);
        vibrate(25);
        closeStandbyCharModal();
        return state.avatar;
      },
    });
  }

  function closeStandbyCharModal() {
    el.ctrlCharModal?.classList.add("hidden");
    destroyStandbyWidget();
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
    const cleanCode = (roomCode || "").trim().toUpperCase();
    if (!cleanCode) return showPairError("Skriv inn romkoden.");
    state.joinRoomCode = cleanCode;
    if (el.joinPanelRoomCode) el.joinPanelRoomCode.textContent = cleanCode;
    try {
      const resp = await fetch(`/api/f1/controller/room-players?room=${encodeURIComponent(cleanCode)}`);
      const data = await resp.json();
      if (!data.ok) {
        el.roomJoinPanel?.classList.add("hidden");
        showPairError(data.error || "Fant ingen aktive spillere i rommet.");
        return;
      }
      state.joinRoomCode = data.roomCode || cleanCode;
      if (el.joinPanelRoomCode) el.joinPanelRoomCode.textContent = state.joinRoomCode;
      state.roomPlayersCache = Array.isArray(data.players) ? data.players : [];
      el.roomJoinPanel?.classList.remove("hidden");
      el.roomPlayersWrap?.classList.remove("hidden");
      renderRoomPlayersList();
      if (state.joinCharWidget && typeof state.joinCharWidget.setDisabledColors === "function") {
        state.joinCharWidget.setDisabledColors(getTakenColorsMap(state.roomPlayersCache));
      }
      setJoinTab(state.joinTab || "new");
    } catch (_) {
      showPairError("Kunne ikke hente spillere i rommet.");
    }
  }

  async function joinNewFromPhone() {
    clearPairError();
    const code = (state.joinRoomCode || el.inputRoomCode?.value || "").trim().toUpperCase();
    const pname = (el.inputPhoneNewName?.value || "").trim();
    if (!code) return showPairError("Skriv inn romkoden.");
    if (!pname) {
      el.inputPhoneNewName?.focus();
      return showPairError("Skriv inn navnet ditt først.");
    }
    let avatar = state.avatar || getInitialPhoneAvatar();
    if (state.joinCharWidget && window.CharacterCreator && typeof window.CharacterCreator.encodeConfig === "function") {
      try {
        avatar = window.CharacterCreator.encodeConfig(state.joinCharWidget.getConfig());
      } catch (_) {}
    }
    if (el.btnJoinNewFromPhone) {
      el.btnJoinNewFromPhone.disabled = true;
      el.btnJoinNewFromPhone.textContent = "Kobler til…";
    }
    try {
      const resp = await fetch("/api/f1/controller/join-room", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomCode: code, playerName: pname, avatar }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        showPairError(data.error || "Kunne ikke bli med i rommet.");
        return;
      }
      try {
        localStorage.setItem("spillhjornet_player_name", pname);
        localStorage.setItem("party_avatar", data.avatar || avatar);
        localStorage.setItem("party_character", data.avatar || avatar);
      } catch (_) {}
      enterConnectedView(data);
    } catch (_) {
      showPairError("Nettverksfeil mot serveren.");
    } finally {
      if (el.btnJoinNewFromPhone) {
        el.btnJoinNewFromPhone.disabled = false;
        el.btnJoinNewFromPhone.textContent = "Bli med i rommet";
      }
    }
  }

  function setPollingRate(ms) {
    if (state.sendTimer && state.pollIntervalMs === ms) return;
    if (state.sendTimer) clearInterval(state.sendTimer);
    state.pollIntervalMs = ms;
    state.sendTimer = setInterval(sendControllerInput, ms);
  }

  function enterConnectedView(data) {
    destroyJoinWidget();
    el.roomJoinPanel?.classList.add("hidden");

    state.controllerToken = data.controllerToken;
    state.sessionId = data.sessionId;
    state.roomCode = data.roomCode;
    state.playerId = data.playerId;
    state.playerName = data.playerName;
    state.avatar = data.avatar || (data.hud && data.hud.avatar) || state.avatar || "";
    state.seq = 0;

    el.viewPair.classList.add("hidden");
    el.viewWheel.classList.remove("hidden");
    updateStandbyAvatar(state.avatar);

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

    const isBowling = mode === "bowling";
    const isTennis = mode === "tennis";
    const isTank = mode === "kuleregn";
    const isDriving = mode === "f1" || mode === "turbosladd";
    const isStandby = !(isDriving || isTank || isBowling || isTennis);

    el.ctrlStandbyView?.classList.toggle("hidden", !isStandby);
    el.ctrlGameHudBar?.classList.toggle("hidden", isStandby);
    el.ctrlDrivingCockpit?.classList.toggle("hidden", !isDriving);
    el.ctrlTankCockpit?.classList.toggle("hidden", !isTank);
    el.ctrlBowlingCockpit?.classList.toggle("hidden", !isBowling);
    el.ctrlTennisCockpit?.classList.toggle("hidden", !isTennis);

    if (isStandby || isTank) {
      el.sensorWarn?.classList.add("hidden");
    }

    el.btnModeToggle?.classList.toggle("hidden", !isDriving);
    el.btnAutoGas?.classList.toggle("hidden", !isDriving);
    el.btnCalibrate?.classList.toggle("hidden", !isDriving);
    el.btnLookBack?.classList.toggle("hidden", mode !== "f1");

    if (el.hudGameTag) {
      el.hudGameTag.classList.remove("is-ts", "is-kr", "is-bw", "is-tn");
      if (mode === "turbosladd") {
        el.hudGameTag.textContent = "TURBOSLADD";
        el.hudGameTag.classList.add("is-ts");
      } else if (mode === "kuleregn") {
        el.hudGameTag.textContent = "STRIDSVOGN";
        el.hudGameTag.classList.add("is-kr");
      } else if (mode === "bowling") {
        el.hudGameTag.textContent = "BOWLING";
        el.hudGameTag.classList.add("is-bw");
      } else if (mode === "tennis") {
        el.hudGameTag.textContent = "TENNIS";
        el.hudGameTag.classList.add("is-tn");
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
      state.bowlingHold = false;
      state.bowlPeakAccel = 0;
      state.bowlPeakRot = 0;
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
    if (hud.avatar) {
      state.avatar = hud.avatar;
      updateStandbyAvatar(hud.avatar);
    }
    if (hud.activeGame === "other") {
      if (el.standbyTitle) el.standbyTitle.textContent = hud.gameTitle || "Pågående spill";
      if (el.standbyDesc) el.standbyDesc.textContent = "Dette spillet spilles på skjermen. Kontrolleren aktiveres automatisk i F1, Turbosladd, Stridsvogn, Bowling og Tennis.";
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
    if (e.gamma != null) {
      state.bowlLastGamma = Number(e.gamma) || 0;
      state.phoneRoll = Math.max(-1, Math.min(1, Number(e.gamma) / 50));
    }
    if (e.beta != null) {
      state.phonePitch = Math.max(-1, Math.min(1, (Number(e.beta) - 45) / 55));
    }
    if (e.alpha != null) {
      const a = Number(e.alpha) || 0;
      if (state.yawBaseAlpha === null) state.yawBaseAlpha = a;
      let diff = ((a - state.yawBaseAlpha + 540) % 360) - 180;
      // Gently re-center yaw baseline so horizontal turns stay natural
      state.yawBaseAlpha = (state.yawBaseAlpha + diff * 0.015 + 360) % 360;
      diff = ((a - state.yawBaseAlpha + 540) % 360) - 180;
      state.phoneYaw = Math.max(-1, Math.min(1, -diff / 55));
    }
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
    if (!state.gyroListenerAttached) {
      window.addEventListener("deviceorientation", onDeviceOrientation);
      state.gyroListenerAttached = true;
    }
    if (!state.motionListenerAttached && typeof DeviceMotionEvent !== "undefined") {
      window.addEventListener("devicemotion", onDeviceMotion);
      state.motionListenerAttached = true;
    }
  }

  function flashSportPad(padEl) {
    if (!padEl) return;
    padEl.classList.add("is-swing-flash");
    setTimeout(() => padEl.classList.remove("is-swing-flash"), 190);
  }

  function fireSportSwing(power, spin, dir, swingType) {
    state.swingSeq += 1;
    state.swingPower = Math.max(0.25, Math.min(1.0, Number(power) || 0.72));
    state.swingSpin = Math.max(-1.0, Math.min(1.0, Number(spin) || 0.0));
    state.swingDir = Math.max(-1.0, Math.min(1.0, Number(dir) || 0.0));
    state.swingType = swingType || "normal";
    state.lastMotionSwingAt = performance.now();
    vibrate(swingType === "smash" ? [35, 25, 55] : 38);
    if (state.activeGame === "bowling") flashSportPad(el.bowlSwingPad);
    if (state.activeGame === "tennis") flashSportPad(el.tennisSwingPad);
    // Flush right away (retry on next tick if an earlier POST is in flight)
    if (state.sending) {
      setTimeout(() => sendControllerInput(), 24);
    } else {
      sendControllerInput();
    }
  }

  function onDeviceMotion(e) {
    const acc = e.acceleration || e.accelerationIncludingGravity;
    const rot = e.rotationRate;
    if (!acc && !rot) return;
    const ax = Number(acc?.x || 0);
    const ay = Number(acc?.y || 0);
    const az = Number(acc?.z || 0);
    const hasLinear = Boolean(e.acceleration && (e.acceleration.x != null || e.acceleration.y != null));
    const linMag = hasLinear ? Math.hypot(ax, ay, az) : Math.max(0, Math.hypot(ax, ay, az) - 9.81);
    const rAlpha = Number(rot?.alpha || 0);
    const rBeta = Number(rot?.beta || 0);
    const rGamma = Number(rot?.gamma || 0);
    const rotMag = Math.hypot(rAlpha, rBeta, rGamma);
    const liveEnergy = Math.max(0, Math.min(1, Math.max(linMag / 16, rotMag / 340)));
    if (liveEnergy > state.motionEnergy) state.motionEnergy = liveEnergy;
    const liveArm = Math.max(-1, Math.min(1, (ay / 14) + (rBeta / 240)));
    state.swingArm = state.swingArm * 0.45 + liveArm * 0.55;

    // Bowling: sample peak motion while holding the grip pad
    if (state.activeGame === "bowling" && state.bowlingHold) {
      if (linMag > state.bowlPeakAccel) state.bowlPeakAccel = linMag;
      if (rotMag > state.bowlPeakRot) state.bowlPeakRot = rotMag;
      // Forward punch detection (auto-release feel if swinging hard)
      const now = performance.now();
      if (now - state.bowlHoldStartAt > 260 && (linMag > 15 || rotMag > 310) && now - state.lastMotionSwingAt > 750) {
        const power = Math.max(0.45, Math.min(1.0, Math.max(linMag / 22, rotMag / 480)));
        const spin = Math.max(-1, Math.min(1, (-rGamma / 260) + (state.bowlLastGamma / 55)));
        const dir = Math.max(-0.85, Math.min(0.85, -ax / 18));
        state.bowlingHold = false;
        el.bowlSwingPad?.classList.remove("is-holding");
        fireSportSwing(power, spin, dir, "normal");
      }
      return;
    }

    // Tennis: automatic Wii-remote swing detection
    if (state.activeGame === "tennis") {
      const now = performance.now();
      if (now - state.lastMotionSwingAt < 320) return;
      if (linMag > 10.5 || rotMag > 210) {
        const power = Math.max(0.4, Math.min(1.0, Math.max(linMag / 20, rotMag / 440)));
        let swingType = rBeta > 160 || ay > 11 ? "smash" : (rGamma < -95 ? "backhand" : "forehand");
        if (az > 11 && linMag < 16) swingType = "lob";
        const dir = Math.max(-1, Math.min(1, rAlpha / 240));
        const spin = Math.max(-1, Math.min(1, rBeta / 280));
        fireSportSwing(power, spin, dir, swingType);
      }
    }
  }

  function syncGyroBanner() {
    if (state.gyroCheckTimer) {
      clearTimeout(state.gyroCheckTimer);
      state.gyroCheckTimer = null;
    }
    const isDriving = state.activeGame === "f1" || state.activeGame === "turbosladd";
    const isSport = state.activeGame === "bowling" || state.activeGame === "tennis";
    const needsMotion = isDriving || isSport;
    el.btnStandbyEnableGyro?.classList.toggle("hidden", needsMotion || state.gyroPermissionState !== "prompt");

    if (!needsMotion) {
      el.sensorWarn?.classList.add("hidden");
      return;
    }

    if (state.gyroPermissionState === "unsupported") {
      el.sensorWarn?.classList.remove("hidden");
      el.btnEnableGyro?.classList.add("hidden");
      if (el.sensorWarnText) {
        el.sensorWarnText.textContent = isSport
          ? "Mangler bevegelsessensor – bruk touch-sveip for å kaste/slå."
          : "Nettleseren mangler gyrosensor – Touch-ratt er aktivert.";
      }
      return;
    }

    if (
      state.gyroPermissionState === "prompt" ||
      (state.gyroPermissionState === "denied" && (isSport || state.steerMode === "gyro"))
    ) {
      el.sensorWarn?.classList.remove("hidden");
      el.btnEnableGyro?.classList.remove("hidden");
      if (el.sensorWarnText) el.sensorWarnText.textContent = "iOS krever tillatelse for bevegelsessensor:";
      return;
    }

    if (isDriving && state.steerMode === "gyro" && !state.gyroReady) {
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
    if (typeof DeviceOrientationEvent === "undefined" && typeof DeviceMotionEvent === "undefined") {
      state.gyroPermissionState = "unsupported";
      setSteerMode("touch");
      syncGyroBanner();
      return false;
    }

    const reqOrient = typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function";
    const reqMotion = typeof DeviceMotionEvent !== "undefined" && typeof DeviceMotionEvent.requestPermission === "function";

    if (!reqOrient && !reqMotion) {
      state.gyroPermissionState = "granted";
      attachGyroListener();
      syncGyroBanner();
      return true;
    }

    try {
      let granted = false;
      if (reqOrient) {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res === "granted") granted = true;
      }
      if (reqMotion) {
        const mres = await DeviceMotionEvent.requestPermission();
        if (mres === "granted") granted = true;
      }
      if (granted) {
        state.gyroPermissionState = "granted";
        attachGyroListener();
        if (state.activeGame === "f1" || state.activeGame === "turbosladd") setSteerMode("gyro");
        syncGyroBanner();
        return true;
      }
      state.gyroPermissionState = "denied";
      if (state.activeGame === "f1" || state.activeGame === "turbosladd") setSteerMode("touch");
      syncGyroBanner();
      return false;
    } catch (_) {
      state.gyroPermissionState = "denied";
      if (state.activeGame === "f1" || state.activeGame === "turbosladd") setSteerMode("touch");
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

    if (g === "bowling") {
      const frame = Number(hud.bowlingFrame || 1);
      const tot = Number(hud.bowlingTotalFrames || 5);
      const roll = Number(hud.bowlingRoll || 1);
      const score = Number(hud.bowlingScore || 0);
      if (el.hudStatPrimary) el.hudStatPrimary.textContent = `F ${frame}/${tot}`;
      if (el.hudStatSecondary) el.hudStatSecondary.textContent = `Kast ${roll}`;
      if (el.hudStatTertiary) el.hudStatTertiary.textContent = `${score} p`;
      if (el.bowlTurnBanner) {
        const myTurn = Boolean(hud.isMyTurn);
        el.bowlTurnBanner.classList.toggle("is-my-turn", myTurn);
        el.bowlTurnBanner.textContent = hud.sportPrompt || (myTurn ? `DIN TUR! Frame ${frame} • Kast ${roll}` : `Venter på ${hud.turnPlayerName || "spiller"}…`);
      }
      if (el.bowlPadTitle) el.bowlPadTitle.textContent = hud.isMyTurn ? "HOLD & SVING" : "VENT PÅ TUR";
      if (el.ctrlRpmStrip) {
        const leds = el.ctrlRpmStrip.querySelectorAll(".ctrl-rpm-led");
        const lit = Math.round(Math.max(0, Math.min(1, frame / Math.max(1, tot))) * leds.length);
        leds.forEach((led, idx) => led.classList.toggle("is-lit", idx < lit));
      }
      return;
    }

    if (g === "tennis") {
      const ga = Number(hud.tennisGamesA || 0);
      const gb = Number(hud.tennisGamesB || 0);
      const team = hud.tennisTeam === "B" ? "RØD" : "BLÅ";
      if (el.hudStatPrimary) el.hudStatPrimary.textContent = `${ga}–${gb}`;
      if (el.hudStatSecondary) el.hudStatSecondary.textContent = String(hud.tennisPoints || "0 – 0");
      if (el.hudStatTertiary) el.hudStatTertiary.textContent = `LAG ${team}`;
      if (el.tennisPromptBanner) {
        el.tennisPromptBanner.classList.toggle("is-serve", Boolean(hud.canServe));
        el.tennisPromptBanner.textContent = hud.sportPrompt || (hud.canServe ? "SERV! Sving for å serve!" : "Klar til å svinge!");
      }
      if (el.tennisPadTitle) el.tennisPadTitle.textContent = hud.canServe ? "SVING FOR SERV" : "SVING MOBILEN";
      if (el.ctrlRpmStrip) {
        const leds = el.ctrlRpmStrip.querySelectorAll(".ctrl-rpm-led");
        leds.forEach((led, idx) => led.classList.toggle("is-lit", hud.canServe ? idx % 2 === 0 : idx < 4));
      }
      return;
    }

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
          aim: Number(state.aim.toFixed(3)),
          bowlingMode: state.bowlingMode,
          bowlingHold: state.bowlingHold,
          swingSeq: state.swingSeq,
          swingPower: Number(state.swingPower.toFixed(3)),
          swingSpin: Number(state.swingSpin.toFixed(3)),
          swingDir: Number(state.swingDir.toFixed(3)),
          swingType: state.swingType,
          phonePitch: Number(state.phonePitch.toFixed(3)),
          phoneRoll: Number(state.phoneRoll.toFixed(3)),
          phoneYaw: Number(state.phoneYaw.toFixed(3)),
          motionEnergy: Number(state.motionEnergy.toFixed(3)),
          swingArm: Number(state.swingArm.toFixed(3)),
        }),
      });
      state.motionEnergy *= 0.84;
      state.swingArm *= 0.78;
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
    closeStandbyCharModal();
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

  el.tabJoinNew?.addEventListener("click", () => setJoinTab("new"));
  el.tabJoinExisting?.addEventListener("click", () => setJoinTab("existing"));
  el.btnCloseJoinPanel?.addEventListener("click", () => {
    destroyJoinWidget();
    el.roomJoinPanel?.classList.add("hidden");
  });
  el.btnJoinNewFromPhone?.addEventListener("click", () => {
    if (needsGyroPermission()) requestGyroPermission();
    joinNewFromPhone();
  });
  el.btnStandbyCustomize?.addEventListener("click", openStandbyCharModal);
  el.btnCloseCharModal?.addEventListener("click", closeStandbyCharModal);
  el.ctrlCharModal?.addEventListener("click", (e) => {
    if (e.target === el.ctrlCharModal) closeStandbyCharModal();
  });
  window.addEventListener("character-creator-ready", () => {
    if (state.avatar) updateStandbyAvatar(state.avatar);
    if (state.roomPlayersCache.length) renderRoomPlayersList();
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

  // Bowling controls (aim + motion throw + upward touch-flick fallback)
  const updateBowlAimLabel = () => {
    if (el.bowlAimSlider) el.bowlAimSlider.value = String(state.aim);
    if (!el.bowlAimVal) return;
    if (Math.abs(state.aim) < 0.06) el.bowlAimVal.textContent = "Senter";
    else {
      const pct = Math.round(Math.abs(state.aim) * 100);
      el.bowlAimVal.textContent = `${state.aim < 0 ? "Venstre" : "Høyre"} ${pct}%`;
    }
  };
  el.btnBowlAimMode?.addEventListener("click", () => {
    state.bowlingMode = state.bowlingMode === "move" ? "angle" : "move";
    el.btnBowlAimMode.textContent = state.bowlingMode === "move" ? "Posisjon" : "Vinkel";
    vibrate(15);
  });
  el.bowlAimSlider?.addEventListener("input", () => {
    state.aim = Math.max(-1, Math.min(1, Number(el.bowlAimSlider.value) || 0));
    updateBowlAimLabel();
  });
  el.btnBowlLeft?.addEventListener("click", () => {
    state.aim = Math.max(-1, state.aim - 0.14);
    updateBowlAimLabel();
    vibrate(12);
  });
  el.btnBowlRight?.addEventListener("click", () => {
    state.aim = Math.min(1, state.aim + 0.14);
    updateBowlAimLabel();
    vibrate(12);
  });
  if (el.bowlSwingPad) {
    let bowlPtr = null;
    el.bowlSwingPad.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (needsGyroPermission()) requestGyroPermission();
      bowlPtr = e.pointerId;
      try { el.bowlSwingPad.setPointerCapture(e.pointerId); } catch (_) {}
      state.bowlingHold = true;
      state.bowlPeakAccel = 0;
      state.bowlPeakRot = 0;
      state.bowlHoldStartAt = performance.now();
      state.bowlHoldStartY = e.clientY;
      state.bowlHoldStartX = e.clientX;
      state.bowlHoldMidX = e.clientX;
      el.bowlSwingPad.classList.add("is-holding");
      vibrate(18);
    });
    el.bowlSwingPad.addEventListener("pointermove", (e) => {
      if (bowlPtr !== e.pointerId) return;
      state.bowlHoldMidX = (state.bowlHoldMidX * 0.7) + (e.clientX * 0.3);
      state.phoneRoll = Math.max(-1, Math.min(1, (e.clientX - state.bowlHoldStartX) / 110));
      state.phonePitch = Math.max(-1, Math.min(1, (e.clientY - state.bowlHoldStartY) / 120));
      state.motionEnergy = Math.max(state.motionEnergy, Math.min(1, Math.hypot(e.clientX - state.bowlHoldStartX, e.clientY - state.bowlHoldStartY) / 130));
      state.swingArm = Math.max(-1, Math.min(1, (state.bowlHoldStartY - e.clientY) / 120));
    });
    const endBowl = (e) => {
      if (bowlPtr !== e.pointerId) return;
      bowlPtr = null;
      const wasHolding = state.bowlingHold;
      state.bowlingHold = false;
      el.bowlSwingPad.classList.remove("is-holding");
      if (!wasHolding) return;
      const dt = Math.max(0.08, (performance.now() - state.bowlHoldStartAt) / 1000);
      const dy = state.bowlHoldStartY - e.clientY; // positive = flicked upward
      const dx = e.clientX - state.bowlHoldStartX;
      const curve = (e.clientX - state.bowlHoldMidX) / 60;
      if (state.bowlPeakAccel > 7.5 || state.bowlPeakRot > 130) {
        const power = Math.max(0.42, Math.min(1.0, Math.max(state.bowlPeakAccel / 21, state.bowlPeakRot / 450)));
        const spin = Math.max(-1, Math.min(1, state.bowlLastGamma / 45));
        fireSportSwing(power, spin, Math.max(-0.7, Math.min(0.7, dx / 180)), "normal");
      } else if (dy > 45) {
        const speed = dy / dt;
        const power = Math.max(0.42, Math.min(1.0, speed / 950));
        const dir = Math.max(-0.85, Math.min(0.85, dx / 140));
        const spin = Math.max(-1, Math.min(1, curve));
        fireSportSwing(power, spin, dir, "normal");
      }
    };
    el.bowlSwingPad.addEventListener("pointerup", endBowl);
    el.bowlSwingPad.addEventListener("pointercancel", endBowl);
  }

  // Tennis controls (motion swing + swipe fallback + Lob/Smash buttons)
  if (el.tennisSwingPad) {
    let tnPtr = null;
    let tnStartX = 0;
    let tnStartY = 0;
    let tnStartAt = 0;
    el.tennisSwingPad.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (needsGyroPermission()) requestGyroPermission();
      tnPtr = e.pointerId;
      tnStartX = e.clientX;
      tnStartY = e.clientY;
      tnStartAt = performance.now();
      try { el.tennisSwingPad.setPointerCapture(e.pointerId); } catch (_) {}
      el.tennisSwingPad.classList.add("is-holding");
    });
    el.tennisSwingPad.addEventListener("pointermove", (e) => {
      if (tnPtr !== e.pointerId) return;
      const dx = e.clientX - tnStartX;
      const dy = tnStartY - e.clientY;
      state.phoneRoll = Math.max(-1, Math.min(1, dx / 110));
      state.phonePitch = Math.max(-1, Math.min(1, dy / 110));
      state.motionEnergy = Math.max(state.motionEnergy, Math.min(1, Math.hypot(dx, dy) / 120));
      state.swingArm = Math.max(-1, Math.min(1, dy / 110));
    });
    const endTennis = (e) => {
      if (tnPtr !== e.pointerId) return;
      tnPtr = null;
      el.tennisSwingPad.classList.remove("is-holding");
      const dt = Math.max(0.06, (performance.now() - tnStartAt) / 1000);
      const dx = e.clientX - tnStartX;
      const dy = tnStartY - e.clientY; // positive = up
      const dist = Math.hypot(dx, dy);
      const power = dist > 20 ? Math.max(0.48, Math.min(1.0, (dist / dt) / 1050)) : 0.78;
      const dir = Math.max(-1, Math.min(1, dx / 120));
      const spin = Math.max(-1, Math.min(1, (dy - 40) / 140));
      let stype = dx < -35 ? "backhand" : "forehand";
      if (dy > 110 && Math.abs(dx) < 55) stype = "smash";
      fireSportSwing(power, spin, dir, stype);
    };
    el.tennisSwingPad.addEventListener("pointerup", endTennis);
    el.tennisSwingPad.addEventListener("pointercancel", endTennis);
  }
  el.btnTennisLob?.addEventListener("click", () => {
    if (needsGyroPermission()) requestGyroPermission();
    fireSportSwing(0.62, -0.3, 0, "lob");
  });
  el.btnTennisSmash?.addEventListener("click", () => {
    if (needsGyroPermission()) requestGyroPermission();
    fireSportSwing(1.0, 0.55, 0, "smash");
  });

  el.viewWheel?.addEventListener("selectstart", (e) => e.preventDefault());
  el.viewWheel?.addEventListener("contextmenu", (e) => e.preventDefault());

  updateRotateButtonLabel();

  // Auto-pair if ?pair=XXXX is in query string, or open room join & character creator if ?room=CODE
  const params = new URLSearchParams(window.location.search);
  const autoPair = (params.get("pair") || "").trim().toUpperCase();
  const roomParam = (params.get("room") || params.get("code") || "").trim().toUpperCase();
  if (el.inputPhoneNewName) {
    try {
      const savedName = localStorage.getItem("spillhjornet_player_name") || "";
      if (savedName) el.inputPhoneNewName.value = savedName;
    } catch (_) {}
  }
  if (autoPair) {
    if (el.inputPairCode) el.inputPairCode.value = autoPair;
    performPair({ pairCode: autoPair });
  } else if (roomParam) {
    if (el.inputRoomCode) el.inputRoomCode.value = roomParam;
    if (el.altRoomDetails) el.altRoomDetails.open = true;
    setJoinTab("new");
    lookupRoomPlayers(roomParam);
  }
})();
