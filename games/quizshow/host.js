(() => {
  "use strict";

  const ICON_SVGS = {
    landmark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 22h18"/><path d="M6 18v-7"/><path d="M10 18v-7"/><path d="M14 18v-7"/><path d="M18 18v-7"/><polygon points="12 2 20 7 4 7"/></svg>',
    globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
    atom: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2"/><ellipse cx="12" cy="12" rx="10" ry="4"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(120 12 12)"/></svg>',
    sparkles: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.8L20 10.7l-5.8 1.9L12 18.4l-1.9-5.8L4 10.7l6.1-1.9L12 3z"/></svg>',
    trophy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>',
    music: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
    film: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="20" rx="2.2"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/></svg>',
    cpu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/></svg>',
    flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg>',
    utensils: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>',
    leaf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
    grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>',
    layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
    pokeball: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><line x1="2.5" y1="12" x2="8.8" y2="12"/><line x1="15.2" y1="12" x2="21.5" y2="12"/><circle cx="12" cy="12" r="3.2"/></svg>',
    star_mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.5a3.5 3.5 0 0 0-3.5 3.5v6a3.5 3.5 0 0 0 7 0V6A3.5 3.5 0 0 0 12 2.5z"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0"/><line x1="12" y1="18" x2="12" y2="21.5"/><line x1="8.5" y1="21.5" x2="15.5" y2="21.5"/></svg>',
    graduation_cap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10 12 5 2 10l10 5 10-5z"/><path d="M6 12v5c0 2 3 3 6 3s6-1 6-3v-5"/><path d="M22 10v6"/></svg>',
    gamepad: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="4"/><path d="M6 12h4M8 10v4"/><circle cx="15.5" cy="10.5" r=".8" fill="currentColor"/><circle cx="18" cy="13" r=".8" fill="currentColor"/></svg>',
    bird: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 7h.01"/><path d="M3.4 18H12a8 8 0 0 0 8-8V7a4 4 0 0 0-7.28-2.3L2 20"/><path d="m20 7 2 .5-2 .5"/><path d="M10 18v3"/><path d="M14 17.75V21"/><path d="M7 18a6 6 0 0 0 3.84-10.61"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    forehead: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="6" rx="2"/><circle cx="12" cy="14" r="5"/><path d="M9.5 14h.01M14.5 14h.01"/><path d="M10 16.5c.6.6 1.3.9 2 .9s1.4-.3 2-.9"/></svg>',
    heart_pulse: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/><path d="M3.22 12H9.5l1.5-3 2 6 1.5-3h6.27"/></svg>',
    brush: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9.06 11.9 8.07-8.06a2.85 2.85 0 1 1 4.03 4.03l-8.06 8.08"/><path d="M7.07 14.94c-1.66 0-3 1.35-3 3.02 0 1.33-2.5 1.52-2 2.02 1.08 1.1 2.49 2.02 4 2.02 2.2 0 4-1.8 4-4.04a3.01 3.01 0 0 0-3-3.02z"/></svg>',
    bowling: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><circle cx="10" cy="8.5" r="1.1" fill="currentColor"/><circle cx="14" cy="8.5" r="1.1" fill="currentColor"/><circle cx="12" cy="12" r="1.1" fill="currentColor"/></svg>',
    tennis: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M4.6 7.5a7.5 7.5 0 0 1 0 9"/><path d="M19.4 7.5a7.5 7.5 0 0 0 0 9"/></svg>',
  };

  function iconSvg(name) {
    return ICON_SVGS[name] || ICON_SVGS.sparkles;
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function avatarSrc(avatar, fallbackColor) {
    const av = avatar || `char:h1:c_${String(fallbackColor || "#ffd13b").replace("#", "")}:r1:e1:m1`;
    if (window.CharacterCreator && typeof window.CharacterCreator.getAvatarImgSrc === "function") {
      try {
        return window.CharacterCreator.getAvatarImgSrc(av);
      } catch (_) {}
    }
    return "";
  }

  function avatarImg(avatar, fallbackColor, size = 72) {
    const src = avatarSrc(avatar, fallbackColor);
    if (!src) {
      return `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${esc(fallbackColor || "#ffd13b")};border:3px solid #14151a;"></div>`;
    }
    return `<img src="${esc(src)}" alt="" class="qs-pixel-avatar" width="${size}" height="${size}" style="width:${size}px;height:${size}px;" />`;
  }

  const STORAGE_KEY = "quizshow_host_session_v1";
  const params = new URLSearchParams(window.location.search);

  const app = {
    meta: { modes: [], categories: [], pappskalleDecks: [], tegneDecks: [], lanIp: null },
    roomCode: "",
    hostToken: "",
    state: null,
    soundOn: true,
    audioCtx: null,
    lastToastSeq: 0,
    lastSoundSeq: 0,
    lastPlayerCount: 0,
    lastLobbyKey: "",
    lastDrawerKey: "",
    lastStageKey: "",
    lastFinishedKey: "",
    lastQrUrl: "",
    toastTimer: null,
    pollTimer: null,
    pollMs: 350,
    pollInFlight: false,
    tegneRenderedRev: -1,
    tegneLastGuessSeq: -1,
    tegneLastHint: "",
    tegneTurnKey: "",
    actionInFlight: false,
    lastVersion: 0,
    recreatingRoom: false,
    bzwBoardGoal: 0,
    bzwBoardCoords: [],
    bzwPawnPos: {},
    bzwPawnTarget: {},
    bzwPawnTimers: {},
    bzwPawnEls: {},
  };

  const el = {
    topbarModeTabs: document.getElementById("topbarModeTabs"),
    settingsCountTag: document.getElementById("settingsCountTag"),
    btnOpenSettings: document.getElementById("btnOpenSettings"),
    btnSummaryOpenSettings: document.getElementById("btnSummaryOpenSettings"),
    topbarRoomCode: document.getElementById("topbarRoomCode"),
    btnOpenQrModal: document.getElementById("btnOpenQrModal"),
    btnToggleSound: document.getElementById("btnToggleSound"),
    soundIconOn: document.getElementById("soundIconOn"),
    soundIconOff: document.getElementById("soundIconOff"),
    btnBackToLobby: document.getElementById("btnBackToLobby"),
    qsToast: document.getElementById("qsToast"),

    viewLobby: document.getElementById("viewLobby"),
    lobbyHeroTitle: document.getElementById("lobbyHeroTitle"),
    lobbyHeroSub: document.getElementById("lobbyHeroSub"),
    lobbySummaryText: document.getElementById("lobbySummaryText"),
    lobbyQrWrap: document.getElementById("lobbyQrWrap"),
    lobbyRoomCode: document.getElementById("lobbyRoomCode"),
    lobbyJoinUrl: document.getElementById("lobbyJoinUrl"),
    btnCopyJoinUrl: document.getElementById("btnCopyJoinUrl"),
    lanHint: document.getElementById("lanHint"),
    lobbyPlayerCount: document.getElementById("lobbyPlayerCount"),
    lobbyPlayersList: document.getElementById("lobbyPlayersList"),
    btnStartGame: document.getElementById("btnStartGame"),
    lobbyStartError: document.getElementById("lobbyStartError"),

    drawerSettings: document.getElementById("drawerSettings"),
    btnCloseSettings: document.getElementById("btnCloseSettings"),
    btnSettingsDone: document.getElementById("btnSettingsDone"),
    modeGrid: document.getElementById("modeGrid"),
    settingsModeLabel: document.getElementById("settingsModeLabel"),
    modeSettingsGrid: document.getElementById("modeSettingsGrid"),
    categorySectionTitle: document.getElementById("categorySectionTitle"),
    categoryCountNote: document.getElementById("categoryCountNote"),
    categoryGrid: document.getElementById("categoryGrid"),
    btnCatsAll: document.getElementById("btnCatsAll"),
    btnCatsRandom: document.getElementById("btnCatsRandom"),
    btnCatsClear: document.getElementById("btnCatsClear"),

    viewJeopardy: document.getElementById("viewJeopardy"),
    jeopardyStage: document.getElementById("jeopardyStage"),
    jeopardyScoreboard: document.getElementById("jeopardyScoreboard"),

    viewBezzerwizzer: document.getElementById("viewBezzerwizzer"),
    bzwBoardWrap: document.getElementById("bzwBoardWrap"),
    bzwStage: document.getElementById("bzwStage"),
    bzwScoreboard: document.getElementById("bzwScoreboard"),

    viewPappskalle: document.getElementById("viewPappskalle"),
    pappskalleStage: document.getElementById("pappskalleStage"),

    viewTegne: document.getElementById("viewTegne"),
    tegneStage: document.getElementById("tegneStage"),
    tegneScoreboard: document.getElementById("tegneScoreboard"),

    viewFinished: document.getElementById("viewFinished"),
    finishedTitle: document.getElementById("finishedTitle"),
    finishedPodium: document.getElementById("finishedPodium"),
    finishedTable: document.getElementById("finishedTable"),
    btnPlayAgain: document.getElementById("btnPlayAgain"),
    btnFinishedLobby: document.getElementById("btnFinishedLobby"),

    modalQr: document.getElementById("modalQr"),
    btnCloseQrModal: document.getElementById("btnCloseQrModal"),
    modalQrWrap: document.getElementById("modalQrWrap"),
    modalRoomCode: document.getElementById("modalRoomCode"),
    modalJoinUrl: document.getElementById("modalJoinUrl"),
    btnCopyModalUrl: document.getElementById("btnCopyModalUrl"),
  };

  function getAudioCtx() {
    if (!app.soundOn) return null;
    if (!app.audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) app.audioCtx = new AC();
    }
    if (app.audioCtx && app.audioCtx.state === "suspended") {
      app.audioCtx.resume().catch(() => {});
    }
    return app.audioCtx;
  }

  function playTone(freq, dur, type = "sine", vol = 0.09, delay = 0) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function playSound(kind) {
    if (!app.soundOn) return;
    switch (kind) {
      case "join":
        playTone(523.25, 0.14, "triangle", 0.08, 0);
        playTone(659.25, 0.18, "triangle", 0.08, 0.08);
        break;
      case "start":
        playTone(392, 0.14, "triangle", 0.09, 0);
        playTone(523.25, 0.14, "triangle", 0.09, 0.1);
        playTone(659.25, 0.25, "triangle", 0.1, 0.2);
        break;
      case "tile_open":
        playTone(440, 0.1, "sine", 0.07, 0);
        playTone(554.37, 0.14, "sine", 0.07, 0.06);
        break;
      case "buzzer_open":
        playTone(587.33, 0.12, "triangle", 0.08, 0);
        break;
      case "buzz":
        playTone(880, 0.18, "square", 0.06, 0);
        break;
      case "correct":
        playTone(523.25, 0.12, "triangle", 0.1, 0);
        playTone(659.25, 0.12, "triangle", 0.1, 0.09);
        playTone(783.99, 0.26, "triangle", 0.1, 0.18);
        break;
      case "wrong":
      case "timeout":
        playTone(220, 0.22, "sawtooth", 0.07, 0);
        playTone(174.6, 0.28, "sawtooth", 0.07, 0.14);
        break;
      case "daily_double":
      case "final":
        playTone(523.25, 0.13, "triangle", 0.1, 0);
        playTone(659.25, 0.13, "triangle", 0.1, 0.1);
        playTone(783.99, 0.13, "triangle", 0.1, 0.2);
        playTone(1046.5, 0.34, "triangle", 0.11, 0.3);
        break;
      case "zwap":
        playTone(440, 0.1, "sine", 0.09, 0);
        playTone(660, 0.1, "sine", 0.09, 0.08);
        playTone(440, 0.15, "sine", 0.09, 0.16);
        break;
      case "bzw":
        playTone(740, 0.11, "triangle", 0.09, 0);
        playTone(987.77, 0.2, "triangle", 0.09, 0.09);
        break;
      case "hop":
        playTone(480, 0.07, "triangle", 0.06, 0);
        playTone(620, 0.08, "triangle", 0.05, 0.04);
        break;
      case "judge":
        playTone(523.25, 0.12, "sine", 0.08, 0);
        playTone(698.46, 0.18, "sine", 0.08, 0.1);
        break;
      case "finish":
        playTone(523.25, 0.16, "triangle", 0.1, 0);
        playTone(659.25, 0.16, "triangle", 0.1, 0.12);
        playTone(783.99, 0.16, "triangle", 0.1, 0.24);
        playTone(1046.5, 0.48, "triangle", 0.11, 0.36);
        break;
      default:
        break;
    }
  }

  function showToast(msg) {
    if (!msg) return;
    el.qsToast.textContent = msg;
    el.qsToast.classList.remove("hidden");
    clearTimeout(app.toastTimer);
    app.toastTimer = setTimeout(() => el.qsToast.classList.add("hidden"), 3200);
  }

  function buildJoinUrl(roomCode, lanIp) {
    const loc = window.location;
    const isLocal = loc.hostname === "localhost" || loc.hostname === "127.0.0.1";
    let origin = loc.origin;
    if (isLocal && lanIp) {
      const port = loc.port ? `:${loc.port}` : "";
      origin = `${loc.protocol}//${lanIp}${port}`;
    }
    return `${origin}/quizshow/play?room=${encodeURIComponent(roomCode)}`;
  }

  function updateQrDisplays(roomCode, lanIp) {
    const url = buildJoinUrl(roomCode, lanIp);
    el.topbarRoomCode.textContent = roomCode || "----";
    el.lobbyRoomCode.textContent = roomCode || "----";
    el.modalRoomCode.textContent = roomCode || "----";
    el.lobbyJoinUrl.value = url;
    el.modalJoinUrl.value = url;

    const isLocal = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
    if (isLocal && lanIp) {
      el.lanHint.textContent = `Wi-Fi IP: ${lanIp} (klar for mobilskanning)`;
      el.lanHint.classList.remove("hidden");
    } else if (isLocal) {
      el.lanHint.textContent = "Bruk PC-ens lokale IP hvis mobiler ikke når localhost.";
      el.lanHint.classList.remove("hidden");
    } else {
      el.lanHint.classList.add("hidden");
    }

    if (url !== app.lastQrUrl && window.NTNUGamesQR) {
      app.lastQrUrl = url;
      try {
        el.lobbyQrWrap.innerHTML = window.NTNUGamesQR.renderSvg(url, 176);
        el.modalQrWrap.innerHTML = window.NTNUGamesQR.renderSvg(url, 240);
      } catch (_) {}
    }
  }

  async function apiGet(url) {
    const res = await fetch(url, { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function apiPost(url, body) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  async function ensureRoom() {
    app.meta = await apiGet("/api/quizshow/meta");
    const urlRoom = (params.get("room") || "").trim().toUpperCase();
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "null"); } catch (_) {}

    const tryCode = urlRoom || (saved && saved.roomCode) || "";
    if (tryCode) {
      try {
        const st = await apiGet(`/api/quizshow/host-state?room=${encodeURIComponent(tryCode)}`);
        app.roomCode = tryCode;
        app.hostToken = (saved && saved.roomCode === tryCode && saved.hostToken) || "";
        app.state = st;
        app.lastVersion = st.version || 0;
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ roomCode: app.roomCode, hostToken: app.hostToken }));
        if (urlRoom !== app.roomCode) {
          window.history.replaceState({}, "", `/quizshow/?room=${encodeURIComponent(app.roomCode)}`);
        }
        return;
      } catch (_) {}
    }

    const created = await apiPost("/api/quizshow/create", { modeId: "jeopardy" });
    app.roomCode = created.roomCode;
    app.hostToken = created.hostToken;
    app.state = created.state;
    app.lastVersion = created.state?.version || 0;
    app.lastLobbyKey = "";
    app.lastDrawerKey = "";
    app.lastStageKey = "";
    app.lastFinishedKey = "";
    app.lastToastSeq = 0;
    app.lastSoundSeq = 0;
    app.lastQrUrl = "";
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ roomCode: app.roomCode, hostToken: app.hostToken }));
    window.history.replaceState({}, "", `/quizshow/?room=${encodeURIComponent(app.roomCode)}`);
  }

  function currentModeMeta(modeId) {
    return app.meta.modes.find((m) => m.id === modeId) || app.meta.modes[0] || null;
  }

  function applyHostState(st) {
    if (!st) return;
    if (typeof st.version === "number" && st.version < app.lastVersion) return;
    app.lastVersion = st.version || app.lastVersion;
    app.state = st;
    render();
  }

  async function updateSettings(patch) {
    try {
      const res = await apiPost("/api/quizshow/settings", {
        roomCode: app.roomCode,
        hostToken: app.hostToken,
        ...patch,
      });
      applyHostState(res.state);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function hostAction(action, payload = {}) {
    if (app.actionInFlight) return;
    app.actionInFlight = true;
    try {
      const res = await apiPost("/api/quizshow/host-action", {
        roomCode: app.roomCode,
        hostToken: app.hostToken,
        action,
        payload,
      });
      applyHostState(res.state);
    } catch (err) {
      showToast(err.message);
    } finally {
      app.actionInFlight = false;
    }
  }

  function openDrawer() {
    el.drawerSettings.classList.remove("hidden");
    app.lastDrawerKey = "";
    if (app.state) renderDrawer(app.state);
  }

  function closeDrawer() {
    el.drawerSettings.classList.add("hidden");
  }

  function renderTopbarModes(st) {
    const inLobby = st.status === "lobby";
    el.topbarModeTabs.classList.toggle("hidden", !inLobby);
    el.btnOpenSettings.classList.toggle("hidden", !inLobby);
    const isSport = st.modeId === "bowling" || st.modeId === "tennis";
    el.settingsCountTag.classList.toggle("hidden", isSport);
    const badgeCount = (st.modeId === "pappskalle" || st.modeId === "tegne")
      ? ((st.modeSettings && st.modeSettings.decks) || []).length
      : (st.selectedCategories || []).length;
    el.settingsCountTag.textContent = String(badgeCount);
    if (!inLobby) return;

    el.topbarModeTabs.innerHTML = app.meta.modes
      .map(
        (m) => `<button type="button" class="qs-mode-tab ${m.id === st.modeId ? "active" : ""}" data-tab-mode="${esc(m.id)}">${esc(m.name)}</button>`
      )
      .join("");
    el.topbarModeTabs.querySelectorAll("[data-tab-mode]").forEach((btn) => {
      btn.addEventListener("click", () => updateSettings({ modeId: btn.dataset.tabMode }));
    });
  }

  const DIFFICULTY_LABELS = { easy: "Lett", medium: "Middels", hard: "Vanskelig", mixed: "Blandet" };
  function difficultyLabel(d) {
    return DIFFICULTY_LABELS[d] || "Blandet";
  }
  function catCountForDifficulty(c, diff) {
    if (diff && diff !== "mixed" && c.tierCounts && typeof c.tierCounts[diff] === "number") {
      return c.tierCounts[diff];
    }
    return c.questionCount || 0;
  }

  function renderDrawer(st) {
    if (el.drawerSettings.classList.contains("hidden")) return;
    const key = JSON.stringify({
      modeId: st.modeId,
      selectedCategories: st.selectedCategories,
      modeSettings: st.modeSettings,
    });
    if (key === app.lastDrawerKey) return;
    app.lastDrawerKey = key;

    const modeMeta = currentModeMeta(st.modeId);
    el.modeGrid.innerHTML = app.meta.modes
      .map(
        (m) => `
        <button type="button" class="qs-mode-card ${m.id === st.modeId ? "active" : ""}" data-mode-id="${esc(m.id)}" style="--mode-accent:${esc(m.accentColor)}">
          <div class="qs-mode-card-top">
            <span class="qs-mode-icon">${iconSvg(m.icon)}</span>
            <span class="qs-mode-players">${esc(m.recommendedPlayers)}</span>
          </div>
          <div class="qs-mode-name">${esc(m.name)}</div>
          <div class="qs-mode-tagline">${esc(m.tagline)}</div>
        </button>
      `
      )
      .join("");
    el.modeGrid.querySelectorAll("[data-mode-id]").forEach((btn) => {
      btn.addEventListener("click", () => updateSettings({ modeId: btn.dataset.modeId }));
    });

    // Chunky clickable pill rules (zero native <select>)
    el.settingsModeLabel.textContent = modeMeta ? modeMeta.name : st.modeId;
    const schema = (modeMeta && modeMeta.settingsSchema) || [];
    const cur = st.modeSettings || {};
    el.modeSettingsGrid.innerHTML = schema
      .map((f) => {
        const val = cur[f.key];
        if (f.type === "toggle") {
          return `
            <div class="qs-setting-row">
              <span class="qs-setting-lbl">${esc(f.label)}</span>
              <div class="qs-seg-group">
                <button type="button" class="qs-seg-btn ${val ? "toggle-on" : ""}" data-toggle-key="${esc(f.key)}">${val ? "PÅ" : "AV"}</button>
              </div>
            </div>
          `;
        }
        return `
          <div class="qs-setting-row">
            <span class="qs-setting-lbl">${esc(f.label)}</span>
            <div class="qs-seg-group">
              ${(f.options || [])
                .map((o) => {
                  const active = String(o.value) === String(val);
                  const shortLbl = String(o.label).replace(/\s*\(.*?\)\s*/g, "");
                  return `<button type="button" class="qs-seg-btn ${active ? "active" : ""}" data-set-key="${esc(f.key)}" data-set-val="${esc(o.value)}">${esc(shortLbl)}</button>`;
                })
                .join("")}
            </div>
          </div>
        `;
      })
      .join("");

    el.modeSettingsGrid.querySelectorAll("[data-toggle-key]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.dataset.toggleKey;
        updateSettings({ modeSettings: { [k]: !cur[k] } });
      });
    });
    el.modeSettingsGrid.querySelectorAll("[data-set-key]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.dataset.setKey;
        const raw = btn.dataset.setVal;
        const num = Number(raw);
        updateSettings({ modeSettings: { [k]: !Number.isNaN(num) && raw !== "" ? num : raw } });
      });
    });

    // Categories (hidden for Bowling/Tennis; decks for Pappskalle/Tegne; shared categories for quiz modes)
    const catSectionEl = el.categoryGrid ? el.categoryGrid.closest(".qs-drawer-section") : null;
    if (st.modeId === "bowling" || st.modeId === "tennis") {
      if (catSectionEl) catSectionEl.classList.add("hidden");
      return;
    }
    if (catSectionEl) catSectionEl.classList.remove("hidden");

    if (st.modeId === "pappskalle" || st.modeId === "tegne") {
      const isTegne = st.modeId === "tegne";
      const decks = (isTegne ? app.meta.tegneDecks : app.meta.pappskalleDecks) || [];
      const activeDecks = new Set((cur.decks && cur.decks.length ? cur.decks : decks.map((d) => d.id)));
      const totalItems = decks
        .filter((d) => activeDecks.has(d.id))
        .reduce((acc, d) => acc + (d.itemCount || 0), 0);
      if (el.categorySectionTitle) el.categorySectionTitle.textContent = isTegne ? "Tegn & Gjett-ordlister" : "Pappskalle-kategorier";
      el.btnCatsRandom.textContent = isTegne ? "Tilfeldig 4" : "Tilfeldig 3";
      el.btnCatsClear.textContent = "Kun Kjent folk";
      el.categoryCountNote.textContent = `${activeDecks.size}/${decks.length} valgt • ${totalItems} ${isTegne ? "ord" : "kort"}`;

      el.categoryGrid.innerHTML = decks
        .map(
          (d) => `
          <button type="button" class="qs-cat-pill ${activeDecks.has(d.id) ? "selected" : ""}" data-deck-id="${esc(d.id)}" style="--cat-color:${esc(d.color)}">
            <span class="qs-cat-icon">${iconSvg(d.icon)}</span>
            <span class="qs-cat-meta">
              <span class="qs-cat-name">${esc(d.name)}</span>
              <span class="qs-cat-count">${d.itemCount} ${isTegne ? "ord" : "kort"}</span>
            </span>
          </button>
        `
        )
        .join("");

      el.categoryGrid.querySelectorAll("[data-deck-id]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.deckId;
          const next = new Set(activeDecks);
          if (next.has(id)) {
            if (next.size <= 1) {
              showToast("Minst én kategori må være valgt!");
              return;
            }
            next.delete(id);
          } else {
            next.add(id);
          }
          updateSettings({ modeSettings: { decks: Array.from(next) } });
        });
      });
      return;
    }

    if (el.categorySectionTitle) el.categorySectionTitle.textContent = "Felles kategorier";
    el.btnCatsRandom.textContent = "Tilfeldig 6";
    el.btnCatsClear.textContent = "Nullstill";
    const diff = cur.difficulty || "mixed";
    const selectedSet = new Set(st.selectedCategories || []);
    const totalQ = app.meta.categories
      .filter((c) => selectedSet.has(c.id))
      .reduce((acc, c) => acc + catCountForDifficulty(c, diff), 0);
    el.categoryCountNote.textContent = `${selectedSet.size}/${app.meta.categories.length} valgt • ${totalQ} spm`;

    el.categoryGrid.innerHTML = app.meta.categories
      .map(
        (c) => `
        <button type="button" class="qs-cat-pill ${selectedSet.has(c.id) ? "selected" : ""}" data-cat-id="${esc(c.id)}" style="--cat-color:${esc(c.color)}">
          <span class="qs-cat-icon">${iconSvg(c.icon)}</span>
          <span class="qs-cat-meta">
            <span class="qs-cat-name">${esc(c.name)}</span>
            <span class="qs-cat-count">${catCountForDifficulty(c, diff)} spm</span>
          </span>
        </button>
      `
      )
      .join("");

    el.categoryGrid.querySelectorAll("[data-cat-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.catId;
        const next = new Set(st.selectedCategories || []);
        if (next.has(id)) {
          if (next.size <= 1) {
            showToast("Minst én kategori må være valgt!");
            return;
          }
          next.delete(id);
        } else {
          next.add(id);
        }
        updateSettings({ selectedCategories: Array.from(next) });
      });
    });
  }

  function buildSummaryText(st) {
    const ms = st.modeSettings || {};
    if (st.modeId === "bowling") {
      return `${ms.totalFrames || 5} runder • Mobilkontroll`;
    }
    if (st.modeId === "tennis") {
      const gMap = { 1: "1 game", 2: "Best av 3", 3: "Best av 5" };
      const fMap = { auto: "Auto", singles: "1v1", doubles: "2v2" };
      return `${gMap[ms.gamesToWin] || "Best av 3"} • ${fMap[ms.matchFormat] || "Auto"} • Mobilracket`;
    }
    if (st.modeId === "tegne") {
      const decks = app.meta.tegneDecks || [];
      const chosenIds = (ms.decks && ms.decks.length ? ms.decks : decks.map((d) => d.id));
      const r = ms.rounds || 2;
      const ds = ms.drawSeconds || 80;
      return `${chosenIds.length} ordlister • ${r} ${r === 1 ? "runde" : "runder"} • ${ds}s`;
    }
    if (st.modeId === "pappskalle") {
      const decks = app.meta.pappskalleDecks || [];
      const chosenIds = (ms.decks && ms.decks.length ? ms.decks : decks.map((d) => d.id));
      const chosen = decks.filter((d) => chosenIds.includes(d.id));
      const totalCards = chosen.reduce((acc, d) => acc + (d.itemCount || 0), 0);
      const label = chosen.length <= 2 && chosen.length > 0
        ? chosen.map((d) => d.name).join(" + ")
        : `${chosen.length} kategorier`;
      return `${label} • ${totalCards} kort`;
    }
    const bits = [`${(st.selectedCategories || []).length} kategorier`, difficultyLabel(ms.difficulty || "mixed")];
    bits.push(ms.answerMode === "text" ? "Fritekst" : "Flervalg");
    if (st.modeId === "jeopardy") {
      bits.push(`${ms.categoryCount || 5}×5 brett`);
      if (ms.dailyDouble) bits.push("Daily Double");
    } else if (st.modeId === "bezzerwizzer") {
      bits.push(`Mål: ${ms.goalSpaces || 20} felt`);
      if (ms.tactics) bits.push("ZWAP & BZW");
    }
    return bits.join(" • ");
  }

  function renderLobby(st) {
    updateQrDisplays(st.roomCode, st.lanIp || app.meta.lanIp);
    const modeMeta = currentModeMeta(st.modeId);
    const key = JSON.stringify({
      modeId: st.modeId,
      selectedCategories: st.selectedCategories,
      modeSettings: st.modeSettings,
      players: st.players,
    });
    if (key === app.lastLobbyKey) return;
    app.lastLobbyKey = key;

    el.lobbyHeroTitle.textContent = modeMeta ? modeMeta.name.toUpperCase() : "QUIZSHOW";
    el.lobbyHeroSub.textContent = modeMeta ? modeMeta.description : "";
    el.lobbySummaryText.textContent = buildSummaryText(st);

    const players = st.players || [];
    el.lobbyPlayerCount.textContent = String(players.length);

    const cardsHtml = players
      .map(
        (p) => `
        <div class="qs-contestant-card">
          ${p.isVip ? '<span class="qs-vip-crown">VIP</span>' : ""}
          <button type="button" class="qs-kick-x" data-kick-id="${esc(p.id)}" title="Fjern spiller">×</button>
          <div class="qs-contestant-avatar-wrap" style="background:${esc(p.color)}">
            ${avatarImg(p.avatar, p.color, 84)}
          </div>
          <div class="qs-contestant-plate" style="background:${esc(p.color)}">${esc(p.name)}</div>
        </div>
      `
      )
      .join("");

    // Show inviting empty podium slots up to min 4 visible slots
    const emptyCount = Math.max(0, 4 - players.length);
    const emptyHtml = Array.from({ length: emptyCount })
      .map(
        (_, i) => `
        <div class="qs-contestant-empty">
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M5 20c0-3.8 3.2-6 7-6s7 2.2 7 6"/></svg>
          <span>Ledig plass ${players.length + i + 1}</span>
        </div>
      `
      )
      .join("");

    el.lobbyPlayersList.innerHTML = cardsHtml + emptyHtml;
    el.lobbyPlayersList.querySelectorAll("[data-kick-id]").forEach((btn) => {
      btn.addEventListener("click", () => hostAction("kick_player", { playerId: btn.dataset.kickId }));
    });

    el.btnStartGame.disabled = players.length === 0;
  }

  function renderPodiumStrip(target, players, highlightId, goalSpaces = null) {
    const sorted = [...(players || [])].sort((a, b) => b.score - a.score);
    target.innerHTML = sorted
      .map(
        (p) => {
          const scoreTxt = goalSpaces !== null
            ? `${p.position ?? Math.max(0, p.score)}/${goalSpaces} felt`
            : `${p.score} p`;
          return `
        <div class="qs-desk ${p.id === highlightId ? "highlight" : ""}">
          <div class="qs-desk-avatar" style="--desk-color:${esc(p.color)}">
            ${avatarImg(p.avatar, p.color, 38)}
          </div>
          <div class="qs-desk-info">
            <span class="qs-desk-name">${esc(p.name)}</span>
            <span class="qs-desk-score ${p.score < 0 ? "neg" : ""}">${scoreTxt}</span>
          </div>
        </div>
      `;
        }
      )
      .join("");
  }

  function renderTimerBar(timeLeft, duration) {
    if (!duration || duration <= 0) return "";
    const pct = Math.max(0, Math.min(100, (timeLeft / duration) * 100));
    const urgent = timeLeft <= 5 && timeLeft > 0;
    return `<div class="qs-timer-wrap"><div class="qs-timer-fill ${urgent ? "urgent" : ""}" style="width:${pct.toFixed(1)}%"></div></div>`;
  }

  function renderJeopardy(st) {
    const g = st.game;
    if (!g) return;
    renderPodiumStrip(el.jeopardyScoreboard, g.leaderboard || st.players, g.buzzedPlayerId || g.controllerId);

    const timerFill = el.jeopardyStage.querySelector(".qs-timer-fill");
    const timerNum = el.jeopardyStage.querySelector(".qs-timer-num");
    if (timerFill && g.phaseDuration > 0) {
      const pct = Math.max(0, Math.min(100, (g.timeLeft / g.phaseDuration) * 100));
      timerFill.style.width = `${pct.toFixed(1)}%`;
      timerFill.classList.toggle("urgent", g.timeLeft <= 5 && g.timeLeft > 0);
    }
    if (timerNum) timerNum.textContent = g.timeLeft > 0 ? `${Math.ceil(g.timeLeft)}s` : "";

    const stageKey = JSON.stringify({
      phase: g.phase,
      controllerId: g.controllerId,
      nextControllerId: g.nextControllerId,
      buzzedPlayerId: g.buzzedPlayerId,
      isPickerTurn: g.isPickerTurn,
      activeClue: g.activeClue,
      reveal: g.reveal,
      pendingJudging: g.pendingJudging,
      final: g.final,
      used: (g.board || []).map((c) => c.tiles.map((t) => (t.used ? 1 : 0)).join("")).join("|"),
    });
    if (stageKey === app.lastStageKey) return;
    app.lastStageKey = stageKey;

    if (g.phase === "board") {
      const cols = g.board || [];
      el.jeopardyStage.innerHTML = `
        <div class="qs-stage-bar">
          <div class="qs-stage-status">
            <span>Velg rute:</span>
            <span class="qs-turn-pill">${esc(g.controllerName || "Spiller")}</span>
            ${g.nextControllerName ? `<span class="qs-subtle">Neste: <strong>${esc(g.nextControllerName)}</strong></span>` : ""}
            <span class="qs-subtle">(${g.remainingTiles} igjen)</span>
          </div>
          <div class="qs-host-actions">
            ${g.settings.finalJeopardy ? '<button type="button" class="qs-action-btn primary" id="btnSkipFinal">Gå til Final Jeopardy</button>' : ""}
          </div>
        </div>
        <div class="qs-j-board" style="grid-template-columns: repeat(${cols.length || 5}, minmax(0, 1fr))">
          ${cols
            .map(
              (col) => `
              <div class="qs-j-col">
                <div class="qs-j-header" style="--cat-color:${esc(col.color)}">
                  <span class="qs-j-header-icon">${iconSvg(col.icon)}</span>
                  <span class="qs-j-header-name">${esc(col.shortName || col.name)}</span>
                </div>
                ${col.tiles
                  .map(
                    (t) => `<button type="button" class="qs-j-tile ${t.used ? "used" : ""}" data-tile-key="${esc(t.key)}" ${t.used ? "disabled" : ""}>${t.used ? "" : t.value}</button>`
                  )
                  .join("")}
              </div>
            `
            )
            .join("")}
        </div>
      `;
      el.jeopardyStage.querySelectorAll("[data-tile-key]").forEach((btn) => {
        btn.addEventListener("click", () => hostAction("pick_tile", { tileKey: btn.dataset.tileKey }));
      });
      const skipBtn = document.getElementById("btnSkipFinal");
      if (skipBtn) skipBtn.addEventListener("click", () => hostAction("skip_to_final"));
      return;
    }

    if (g.phase === "daily_double_wager") {
      const clue = g.activeClue || {};
      el.jeopardyStage.innerHTML = `
        <div class="qs-clue-card is-dd">
          <div class="qs-dd-banner">Daily Double!</div>
          <div class="qs-spotlight-avatar">
            ${avatarImg(g.buzzedPlayerAvatar, "#ffd13b", 96)}
            <strong>${esc(g.buzzedPlayerName || "Spiller")} setter innsats…</strong>
          </div>
          <div class="qs-clue-meta">${esc(clue.categoryName || "")}</div>
          <div class="qs-timer-num">${Math.ceil(g.timeLeft)}s</div>
          ${renderTimerBar(g.timeLeft, g.phaseDuration)}
        </div>
      `;
      return;
    }

    if (g.phase === "clue_reading" || g.phase === "buzzing" || g.phase === "answering" || g.phase === "judging") {
      const clue = g.activeClue || {};
      const choices = clue.choices || [];
      let banner = "";
      if (g.phase === "clue_reading") banner = `<div class="qs-buzzer-banner locked">Les spørsmålet! ${esc(g.controllerName || "Spiller")} svarer først</div>`;
      else if (g.phase === "buzzing") banner = `<div class="qs-buzzer-banner">STJEL! Buzzeren er åpen – trykk nå!</div>`;
      else if (g.phase === "answering") banner = `<div class="qs-buzzer-banner locked">${esc(g.buzzedPlayerName || "Spiller")} ${g.isPickerTurn ? "svarer først…" : "stjeler…"}</div>`;
      else if (g.phase === "judging") banner = `<div class="qs-buzzer-banner locked">Vurder svar</div>`;
      const pj = g.pendingJudging;

      el.jeopardyStage.innerHTML = `
        <div class="qs-stage-bar">
          <div class="qs-stage-status">
            <span>${esc(clue.categoryName || "")}</span>
            <span class="qs-turn-pill">${clue.value || 0} p</span>
            ${clue.tier ? `<span class="qs-subtle">${esc(difficultyLabel(clue.tier))}</span>` : ""}
          </div>
          <div style="display:flex;align-items:center;gap:0.65rem;">
            <span class="qs-timer-num">${Math.ceil(g.timeLeft)}s</span>
            ${g.phase === "clue_reading" ? '<button type="button" class="qs-action-btn primary" id="btnOpenBuzzer">Start svar nå →</button>' : ""}
          </div>
        </div>
        ${renderTimerBar(g.timeLeft, g.phaseDuration)}
        <div class="qs-clue-card ${clue.dailyDouble ? "is-dd" : ""}">
          ${banner}
          ${g.phase === "answering" && g.buzzedPlayerAvatar ? avatarImg(g.buzzedPlayerAvatar, "#ffd13b", 76) : ""}
          <div class="qs-clue-text">${esc(clue.question || "")}</div>
          ${choices.length === 4 ? `
            <div class="qs-choices-preview">
              ${choices.map((ch, i) => `
                <div class="qs-choice-chip">
                  <span class="qs-choice-letter c${i}">${"ABCD"[i]}</span>
                  <span>${esc(ch)}</span>
                </div>
              `).join("")}
            </div>
          ` : ""}
          ${pj ? `
            <div class="qs-judge-box">
              <div class="qs-subtle">${esc(pj.playerName)} svarte:</div>
              <div class="qs-judge-quote">«${esc(pj.submitted)}»</div>
              <div class="qs-subtle">${pj.expected ? `Fasit: <strong>${esc(pj.expected)}</strong>` : "Fasit skjult (andre kan fortsatt svare)"}</div>
              <div class="qs-host-actions">
                <button type="button" class="qs-action-btn good" id="btnJudgeApprove">Godkjenn</button>
                <button type="button" class="qs-action-btn bad" id="btnJudgeReject">Feil</button>
              </div>
            </div>
          ` : ""}
        </div>
      `;
      const btnOpen = document.getElementById("btnOpenBuzzer");
      if (btnOpen) btnOpen.addEventListener("click", () => hostAction("next"));
      const btnApp = document.getElementById("btnJudgeApprove");
      if (btnApp) btnApp.addEventListener("click", () => hostAction("judge", { approve: true }));
      const btnRej = document.getElementById("btnJudgeReject");
      if (btnRej) btnRej.addEventListener("click", () => hostAction("judge", { approve: false }));
      return;
    }

    if (g.phase === "reveal") {
      const rv = g.reveal || {};
      const attempts = rv.attempts || [];
      el.jeopardyStage.innerHTML = `
        <div class="qs-stage-bar">
          <div class="qs-stage-status">
            <span>${esc(rv.categoryName || "")}</span>
            <span class="qs-turn-pill">${rv.value || 0} p</span>
          </div>
          <span class="qs-timer-num">${Math.ceil(g.timeLeft)}s</span>
        </div>
        ${renderTimerBar(g.timeLeft, g.phaseDuration)}
        <div class="qs-clue-card">
          <div class="qs-clue-text" style="font-size:1.45rem;">${esc(rv.question || "")}</div>
          <div class="qs-answer-reveal">${esc(rv.answer || "")}</div>
          ${rv.fact ? `<div class="qs-fact-box">${esc(rv.fact)}</div>` : ""}
          ${attempts.length ? `
            <div class="qs-attempts-row">
              ${attempts.map((a) => `
                <span class="qs-attempt-pill ${a.correct ? "ok" : "err"}">${esc(a.playerName)}: ${a.delta >= 0 ? "+" : ""}${a.delta}p</span>
              `).join("")}
            </div>
          ` : '<div class="qs-subtle">Ingen klarte den!</div>'}
          ${g.remainingTiles > 0 && g.nextControllerName ? `<div class="qs-subtle">Neste tur: <strong>${esc(g.nextControllerName)}</strong></div>` : ""}
          <div class="qs-host-actions">
            ${rv.canOverride ? `<button type="button" class="qs-action-btn" id="btnOverride">${rv.correct ? "Overstyr → feil" : "Overstyr → riktig"}</button>` : ""}
            <button type="button" class="qs-action-btn primary" id="btnNextClue">Neste →</button>
          </div>
        </div>
      `;
      const btnNext = document.getElementById("btnNextClue");
      if (btnNext) btnNext.addEventListener("click", () => hostAction("next"));
      const btnOv = document.getElementById("btnOverride");
      if (btnOv) btnOv.addEventListener("click", () => hostAction("override_reveal"));
      return;
    }

    if (g.phase === "final_wager" || g.phase === "final_answer" || g.phase === "final_reveal") {
      const f = g.final || {};
      const cat = f.category || {};
      const players = st.players || [];
      el.jeopardyStage.innerHTML = `
        <div class="qs-stage-bar">
          <div class="qs-stage-status">
            <span class="qs-turn-pill">FINAL JEOPARDY</span>
            <span>${esc(cat.name || "")}</span>
          </div>
          <span class="qs-timer-num">${Math.ceil(g.timeLeft)}s</span>
        </div>
        ${renderTimerBar(g.timeLeft, g.phaseDuration)}
        <div class="qs-clue-card is-dd">
          ${g.phase === "final_wager" ? `
            <div class="qs-dd-banner">Final Jeopardy</div>
            <div class="qs-clue-meta">${esc(cat.name || "")}</div>
            <div class="qs-clue-text" style="font-size:1.45rem;">Sett hemmelig innsats på mobilen!</div>
            <div class="qs-progress-pills">
              ${players.map((p) => {
                const done = (f.wageredIds || []).includes(p.id);
                return `<span class="qs-progress-pill ${done ? "done" : ""}">${esc(p.name)} ${done ? "✓" : "…"}</span>`;
              }).join("")}
            </div>
          ` : ""}
          ${g.phase === "final_answer" ? `
            <div class="qs-clue-meta">${esc(cat.name || "")}</div>
            <div class="qs-clue-text">${esc(f.question || "")}</div>
            ${(f.choices || []).length === 4 ? `
              <div class="qs-choices-preview">
                ${f.choices.map((ch, i) => `
                  <div class="qs-choice-chip">
                    <span class="qs-choice-letter c${i}">${"ABCD"[i]}</span>
                    <span>${esc(ch)}</span>
                  </div>
                `).join("")}
              </div>
            ` : ""}
            <div class="qs-progress-pills">
              ${players.map((p) => {
                const done = (f.answeredIds || []).includes(p.id);
                return `<span class="qs-progress-pill ${done ? "done" : ""}">${esc(p.name)} ${done ? "✓" : "…"}</span>`;
              }).join("")}
            </div>
          ` : ""}
          ${g.phase === "final_reveal" ? `
            <div class="qs-clue-text" style="font-size:1.35rem;">${esc(f.question || "")}</div>
            <div class="qs-answer-reveal">${esc(f.answer || "")}</div>
            ${f.fact ? `<div class="qs-fact-box">${esc(f.fact)}</div>` : ""}
            <div class="qs-attempts-row">
              ${(f.results || []).map((r) => `
                <span class="qs-attempt-pill ${r.correct ? "ok" : "err"}">
                  ${esc(r.name)}: «${esc(r.submitted || "—")}» (${r.delta >= 0 ? "+" : ""}${r.delta}p)
                  ${f.canOverride ? `<button type="button" class="qs-mini-override" data-override-final="${esc(r.playerId)}" title="Bytt riktig/feil">${r.correct ? "→ feil" : "→ riktig"}</button>` : ""}
                </span>
              `).join("")}
            </div>
            <button type="button" class="qs-action-btn primary" id="btnNextFinal">Vis pallplasser →</button>
          ` : ""}
        </div>
      `;
      el.jeopardyStage.querySelectorAll("[data-override-final]").forEach((btn) => {
        btn.addEventListener("click", () => hostAction("override_final", { playerId: btn.dataset.overrideFinal }));
      });
      const btnNextF = document.getElementById("btnNextFinal");
      if (btnNextF) btnNextF.addEventListener("click", () => hostAction("next"));
    }
  }

  function renderBezzerwizzerTracks(tracks, highlightId) {
    return `
      <div class="qs-bzw-tracks">
        ${(tracks || [])
          .map(
            (t) => `
            <div class="qs-bzw-card ${t.playerId === highlightId ? "active" : ""}">
              <div class="qs-bzw-card-head">
                <div class="qs-bzw-player-left">
                  <div class="qs-desk-avatar" style="width:36px;height:36px;--desk-color:${esc(t.color)}">
                    ${avatarImg(t.avatar, t.color, 30)}
                  </div>
                  <strong class="qs-desk-name">${esc(t.name)}</strong>
                </div>
                <div class="qs-bzw-chips">
                  ${t.zwapLeft > 0 ? `<span class="qs-tactic-badge zwap">ZWAP ${t.zwapLeft}</span>` : ""}
                  ${t.bzwLeft > 0 ? `<span class="qs-tactic-badge">BZW ${t.bzwLeft}</span>` : ""}
                </div>
              </div>
              <div class="qs-bzw-slots">
                ${(t.slots || [])
                  .map(
                    (s) => `
                    <div class="qs-bzw-slot ${esc(s.status)}" style="--slot-color:${esc(s.color)}">
                      <span class="qs-bzw-slot-pts">${s.points}p</span>
                      <span class="qs-bzw-slot-name" title="${esc(s.name)}">${esc(s.shortName)}</span>
                    </div>
                  `
                  )
                  .join("")}
              </div>
            </div>
          `
          )
          .join("")}
      </div>
    `;
  }

  function clearBzwBoard() {
    Object.values(app.bzwPawnTimers).forEach((id) => clearTimeout(id));
    app.bzwPawnTimers = {};
    app.bzwPawnPos = {};
    app.bzwPawnTarget = {};
    app.bzwPawnEls = {};
    app.bzwBoardGoal = 0;
    app.bzwBoardCoords = [];
    if (el.bzwBoardWrap) el.bzwBoardWrap.innerHTML = "";
  }

  function computeSerpentineCoords(goalSpaces) {
    // 2 rows for <= 20 spaces, 3 rows for > 20 spaces (normalized 0..100 coordinates)
    const total = goalSpaces + 1; // spaces 0..goalSpaces
    const rows = goalSpaces <= 20 ? 2 : 3;
    const perRow = Math.ceil(total / rows);
    const padX = 7.5;
    const spanX = 100 - padX * 2;
    const padY = rows === 2 ? 32 : 24;
    const spanY = rows === 2 ? 42 : 56;
    const coords = [];
    for (let i = 0; i < total; i++) {
      const row = Math.floor(i / perRow);
      const colRaw = i % perRow;
      const col = row % 2 === 0 ? colRaw : perRow - 1 - colRaw;
      const denom = Math.max(1, perRow - 1);
      const x = padX + (col / denom) * spanX;
      const y = padY + (rows > 1 ? (row / (rows - 1)) * spanY : 0);
      coords.push({ x, y, i, row });
    }
    return { coords, rows };
  }

  function buildSvgPath(coords) {
    if (!coords.length) return "";
    let d = `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`;
    for (let i = 1; i < coords.length; i++) {
      const prev = coords[i - 1];
      const cur = coords[i];
      if (prev.row !== cur.row) {
        const bulge = prev.x > 50 ? 6 : -6;
        const cx = prev.x + bulge;
        d += ` C ${cx.toFixed(2)} ${prev.y.toFixed(2)}, ${cx.toFixed(2)} ${cur.y.toFixed(2)}, ${cur.x.toFixed(2)} ${cur.y.toFixed(2)}`;
      } else {
        d += ` L ${cur.x.toFixed(2)} ${cur.y.toFixed(2)}`;
      }
    }
    return d;
  }

  function positionBzwPawns(players, highlightId) {
    const field = el.bzwBoardWrap.querySelector(".qs-bzw-board-field");
    if (!field || !app.bzwBoardCoords.length) return;
    const maxIdx = app.bzwBoardCoords.length - 1;

    // Group visual positions to fan overlapping pawns cleanly
    const groups = {};
    for (const p of players) {
      const pos = Math.max(0, Math.min(maxIdx, app.bzwPawnPos[p.id] ?? 0));
      (groups[pos] ||= []).push(p.id);
    }

    for (const p of players) {
      const pawn = app.bzwPawnEls[p.id];
      if (!pawn) continue;
      const pos = Math.max(0, Math.min(maxIdx, app.bzwPawnPos[p.id] ?? 0));
      const base = app.bzwBoardCoords[pos];
      const grp = groups[pos] || [p.id];
      const idx = grp.indexOf(p.id);
      const count = grp.length;
      const spreadX = count > 1 ? (idx - (count - 1) / 2) * 18 : 0;
      const spreadY = count > 3 ? (idx % 2 === 0 ? -6 : 6) : 0;
      pawn.style.left = `calc(${base.x.toFixed(2)}% + ${spreadX}px)`;
      pawn.style.top = `calc(${base.y.toFixed(2)}% + ${spreadY}px)`;
      pawn.classList.toggle("is-active", p.id === highlightId);
    }
  }

  function schedulePawnStep(pid, targetPos, players, highlightId) {
    clearTimeout(app.bzwPawnTimers[pid]);
    const cur = app.bzwPawnPos[pid] ?? 0;
    if (cur === targetPos) {
      positionBzwPawns(players, highlightId);
      return;
    }
    const step = cur < targetPos ? 1 : -1;
    app.bzwPawnTimers[pid] = setTimeout(() => {
      app.bzwPawnPos[pid] = (app.bzwPawnPos[pid] ?? 0) + step;
      const pawn = app.bzwPawnEls[pid];
      if (pawn) {
        pawn.classList.remove("hopping");
        void pawn.offsetWidth;
        pawn.classList.add("hopping");
      }
      playSound("hop");
      positionBzwPawns(app.state?.game?.tracks?.map((t) => ({ id: t.playerId })) || players, app.state?.game?.phase === "zwap_phase" ? app.state?.game?.zwapPlayerId : app.state?.game?.activePlayerId);
      if (app.bzwPawnPos[pid] !== targetPos) {
        schedulePawnStep(pid, targetPos, players, highlightId);
      }
    }, 240);
  }

  function renderBezzerwizzerBoard(st) {
    const g = st.game;
    if (!g || !el.bzwBoardWrap) return;
    const goal = Number(g.goalSpaces || 20);
    const tracks = g.tracks || [];
    const highlightId = g.phase === "zwap_phase" ? g.zwapPlayerId : g.activePlayerId;

    if (app.bzwBoardGoal !== goal) {
      clearBzwBoard();
      app.bzwBoardGoal = goal;
      const { coords, rows } = computeSerpentineCoords(goal);
      app.bzwBoardCoords = coords;
      const fieldH = rows === 2 ? 168 : 226;
      const pathD = buildSvgPath(coords);

      el.bzwBoardWrap.innerHTML = `
        <div class="qs-bzw-board-head">
          <span>Spillbrett • Runde ${g.roundNum}</span>
          <span class="qs-bzw-board-goal">MÅL: ${goal} FELT</span>
        </div>
        <div class="qs-bzw-board-field" style="height:${fieldH}px;">
          <svg class="qs-bzw-board-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path d="${pathD}" fill="none" stroke="#14151a" stroke-width="5.6" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
            <path d="${pathD}" fill="none" stroke="#eee5d3" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
            <path d="${pathD}" fill="none" stroke="#14151a" stroke-width="0.6" stroke-dasharray="1.8 1.8" opacity="0.35" vector-effect="non-scaling-stroke" />
          </svg>
          ${coords
            .map((pt) => {
              const isStart = pt.i === 0;
              const isGoal = pt.i === goal;
              const isMile = !isStart && !isGoal && pt.i % 5 === 0;
              const cls = isStart ? "is-start" : isGoal ? "is-goal" : isMile ? "is-milestone" : "";
              const lbl = isStart ? "START" : isGoal ? "MÅL" : String(pt.i);
              return `<div class="qs-bzw-space ${cls}" style="left:${pt.x.toFixed(2)}%;top:${pt.y.toFixed(2)}%;">${lbl}</div>`;
            })
            .join("")}
        </div>
      `;
    } else {
      const headSpan = el.bzwBoardWrap.querySelector(".qs-bzw-board-head span");
      if (headSpan) headSpan.textContent = `Spillbrett • Runde ${g.roundNum}`;
    }

    const field = el.bzwBoardWrap.querySelector(".qs-bzw-board-field");
    if (!field) return;

    const playersList = tracks.map((t) => ({ id: t.playerId, name: t.name, color: t.color, avatar: t.avatar, position: t.position ?? 0 }));
    for (const p of playersList) {
      let pawn = app.bzwPawnEls[p.id];
      if (!pawn) {
        pawn = document.createElement("div");
        pawn.className = "qs-bzw-pawn";
        pawn.dataset.pawnId = p.id;
        pawn.innerHTML = `
          <div class="qs-bzw-pawn-token" style="--pawn-color:${esc(p.color)}">${avatarImg(p.avatar, p.color, 30)}</div>
          <span class="qs-bzw-pawn-tag">${esc(p.name)}</span>
        `;
        field.appendChild(pawn);
        app.bzwPawnEls[p.id] = pawn;
        app.bzwPawnPos[p.id] = p.position;
        app.bzwPawnTarget[p.id] = p.position;
      } else {
        const tok = pawn.querySelector(".qs-bzw-pawn-token");
        if (tok) {
          tok.style.setProperty("--pawn-color", p.color);
          const img = tok.querySelector("img");
          const newSrc = avatarSrc(p.avatar, p.color);
          if (img && newSrc && img.getAttribute("src") !== newSrc) {
            img.setAttribute("src", newSrc);
          } else if (!img && newSrc) {
            tok.innerHTML = avatarImg(p.avatar, p.color, 30);
          }
        }
      }

      if (app.bzwPawnTarget[p.id] !== p.position) {
        app.bzwPawnTarget[p.id] = p.position;
        schedulePawnStep(p.id, p.position, playersList, highlightId);
      }
    }
    positionBzwPawns(playersList, highlightId);
  }

  function renderBezzerwizzer(st) {
    const g = st.game;
    if (!g) return;
    renderBezzerwizzerBoard(st);
    renderPodiumStrip(el.bzwScoreboard, g.leaderboard || st.players, g.phase === "zwap_phase" ? g.zwapPlayerId : g.activePlayerId, Number(g.goalSpaces || 20));

    const timerFill = el.bzwStage.querySelector(".qs-timer-fill");
    const timerNum = el.bzwStage.querySelector(".qs-timer-num");
    if (timerFill && g.phaseDuration > 0) {
      const pct = Math.max(0, Math.min(100, (g.timeLeft / g.phaseDuration) * 100));
      timerFill.style.width = `${pct.toFixed(1)}%`;
      timerFill.classList.toggle("urgent", g.timeLeft <= 5 && g.timeLeft > 0);
    }
    if (timerNum) timerNum.textContent = g.timeLeft > 0 ? `${Math.ceil(g.timeLeft)}s` : "";

    const stageKey = JSON.stringify({
      phase: g.phase,
      roundNum: g.roundNum,
      goalSpaces: g.goalSpaces,
      tracks: g.tracks,
      zwapPlayerId: g.zwapPlayerId,
      lastZwap: g.lastZwap,
      activePlayerId: g.activePlayerId,
      activeQuestion: g.activeQuestion,
      bzwPlayers: g.bzwPlayers,
      pendingJudging: g.pendingJudging,
      reveal: g.reveal,
    });
    if (stageKey === app.lastStageKey) return;
    app.lastStageKey = stageKey;

    if (g.phase === "round_order") {
      el.bzwStage.innerHTML = `
        <div class="qs-stage-bar">
          <div class="qs-stage-status">
            <span class="qs-turn-pill">Runde ${g.roundNum}</span>
            <span>Ranger kategoriene dine fra 1p til 4p på mobilen</span>
          </div>
          <div style="display:flex;align-items:center;gap:0.65rem;">
            <span class="qs-timer-num">${Math.ceil(g.timeLeft)}s</span>
            <button type="button" class="qs-action-btn primary" id="btnBzwNext">Lås alle</button>
          </div>
        </div>
        ${renderTimerBar(g.timeLeft, g.phaseDuration)}
        <div class="qs-clue-card" style="min-height:175px;padding:1.2rem 1.8rem;">
          <div class="qs-clue-text" style="font-size:1.55rem;">Sett favorittkategorien din på <strong>4 felt!</strong></div>
          <div class="qs-progress-pills">
            ${(g.tracks || []).map((t) => `<span class="qs-progress-pill ${t.locked ? "done" : ""}">${esc(t.name)} ${t.locked ? "✓" : "…"}</span>`).join("")}
          </div>
        </div>
      `;
      const btn = document.getElementById("btnBzwNext");
      if (btn) btn.addEventListener("click", () => hostAction("next"));
      return;
    }

    if (g.phase === "zwap_phase" || g.phase === "zwap_banner") {
      const z = g.lastZwap;
      el.bzwStage.innerHTML = `
        <div class="qs-stage-bar">
          <div class="qs-stage-status">
            <span class="qs-turn-pill" style="background:#ff4d6d;color:#fff;">ZWAP</span>
            <span>${g.phase === "zwap_phase" ? `${esc(g.zwapPlayerName || "Spiller")} kan bytte én kategori` : "Bytte utført!"}</span>
          </div>
          <div style="display:flex;align-items:center;gap:0.65rem;">
            <span class="qs-timer-num">${Math.ceil(g.timeLeft)}s</span>
            <button type="button" class="qs-action-btn" id="btnZwapSkip">Hopp over</button>
          </div>
        </div>
        ${renderTimerBar(g.timeLeft, g.phaseDuration)}
        ${z ? `
          <div class="qs-clue-card is-dd" style="min-height:95px;padding:0.9rem;">
            <div class="qs-clue-text" style="font-size:1.3rem;">
              ${esc(z.fromPlayerName)} byttet <strong>${esc(z.gaveCategory)}</strong> ↔ ${esc(z.targetPlayerName)} sin <strong>${esc(z.receivedCategory)}</strong>
            </div>
          </div>
        ` : ""}
        ${renderBezzerwizzerTracks(g.tracks, g.zwapPlayerId)}
      `;
      const btn = document.getElementById("btnZwapSkip");
      if (btn) btn.addEventListener("click", () => hostAction("next"));
      return;
    }

    if (g.phase === "question" || g.phase === "judging" || g.phase === "bzw_steal") {
      const q = g.activeQuestion || {};
      const choices = q.choices || [];
      const bzwList = g.bzwPlayers || [];
      const pj = g.pendingJudging;
      el.bzwStage.innerHTML = `
        <div class="qs-stage-bar">
          <div class="qs-stage-status">
            <span class="qs-turn-pill">Runde ${g.roundNum}</span>
            <span>${esc(g.activePlayerName || "Spiller")} • ${esc(q.categoryName || "")} (${q.points || 0} felt)</span>
            ${q.tier ? `<span class="qs-subtle">${esc(difficultyLabel(q.tier))}</span>` : ""}
          </div>
          <span class="qs-timer-num">${Math.ceil(g.timeLeft)}s</span>
        </div>
        ${renderTimerBar(g.timeLeft, g.phaseDuration)}
        <div class="qs-clue-card ${g.phase === "bzw_steal" ? "is-dd" : ""}" style="min-height:210px;padding:1.35rem 1.8rem;">
          ${g.phase === "bzw_steal"
            ? `<div class="qs-buzzer-banner locked">BZW-stjel! (+2 felt)</div><div class="qs-subtle">Feil gjett: «${esc(g.activeWrongAnswer || "-")}»</div>`
            : `<div class="qs-clue-meta"><span>${esc(q.categoryName || "")}</span><span class="qs-clue-val">${q.points || 0} felt</span></div>`}
          <div class="qs-clue-text" style="font-size:clamp(1.25rem, 2.3vw, 2rem);">${esc(q.question || "")}</div>
          ${bzwList.length ? `<div class="qs-bzw-steal-chips">${bzwList.map((b) => `<span class="qs-bzw-steal-pill">BZW: ${esc(b.name)}${b.answered ? " ✓" : ""}</span>`).join("")}</div>` : ""}
          ${choices.length === 4 ? `<div class="qs-choices-preview">${choices.map((ch, i) => `<div class="qs-choice-chip" style="padding:0.62rem 0.9rem;font-size:0.95rem;"><span class="qs-choice-letter c${i}">${"ABCD"[i]}</span><span>${esc(ch)}</span></div>`).join("")}</div>` : ""}
          ${pj ? `
            <div class="qs-judge-box">
              <div class="qs-subtle">${esc(pj.playerName)} svarte:</div>
              <div class="qs-judge-quote">«${esc(pj.submitted)}»</div>
              <div class="qs-subtle">${pj.expected ? `Fasit: <strong>${esc(pj.expected)}</strong>` : "Fasit skjult (BZW-spiller venter)"}</div>
              <div class="qs-host-actions">
                <button type="button" class="qs-action-btn good" id="btnBzwApprove">Godkjenn</button>
                <button type="button" class="qs-action-btn bad" id="btnBzwReject">Feil</button>
              </div>
            </div>
          ` : ""}
        </div>
        ${renderBezzerwizzerTracks(g.tracks, g.activePlayerId)}
      `;
      const btnApp = document.getElementById("btnBzwApprove");
      if (btnApp) btnApp.addEventListener("click", () => hostAction("judge", { approve: true }));
      const btnRej = document.getElementById("btnBzwReject");
      if (btnRej) btnRej.addEventListener("click", () => hostAction("judge", { approve: false }));
      return;
    }

    if (g.phase === "turn_reveal") {
      const rv = g.reveal || {};
      const bzwRes = rv.bzwResults || [];
      el.bzwStage.innerHTML = `
        <div class="qs-stage-bar">
          <div class="qs-stage-status"><span>${esc(rv.categoryName || "")} • ${rv.slotPoints || 0} felt</span></div>
          <span class="qs-timer-num">${Math.ceil(g.timeLeft)}s</span>
        </div>
        ${renderTimerBar(g.timeLeft, g.phaseDuration)}
        <div class="qs-clue-card ${rv.reachedGoal ? "is-dd" : ""}" style="min-height:200px;padding:1.25rem 1.8rem;">
          ${rv.reachedGoal ? `<div class="qs-dd-banner" style="font-size:2rem;">MÅL! ${esc((rv.goalWinners || []).join(", "))}!</div>` : ""}
          <div class="qs-clue-text" style="font-size:1.25rem;">${esc(rv.question || "")}</div>
          <div class="qs-answer-reveal" style="font-size:1.55rem;padding:0.6rem 1.35rem;">${esc(rv.answer || "")}</div>
          ${rv.fact ? `<div class="qs-fact-box" style="padding:0.55rem 0.95rem;font-size:0.9rem;">${esc(rv.fact)}</div>` : ""}
          <div class="qs-attempts-row">
            <span class="qs-attempt-pill ${rv.correct ? "ok" : "err"}">${esc(rv.activePlayerName)}: ${rv.correct ? `+${rv.delta} felt` : "0 felt"}</span>
            ${bzwRes.map((b) => `<span class="qs-attempt-pill ${b.correct ? "ok" : "err"}">BZW ${esc(b.playerName)}: ${b.blocked ? "Blokkert" : (b.correct ? `+${b.delta} felt` : "0 felt")}</span>`).join("")}
          </div>
          <div class="qs-host-actions">
            ${rv.canOverride ? `<button type="button" class="qs-action-btn" id="btnBzwOverride">${rv.correct ? "Overstyr → feil" : "Overstyr → riktig"}</button>` : ""}
            <button type="button" class="qs-action-btn primary" id="btnBzwNextTurn">${rv.reachedGoal ? "Vis vinneren! →" : "Neste →"}</button>
          </div>
        </div>
        ${renderBezzerwizzerTracks(g.tracks, rv.activePlayerId)}
      `;
      const btnNext = document.getElementById("btnBzwNextTurn");
      if (btnNext) btnNext.addEventListener("click", () => hostAction("next"));
      const btnOv = document.getElementById("btnBzwOverride");
      if (btnOv) btnOv.addEventListener("click", () => hostAction("override_reveal"));
    }
  }

  function syncPollRate(ms) {
    if (app.pollTimer && app.pollMs === ms) return;
    if (app.pollTimer) clearInterval(app.pollTimer);
    app.pollMs = ms;
    app.pollTimer = setInterval(poll, ms);
  }

  function drawTegneCanvas(canvasEl, ops, bg) {
    if (!canvasEl) return;
    const ctx = canvasEl.getContext("2d");
    if (!ctx) return;
    const w = canvasEl.width;
    const h = canvasEl.height;
    ctx.fillStyle = bg || "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const op of ops || []) {
      if (op.t === "f") {
        ctx.fillStyle = op.c || "#ffffff";
        ctx.fillRect(0, 0, w, h);
      } else if (op.t === "s" && Array.isArray(op.pts) && op.pts.length) {
        const lw = Math.max(1.5, (op.w || 0.011) * w);
        ctx.strokeStyle = op.c || "#14151a";
        ctx.fillStyle = op.c || "#14151a";
        ctx.lineWidth = lw;
        if (op.pts.length === 1) {
          ctx.beginPath();
          ctx.arc(op.pts[0][0] * w, op.pts[0][1] * h, lw * 0.5, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.moveTo(op.pts[0][0] * w, op.pts[0][1] * h);
          for (let i = 1; i < op.pts.length; i++) {
            ctx.lineTo(op.pts[i][0] * w, op.pts[i][1] * h);
          }
          ctx.stroke();
        }
      }
    }
  }

  function renderTegneHintHtml(hint) {
    if (!hint) return "";
    return Array.from(hint)
      .map((ch) => {
        if (ch === " ") return `<span class="qs-tegne-ch is-space"></span>`;
        if (ch === "-") return `<span class="qs-tegne-ch is-dash">-</span>`;
        if (ch === "_") return `<span class="qs-tegne-ch is-blank">&nbsp;</span>`;
        return `<span class="qs-tegne-ch is-letter">${esc(ch)}</span>`;
      })
      .join("");
  }

  function renderTegneGuessFeedHtml(guesses) {
    if (!guesses || !guesses.length) {
      return `<div class="qs-tegne-empty">Gjettene vises her!</div>`;
    }
    return guesses
      .map((m) => `<div class="qs-tegne-msg is-${esc(m.kind)}"><strong style="color:${esc(m.playerColor || "#14151a")}">${esc(m.playerName)}:</strong> <span>${esc(m.text)}</span></div>`)
      .join("");
  }

  function renderTegne(st) {
    const g = st.game;
    if (!g) return;
    renderPodiumStrip(el.tegneScoreboard, g.leaderboard || st.players, g.drawerId);

    // Always patch timer smoothly without rebuilding canvas
    const timerFill = el.tegneStage.querySelector(".qs-timer-fill");
    const timerNum = el.tegneStage.querySelector(".qs-timer-num");
    if (timerFill && g.phaseDuration > 0) {
      const pct = Math.max(0, Math.min(100, (g.timeLeft / g.phaseDuration) * 100));
      timerFill.style.width = `${pct.toFixed(1)}%`;
      timerFill.classList.toggle("urgent", g.timeLeft <= 10 && g.timeLeft > 0);
    }
    if (timerNum) timerNum.textContent = g.timeLeft > 0 ? `${Math.ceil(g.timeLeft)}s` : "";

    const turnKey = `${g.phase}:${g.turnSeq}`;
    if (turnKey !== app.tegneTurnKey) {
      app.tegneTurnKey = turnKey;
      app.tegneRenderedRev = -1;
      app.tegneLastGuessSeq = -1;
      app.tegneLastHint = "";

      if (g.phase === "choosing") {
        el.tegneStage.innerHTML = `
          <div class="qs-stage-bar">
            <div class="qs-stage-status">
              <span class="qs-turn-pill" style="background:#10b981;color:#14151a;">Runde ${g.roundNum}/${g.totalRounds}</span>
              <span>${esc(g.drawerName || "Spiller")} velger et ord…</span>
            </div>
            <div style="display:flex;align-items:center;gap:0.65rem;">
              <span class="qs-timer-num">${Math.ceil(g.timeLeft)}s</span>
              <button type="button" class="qs-action-btn" id="btnTegneSkip">Hopp over</button>
            </div>
          </div>
          ${renderTimerBar(g.timeLeft, g.phaseDuration)}
          <div class="qs-clue-card">
            <div class="qs-spotlight-avatar">
              ${avatarImg(g.drawerAvatar, "#10b981", 104)}
              <strong>${esc(g.drawerName || "Spiller")} velger et ord å tegne!</strong>
            </div>
            <div class="qs-subtle">Gjør dere klare til å gjette på mobilen.</div>
          </div>
        `;
        const sk = document.getElementById("btnTegneSkip");
        if (sk) sk.addEventListener("click", () => hostAction("next"));
        return;
      }

      if (g.phase === "drawing") {
        el.tegneStage.innerHTML = `
          <div class="qs-stage-bar">
            <div class="qs-stage-status">
              <span class="qs-turn-pill" style="background:#10b981;color:#14151a;">Runde ${g.roundNum}/${g.totalRounds}</span>
              <span>${esc(g.drawerName || "Spiller")} tegner</span>
              <span class="qs-subtle" id="tegneSolvedMeta">${(g.guessedIds || []).length}/${g.totalGuessers || 0} klarte det</span>
            </div>
            <div class="qs-tegne-hint" id="tegneWordHint">${renderTegneHintHtml(g.wordHint)}</div>
            <div style="display:flex;align-items:center;gap:0.65rem;">
              <span class="qs-timer-num">${Math.ceil(g.timeLeft)}s</span>
              <button type="button" class="qs-action-btn" id="btnTegneReveal">Avslør</button>
            </div>
          </div>
          ${renderTimerBar(g.timeLeft, g.phaseDuration)}
          <div class="qs-tegne-layout">
            <div class="qs-tegne-canvas-box">
              <canvas id="tegneHostCanvas" width="800" height="500"></canvas>
            </div>
            <aside class="qs-tegne-chat">
              <div class="qs-tegne-chat-head">LIVE GJETTING</div>
              <div class="qs-tegne-feed" id="tegneGuessFeed"></div>
            </aside>
          </div>
        `;
        const rv = document.getElementById("btnTegneReveal");
        if (rv) rv.addEventListener("click", () => hostAction("next"));
      } else if (g.phase === "turn_reveal") {
        const deltas = g.turnDeltas || {};
        const players = st.players || [];
        el.tegneStage.innerHTML = `
          <div class="qs-stage-bar">
            <div class="qs-stage-status">
              <span class="qs-turn-pill" style="background:#10b981;color:#14151a;">FASIT</span>
              <span>${esc(g.deckName || "")}</span>
            </div>
            <div style="display:flex;align-items:center;gap:0.65rem;">
              <span class="qs-timer-num">${Math.ceil(g.timeLeft)}s</span>
              <button type="button" class="qs-action-btn primary" id="btnTegneNext">Neste →</button>
            </div>
          </div>
          ${renderTimerBar(g.timeLeft, g.phaseDuration)}
          <div class="qs-tegne-layout is-reveal">
            <div class="qs-tegne-canvas-box">
              <canvas id="tegneHostCanvas" width="800" height="500"></canvas>
            </div>
            <aside class="qs-tegne-reveal-card">
              <div class="qs-subtle">Ordet var</div>
              <div class="qs-answer-reveal">${esc(g.revealedWord || "")}</div>
              <div class="qs-attempts-row">
                ${players.map((p) => {
                  const d = deltas[p.id] || 0;
                  return `<span class="qs-attempt-pill ${d > 0 ? "ok" : ""}">${esc(p.name)}: ${d > 0 ? "+" : ""}${d}p</span>`;
                }).join("")}
              </div>
            </aside>
          </div>
        `;
        const nb = document.getElementById("btnTegneNext");
        if (nb) nb.addEventListener("click", () => hostAction("next"));
      }
    }

    // Incremental updates for drawing & reveal canvases without rebuilding DOM
    const canvas = document.getElementById("tegneHostCanvas");
    if (canvas && g.canvasRev !== app.tegneRenderedRev) {
      app.tegneRenderedRev = g.canvasRev;
      drawTegneCanvas(canvas, g.canvasOps || [], g.canvasBg || "#ffffff");
    }

    if (g.phase === "drawing") {
      const hintEl = document.getElementById("tegneWordHint");
      if (hintEl && g.wordHint !== app.tegneLastHint) {
        app.tegneLastHint = g.wordHint;
        hintEl.innerHTML = renderTegneHintHtml(g.wordHint);
      }
      const metaEl = document.getElementById("tegneSolvedMeta");
      if (metaEl) metaEl.textContent = `${(g.guessedIds || []).length}/${g.totalGuessers || 0} klarte det`;
      const feed = document.getElementById("tegneGuessFeed");
      if (feed && g.guessSeq !== app.tegneLastGuessSeq) {
        app.tegneLastGuessSeq = g.guessSeq;
        feed.innerHTML = renderTegneGuessFeedHtml(g.guesses || []);
        feed.scrollTop = feed.scrollHeight;
      }
    }
  }

  function renderPappskalle(st) {
    const g = st.game;
    if (!g) return;
    const key = JSON.stringify({
      decks: g.activeDecks,
      rem: g.deckRemaining,
      players: g.players,
    });
    if (key === app.lastStageKey) return;
    app.lastStageKey = key;

    const statusLabel = (p) => {
      if (p.status === "showing") return { cls: "is-showing", txt: "På pannen!" };
      if (p.status === "solved") return { cls: "is-solved", txt: p.lastSolved ? `Klarte «${p.lastSolved}»!` : "Riktig!" };
      return { cls: "is-hidden", txt: "Klar til panne" };
    };

    const decks = g.activeDecks || [];
    const players = g.players || [];

    el.pappskalleStage.innerHTML = `
      <div class="qs-stage-bar">
        <div class="qs-stage-status">
          <span class="qs-turn-pill" style="background:#ec4899;color:#fff;">PAPPSKALLE</span>
          <span>${decks.map((d) => esc(d.name)).join(" • ")}</span>
          <span class="qs-subtle">(${g.deckRemaining}/${g.deckTotal} kort igjen)</span>
        </div>
        <div class="qs-host-actions">
          <button type="button" class="qs-action-btn" id="btnPappNewAll">Nye kort til alle</button>
          <button type="button" class="qs-action-btn primary" id="btnPappFinish">Avslutt &amp; vis vinner</button>
        </div>
      </div>

      <div class="qs-pappskalle-note">
        Hold telefonen mot pannen så de andre ser kortet ditt. Kortene holdes skjult her på storskjermen!
      </div>

      <div class="qs-pappskalle-grid">
        ${players
          .map((p) => {
            const stInfo = statusLabel(p);
            return `
              <div class="qs-pappskalle-card ${stInfo.cls}" style="--p-color:${esc(p.color)}">
                <div class="qs-pappskalle-card-top">
                  <div class="qs-pappskalle-avatar">${avatarImg(p.avatar, p.color, 72)}</div>
                  <div class="qs-pappskalle-score">${p.score}<span>riktige</span></div>
                </div>
                <div class="qs-pappskalle-name">${esc(p.name)}</div>
                <div class="qs-pappskalle-deck">${esc(p.deckName || "")}</div>
                <div class="qs-pappskalle-status ${stInfo.cls}">${esc(stInfo.txt)}</div>
              </div>
            `;
          })
          .join("")}
      </div>
    `;

    const btnNewAll = document.getElementById("btnPappNewAll");
    if (btnNewAll) btnNewAll.addEventListener("click", () => hostAction("new_cards_all"));
    const btnFin = document.getElementById("btnPappFinish");
    if (btnFin) btnFin.addEventListener("click", () => hostAction("finish"));
  }

  function renderFinished(st) {
    const g = st.game || {};
    const rows = g.leaderboard || [...(st.players || [])].sort((a, b) => b.score - a.score);
    const key = JSON.stringify(rows);
    if (key === app.lastFinishedKey) return;
    app.lastFinishedKey = key;

    const winner = rows[0];
    const unit = st.modeId === "bezzerwizzer" ? "felt" : (st.modeId === "pappskalle" ? "riktige" : "p");
    el.finishedTitle.textContent = winner ? `Gratulerer, ${winner.name}!` : "Resultatliste";

    const podiumOrder = [rows[1], rows[0], rows[2]].filter(Boolean);
    el.finishedPodium.innerHTML = podiumOrder
      .map((p) => {
        const rank = rows.findIndex((r) => r.id === p.id) + 1;
        return `
          <div class="qs-podium-col">
            <div class="qs-podium-avatar">${avatarImg(p.avatar, p.color, rank === 1 ? 94 : 76)}</div>
            <div class="qs-podium-name">${esc(p.name)}</div>
            <div class="qs-podium-score">${p.score} ${unit}</div>
            <div class="qs-podium-bar rank-${rank}">${rank}</div>
          </div>
        `;
      })
      .join("");

    el.finishedTable.innerHTML = rows
      .map((r, i) => {
        const extra = [];
        if (typeof r.correct === "number") extra.push(`${r.correct} riktige`);
        if (typeof r.steals === "number" && r.steals > 0) extra.push(`${r.steals} BZW-stjel`);
        if (typeof r.buzzWins === "number" && r.buzzWins > 0) extra.push(`${r.buzzWins} buzz`);
        return `
          <div class="qs-lb-row">
            <span class="qs-lb-rank">${i + 1}.</span>
            <div class="qs-desk-avatar" style="width:36px;height:36px;--desk-color:${esc(r.color)}">${avatarImg(r.avatar, r.color, 30)}</div>
            <strong>${esc(r.name)}</strong>
            <span class="qs-lb-stats">${esc(extra.join(" • "))}</span>
            <span class="qs-lb-score">${r.score} ${unit}</span>
          </div>
        `;
      })
      .join("");
  }

  function render() {
    const st = app.state;
    if (!st) return;
    const inLobby = st.status === "lobby";
    const isFinished = st.status === "finished";

    document.body.classList.toggle("mode-jeopardy", st.modeId === "jeopardy");
    document.body.classList.toggle("mode-bezzerwizzer", st.modeId === "bezzerwizzer");
    document.body.classList.toggle("mode-pappskalle", st.modeId === "pappskalle");
    document.body.classList.toggle("mode-tegne", st.modeId === "tegne");
    document.body.classList.toggle("mode-bowling", st.modeId === "bowling");
    document.body.classList.toggle("mode-tennis", st.modeId === "tennis");
    document.body.classList.toggle("in-game", !inLobby);

    if (!inLobby && !isFinished && (st.modeId === "bowling" || st.modeId === "tennis") && st.launchUrl) {
      if (app.pollTimer) {
        clearInterval(app.pollTimer);
        app.pollTimer = null;
      }
      window.location.href = st.launchUrl;
      return;
    }

    renderTopbarModes(st);
    el.btnBackToLobby.classList.toggle("hidden", inLobby);
    el.viewLobby.classList.toggle("hidden", !inLobby);
    el.viewJeopardy.classList.toggle("hidden", inLobby || isFinished || st.modeId !== "jeopardy");
    el.viewBezzerwizzer.classList.toggle("hidden", inLobby || isFinished || st.modeId !== "bezzerwizzer");
    if (el.viewPappskalle) el.viewPappskalle.classList.toggle("hidden", inLobby || isFinished || st.modeId !== "pappskalle");
    if (el.viewTegne) el.viewTegne.classList.toggle("hidden", inLobby || isFinished || st.modeId !== "tegne");
    el.viewFinished.classList.toggle("hidden", !isFinished);

    const fastDraw = !inLobby && !isFinished && st.modeId === "tegne" && st.game?.phase === "drawing";
    syncPollRate(fastDraw ? 140 : 350);

    const pc = (st.players || []).length;
    if (inLobby && pc > app.lastPlayerCount && app.lastLobbyKey) playSound("join");
    app.lastPlayerCount = pc;

    const g = st.game;
    if (g) {
      if (typeof g.toastSeq === "number" && g.toastSeq < app.lastToastSeq) {
        app.lastToastSeq = 0;
      }
      if (g.toastSeq && g.toastSeq > app.lastToastSeq) {
        app.lastToastSeq = g.toastSeq;
        showToast(g.toast);
      }
      if (g.soundEvent && typeof g.soundEvent.seq === "number" && g.soundEvent.seq < app.lastSoundSeq) {
        app.lastSoundSeq = 0;
      }
      if (g.soundEvent && g.soundEvent.seq > app.lastSoundSeq) {
        app.lastSoundSeq = g.soundEvent.seq;
        playSound(g.soundEvent.kind);
      }
    }

    if (inLobby) {
      app.lastStageKey = "";
      app.lastFinishedKey = "";
      app.tegneTurnKey = "";
      app.tegneRenderedRev = -1;
      app.tegneLastGuessSeq = -1;
      app.lastToastSeq = 0;
      app.lastSoundSeq = 0;
      clearBzwBoard();
      renderLobby(st);
      renderDrawer(st);
    } else if (isFinished) {
      app.lastLobbyKey = "";
      app.lastStageKey = "";
      clearBzwBoard();
      renderFinished(st);
    } else if (st.modeId === "jeopardy") {
      app.lastLobbyKey = "";
      clearBzwBoard();
      updateQrDisplays(st.roomCode, st.lanIp || app.meta.lanIp);
      renderJeopardy(st);
    } else if (st.modeId === "bezzerwizzer") {
      app.lastLobbyKey = "";
      updateQrDisplays(st.roomCode, st.lanIp || app.meta.lanIp);
      renderBezzerwizzer(st);
    } else if (st.modeId === "pappskalle") {
      app.lastLobbyKey = "";
      clearBzwBoard();
      updateQrDisplays(st.roomCode, st.lanIp || app.meta.lanIp);
      renderPappskalle(st);
    } else if (st.modeId === "tegne") {
      app.lastLobbyKey = "";
      clearBzwBoard();
      updateQrDisplays(st.roomCode, st.lanIp || app.meta.lanIp);
      renderTegne(st);
    }
  }

  async function poll() {
    if (!app.roomCode || app.pollInFlight || app.recreatingRoom) return;
    app.pollInFlight = true;
    try {
      const st = await apiGet(`/api/quizshow/host-state?room=${encodeURIComponent(app.roomCode)}`);
      applyHostState(st);
    } catch (err) {
      if (err && err.status === 404 && !app.recreatingRoom) {
        app.recreatingRoom = true;
        try {
          sessionStorage.removeItem(STORAGE_KEY);
          app.roomCode = "";
          app.lastVersion = 0;
          await ensureRoom();
          render();
          showToast("Rommet utløp – opprettet nytt rom!");
        } catch (_) {} finally {
          app.recreatingRoom = false;
        }
      }
    } finally {
      app.pollInFlight = false;
    }
  }

  function copyText(text, btn, inputEl) {
    const markCopied = () => {
      const prev = btn.textContent;
      btn.textContent = "Kopiert!";
      setTimeout(() => (btn.textContent = prev), 1400);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(markCopied).catch(() => {
        if (inputEl) {
          inputEl.focus();
          inputEl.select();
          try { document.execCommand("copy"); markCopied(); } catch (_) {}
        }
      });
    } else if (inputEl) {
      inputEl.focus();
      inputEl.select();
      try { document.execCommand("copy"); markCopied(); } catch (_) {}
    }
  }

  // Re-render avatars once pixel PNG layers finish preloading
  window.addEventListener("character-creator-ready", () => {
    app.lastLobbyKey = "";
    app.lastStageKey = "";
    app.lastFinishedKey = "";
    render();
  });

  // Wire controls
  el.btnOpenSettings.addEventListener("click", openDrawer);
  el.btnSummaryOpenSettings.addEventListener("click", openDrawer);
  el.btnCloseSettings.addEventListener("click", closeDrawer);
  el.btnSettingsDone.addEventListener("click", closeDrawer);
  el.drawerSettings.addEventListener("click", (e) => {
    if (e.target === el.drawerSettings) closeDrawer();
  });

  el.btnCatsAll.addEventListener("click", () => {
    if (app.state?.modeId === "pappskalle" || app.state?.modeId === "tegne") {
      const list = app.state.modeId === "tegne" ? app.meta.tegneDecks : app.meta.pappskalleDecks;
      const ids = (list || []).map((d) => d.id);
      if (ids.length) updateSettings({ modeSettings: { decks: ids } });
      return;
    }
    updateSettings({ selectedCategories: app.meta.categories.map((c) => c.id) });
  });
  el.btnCatsRandom.addEventListener("click", () => {
    if (app.state?.modeId === "pappskalle" || app.state?.modeId === "tegne") {
      const isTegne = app.state.modeId === "tegne";
      const list = isTegne ? app.meta.tegneDecks : app.meta.pappskalleDecks;
      const ids = (list || []).map((d) => d.id).sort(() => Math.random() - 0.5).slice(0, isTegne ? 4 : 3);
      if (ids.length) updateSettings({ modeSettings: { decks: ids } });
      return;
    }
    const ids = app.meta.categories.map((c) => c.id).sort(() => Math.random() - 0.5).slice(0, 6);
    updateSettings({ selectedCategories: ids });
  });
  el.btnCatsClear.addEventListener("click", () => {
    if (app.state?.modeId === "pappskalle" || app.state?.modeId === "tegne") {
      updateSettings({ modeSettings: { decks: ["kjent_folk"] } });
      return;
    }
    if (app.meta.categories.length) updateSettings({ selectedCategories: [app.meta.categories[0].id] });
  });

  el.btnStartGame.addEventListener("click", async () => {
    if (app.actionInFlight) return;
    app.actionInFlight = true;
    el.btnStartGame.disabled = true;
    el.lobbyStartError.classList.add("hidden");
    closeDrawer();
    try {
      const res = await apiPost("/api/quizshow/start", { roomCode: app.roomCode, hostToken: app.hostToken });
      applyHostState(res.state);
    } catch (err) {
      el.lobbyStartError.textContent = err.message;
      el.lobbyStartError.classList.remove("hidden");
      if (app.state && (app.state.players || []).length > 0) el.btnStartGame.disabled = false;
    } finally {
      app.actionInFlight = false;
    }
  });

  el.btnBackToLobby.addEventListener("click", () => hostAction("return_lobby"));
  el.btnFinishedLobby.addEventListener("click", () => hostAction("return_lobby"));
  el.btnPlayAgain.addEventListener("click", () => hostAction("play_again"));
  el.btnCopyJoinUrl.addEventListener("click", () => copyText(el.lobbyJoinUrl.value, el.btnCopyJoinUrl, el.lobbyJoinUrl));
  el.btnCopyModalUrl.addEventListener("click", () => copyText(el.modalJoinUrl.value, el.btnCopyModalUrl, el.modalJoinUrl));
  el.btnOpenQrModal.addEventListener("click", () => el.modalQr.classList.remove("hidden"));
  el.btnCloseQrModal.addEventListener("click", () => el.modalQr.classList.add("hidden"));
  el.modalQr.addEventListener("click", (e) => {
    if (e.target === el.modalQr) el.modalQr.classList.add("hidden");
  });
  el.btnToggleSound.addEventListener("click", () => {
    app.soundOn = !app.soundOn;
    el.soundIconOn.classList.toggle("hidden", !app.soundOn);
    el.soundIconOff.classList.toggle("hidden", app.soundOn);
  });

  (async () => {
    try {
      await ensureRoom();
      render();
      syncPollRate(350);
    } catch (err) {
      showToast(`Kunne ikke opprette rom: ${err.message}`);
    }
  })();
})();
