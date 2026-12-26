/**
 * Resort Tennis – Wii Sports Resort inspired 3D-perspective party tennis game.
 * Supports phone motion controller polling (30Hz), local keyboard fallback,
 * 1v1 & 2v2 doubles, Party pixel avatars, official scoring & Web Audio synth.
 */
(function () {
  "use strict";

  // ---------------------------------------------------------------------------
  // CONSTANTS & COURT GEOMETRY (METERS)
  // ---------------------------------------------------------------------------
  let viewW = 1280;
  let viewH = 720;
  let dpr = 1;
  let fov = 980;
  let projCx = 640;
  let projCy = 345;

  const HALF_W_DOUBLES = 5.485;
  const HALF_W_SINGLES = 4.115;
  const HALF_L = 11.885;
  const SERVICE_Z = 6.40;
  const NET_H_CENTER = 0.914;
  const NET_H_POST = 1.07;

  const GRAVITY = 15.8;
  const BALL_RADIUS = 0.09; // Slightly oversized for crisp readability
  const BOUNCE_RESTITUTION = 0.72;
  const AIR_DRAG = 0.065;

  // Camera (positioned behind near baseline looking slightly down across net)
  const CAM_X = 0;
  const CAM_Y = 7.45;
  const CAM_Z = 22.8;
  const CAM_PITCH = 0.295;
  const COS_P = Math.cos(CAM_PITCH);
  const SIN_P = Math.sin(CAM_PITCH);

  const POINT_LABELS = ["0", "15", "30", "40"];

  const DIFF_CFG = {
    easy: { moveSpeed: 4.5, reactDelay: 0.24, errorSpan: 1.15, servePower: 0.58, smashChance: 0.15, lobChance: 0.1 },
    medium: { moveSpeed: 6.1, reactDelay: 0.13, errorSpan: 0.62, servePower: 0.74, smashChance: 0.42, lobChance: 0.22 },
    hard: { moveSpeed: 7.7, reactDelay: 0.06, errorSpan: 0.28, servePower: 0.9, smashChance: 0.72, lobChance: 0.32 },
  };

  // ---------------------------------------------------------------------------
  // DOM REFERENCES
  // ---------------------------------------------------------------------------
  const el = {
    viewLobby: document.getElementById("viewLobby"),
    viewGame: document.getElementById("viewGame"),
    viewFinish: document.getElementById("viewFinish"),
    btnHeaderBack: document.getElementById("btnHeaderBack"),
    btnLeaveLobby: document.getElementById("btnLeaveLobby"),
    btnOpenPairHeader: document.getElementById("btnOpenPairHeader"),
    btnOpenPairSide: document.getElementById("btnOpenPairSide"),
    btnGamePair: document.getElementById("btnGamePair"),
    phoneHeaderLabel: document.getElementById("phoneHeaderLabel"),
    phoneHeroState: document.getElementById("phoneHeroState"),
    gamePhoneLabel: document.getElementById("gamePhoneLabel"),
    lobbyRoomCode: document.getElementById("lobbyRoomCode"),
    btnCopyRoom: document.getElementById("btnCopyRoom"),
    hostBadge: document.getElementById("hostBadge"),
    teamAList: document.getElementById("teamAList"),
    teamBList: document.getElementById("teamBList"),
    segGames: document.getElementById("segGames"),
    segFormat: document.getElementById("segFormat"),
    segDifficulty: document.getElementById("segDifficulty"),
    btnStartMatch: document.getElementById("btnStartMatch"),
    lobbyWaitNote: document.getElementById("lobbyWaitNote"),
    sbServeA: document.getElementById("sbServeA"),
    sbServeB: document.getElementById("sbServeB"),
    sbNameA: document.getElementById("sbNameA"),
    sbNameB: document.getElementById("sbNameB"),
    sbGamesA: document.getElementById("sbGamesA"),
    sbGamesB: document.getElementById("sbGamesB"),
    sbPointsA: document.getElementById("sbPointsA"),
    sbPointsB: document.getElementById("sbPointsB"),
    sbFormatLabel: document.getElementById("sbFormatLabel"),
    sbRallyLabel: document.getElementById("sbRallyLabel"),
    btnMuteToggle: document.getElementById("btnMuteToggle"),
    iconSoundOn: document.getElementById("iconSoundOn"),
    iconSoundOff: document.getElementById("iconSoundOff"),
    soundToggleLabel: document.getElementById("soundToggleLabel"),
    btnGameSettings: document.getElementById("btnGameSettings"),
    gameSettingsPopover: document.getElementById("gameSettingsPopover"),
    btnToggleHints: document.getElementById("btnToggleHints"),
    hintsLabel: document.getElementById("hintsLabel"),
    btnSettingsRematch: document.getElementById("btnSettingsRematch"),
    tnControlsHint: document.getElementById("tnControlsHint"),
    backToLobbyLabel: document.getElementById("backToLobbyLabel"),
    btnBackToLobby: document.getElementById("btnBackToLobby"),
    canvas: document.getElementById("tennisCanvas"),
    tennisCallout: document.getElementById("tennisCallout"),
    calloutMain: document.getElementById("calloutMain"),
    calloutSub: document.getElementById("calloutSub"),
    servePrompt: document.getElementById("servePrompt"),
    finishWinnerTitle: document.getElementById("finishWinnerTitle"),
    finishWinnerSub: document.getElementById("finishWinnerSub"),
    finishWinners: document.getElementById("finishWinners"),
    finishGamesA: document.getElementById("finishGamesA"),
    finishGamesB: document.getElementById("finishGamesB"),
    statAces: document.getElementById("statAces"),
    statWinners: document.getElementById("statWinners"),
    statLongestRally: document.getElementById("statLongestRally"),
    btnRematch: document.getElementById("btnRematch"),
    btnFinishLounge: document.getElementById("btnFinishLounge"),
    modalPhonePair: document.getElementById("modalPhonePair"),
    btnClosePairModal: document.getElementById("btnClosePairModal"),
    pairPlayerTabs: document.getElementById("pairPlayerTabs"),
    phoneQrWrap: document.getElementById("phoneQrWrap"),
    phonePairCode: document.getElementById("phonePairCode"),
    phonePairStatus: document.getElementById("phonePairStatus"),
    phonePairUrl: document.getElementById("phonePairUrl"),
  };

  const ctx = el.canvas.getContext("2d");

  // ---------------------------------------------------------------------------
  // STATE
  // ---------------------------------------------------------------------------
  const state = {
    roomCode: "",
    playerId: "",
    playerName: "Spiller",
    avatar: "",
    isHost: true,
    status: "lobby", // lobby | playing | finished | returned
    gamesToWin: 2,
    botDifficulty: "medium",
    matchFormat: "auto",
    players: [],
    teams: { A: [], B: [] },
    scoreboard: {
      gamesA: 0,
      gamesB: 0,
      pointsA: 0,
      pointsB: 0,
      pointLabelA: "0",
      pointLabelB: "0",
      serverPlayerId: "",
      serverTeam: "A",
      awaitingServe: true,
      banner: "Klar til kamp!",
      winnerTeam: null,
    },
    stats: {
      acesA: 0,
      acesB: 0,
      winnersA: 0,
      winnersB: 0,
      longestRally: 0,
      pointsPlayed: 0,
    },
    muted: false,
    pairingTargetId: null,
    lastSeqByPlayer: new Map(), // playerId -> last consumed swingSeq
    controllerActiveByPlayer: new Map(),
    phoneLiveByPlayer: new Map(), // playerId -> { connected, pitch, roll, yaw, energy, swingArm, tPitch, tRoll, tYaw, tEnergy, tSwingArm }
    netRipple: 0,
    statePollTimer: null,
    ctrlPollTimer: null,
    ctrlInFlight: false,
    stateInFlight: false,
    lastSyncedScoreKey: "",
    calloutTimer: null,
    steerBiasA: 0,
    steerBiasB: 0,
  };

  // Avatar image cache
  const avatarImgCache = new Map();

  function getAvatarImg(avatarStr) {
    const key = String(avatarStr || "__default__");
    if (avatarImgCache.has(key)) return avatarImgCache.get(key);
    let src = "";
    try {
      if (window.CharacterCreator && typeof window.CharacterCreator.getAvatarImgSrc === "function") {
        src = window.CharacterCreator.getAvatarImgSrc(avatarStr || undefined);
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
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    if (!noiseBuf && audioCtx) {
      const len = audioCtx.sampleRate * 0.6;
      noiseBuf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    return audioCtx;
  }

  function playHitSound(power = 0.65, kind = "normal") {
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    // Strings pop
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    const baseFreq = kind === "smash" ? 190 : kind === "lob" ? 310 : kind === "serve" ? 230 : 265;
    osc.type = kind === "smash" ? "sawtooth" : "triangle";
    osc.frequency.setValueAtTime(baseFreq + power * 90, now);
    osc.frequency.exponentialRampToValueAtTime(kind === "smash" ? 58 : 88, now + (kind === "smash" ? 0.16 : 0.095));
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24 + power * 0.22, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (kind === "smash" ? 0.2 : 0.12));
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.22);

    // Filtered noise thwack
    if (noiseBuf) {
      const src = ac.createBufferSource();
      src.buffer = noiseBuf;
      const filter = ac.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(kind === "smash" ? 1200 : 1900, now);
      filter.Q.value = kind === "lob" ? 1.8 : 0.9;
      const ng = ac.createGain();
      ng.gain.setValueAtTime(0.18 + power * 0.18, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + (kind === "smash" ? 0.14 : 0.07));
      src.connect(filter);
      filter.connect(ng);
      ng.connect(ac.destination);
      src.start(now);
      src.stop(now + 0.15);
    }
  }

  function playBounceSound(intensity = 0.7) {
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(165 + intensity * 60, now);
    osc.frequency.exponentialRampToValueAtTime(62, now + 0.085);
    g.gain.setValueAtTime(Math.min(0.26, 0.08 + intensity * 0.14), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  function playTossSound() {
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.18);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  function playNetSound() {
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    if (noiseBuf) {
      const src = ac.createBufferSource();
      src.buffer = noiseBuf;
      const filter = ac.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(520, now);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      src.connect(filter);
      filter.connect(g);
      g.connect(ac.destination);
      src.start(now);
      src.stop(now + 0.25);
    }
  }

  function playPointChime(positive = true) {
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const notes = positive ? [523.25, 659.25, 783.99] : [392, 311.13];
    notes.forEach((freq, i) => {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + i * 0.085);
      g.gain.setValueAtTime(0.001, now + i * 0.085);
      g.gain.linearRampToValueAtTime(0.16, now + i * 0.085 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.085 + 0.34);
      osc.connect(g);
      g.connect(ac.destination);
      osc.start(now + i * 0.085);
      osc.stop(now + i * 0.085 + 0.36);
    });
  }

  function playApplause() {
    const ac = ensureAudio();
    if (!ac || !noiseBuf) return;
    const now = ac.currentTime;
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const filter = ac.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1100, now);
    filter.Q.value = 0.7;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.14);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
    src.connect(filter);
    filter.connect(g);
    g.connect(ac.destination);
    src.start(now);
    src.stop(now + 1.0);
  }

  function playGameFanfare() {
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((f, i) => {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(f, now + i * 0.07);
      g.gain.setValueAtTime(0.001, now + i * 0.07);
      g.gain.linearRampToValueAtTime(0.14, now + i * 0.07 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.07 + 0.55);
      osc.connect(g);
      g.connect(ac.destination);
      osc.start(now + i * 0.07);
      osc.stop(now + i * 0.07 + 0.6);
    });
    playApplause();
  }

  // ---------------------------------------------------------------------------
  // 3D PERSPECTIVE PROJECTION & HIDPI FULLSCREEN RESIZE
  // ---------------------------------------------------------------------------
  function resizeCanvas() {
    if (!el.canvas) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewW = Math.max(320, window.innerWidth || 1280);
    viewH = Math.max(240, window.innerHeight || 720);
    el.canvas.width = Math.round(viewW * dpr);
    el.canvas.height = Math.round(viewH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    projCx = viewW * 0.5;
    projCy = viewH * 0.47;
    fov = Math.min(viewW * 0.78, viewH * 1.42);
  }

  function project(wx, wy, wz) {
    const dx = wx - CAM_X;
    const dy = wy - CAM_Y;
    const dz = CAM_Z - wz;
    const ry = dy * COS_P + dz * SIN_P;
    const rz = Math.max(0.5, dz * COS_P - dy * SIN_P);
    const scale = fov / rz;
    return {
      x: projCx + dx * scale,
      y: projCy - ry * scale,
      scale,
      rz,
    };
  }

  // ---------------------------------------------------------------------------
  // TENNIS MATCH SIMULATION STATE
  // ---------------------------------------------------------------------------
  const match = {
    phase: "serve_wait", // serve_wait | serve_toss | rally | point_over | match_over
    phaseTimer: 0,
    simTime: 0,
    rallyCount: 0,
    lastHitterTeam: null,
    lastHitterId: null,
    bouncesOnSide: 0,
    lastBounceSide: null, // "A" | "B"
    lastShotType: "normal",
    isServeBall: false,
    netHitThisShot: false,
    hitstop: 0,
    shake: 0,
    serveOrderIds: [],
    serveOrderIdx: 0,
    serveSide: 1, // +1 right (deuce), -1 left (ad)
    pendingPointWinner: null,
    pendingReason: "",
    tossPeakNotified: false,
    ball: {
      x: 1.5,
      y: 1.15,
      z: HALF_L - 0.35,
      vx: 0,
      vy: 0,
      vz: 0,
      spinX: 0, // curve side
      spinY: 0, // +topspin dip, -slice float
      trail: [],
      rot: 0,
      visible: true,
    },
    actors: [], // { id, name, team, slot, role, isBot, color, avatar, x, z, targetX, targetZ, facing, swingTimer, swingKind, swingSide, aiCooldown, aiHitTarget }
    dustRings: [],
    sparks: [],
    ambientClouds: [
      { x: 180, y: 88, s: 1.0, spd: 8 },
      { x: 540, y: 62, s: 1.25, spd: 5.5 },
      { x: 960, y: 98, s: 0.9, spd: 7 },
      { x: 1210, y: 70, s: 0.75, spd: 6.2 },
    ],
  };

  function isDoubles() {
    return match.actors.length > 2;
  }

  function courtHalfWidth() {
    return isDoubles() ? HALF_W_DOUBLES : HALF_W_SINGLES;
  }

  function getPointLabels(pa, pb) {
    if (pa >= 3 && pb >= 3) {
      if (pa === pb) return ["DEUCE", "DEUCE"];
      return pa > pb ? ["ADV", "40"] : ["40", "ADV"];
    }
    return [POINT_LABELS[Math.min(3, pa)], POINT_LABELS[Math.min(3, pb)]];
  }

  function getTeamPlayers(team) {
    return match.actors.filter((a) => a.team === team);
  }

  function getServerActor() {
    return (
      match.actors.find((a) => a.id === state.scoreboard.serverPlayerId) ||
      match.actors.find((a) => a.team === state.scoreboard.serverTeam) ||
      match.actors[0] ||
      null
    );
  }

  function buildActorsFromState() {
    const courtPlayers = state.players.filter((p) => p.slot < 2);
    const list = [];
    for (const p of courtPlayers) {
      const team = p.team === "B" ? "B" : "A";
      const zSign = team === "A" ? 1 : -1;
      const isNet = p.courtRole === "net" || (courtPlayers.length > 2 && p.slot === 1);
      const baseZ = isNet ? zSign * 4.4 : zSign * (HALF_L - 0.55);
      const baseX = courtPlayers.length > 2 ? (p.slot === 0 ? -1.8 * zSign : 1.8 * zSign) : 0;
      list.push({
        id: p.id,
        name: p.name,
        team,
        slot: p.slot,
        role: isNet ? "net" : "baseline",
        isBot: Boolean(p.isBot),
        color: p.color || (team === "A" ? "#0284c7" : "#e11d48"),
        avatar: p.avatar || "",
        x: baseX,
        z: baseZ,
        targetX: baseX,
        targetZ: baseZ,
        vx: 0,
        vz: 0,
        swingTimer: 0,
        swingDur: 0.34,
        swingKind: "normal",
        swingSide: 1, // +1 right hand forehand, -1 backhand
        swingCooldown: 0,
        aiTimer: 0,
        tossHeldAt: 0,
      });
    }
    match.actors = list;

    // Build alternating serve rotation: A0, B0, A1, B1
    const aTeam = list.filter((a) => a.team === "A").sort((u, v) => u.slot - v.slot);
    const bTeam = list.filter((a) => a.team === "B").sort((u, v) => u.slot - v.slot);
    const order = [];
    const maxLen = Math.max(aTeam.length, bTeam.length);
    for (let i = 0; i < maxLen; i++) {
      if (aTeam[i]) order.push(aTeam[i].id);
      if (bTeam[i]) order.push(bTeam[i].id);
    }
    match.serveOrderIds = order;
    const curIdx = order.indexOf(state.scoreboard.serverPlayerId);
    match.serveOrderIdx = curIdx >= 0 ? curIdx : 0;
    if (order[match.serveOrderIdx]) {
      const srv = list.find((a) => a.id === order[match.serveOrderIdx]);
      if (srv) {
        state.scoreboard.serverPlayerId = srv.id;
        state.scoreboard.serverTeam = srv.team;
      }
    }
  }

  function positionActorsForServe() {
    const server = getServerActor();
    if (!server) return;
    const totalPts = (state.scoreboard.pointsA || 0) + (state.scoreboard.pointsB || 0);
    // Right/deuce side for server is +X when serving from A (near, z>0), -X when serving from B (far, z<0)
    const even = totalPts % 2 === 0;
    match.serveSide = even ? 1 : -1;

    const zSignSrv = server.team === "A" ? 1 : -1;
    const srvX = (even ? 1 : -1) * zSignSrv * (isDoubles() ? 2.1 : 1.35);
    const srvZ = zSignSrv * (HALF_L + 0.15);

    const hw = courtHalfWidth();
    for (const a of match.actors) {
      a.swingTimer = 0;
      a.swingCooldown = 0;
      a.aiTimer = 0;
      const zSign = a.team === "A" ? 1 : -1;
      if (a.id === server.id) {
        a.x = srvX;
        a.z = srvZ;
      } else if (a.team === server.team) {
        // Doubles partner at net opposite side
        a.x = -srvX * 0.85;
        a.z = zSign * 3.8;
      } else {
        // Opponents: diagonal receiver at baseline, partner (if doubles) at net
        const oppCount = getTeamPlayers(a.team).length;
        if (oppCount === 1 || a.slot === 0) {
          a.x = -srvX * 1.1;
          a.x = Math.max(-hw + 0.6, Math.min(hw - 0.6, a.x));
          a.z = zSign * (HALF_L - 0.35);
        } else {
          a.x = srvX * 0.85;
          a.z = zSign * 3.8;
        }
      }
      a.targetX = a.x;
      a.targetZ = a.z;
    }

    match.ball.x = server.x + (server.team === "A" ? 0.32 : -0.32);
    match.ball.y = 1.25;
    match.ball.z = server.z + (server.team === "A" ? -0.25 : 0.25);
    match.ball.vx = 0;
    match.ball.vy = 0;
    match.ball.vz = 0;
    match.ball.spinX = 0;
    match.ball.spinY = 0;
    match.ball.trail = [];
    match.ball.visible = true;

    match.phase = "serve_wait";
    match.phaseTimer = 0;
    match.rallyCount = 0;
    match.bouncesOnSide = 0;
    match.lastBounceSide = null;
    match.isServeBall = false;
    match.netHitThisShot = false;
    match.lastHitterTeam = null;
    match.lastHitterId = null;
    match.tossPeakNotified = false;

    state.scoreboard.awaitingServe = true;
    updateScoreboardUI();
    updateServePrompt();
    pushSyncToServer(false);
  }

  function showCallout(mainText, subText = "", tone = "neutral", durationMs = 1250) {
    if (!el.tennisCallout) return;
    clearTimeout(state.calloutTimer);
    el.calloutMain.textContent = mainText;
    if (subText) {
      el.calloutSub.textContent = subText;
      el.calloutSub.classList.remove("hidden");
    } else {
      el.calloutSub.classList.add("hidden");
    }
    el.tennisCallout.classList.remove("is-good", "is-bad");
    if (tone === "good") el.tennisCallout.classList.add("is-good");
    if (tone === "bad") el.tennisCallout.classList.add("is-bad");
    el.tennisCallout.classList.add("is-visible");
    if (durationMs > 0) {
      state.calloutTimer = setTimeout(() => {
        el.tennisCallout.classList.remove("is-visible");
      }, durationMs);
    }
  }

  function updateServePrompt() {
    if (!el.servePrompt) return;
    if (state.status !== "playing") {
      el.servePrompt.classList.add("hidden");
      return;
    }
    const server = getServerActor();
    if (!server || server.isBot) {
      el.servePrompt.classList.add("hidden");
      return;
    }
    if (match.phase === "serve_wait") {
      el.servePrompt.textContent = `${server.name} server — sving eller trykk Space for å kaste opp`;
      el.servePrompt.classList.remove("hidden");
    } else if (match.phase === "serve_toss") {
      el.servePrompt.textContent = "Sving nær toppen for POWER SERVE!";
      el.servePrompt.classList.remove("hidden");
    } else {
      el.servePrompt.classList.add("hidden");
    }
  }

  // ---------------------------------------------------------------------------
  // BALLISTICS & SHOT SOLVER
  // ---------------------------------------------------------------------------
  function solveLaunchToTarget(x0, y0, z0, tx, tz, flightTime, spinY = 0) {
    const t = Math.max(0.26, flightTime);
    const effG = GRAVITY + spinY * 5.2;
    const vx = (tx - x0) / t;
    const vz = (tz - z0) / t;
    // y(t) = y0 + vy*t - 0.5*effG*t^2 = 0
    const vy = (0.5 * effG * t * t - y0) / t;
    return { vx, vy, vz, effG };
  }

  function ensureClearsNet(z0, y0, vy, vz, spinY, minClear = 0.25) {
    if ((z0 > 0 && vz >= 0) || (z0 < 0 && vz <= 0)) return vy;
    const tNet = -z0 / vz;
    if (tNet <= 0) return vy;
    const effG = GRAVITY + spinY * 5.2;
    const yAtNet = y0 + vy * tNet - 0.5 * effG * tNet * tNet;
    const targetNetY = NET_H_CENTER + minClear;
    if (yAtNet < targetNetY) {
      return vy + (targetNetY - yAtNet) / tNet;
    }
    return vy;
  }

  function spawnDust(wx, wz, color = "rgba(255,255,255,0.75)", maxR = 26) {
    match.dustRings.push({ x: wx, z: wz, r: 4, maxR, alpha: 0.9, color });
  }

  function spawnSparks(wx, wy, wz, color = "#fef08a", count = 10) {
    const p = project(wx, wy, wz);
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 80 + Math.random() * 190;
      match.sparks.push({
        x: p.x,
        y: p.y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 35,
        life: 0.28 + Math.random() * 0.18,
        maxLife: 0.45,
        size: 3 + Math.random() * 4,
        color,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // SWING HANDLER (PHONE + KEYBOARD + AI)
  // ---------------------------------------------------------------------------
  function triggerSwing(actor, opts = {}) {
    if (state.status !== "playing" || !actor) return false;
    const swingType = String(opts.swingType || "normal").toLowerCase();
    const power = Math.max(0.25, Math.min(1.0, Number(opts.swingPower ?? 0.72)));
    const spin = Math.max(-1.0, Math.min(1.0, Number(opts.swingSpin ?? 0.0)));
    const dir = Math.max(-1.0, Math.min(1.0, Number(opts.swingDir ?? 0.0)));

    // 1. SERVE TOSS
    if (match.phase === "serve_wait") {
      const server = getServerActor();
      if (!server || actor.id !== server.id) return false;
      actor.swingTimer = 0.28;
      actor.swingDur = 0.28;
      actor.swingKind = "toss";
      actor.swingSide = actor.team === "A" ? -1 : 1;
      match.phase = "serve_toss";
      match.phaseTimer = 0;
      match.tossPeakNotified = false;
      match.ball.x = actor.x + (actor.team === "A" ? 0.26 : -0.26);
      match.ball.y = 1.35;
      match.ball.z = actor.z + (actor.team === "A" ? -0.35 : 0.35);
      match.ball.vx = 0;
      match.ball.vy = 6.95; // Peaks around y = 2.88m at ~0.44s
      match.ball.vz = 0;
      match.ball.spinX = 0;
      match.ball.spinY = 0;
      match.ball.trail = [];
      playTossSound();
      updateServePrompt();
      return true;
    }

    // 2. SERVE STRIKE
    if (match.phase === "serve_toss") {
      const server = getServerActor();
      if (!server || actor.id !== server.id) return false;
      if (match.phaseTimer < 0.14) return false; // Ignore accidental instant double-trigger

      const b = match.ball;
      const peakDelta = Math.abs(b.y - 2.75);
      const isSweetSpot = peakDelta <= 0.42;
      const isPowerServe = isSweetSpot && (power >= 0.72 || swingType === "smash" || swingType === "serve");

      const zSignOpp = actor.team === "A" ? -1 : 1;
      const boxHalfW = HALF_W_SINGLES - 0.35;
      // Diagonal service box
      const diagSign = actor.x >= 0 ? -1 : 1;
      let tx = diagSign * (1.2 + Math.random() * (boxHalfW - 1.5)) + dir * 1.4;
      tx = Math.max(-boxHalfW, Math.min(boxHalfW, diagSign * Math.max(0.35, Math.abs(tx))));
      const tz = zSignOpp * (SERVICE_Z * (0.58 + Math.random() * 0.34));

      const flightTime = isPowerServe ? 0.56 : 0.76 - power * 0.14;
      const spinY = isPowerServe ? 0.65 : spin * 0.55;
      const sol = solveLaunchToTarget(b.x, b.y, b.z, tx, tz, flightTime, spinY);
      sol.vy = ensureClearsNet(b.z, b.y, sol.vy, sol.vz, spinY, isPowerServe ? 0.16 : 0.34);

      b.vx = sol.vx;
      b.vy = sol.vy;
      b.vz = sol.vz;
      b.spinX = spin * 0.85;
      b.spinY = spinY;
      b.trail = [];

      match.phase = "rally";
      match.phaseTimer = 0;
      match.rallyCount = 1;
      match.isServeBall = true;
      match.netHitThisShot = false;
      match.lastHitterTeam = actor.team;
      match.lastHitterId = actor.id;
      match.bouncesOnSide = 0;
      match.lastBounceSide = null;
      match.lastShotType = isPowerServe ? "power_serve" : "serve";

      actor.swingTimer = 0.34;
      actor.swingDur = 0.34;
      actor.swingKind = "serve";
      actor.swingSide = 1;
      actor.swingCooldown = 0.25;

      state.scoreboard.awaitingServe = false;
      if (isPowerServe) {
        match.hitstop = 0.04;
        match.shake = 10;
        spawnSparks(b.x, b.y, b.z, "#bef264", 16);
        showCallout("POWER SERVE!", "", "good", 850);
        playHitSound(1.0, "smash");
      } else {
        spawnSparks(b.x, b.y, b.z, "#fef08a", 9);
        playHitSound(power, "serve");
      }
      updateServePrompt();
      updateScoreboardUI();
      return true;
    }

    // 3. RALLY SWING
    if (match.phase === "rally" && actor.swingCooldown <= 0) {
      actor.swingTimer = 0.32;
      actor.swingDur = 0.32;
      actor.swingCooldown = 0.2;

      const b = match.ball;
      const onMySide = (actor.team === "A" && b.z >= -0.35) || (actor.team === "B" && b.z <= 0.35);
      const distXZ = Math.hypot(b.x - actor.x, b.z - actor.z);
      const ballSide = b.z >= 0 ? "A" : "B";
      actor.swingSide = b.x >= actor.x ? 1 : -1;

      const canReach =
        match.lastHitterTeam !== actor.team &&
        onMySide &&
        distXZ <= (actor.isBot ? 2.55 : 3.25) &&
        b.y <= 3.7 &&
        b.y >= 0.05 &&
        !(match.bouncesOnSide >= 2 && match.lastBounceSide === ballSide);

      if (!canReach) {
        // Whiff animation only
        actor.swingKind = actor.swingSide > 0 ? "forehand" : "backhand";
        return false;
      }

      // Determine shot kind
      const isSmash =
        (swingType === "smash" && b.y >= 1.45) ||
        (b.y >= 2.05 && b.z * (actor.team === "A" ? 1 : -1) < 6.8 && swingType !== "lob");
      const isLob = swingType === "lob" && !isSmash;

      const hw = courtHalfWidth();
      const zSignOpp = actor.team === "A" ? -1 : 1;

      // Timing relative to actor z steers left/center/right; swingDir adds control
      const timingBias = Math.max(-1, Math.min(1, ((b.z - actor.z) * (actor.team === "A" ? -1 : 1)) / 1.15));
      const bias = actor.team === "A" ? state.steerBiasA || 0 : state.steerBiasB || 0;
      const aimFactor = Math.max(-1, Math.min(1, dir * 0.72 + timingBias * 0.42 + bias * 0.55));

      let tx = aimFactor * (hw - 0.55);
      if (opts.overrideTx !== undefined) tx = opts.overrideTx;

      let tz;
      let flightTime;
      let spinY = spin * 0.85;
      let shotKind = actor.swingSide > 0 ? "forehand" : "backhand";

      if (isSmash) {
        shotKind = "smash";
        tz = zSignOpp * (2.6 + Math.random() * 4.9);
        flightTime = 0.42 + (1 - power) * 0.14;
        spinY = 0.7;
      } else if (isLob) {
        shotKind = "lob";
        tz = zSignOpp * (HALF_L - 1.1 - Math.random() * 1.9);
        flightTime = 1.45 - power * 0.18;
        spinY = -0.35;
      } else {
        const depthNorm = 0.48 + power * 0.42;
        tz = zSignOpp * (HALF_L * Math.min(0.95, depthNorm));
        flightTime = 0.92 - power * 0.28;
        if (Math.abs(spin) < 0.08 && power > 0.75) spinY = 0.45;
      }

      if (opts.overrideTz !== undefined) tz = opts.overrideTz;

      // Slight risk of hitting slightly out on extreme wild power swings by humans
      if (!actor.isBot && !isLob && power > 0.96 && Math.abs(aimFactor) > 0.95 && Math.random() < 0.14) {
        tx *= 1.12;
      }

      const sol = solveLaunchToTarget(b.x, b.y, b.z, tx, tz, flightTime, spinY);
      sol.vy = ensureClearsNet(b.z, b.y, sol.vy, sol.vz, spinY, isLob ? 3.2 : isSmash ? 0.18 : 0.36);

      b.vx = sol.vx;
      b.vy = sol.vy;
      b.vz = sol.vz;
      b.spinX = spin * 1.05;
      b.spinY = spinY;
      b.trail = [];

      actor.swingKind = shotKind;
      match.lastHitterTeam = actor.team;
      match.lastHitterId = actor.id;
      match.isServeBall = false;
      match.netHitThisShot = false;
      match.bouncesOnSide = 0;
      match.lastBounceSide = null;
      match.rallyCount += 1;
      match.lastShotType = shotKind;

      if (match.rallyCount > state.stats.longestRally) {
        state.stats.longestRally = match.rallyCount;
      }

      if (isSmash) {
        match.hitstop = 0.045;
        match.shake = 12;
        spawnSparks(b.x, b.y, b.z, "#fb923c", 18);
        showCallout("SMASH!", "", "good", 700);
        playHitSound(1.0, "smash");
      } else if (isLob) {
        spawnSparks(b.x, b.y, b.z, "#7dd3fc", 8);
        playHitSound(power, "lob");
      } else {
        if (power >= 0.85) match.shake = 4.5;
        spawnSparks(b.x, b.y, b.z, "#fef08a", 9);
        playHitSound(power, "normal");
      }
      updateScoreboardUI();
      return true;
    }

    return false;
  }

  // ---------------------------------------------------------------------------
  // SCORING ENGINE (OFFICIAL TENNIS)
  // ---------------------------------------------------------------------------
  function awardPoint(winnerTeam, reasonText, bannerOverride = "") {
    if (match.phase === "point_over" || match.phase === "match_over") return;

    const sc = state.scoreboard;
    state.stats.pointsPlayed += 1;

    const isAce = match.isServeBall && match.rallyCount === 1 && match.bouncesOnSide >= 1 && reasonText === "ACE";
    if (isAce) {
      if (winnerTeam === "A") state.stats.acesA += 1;
      else state.stats.acesB += 1;
    } else if (reasonText === "WINNER") {
      if (winnerTeam === "A") state.stats.winnersA += 1;
      else state.stats.winnersB += 1;
    }

    if (winnerTeam === "A") sc.pointsA += 1;
    else sc.pointsB += 1;

    const [la, lb] = getPointLabels(sc.pointsA, sc.pointsB);
    sc.pointLabelA = la;
    sc.pointLabelB = lb;

    let gameWonBy = null;
    if (sc.pointsA >= 4 && sc.pointsA - sc.pointsB >= 2) gameWonBy = "A";
    if (sc.pointsB >= 4 && sc.pointsB - sc.pointsA >= 2) gameWonBy = "B";

    let callMain = isAce ? "ESS!" : bannerOverride || (winnerTeam === "A" ? "POENG BLÅ!" : "POENG RØD!");
    let callSub = reasonText === "OUT" ? "Utenfor linjen" : reasonText === "NET" ? "I nettet" : reasonText === "DOUBLE" ? "Dobbelsprett" : "";
    let callTone = winnerTeam === "A" ? "good" : "bad";

    if (gameWonBy) {
      if (gameWonBy === "A") sc.gamesA += 1;
      else sc.gamesB += 1;
      sc.pointsA = 0;
      sc.pointsB = 0;
      sc.pointLabelA = "0";
      sc.pointLabelB = "0";

      // Check match win
      if (sc.gamesA >= state.gamesToWin || sc.gamesB >= state.gamesToWin) {
        sc.winnerTeam = sc.gamesA >= state.gamesToWin ? "A" : "B";
        sc.banner = sc.winnerTeam === "A" ? "LAG BLÅ VANT KAMPEN!" : "LAG RØD VANT KAMPEN!";
        sc.awaitingServe = false;
        match.phase = "match_over";
        match.phaseTimer = 0;
        showCallout("GAME, SET, MATCH!", sc.banner, sc.winnerTeam === "A" ? "good" : "bad", 2600);
        playGameFanfare();
        updateScoreboardUI();
        pushSyncToServer(true);
        setTimeout(() => {
          state.status = "finished";
          renderFinishView();
          setView("finish");
        }, 1850);
        return;
      }

      // Rotate server for next game
      if (match.serveOrderIds.length > 0) {
        match.serveOrderIdx = (match.serveOrderIdx + 1) % match.serveOrderIds.length;
        const nextId = match.serveOrderIds[match.serveOrderIdx];
        const nextSrv = match.actors.find((a) => a.id === nextId);
        if (nextSrv) {
          sc.serverPlayerId = nextSrv.id;
          sc.serverTeam = nextSrv.team;
        }
      } else {
        sc.serverTeam = sc.serverTeam === "A" ? "B" : "A";
      }

      callMain = gameWonBy === "A" ? "GAME BLÅ!" : "GAME RØD!";
      callSub = `${sc.gamesA} – ${sc.gamesB} i games`;
      sc.banner = callMain;
      playGameFanfare();
    } else {
      if (sc.pointsA >= 3 && sc.pointsB >= 3) {
        if (sc.pointsA === sc.pointsB) {
          callMain = "DEUCE!";
          callSub = isAce ? "Ess" : "";
        } else {
          callMain = sc.pointsA > sc.pointsB ? "FORDEL BLÅ!" : "FORDEL RØD!";
          callSub = "";
        }
      } else {
        const isMatchBall =
          (sc.gamesA === state.gamesToWin - 1 && sc.pointsA >= 3 && sc.pointsA > sc.pointsB) ||
          (sc.gamesB === state.gamesToWin - 1 && sc.pointsB >= 3 && sc.pointsB > sc.pointsA);
        if (isMatchBall) callSub = "MATCHBALL!";
      }
      sc.banner = callMain;
      playPointChime(winnerTeam === "A");
      if (isAce) playApplause();
    }

    match.phase = "point_over";
    match.phaseTimer = gameWonBy ? 2.15 : 1.55;
    sc.awaitingServe = false;
    showCallout(callMain, callSub, callTone, gameWonBy ? 1900 : 1250);
    updateScoreboardUI();
    updateServePrompt();
    pushSyncToServer(false);
  }

  // ---------------------------------------------------------------------------
  // PHYSICS & AI UPDATE
  // ---------------------------------------------------------------------------
  function stepBall(dt) {
    const b = match.ball;
    if (match.phase === "serve_wait") {
      const srv = getServerActor();
      if (srv) {
        b.x = srv.x + (srv.team === "A" ? 0.3 : -0.3);
        b.y = 1.2 + Math.sin(match.simTime * 5.2) * 0.06;
        b.z = srv.z + (srv.team === "A" ? -0.25 : 0.25);
      }
      return;
    }

    if (match.phase === "serve_toss") {
      b.vy -= GRAVITY * dt;
      b.y += b.vy * dt;
      if (!match.tossPeakNotified && b.vy <= 0.35 && b.y >= 2.2) {
        match.tossPeakNotified = true;
      }
      // Missed toss gently resets!
      if (b.y <= 0.65 && b.vy < 0) {
        playBounceSound(0.35);
        match.phase = "serve_wait";
        match.phaseTimer = 0;
        b.vy = 0;
        b.y = 1.2;
        showCallout("KAST PÅ NYTT!", "Sving nær toppen av kastet", "neutral", 900);
        updateServePrompt();
      }
      return;
    }

    if (match.phase !== "rally") return;

    const prevZ = b.z;
    const prevY = b.y;

    // Air drag + Magnus spin
    const drag = Math.max(0, 1 - AIR_DRAG * dt);
    b.vx *= drag;
    b.vz *= drag;
    b.vx += b.spinX * 2.15 * dt;
    b.vy -= (GRAVITY + b.spinY * 5.2) * dt;

    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    b.rot += (Math.hypot(b.vx, b.vz) * 0.45 + 6) * dt;

    // Trail
    b.trail.push({ x: b.x, y: b.y, z: b.z });
    if (b.trail.length > 14) b.trail.shift();

    // Net collision (crossing z = 0)
    if (!match.netHitThisShot && ((prevZ > 0 && b.z <= 0) || (prevZ < 0 && b.z >= 0))) {
      const frac = Math.abs(prevZ) / Math.max(0.0001, Math.abs(prevZ - b.z));
      const yCross = prevY + (b.y - prevY) * frac;
      const xCross = b.x;
      const netH = NET_H_CENTER + (Math.min(HALF_W_DOUBLES, Math.abs(xCross)) / HALF_W_DOUBLES) * (NET_H_POST - NET_H_CENTER);
      if (Math.abs(xCross) <= HALF_W_DOUBLES + 0.5 && yCross < netH + BALL_RADIUS * 0.55) {
        match.netHitThisShot = true;
        playNetSound();
        state.netRipple = 1.0;
        // Slight net deflection
        if (yCross > netH - 0.14 && Math.random() < 0.35) {
          // Clips tape and tumbles over!
          b.vz *= 0.45;
          b.vy = Math.max(2.2, b.vy * 0.45);
          showCallout("NETT-RULL!", "", "neutral", 650);
        } else {
          // Falls straight down on hitter's side -> net fault
          b.vz = -b.vz * 0.2;
          b.vx *= 0.35;
          b.vy = 0.8;
          const opp = match.lastHitterTeam === "A" ? "B" : "A";
          awardPoint(opp, "NET", "NETT!");
          return;
        }
      }
    }

    // Ground bounce
    if (b.y <= BALL_RADIUS && b.vy < 0) {
      b.y = BALL_RADIUS;
      const bounceSide = b.z >= 0 ? "A" : "B";
      const hitterTeam = match.lastHitterTeam;
      const oppTeam = hitterTeam === "A" ? "B" : "A";
      const hw = courtHalfWidth() + 0.12;
      const hl = HALF_L + 0.12;
      const inCourt = Math.abs(b.x) <= hw && Math.abs(b.z) <= hl;

      playBounceSound(Math.min(1, Math.abs(b.vy) / 11));
      spawnDust(b.x, b.z, inCourt ? "rgba(255,255,255,0.82)" : "rgba(253,224,71,0.75)", inCourt ? 24 : 28);

      // Apply bounce physics
      const spinSkid = -b.spinY * 0.18;
      b.vy = -b.vy * Math.max(0.54, BOUNCE_RESTITUTION - b.spinY * 0.08);
      b.vz *= 0.84 + spinSkid * 0.15;
      b.vx *= 0.86;
      b.spinY *= 0.4;

      if (match.bouncesOnSide === 0) {
        // First bounce
        if (bounceSide === hitterTeam) {
          // Hit own side first -> fault
          awardPoint(oppTeam, "NET", "FEIL!");
          return;
        }
        if (!inCourt) {
          awardPoint(oppTeam, "OUT", "UT!");
          return;
        }
        match.bouncesOnSide = 1;
        match.lastBounceSide = bounceSide;
      } else {
        // Second bounce -> point for hitter!
        if (bounceSide === match.lastBounceSide) {
          const reason = match.isServeBall && match.rallyCount === 1 ? "ACE" : "WINNER";
          awardPoint(hitterTeam, reason);
          return;
        }
      }
    }

    // Way out of bounds safety
    if (Math.abs(b.z) > HALF_L + 6.5 || Math.abs(b.x) > HALF_W_DOUBLES + 6.0) {
      const opp = match.lastHitterTeam === "A" ? "B" : "A";
      const reason = match.bouncesOnSide >= 1 ? "WINNER" : "OUT";
      const winner = match.bouncesOnSide >= 1 ? match.lastHitterTeam : opp;
      awardPoint(winner, reason, reason === "OUT" ? "UT!" : "");
    }
  }

  function stepActors(dt) {
    const diff = DIFF_CFG[state.botDifficulty] || DIFF_CFG.medium;
    const hw = courtHalfWidth();
    const b = match.ball;
    if (state.netRipple > 0) state.netRipple = Math.max(0, state.netRipple - dt * 2.8);

    // Smoothly interpolate live phone motion telemetry for every human player
    const lerpK = Math.min(1, dt * 15);
    for (const pl of state.phoneLiveByPlayer.values()) {
      pl.pitch += (pl.tPitch - pl.pitch) * lerpK;
      pl.roll += (pl.tRoll - pl.roll) * lerpK;
      pl.yaw += (pl.tYaw - pl.yaw) * lerpK;
      pl.energy += (pl.tEnergy - pl.energy) * Math.min(1, dt * 17);
      pl.swingArm += (pl.tSwingArm - pl.swingArm) * lerpK;
      pl.tEnergy *= Math.pow(0.91, dt * 60);
      pl.tSwingArm *= Math.pow(0.89, dt * 60);
    }

    for (const a of match.actors) {
      if (a.swingTimer > 0) a.swingTimer = Math.max(0, a.swingTimer - dt);
      if (a.swingCooldown > 0) a.swingCooldown = Math.max(0, a.swingCooldown - dt);

      const zSign = a.team === "A" ? 1 : -1;
      const incoming = match.phase === "rally" && match.lastHitterTeam !== a.team && b.vz * zSign > 0;

      // Determine home target
      if (match.phase === "serve_wait" || match.phase === "serve_toss") {
        // Stay at serve/receive position
      } else if (incoming) {
        // Determine if this actor should chase the ball (closest teammate in doubles)
        const teamMates = getTeamPlayers(a.team);
        let isChaser = true;
        if (teamMates.length > 1) {
          // Predict ball intercept z roughly matching this player's lane
          const other = teamMates.find((m) => m.id !== a.id);
          if (other) {
            const myDist = Math.hypot(b.x - a.x, (b.z - a.z) * 0.7);
            const otDist = Math.hypot(b.x - other.x, (b.z - other.z) * 0.7);
            if (a.role === "net" && Math.abs(b.z) > 6.5 && b.y < 1.9 && myDist > otDist) {
              isChaser = false;
            } else if (myDist > otDist + 0.65) {
              isChaser = false;
            }
          }
        }

        if (isChaser) {
          // Predict future landing/intercept point smoothly
          const idealZ = a.role === "net" ? zSign * 4.2 : zSign * (HALF_L - 1.2);
          const tEst = Math.max(0, Math.min(0.95, (idealZ - b.z) / (Math.abs(b.vz) < 0.5 ? zSign * 10 : b.vz)));
          const predX = b.x + b.vx * tEst;
          const clampedX = Math.max(-hw - 0.6, Math.min(hw + 0.6, predX));
          a.targetX = clampedX;
          // Move slightly forward if ball is short
          if (a.role !== "net") {
            const shortZ = Math.abs(b.z) < 8.5 && b.vy < 1.5 && match.bouncesOnSide === 1 ? zSign * Math.max(5.5, Math.abs(b.z) + 1.0) : zSign * (HALF_L - 0.9);
            a.targetZ = shortZ;
          } else {
            a.targetZ = zSign * 4.0;
          }
        } else {
          // Cover the opposite side
          a.targetX = -Math.sign(b.x || 1) * 1.95;
          a.targetZ = a.role === "net" ? zSign * 3.8 : zSign * (HALF_L - 0.9);
        }
      } else {
        // Recover gently toward tactical center
        const teamMates = getTeamPlayers(a.team);
        if (teamMates.length > 1) {
          a.targetX = a.slot === 0 ? -1.75 : 1.75;
          a.targetZ = a.role === "net" ? zSign * 4.1 : zSign * (HALF_L - 0.7);
        } else {
          a.targetX = Math.max(-1.2, Math.min(1.2, -b.x * 0.14));
          a.targetZ = zSign * (HALF_L - 0.7);
        }
      }

      // Smooth Wii-style automatic footwork
      const maxSpeed = a.isBot ? diff.moveSpeed : 8.2;
      const dx = a.targetX - a.x;
      const dz = a.targetZ - a.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.04) {
        const step = Math.min(dist, maxSpeed * dt);
        a.vx = (dx / dist) * (step / dt);
        a.vz = (dz / dist) * (step / dt);
        a.x += (dx / dist) * step;
        a.z += (dz / dist) * step;
      } else {
        a.vx = 0;
        a.vz = 0;
      }

      // Clamp to playable apron
      a.x = Math.max(-HALF_W_DOUBLES - 1.6, Math.min(HALF_W_DOUBLES + 1.6, a.x));
      if (a.team === "A") a.z = Math.max(1.2, Math.min(HALF_L + 1.9, a.z));
      else a.z = Math.max(-HALF_L - 1.9, Math.min(-1.2, a.z));

      // AI decisions
      if (a.isBot && state.status === "playing") {
        if (match.phase === "serve_wait") {
          const srv = getServerActor();
          if (srv && srv.id === a.id) {
            a.aiTimer += dt;
            if (a.aiTimer > 0.95) {
              a.aiTimer = 0;
              triggerSwing(a, { swingType: "serve", swingPower: diff.servePower });
            }
          }
        } else if (match.phase === "serve_toss") {
          const srv = getServerActor();
          if (srv && srv.id === a.id && b.y >= 2.55 && b.vy < 1.1) {
            triggerSwing(a, {
              swingType: "serve",
              swingPower: diff.servePower,
              swingDir: (Math.random() - 0.5) * 0.9,
            });
          }
        } else if (incoming && a.swingCooldown <= 0) {
          const distXZ = Math.hypot(b.x - a.x, b.z - a.z);
          if (distXZ <= 2.25 && b.y <= 3.1 && b.y >= 0.1) {
            a.aiTimer += dt;
            if (a.aiTimer >= diff.reactDelay * 0.65) {
              a.aiTimer = 0;
              const isHigh = b.y >= 2.05;
              const r = Math.random();
              const shotType =
                isHigh && r < diff.smashChance
                  ? "smash"
                  : r < diff.lobChance * 0.6
                    ? "lob"
                    : "normal";
              const err = (Math.random() - 0.5) * diff.errorSpan;
              const targetX = Math.max(-hw + 0.5, Math.min(hw - 0.5, (Math.random() - 0.5) * (hw * 1.45) + err));
              triggerSwing(a, {
                swingType: shotType,
                swingPower: 0.56 + Math.random() * (diff.servePower - 0.35),
                swingSpin: (Math.random() - 0.5) * 0.7,
                overrideTx: targetX,
              });
            }
          }
        }
      }
    }
  }

  function stepFx(dt) {
    for (let i = match.dustRings.length - 1; i >= 0; i--) {
      const d = match.dustRings[i];
      d.r += dt * 78;
      d.alpha -= dt * 2.1;
      if (d.alpha <= 0) match.dustRings.splice(i, 1);
    }
    for (let i = match.sparks.length - 1; i >= 0; i--) {
      const s = match.sparks[i];
      s.life -= dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 320 * dt;
      if (s.life <= 0) match.sparks.splice(i, 1);
    }
    for (const c of match.ambientClouds) {
      c.x += c.spd * dt;
      if (c.x > viewW + 160) c.x = -160;
    }
  }

  // ---------------------------------------------------------------------------
  // RENDERING: FULLSCREEN RESORT TENNIS STADIUM
  // ---------------------------------------------------------------------------
  function drawSkyAndResort() {
    const t = match.simTime;
    const seaTop = viewH * 0.19;
    const apronTop = viewH * 0.285;

    // 1. Sky gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, apronTop + 10);
    skyGrad.addColorStop(0, "#0284c7");
    skyGrad.addColorStop(0.5, "#38bdf8");
    skyGrad.addColorStop(0.88, "#bae6fd");
    skyGrad.addColorStop(1, "#fef3c7");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, viewW, apronTop + 14);

    // Warm sun + subtle rotating god-rays
    const sunX = viewW * 0.82;
    const sunY = viewH * 0.095;
    ctx.save();
    ctx.translate(sunX, sunY);
    ctx.rotate(t * 0.045);
    for (let i = 0; i < 8; i++) {
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = "rgba(254, 249, 195, 0.09)";
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-18, -viewW * 0.3);
      ctx.lineTo(18, -viewW * 0.3);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    const sunR = Math.max(140, viewH * 0.24);
    const sunGrad = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, sunR);
    sunGrad.addColorStop(0, "rgba(255, 253, 214, 0.98)");
    sunGrad.addColorStop(0.24, "rgba(253, 224, 71, 0.5)");
    sunGrad.addColorStop(1, "rgba(253, 224, 71, 0)");
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();

    // Volumetric soft clouds
    ctx.fillStyle = "rgba(255,255,255,0.78)";
    for (const c of match.ambientClouds) {
      const cy = c.y * (viewH / 720);
      ctx.beginPath();
      ctx.ellipse(c.x, cy, 52 * c.s, 17 * c.s, 0, 0, Math.PI * 2);
      ctx.ellipse(c.x - 28 * c.s, cy + 6 * c.s, 30 * c.s, 13 * c.s, 0, 0, Math.PI * 2);
      ctx.ellipse(c.x + 30 * c.s, cy + 6 * c.s, 32 * c.s, 12 * c.s, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Tropical ocean strip
    const seaGrad = ctx.createLinearGradient(0, seaTop, 0, apronTop + 14);
    seaGrad.addColorStop(0, "#0369a1");
    seaGrad.addColorStop(0.5, "#06b6d4");
    seaGrad.addColorStop(1, "#0d9488");
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, seaTop, viewW, apronTop - seaTop + 16);

    // Layered volcanic resort island hills
    ctx.fillStyle = "#047857";
    ctx.beginPath();
    ctx.moveTo(0, seaTop + 10);
    ctx.quadraticCurveTo(viewW * 0.12, seaTop - 42, viewW * 0.28, seaTop + 6);
    ctx.quadraticCurveTo(viewW * 0.4, seaTop - 24, viewW * 0.52, seaTop + 10);
    ctx.lineTo(0, seaTop + 10);
    ctx.fill();

    ctx.fillStyle = "#059669";
    ctx.beginPath();
    ctx.moveTo(viewW * 0.58, seaTop + 10);
    ctx.quadraticCurveTo(viewW * 0.72, seaTop - 48, viewW * 0.86, seaTop + 4);
    ctx.quadraticCurveTo(viewW * 0.94, seaTop - 22, viewW, seaTop + 8);
    ctx.lineTo(viewW, seaTop + 10);
    ctx.fill();

    // Animated water sparkles + sailboats
    ctx.fillStyle = "rgba(255,255,255,0.45)";
    for (let i = 0; i < 22; i++) {
      const wx = ((i * 97 + t * (12 + (i % 4) * 5)) % (viewW + 40)) - 20;
      const wy = seaTop + 8 + (i % 5) * 9;
      ctx.fillRect(wx, wy, 22 + (i % 3) * 10, 2);
    }
    for (const sb of [{ x0: 0.26, spd: 5.5, sc: 1 }, { x0: 0.68, spd: -4.2, sc: 0.82 }]) {
      const sx = ((viewW * sb.x0 + t * sb.spd) % viewW + viewW) % viewW;
      const sy = seaTop + 18 + Math.sin(t * 1.9 + sb.x0 * 10) * 1.5;
      ctx.fillStyle = "#f8fafc";
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx, sy - 15 * sb.sc);
      ctx.lineTo(sx + 9 * sb.sc, sy - 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#7c2d12";
      ctx.fillRect(sx - 5 * sb.sc, sy, 14 * sb.sc, 3 * sb.sc);
    }

    // 3. Resort coastal apron (vivid emerald)
    const apronGrad = ctx.createLinearGradient(0, apronTop, 0, viewH);
    apronGrad.addColorStop(0, "#047857");
    apronGrad.addColorStop(0.38, "#10b981");
    apronGrad.addColorStop(1, "#065f46");
    ctx.fillStyle = apronGrad;
    ctx.fillRect(0, apronTop, viewW, viewH - apronTop);

    // Subtle stadium low back wall & RESORT OPEN perimeter banner
    const wl = project(-13.5, 0, -HALF_L - 4.2);
    const wt = project(-13.5, 1.35, -HALF_L - 4.2);
    ctx.fillStyle = "#0c4a6e";
    ctx.fillRect(0, wt.y, viewW, wl.y - wt.y + 6);
    ctx.fillStyle = "#0284c7";
    ctx.fillRect(0, wt.y + 4, viewW, 12);
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, wt.y - 3, viewW, 4);
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.font = '800 10px "JetBrains Mono", monospace';
    ctx.textAlign = "center";
    for (let bx = 120; bx < viewW; bx += 320) {
      ctx.fillText("RESORT OPEN", bx, wt.y + 13);
    }

    // Spectator silhouettes swaying gently (cheering louder after points!)
    const cheerBoost = match.phase === "point_over" ? 3.5 : 1.0;
    const crowdCount = Math.ceil(viewW / 40);
    for (let i = 0; i < crowdCount; i++) {
      const sx = 18 + i * 40 + (i % 2) * 6;
      const bob = Math.abs(Math.sin(t * (2.6 + cheerBoost * 1.4) + i * 1.3)) * (2.2 * cheerBoost);
      const shirt = i % 4 === 0 ? "#38bdf8" : i % 4 === 1 ? "#fef08a" : i % 4 === 2 ? "#fb7185" : "#a7f3d0";
      ctx.fillStyle = shirt;
      ctx.beginPath();
      ctx.roundRect(sx - 6, wt.y - 12 - bob, 12, 10, 3);
      ctx.fill();
      ctx.fillStyle = "#fde68a";
      ctx.beginPath();
      ctx.arc(sx, wt.y - 16 - bob, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Palm silhouettes framing left and right corners
    drawPalmFrond(0, apronTop + 34, 1, -0.35);
    drawPalmFrond(viewW, apronTop + 34, -1, -0.35);
  }

  function drawPalmFrond(ox, oy, dir, angle) {
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(dir, 1);
    ctx.fillStyle = "#065f46";
    // Trunk stub
    ctx.beginPath();
    ctx.moveTo(-14, 10);
    ctx.quadraticCurveTo(18, -90, 48, -165);
    ctx.lineTo(62, -160);
    ctx.quadraticCurveTo(32, -80, 10, 12);
    ctx.fill();
    // Fronds
    ctx.translate(54, -162);
    const frondAngles = [-0.95, -0.45, 0.05, 0.55, 1.05];
    for (const fa of frondAngles) {
      ctx.save();
      ctx.rotate(fa + angle + Math.sin(match.simTime * 1.4 + fa) * 0.04);
      ctx.fillStyle = "#047857";
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(55, -24, 118, 12);
      ctx.quadraticCurveTo(56, 2, 0, 0);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  function quadPath(p1, p2, p3, p4) {
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.lineTo(p4.x, p4.y);
    ctx.closePath();
  }

  function drawCourt() {
    // Inner vivid royal-blue hard court
    const c1 = project(-HALF_W_DOUBLES, 0, -HALF_L);
    const c2 = project(HALF_W_DOUBLES, 0, -HALF_L);
    const c3 = project(HALF_W_DOUBLES, 0, HALF_L);
    const c4 = project(-HALF_W_DOUBLES, 0, HALF_L);
    const courtGrad = ctx.createLinearGradient(0, c1.y, 0, c3.y);
    courtGrad.addColorStop(0, "#1d4ed8");
    courtGrad.addColorStop(0.5, "#2563eb");
    courtGrad.addColorStop(1, "#1e40af");
    quadPath(c1, c2, c3, c4);
    ctx.fillStyle = courtGrad;
    ctx.fill();

    // Crisp outer court drop shadow
    ctx.strokeStyle = "rgba(2, 44, 73, 0.25)";
    ctx.lineWidth = 6;
    ctx.stroke();

    // Slightly lighter inner singles zone tint
    const s1 = project(-HALF_W_SINGLES, 0, -HALF_L);
    const s2 = project(HALF_W_SINGLES, 0, -HALF_L);
    const s3 = project(HALF_W_SINGLES, 0, HALF_L);
    const s4 = project(-HALF_W_SINGLES, 0, HALF_L);
    quadPath(s1, s2, s3, s4);
    ctx.fillStyle = "rgba(56, 189, 248, 0.14)";
    ctx.fill();

    // Net cast shadow on court floor
    const ns1 = project(-HALF_W_DOUBLES - 0.8, 0, -0.15);
    const ns2 = project(HALF_W_DOUBLES + 0.8, 0, -0.15);
    const ns3 = project(HALF_W_DOUBLES + 0.8, 0, 1.35);
    const ns4 = project(-HALF_W_DOUBLES - 0.8, 0, 1.35);
    quadPath(ns1, ns2, ns3, ns4);
    ctx.fillStyle = "rgba(15, 23, 42, 0.24)";
    ctx.fill();

    // Crisp white court lines
    const line = (x1, z1, x2, z2, lw = 3.2) => {
      const a = project(x1, 0, z1);
      const b = project(x2, 0, z2);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = lw;
      ctx.lineCap = "round";
      ctx.stroke();
    };

    // Baselines
    line(-HALF_W_DOUBLES, -HALF_L, HALF_W_DOUBLES, -HALF_L, 3.0);
    line(-HALF_W_DOUBLES, HALF_L, HALF_W_DOUBLES, HALF_L, 4.6);
    // Doubles sidelines
    line(-HALF_W_DOUBLES, -HALF_L, -HALF_W_DOUBLES, HALF_L, 3.8);
    line(HALF_W_DOUBLES, -HALF_L, HALF_W_DOUBLES, HALF_L, 3.8);
    // Singles sidelines
    line(-HALF_W_SINGLES, -HALF_L, -HALF_W_SINGLES, HALF_L, 3.0);
    line(HALF_W_SINGLES, -HALF_L, HALF_W_SINGLES, HALF_L, 3.0);
    // Service lines
    line(-HALF_W_SINGLES, -SERVICE_Z, HALF_W_SINGLES, -SERVICE_Z, 2.8);
    line(-HALF_W_SINGLES, SERVICE_Z, HALF_W_SINGLES, SERVICE_Z, 3.5);
    // Center service line
    line(0, -SERVICE_Z, 0, SERVICE_Z, 2.9);
    // Center marks on baselines
    line(0, -HALF_L, 0, -HALF_L + 0.45, 2.8);
    line(0, HALF_L, 0, HALF_L - 0.5, 4.0);

    // Umpire chair on the left side of the net
    const ub = project(-HALF_W_DOUBLES - 2.1, 0, 0);
    const ut = project(-HALF_W_DOUBLES - 2.1, 2.35, 0);
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(ub.x - 10, ub.y);
    ctx.lineTo(ut.x - 5, ut.y + 18);
    ctx.moveTo(ub.x + 10, ub.y);
    ctx.lineTo(ut.x + 5, ut.y + 18);
    ctx.stroke();
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(ut.x - 11, ut.y + 12, 22, 8);
    // Shade canopy
    ctx.fillStyle = "#0284c7";
    ctx.beginPath();
    ctx.moveTo(ut.x - 20, ut.y - 6);
    ctx.lineTo(ut.x + 20, ut.y - 6);
    ctx.lineTo(ut.x + 15, ut.y - 14);
    ctx.lineTo(ut.x - 15, ut.y - 14);
    ctx.closePath();
    ctx.fill();
  }

  function drawNet() {
    const netX = HALF_W_DOUBLES + 0.85;
    const bl = project(-netX, 0, 0);
    const br = project(netX, 0, 0);
    const tl = project(-netX, NET_H_POST, 0);
    const tr = project(netX, NET_H_POST, 0);
    const tc = project(0, NET_H_CENTER, 0);

    // Translucent mesh body
    ctx.beginPath();
    ctx.moveTo(bl.x, bl.y);
    ctx.lineTo(br.x, br.y);
    ctx.lineTo(tr.x, tr.y);
    ctx.quadraticCurveTo(tc.x, tc.y, tl.x, tl.y);
    ctx.closePath();
    ctx.fillStyle = "rgba(15, 23, 42, 0.28)";
    ctx.fill();

    // Vertical mesh threads
    ctx.strokeStyle = "rgba(241, 245, 249, 0.42)";
    ctx.lineWidth = 1;
    const cols = 38;
    for (let i = 1; i < cols; i++) {
      const f = i / cols;
      const wx = -netX + f * (netX * 2);
      const topH = NET_H_CENTER + (Math.abs(wx) / netX) * (NET_H_POST - NET_H_CENTER);
      const p0 = project(wx, 0, 0);
      const p1 = project(wx, topH, 0);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    // Horizontal mesh threads
    for (let r = 1; r <= 4; r++) {
      const f = r / 5;
      const hl = project(-netX, f * NET_H_POST, 0);
      const hc = project(0, f * NET_H_CENTER, 0);
      const hr = project(netX, f * NET_H_POST, 0);
      ctx.beginPath();
      ctx.moveTo(hl.x, hl.y);
      ctx.quadraticCurveTo(hc.x, hc.y, hr.x, hr.y);
      ctx.stroke();
    }

    // Crisp white top tape (ripples on net hits!)
    const rippleY = state.netRipple > 0 ? Math.sin(match.simTime * 42) * state.netRipple * 8 : 0;
    ctx.beginPath();
    ctx.moveTo(tl.x, tl.y);
    ctx.quadraticCurveTo(tc.x, tc.y + rippleY, tr.x, tr.y);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 5;
    ctx.stroke();

    // Net center strap
    const s0 = project(0, 0, 0);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(s0.x, s0.y);
    ctx.lineTo(tc.x, tc.y);
    ctx.stroke();

    // Posts
    for (const side of [-1, 1]) {
      const pb = project(side * netX, 0, 0);
      const pt = project(side * netX, NET_H_POST + 0.08, 0);
      ctx.strokeStyle = "#064e3b";
      ctx.lineWidth = 8;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(pb.x, pb.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
      ctx.fillStyle = "#facc15";
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawDustRings() {
    for (const d of match.dustRings) {
      const p = project(d.x, 0.01, d.z);
      const rx = d.r * (p.scale / 38);
      ctx.save();
      ctx.globalAlpha = Math.max(0, d.alpha);
      ctx.strokeStyle = d.color;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, Math.max(4, rx), Math.max(2, rx * 0.42), 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawActor(a) {
    const pFoot = project(a.x, 0, a.z);
    const s = pFoot.scale / 48; // Normalized visual scale (~0.62 far, ~1.55 near)
    const speed = Math.hypot(a.vx || 0, a.vz || 0);
    const bob = speed > 0.4 ? Math.abs(Math.sin(match.simTime * 14 + a.slot)) * 4.5 * s : Math.sin(match.simTime * 2.5 + a.slot) * 1.4 * s;
    const isNear = a.team === "A";

    ctx.save();
    ctx.translate(pFoot.x, pFoot.y);

    // Ground shadow
    ctx.fillStyle = "rgba(15, 23, 42, 0.28)";
    ctx.beginPath();
    ctx.ellipse(0, 0, 22 * s, 8.5 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    // Server indicator ring
    if ((match.phase === "serve_wait" || match.phase === "serve_toss") && a.id === state.scoreboard.serverPlayerId) {
      const pulse = 1 + Math.sin(match.simTime * 7) * 0.1;
      ctx.strokeStyle = "#bef264";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, 0, 28 * s * pulse, 11 * s * pulse, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Animated legs
    const stride = speed > 0.4 ? Math.sin(match.simTime * 14 + a.slot) * 9 * s : 0;
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = Math.max(2, 5.5 * s);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-6 * s, -22 * s - bob);
    ctx.lineTo((-7 - stride * 0.5) * s, -2 * s);
    ctx.moveTo(6 * s, -22 * s - bob);
    ctx.lineTo((7 + stride * 0.5) * s, -2 * s);
    ctx.stroke();

    // White tennis shoes
    ctx.fillStyle = "#f8fafc";
    ctx.beginPath();
    ctx.ellipse((-7 - stride * 0.5) * s, -1 * s, 6.2 * s, 3.2 * s, 0, 0, Math.PI * 2);
    ctx.ellipse((7 + stride * 0.5) * s, -1 * s, 6.2 * s, 3.2 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    // Shorts / skirt
    ctx.fillStyle = "#f8fafc";
    ctx.beginPath();
    ctx.roundRect(-13 * s, -32 * s - bob, 26 * s, 14 * s, 4 * s);
    ctx.fill();

    // Athletic jersey torso
    ctx.fillStyle = a.color;
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = Math.max(1.2, 2.2 * s);
    ctx.beginPath();
    ctx.roundRect(-14 * s, -54 * s - bob, 28 * s, 25 * s, 7 * s);
    ctx.fill();
    ctx.stroke();

    // White shoulder stripe
    ctx.fillStyle = "rgba(255,255,255,0.45)";
    ctx.fillRect(-12 * s, -47 * s - bob, 24 * s, 4 * s);

    // Racket & arm swing animation (reflects LIVE phone movement between swings!)
    const pl = !a.isBot ? state.phoneLiveByPlayer.get(a.id) : null;
    const liveSide = pl && pl.connected ? (pl.roll * 0.7 + pl.yaw * 0.5) : 0;
    const dynSide = pl && pl.connected && Math.abs(liveSide) > 0.12 ? (liveSide < 0 ? -1 : 1) : a.swingSide;
    let armAngle = isNear ? -0.55 : 0.45;
    if (a.swingTimer > 0) {
      const t = 1 - a.swingTimer / a.swingDur;
      if (a.swingKind === "toss") {
        armAngle = -1.6 - Math.sin(t * Math.PI) * 0.7;
      } else if (a.swingKind === "serve" || a.swingKind === "smash") {
        armAngle = -2.4 + t * 3.1;
      } else {
        armAngle = a.swingSide * (-1.35 + t * 2.9);
      }
    } else if (pl && pl.connected) {
      // Live 1:1 racket follow from continuous phone pitch / roll / swing velocity
      armAngle = (isNear ? -0.5 : 0.4) + (pl.roll * 0.95) - (pl.pitch * 0.75) + (pl.swingArm * 0.45);
    }
    ctx.save();
    ctx.translate(12 * s * dynSide, -45 * s - bob);
    ctx.rotate(armAngle);
    // Arm
    ctx.strokeStyle = "#fde68a";
    ctx.lineWidth = Math.max(2, 5 * s);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(18 * s * dynSide, -4 * s);
    ctx.stroke();
    // Racket handle
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = Math.max(1.8, 3.6 * s);
    ctx.beginPath();
    ctx.moveTo(18 * s * dynSide, -4 * s);
    ctx.lineTo(31 * s * dynSide, -16 * s);
    ctx.stroke();
    // Racket head
    ctx.translate(36 * s * dynSide, -22 * s);
    ctx.rotate(dynSide * 0.5 + (pl && pl.connected ? pl.roll * 0.35 : 0));
    // Luminous live swing swoosh arc when phone is moving
    if (pl && pl.connected && pl.energy > 0.14) {
      ctx.save();
      ctx.strokeStyle = `rgba(190, 242, 100, ${Math.min(0.8, pl.energy * 0.9)})`;
      ctx.lineWidth = Math.max(2, 6 * s * pl.energy);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(0, 0, 18 * s, -1.1, 0.9);
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = pl && pl.connected && pl.energy > 0.2 ? "rgba(190,242,100,0.42)" : "rgba(255,255,255,0.28)";
    ctx.strokeStyle = a.team === "A" ? "#38bdf8" : "#fb7185";
    ctx.lineWidth = Math.max(1.8, 3.4 * s);
    ctx.beginPath();
    ctx.ellipse(0, 0, 9.5 * s, 12.5 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Party pixel avatar head (or crisp bot head)
    const headR = 17.5 * s;
    const headY = -70 * s - bob;
    const img = !a.isBot ? getAvatarImg(a.avatar) : null;
    if (img && img.complete && img.naturalWidth > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, headY, headR * 1.12, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, 2.6 * s);
      ctx.strokeStyle = a.color;
      ctx.stroke();
      ctx.clip();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, -headR * 1.1, headY - headR * 1.1, headR * 2.2, headR * 2.2);
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(0, headY, headR * 0.96, 0, Math.PI * 2);
      ctx.fillStyle = a.isBot ? "#e2e8f0" : "#fde68a";
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, 2.6 * s);
      ctx.strokeStyle = a.color;
      ctx.stroke();
      // Visor / headband
      ctx.fillStyle = a.color;
      ctx.fillRect(-headR * 0.9, headY - headR * 0.52, headR * 1.8, 5.5 * s);
      if (a.isBot) {
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(-6 * s, headY - 1 * s, 4 * s, 4 * s);
        ctx.fillRect(2 * s, headY - 1 * s, 4 * s, 4 * s);
      }
    }

    // Name pill above head
    const tagY = headY - headR * 1.48 - 6;
    const label = a.isBot ? a.name : a.name;
    ctx.font = `800 ${Math.max(10, Math.round(12 * Math.min(1.15, Math.max(0.85, s))))}px Outfit, sans-serif`;
    const tw = ctx.measureText(label).width;
    const pw = tw + 12;
    ctx.fillStyle = a.team === "A" ? "rgba(2, 132, 199, 0.88)" : "rgba(225, 29, 72, 0.88)";
    ctx.beginPath();
    ctx.roundRect(-pw * 0.5, tagY - 10, pw, 19, 9);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 0, tagY - 0.5);

    ctx.restore();
  }

  function drawBall() {
    const b = match.ball;
    if (!b.visible) return;

    // Ground shadow scaled by height
    const pGround = project(b.x, 0.01, b.z);
    const pBall = project(b.x, b.y, b.z);
    const heightFade = Math.max(0.28, 1 - b.y / 9);
    ctx.fillStyle = `rgba(15, 23, 42, ${0.42 * heightFade})`;
    const shR = Math.max(3, (BALL_RADIUS * 2.1 * pGround.scale) * heightFade);
    ctx.beginPath();
    ctx.ellipse(pGround.x, pGround.y, shR * 1.25, shR * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();

    // Serve toss sweet-spot peak ring!
    if (match.phase === "serve_toss") {
      const peakDist = Math.abs(b.y - 2.75);
      const hot = peakDist <= 0.42;
      const ringR = Math.max(12, 26 * (pBall.scale / 45) + peakDist * 14);
      ctx.save();
      ctx.strokeStyle = hot ? "#bef264" : "rgba(255, 255, 255, 0.75)";
      ctx.lineWidth = hot ? 4.5 : 2.5;
      ctx.beginPath();
      ctx.arc(pBall.x, pBall.y, ringR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Motion trail ribbon
    if (b.trail.length > 1) {
      const trailColor =
        match.lastShotType === "smash" || match.lastShotType === "power_serve"
          ? "251, 146, 60"
          : match.lastShotType === "lob"
            ? "125, 211, 252"
            : "190, 242, 100";
      for (let i = 1; i < b.trail.length; i++) {
        const p0 = project(b.trail[i - 1].x, b.trail[i - 1].y, b.trail[i - 1].z);
        const p1 = project(b.trail[i].x, b.trail[i].y, b.trail[i].z);
        const alpha = (i / b.trail.length) * 0.55;
        ctx.strokeStyle = `rgba(${trailColor}, ${alpha})`;
        ctx.lineWidth = Math.max(2, (i / b.trail.length) * 11 * (p1.scale / 55));
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
    }

    // Neon-yellow tennis ball
    const br = Math.max(4.5, BALL_RADIUS * pBall.scale * 1.6);
    const bg = ctx.createRadialGradient(pBall.x - br * 0.3, pBall.y - br * 0.35, br * 0.1, pBall.x, pBall.y, br);
    bg.addColorStop(0, "#ecfccb");
    bg.addColorStop(0.55, "#bef264");
    bg.addColorStop(1, "#65a30d");
    ctx.fillStyle = bg;
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = Math.max(1.2, br * 0.18);
    ctx.beginPath();
    ctx.arc(pBall.x, pBall.y, br, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Seam curve
    ctx.save();
    ctx.translate(pBall.x, pBall.y);
    ctx.rotate(b.rot);
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = Math.max(1, br * 0.16);
    ctx.beginPath();
    ctx.arc(-br * 0.55, 0, br * 0.65, -0.85, 0.85);
    ctx.stroke();
    ctx.restore();
  }

  function drawSparks() {
    for (const s of match.sparks) {
      const a = Math.max(0, s.life / s.maxLife);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size * a, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawPhoneRacketWidgets() {
    const active = match.actors.filter((a) => {
      if (a.isBot) return false;
      const pl = state.phoneLiveByPlayer.get(a.id);
      return pl && pl.connected;
    });
    if (!active.length) return;
    const w = 118;
    const h = 88;
    const gap = 10;
    const pad = 16;
    active.forEach((a, idx) => {
      const pl = state.phoneLiveByPlayer.get(a.id);
      const x = a.team === "B" ? viewW - w - pad - Math.floor(idx / 2) * (w + gap) : pad + idx * (w + gap);
      const y = viewH - h - pad;
      ctx.save();
      ctx.fillStyle = "rgba(15, 23, 42, 0.64)";
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 14);
      ctx.fill();
      ctx.strokeStyle = a.team === "A" ? "rgba(56, 189, 248, 0.72)" : "rgba(251, 113, 133, 0.72)";
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.fillStyle = "#f8fafc";
      ctx.font = '800 10px "JetBrains Mono", monospace';
      ctx.textAlign = "center";
      ctx.fillText(String(a.name || "Spiller").slice(0, 12).toUpperCase(), x + w * 0.5, y + 15);

      // Live-tilting mini racket mirroring phone orientation
      ctx.save();
      ctx.translate(x + w * 0.5, y + 50 + pl.pitch * 6);
      ctx.rotate(pl.roll * 0.9 + pl.swingArm * 0.35);
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(0, 16);
      ctx.lineTo(0, 2);
      ctx.stroke();
      ctx.fillStyle = pl.energy > 0.2 ? "rgba(190,242,100,0.45)" : "rgba(255,255,255,0.22)";
      ctx.strokeStyle = a.team === "A" ? "#38bdf8" : "#fb7185";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(0, -8, 10, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Swing energy bar
      const bx = x + 12;
      const by = y + h - 13;
      const bw = w - 24;
      ctx.fillStyle = "rgba(255,255,255,0.16)";
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, 5, 2.5);
      ctx.fill();
      ctx.fillStyle = pl.energy > 0.6 ? "#facc15" : "#a3e635";
      ctx.beginPath();
      ctx.roundRect(bx, by, Math.max(4, bw * Math.min(1, pl.energy)), 5, 2.5);
      ctx.fill();
      ctx.restore();
    });
  }

  function render() {
    ctx.save();
    if (match.shake > 0.2) {
      const sx = (Math.random() - 0.5) * match.shake * 1.4;
      const sy = (Math.random() - 0.5) * match.shake * 1.1;
      ctx.translate(sx, sy);
    }

    drawSkyAndResort();
    drawCourt();
    drawDustRings();

    // Depth-sorted actors & net & ball:
    // 1. Far actors (z < 0)
    const farActors = match.actors.filter((a) => a.z < 0).sort((u, v) => u.z - v.z);
    for (const a of farActors) drawActor(a);

    // Ball if behind net
    if (match.ball.z < 0) drawBall();

    // 2. 3D Net
    drawNet();

    // 3. Near actors (z >= 0) sorted back-to-front
    const nearActors = match.actors.filter((a) => a.z >= 0).sort((u, v) => u.z - v.z);
    for (const a of nearActors) drawActor(a);

    // Ball if on near side
    if (match.ball.z >= 0) drawBall();

    drawSparks();
    drawPhoneRacketWidgets();
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // MAIN GAME LOOP
  // ---------------------------------------------------------------------------
  let lastFrame = performance.now();

  function tick(now) {
    const rawDt = (now - lastFrame) / 1000;
    lastFrame = now;
    const dt = Math.min(0.04, Math.max(0.001, rawDt));

    if (state.status === "playing") {
      match.simTime += dt;
      if (match.shake > 0) match.shake = Math.max(0, match.shake - dt * 36);
      if (match.hitstop > 0) {
        match.hitstop = Math.max(0, match.hitstop - dt);
      } else {
        if (match.phase === "point_over") {
          match.phaseTimer -= dt;
          if (match.phaseTimer <= 0) {
            positionActorsForServe();
          }
        } else {
          match.phaseTimer += dt;
        }
        stepBall(dt);
        stepActors(dt);
        stepFx(dt);
      }
      render();
    } else {
      match.simTime += dt;
      stepFx(dt);
    }

    requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------------------
  // UI RENDERING & VIEWS
  // ---------------------------------------------------------------------------
  function setView(viewName) {
    el.viewLobby.classList.toggle("hidden", viewName !== "lobby");
    el.viewGame.classList.toggle("hidden", viewName !== "game");
    el.viewFinish.classList.toggle("hidden", viewName !== "finish");
    if (viewName === "game") resizeCanvas();
  }

  function escapeHtml(str) {
    return String(str || "").replace(/[&<>"']/g, (s) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[s]));
  }

  function renderTeamList(container, list) {
    if (!container) return;
    if (!list || list.length === 0) {
      container.innerHTML = `<div class="tn-player-row"><div class="tn-player-meta"><div class="tn-player-name">Venter på spiller…</div></div></div>`;
      return;
    }
    container.innerHTML = list
      .map((p) => {
        let avHtml = "";
        if (!p.isBot && window.CharacterCreator && typeof window.CharacterCreator.getAvatarImgSrc === "function") {
          const src = window.CharacterCreator.getAvatarImgSrc(p.avatar || undefined);
          if (src) avHtml = `<img src="${escapeHtml(src)}" alt="${escapeHtml(p.name)}" />`;
        }
        if (!avHtml) {
          avHtml = `<svg viewBox="0 0 24 24" class="tn-svg-icon" style="color:${escapeHtml(p.color || "#0284c7")}" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="currentColor"/><path d="M5 20a7 7 0 0 1 14 0" fill="currentColor"/></svg>`;
        }
        const roleTxt = p.isBot ? "AI-spiller" : p.courtRole === "net" ? "Nettspiller" : p.courtRole === "baseline" ? "Grunnlinje" : "Singel";
        const badgeHtml = p.isBot
          ? `<span class="tn-phone-pill is-bot">BOT</span>`
          : p.phoneConnected
            ? `<span class="tn-phone-pill is-connected"><svg viewBox="0 0 24 24" class="tn-svg-icon sm" aria-hidden="true"><rect x="7" y="2.5" width="10" height="19" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="18" r="1" fill="currentColor"/></svg>Mobil</span>`
            : `<span class="tn-phone-pill">PC</span>`;
        return `
          <div class="tn-player-row">
            <div class="tn-avatar-box">${avHtml}</div>
            <div class="tn-player-meta">
              <div class="tn-player-name">${escapeHtml(p.name)}</div>
              <div class="tn-player-sub">${roleTxt}${p.isHost ? " • Vert" : ""}</div>
            </div>
            ${badgeHtml}
          </div>`;
      })
      .join("");
  }

  function renderLobbyView() {
    el.lobbyRoomCode.textContent = state.roomCode || "----";
    el.hostBadge.classList.toggle("hidden", !state.isHost);
    el.btnStartMatch.classList.toggle("hidden", !state.isHost);
    el.lobbyWaitNote.classList.toggle("hidden", state.isHost);

    renderTeamList(el.teamAList, state.teams.A || []);
    renderTeamList(el.teamBList, state.teams.B || []);

    // Settings active states
    el.segGames.querySelectorAll(".tn-seg-btn").forEach((btn) => {
      btn.classList.toggle("is-active", Number(btn.dataset.games) === state.gamesToWin);
      btn.disabled = !state.isHost;
    });
    el.segFormat.querySelectorAll(".tn-seg-btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.format === state.matchFormat);
      btn.disabled = !state.isHost;
    });
    el.segDifficulty.querySelectorAll(".tn-seg-btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.diff === state.botDifficulty);
      btn.disabled = !state.isHost;
    });

    const humans = state.players.filter((p) => !p.isBot);
    const connectedCount = humans.filter((p) => p.phoneConnected).length;
    el.phoneHeroState.textContent = `${connectedCount} tilkoblet`;
    el.btnOpenPairHeader.classList.toggle("is-connected", connectedCount > 0);
    el.phoneHeaderLabel.textContent = connectedCount > 0 ? `${connectedCount} mobil klar` : "Koble til mobil";
    el.btnGamePair.classList.toggle("is-connected", connectedCount > 0);
    el.gamePhoneLabel.textContent = connectedCount > 0 ? `${connectedCount} mobil` : "Mobil";
  }

  function updateScoreboardUI() {
    const sc = state.scoreboard;
    const teamANames = (state.teams.A || []).map((p) => p.name).join(" & ") || "Lag Blå";
    const teamBNames = (state.teams.B || []).map((p) => p.name).join(" & ") || "Lag Rød";
    el.sbNameA.textContent = teamANames;
    el.sbNameB.textContent = teamBNames;
    el.sbGamesA.textContent = String(sc.gamesA || 0);
    el.sbGamesB.textContent = String(sc.gamesB || 0);
    el.sbPointsA.textContent = sc.pointLabelA || "0";
    el.sbPointsB.textContent = sc.pointLabelB || "0";
    el.sbServeA.classList.toggle("is-serving", sc.serverTeam === "A");
    el.sbServeB.classList.toggle("is-serving", sc.serverTeam === "B");
    const fmt = state.gamesToWin === 1 ? "FØRST TIL 1" : state.gamesToWin === 3 ? "BEST AV 5" : "BEST AV 3";
    el.sbFormatLabel.textContent = fmt;
    el.sbRallyLabel.textContent = `${match.rallyCount} SLAG`;
  }

  function renderFinishView() {
    const sc = state.scoreboard;
    const winner = sc.winnerTeam || (sc.gamesA >= sc.gamesB ? "A" : "B");
    const winPlayers = (winner === "A" ? state.teams.A : state.teams.B) || [];
    el.finishWinnerTitle.textContent = winner === "A" ? "Lag Blå vant!" : "Lag Rød vant!";
    el.finishWinnerSub.textContent = winPlayers.map((p) => p.name).join(" & ") || "Kamp over";
    el.finishGamesA.textContent = String(sc.gamesA || 0);
    el.finishGamesB.textContent = String(sc.gamesB || 0);
    el.statAces.textContent = String((state.stats.acesA || 0) + (state.stats.acesB || 0));
    el.statWinners.textContent = String((state.stats.winnersA || 0) + (state.stats.winnersB || 0));
    el.statLongestRally.textContent = String(state.stats.longestRally || 0);
    el.btnRematch.classList.toggle("hidden", !state.isHost);

    el.finishWinners.innerHTML = winPlayers
      .map((p) => {
        let imgHtml = "";
        if (!p.isBot && window.CharacterCreator && typeof window.CharacterCreator.getAvatarImgSrc === "function") {
          const src = window.CharacterCreator.getAvatarImgSrc(p.avatar || undefined);
          if (src) imgHtml = `<img src="${escapeHtml(src)}" alt="${escapeHtml(p.name)}" />`;
        }
        return `<div class="tn-winner-chip">${imgHtml}<span>${escapeHtml(p.name)}</span></div>`;
      })
      .join("");
  }

  // ---------------------------------------------------------------------------
  // API & NETWORKING
  // ---------------------------------------------------------------------------
  function applyServerState(data) {
    if (!data || !data.ok) return;
    const prevStatus = state.status;
    state.roomCode = data.roomCode || state.roomCode;
    state.isHost = data.hostId ? data.hostId === state.playerId : Boolean(data.isHost);
    state.gamesToWin = Number(data.gamesToWin || 2);
    state.botDifficulty = data.botDifficulty || "medium";
    state.matchFormat = data.matchFormat || "auto";
    state.players = Array.isArray(data.players) ? data.players : [];
    state.teams = data.teams || { A: [], B: [] };

    if (data.status === "returned") {
      if (window.PartyBridge) {
        window.PartyBridge.leaveToLounge({ roomCode: state.roomCode, playerId: state.playerId });
      }
      return;
    }

    // Host owns active live scoreboard while playing; guests mirror it
    if (!state.isHost || prevStatus !== "playing" || data.status !== "playing") {
      if (data.scoreboard) {
        state.scoreboard = Object.assign({}, state.scoreboard, data.scoreboard);
      }
      if (data.stats) {
        state.stats = Object.assign({}, state.stats, data.stats);
      }
    }

    state.status = data.status || state.status;

    if (state.status === "lobby") {
      setView("lobby");
      renderLobbyView();
    } else if (state.status === "playing") {
      if (prevStatus !== "playing") {
        buildActorsFromState();
        positionActorsForServe();
        setView("game");
        startControllerPolling();
      } else {
        // Keep phone-connected badges fresh
        renderLobbyView();
        updateScoreboardUI();
      }
    } else if (state.status === "finished") {
      stopControllerPolling();
      renderFinishView();
      setView("finish");
    }

    // Refresh QR modal status if open
    if (!el.modalPhonePair.classList.contains("hidden") && state.pairingTargetId) {
      const target = state.players.find((p) => p.id === state.pairingTargetId);
      if (target) {
        el.phonePairStatus.textContent = target.phoneConnected ? "Telefon tilkoblet!" : "Venter på telefon…";
        el.phonePairStatus.classList.toggle("is-connected", Boolean(target.phoneConnected));
      }
    }
  }

  async function postJson(url, payload) {
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
    return resp.json();
  }

  async function pushSyncToServer(force = false) {
    if (!state.isHost || !state.roomCode) return;
    const sc = state.scoreboard;
    const key = `${state.status}|${sc.gamesA}|${sc.gamesB}|${sc.pointsA}|${sc.pointsB}|${sc.serverPlayerId}|${sc.awaitingServe}|${sc.winnerTeam || ""}`;
    if (!force && key === state.lastSyncedScoreKey) return;
    state.lastSyncedScoreKey = key;
    try {
      await postJson("/api/tennis/sync", {
        roomCode: state.roomCode,
        playerId: state.playerId,
        status: sc.winnerTeam ? "finished" : state.status,
        scoreboard: sc,
        stats: state.stats,
      });
    } catch (_) {}
  }

  async function pollState() {
    if (!state.roomCode || state.stateInFlight) return;
    state.stateInFlight = true;
    try {
      const url = `/api/tennis/state?room=${encodeURIComponent(state.roomCode)}&playerId=${encodeURIComponent(state.playerId)}`;
      const resp = await fetch(url, { cache: "no-store" });
      if (resp.ok) {
        const data = await resp.json();
        applyServerState(data);
      }
    } catch (_) {}
    state.stateInFlight = false;
  }

  async function pollControllers() {
    if (state.status !== "playing" || !state.roomCode || state.ctrlInFlight) return;
    state.ctrlInFlight = true;
    try {
      const resp = await fetch(`/api/f1/controller/poll-room?room=${encodeURIComponent(state.roomCode)}`, {
        cache: "no-store",
      });
      if (resp.ok) {
        const data = await resp.json();
        const controllers = data && data.controllers ? data.controllers : {};
        for (const pl of state.phoneLiveByPlayer.values()) pl.connected = false;
        for (const [pid, info] of Object.entries(controllers)) {
          if (!info || !info.input) continue;
          const inp = info.input;
          let pl = state.phoneLiveByPlayer.get(pid);
          if (!pl) {
            pl = { connected: true, pitch: 0, roll: 0, yaw: 0, energy: 0, swingArm: 0, tPitch: 0, tRoll: 0, tYaw: 0, tEnergy: 0, tSwingArm: 0 };
            state.phoneLiveByPlayer.set(pid, pl);
          }
          pl.connected = Boolean(info.connected);
          pl.tPitch = Number(inp.phonePitch || 0);
          pl.tRoll = Number(inp.phoneRoll || 0);
          pl.tYaw = Number(inp.phoneYaw || 0);
          pl.tEnergy = Math.max(pl.tEnergy, Number(inp.motionEnergy || 0));
          pl.tSwingArm = Number(inp.swingArm || 0);

          const seq = Number(inp.swingSeq || 0);
          if (!state.lastSeqByPlayer.has(pid)) {
            // Initialize baseline so stale pre-game swings don't trigger immediately
            state.lastSeqByPlayer.set(pid, seq);
            continue;
          }
          const prev = state.lastSeqByPlayer.get(pid) || 0;
          if (seq > prev) {
            state.lastSeqByPlayer.set(pid, seq);
            const actor = match.actors.find((a) => a.id === pid);
            if (actor) {
              triggerSwing(actor, {
                swingType: inp.swingType || "normal",
                swingPower: Number(inp.swingPower ?? 0.72),
                swingSpin: Number(inp.swingSpin ?? 0.0),
                swingDir: Number(inp.swingDir ?? 0.0),
              });
            }
          }
        }
      }
    } catch (_) {}
    state.ctrlInFlight = false;
  }

  function startControllerPolling() {
    stopControllerPolling();
    state.lastSeqByPlayer.clear();
    state.ctrlPollTimer = setInterval(pollControllers, 33); // ~30Hz
  }

  function stopControllerPolling() {
    if (state.ctrlPollTimer) {
      clearInterval(state.ctrlPollTimer);
      state.ctrlPollTimer = null;
    }
  }

  // ---------------------------------------------------------------------------
  // QR PAIRING MODAL
  // ---------------------------------------------------------------------------
  function buildPhonePairUrl(pairCode, lanIp) {
    const loc = window.location;
    const isLocal = loc.hostname === "localhost" || loc.hostname === "127.0.0.1" || loc.hostname === "0.0.0.0";
    const host = isLocal && lanIp ? lanIp : loc.hostname;
    const portPart = loc.port ? `:${loc.port}` : "";
    return `${loc.protocol}//${host}${portPart}/f1/controller.html?pair=${encodeURIComponent(pairCode)}`;
  }

  async function requestPairForPlayer(pid, pname) {
    state.pairingTargetId = pid;
    el.phoneQrWrap.textContent = "Laster QR-kode…";
    el.phonePairCode.textContent = "----";
    try {
      const data = await postJson("/api/f1/controller/create-pair", {
        roomCode: state.roomCode,
        playerId: pid,
        playerName: pname,
      });
      if (!data || !data.ok) {
        el.phoneQrWrap.textContent = (data && data.error) || "Kunne ikke opprette kode.";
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
      el.phonePairStatus.textContent = data.connected ? "Telefon tilkoblet!" : "Venter på telefon…";
      el.phonePairStatus.classList.toggle("is-connected", Boolean(data.connected));
    } catch (_) {
      el.phoneQrWrap.textContent = "Nettverksfeil ved opprettelse av paringskode.";
    }
  }

  function openPairModal() {
    const humans = state.players.filter((p) => !p.isBot);
    if (humans.length === 0) return;
    el.modalPhonePair.classList.remove("hidden");

    const activeTarget = humans.find((p) => p.id === state.pairingTargetId) || humans[0];
    el.pairPlayerTabs.innerHTML = "";
    if (humans.length > 1) {
      for (const h of humans) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "tn-pair-tab" + (h.id === activeTarget.id ? " is-active" : "");
        b.textContent = h.name;
        b.addEventListener("click", () => {
          el.pairPlayerTabs.querySelectorAll(".tn-pair-tab").forEach((x) => x.classList.remove("is-active"));
          b.classList.add("is-active");
          requestPairForPlayer(h.id, h.name);
        });
        el.pairPlayerTabs.appendChild(b);
      }
    }
    requestPairForPlayer(activeTarget.id, activeTarget.name);
  }

  // ---------------------------------------------------------------------------
  // INPUT & EVENT BINDINGS
  // ---------------------------------------------------------------------------
  function getTeamHumanOrFirst(team) {
    return (
      match.actors.find((a) => a.team === team && a.id === state.playerId) ||
      match.actors.find((a) => a.team === team && !a.isBot) ||
      match.actors.find((a) => a.team === team) ||
      null
    );
  }

  const fromLivingRoom = new URLSearchParams(window.location.search).get("from") === "livingroom";

  async function returnToLivingRoom() {
    stopControllerPolling();
    if (state.statePollTimer) clearInterval(state.statePollTimer);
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

  function bindEvents() {
    // Back / Leave buttons (Living Room Games vs Party Lounge)
    if (fromLivingRoom) {
      if (el.btnHeaderBack) {
        el.btnHeaderBack.textContent = "← Living Room";
        el.btnHeaderBack.href = `/quizshow/?room=${encodeURIComponent(state.roomCode || "")}`;
        el.btnHeaderBack.addEventListener("click", (e) => {
          e.preventDefault();
          returnToLivingRoom();
        });
      }
      if (el.btnLeaveLobby) {
        el.btnLeaveLobby.textContent = "← Living Room";
        el.btnLeaveLobby.addEventListener("click", returnToLivingRoom);
      }
      if (el.btnFinishLounge) {
        el.btnFinishLounge.textContent = "Tilbake til Living Room";
        el.btnFinishLounge.addEventListener("click", returnToLivingRoom);
      }
      if (el.backToLobbyLabel) {
        el.backToLobbyLabel.textContent = "Tilbake til Living Room";
      }
    } else {
      const leaveOpts = {
        roomCode: state.roomCode,
        playerId: state.playerId,
        beforeLeave: () => {
          stopControllerPolling();
          if (state.statePollTimer) clearInterval(state.statePollTimer);
        },
      };
      if (window.PartyBridge && typeof window.PartyBridge.bindLeaveButton === "function") {
        window.PartyBridge.bindLeaveButton(el.btnHeaderBack, leaveOpts);
        window.PartyBridge.bindLeaveButton(el.btnLeaveLobby, leaveOpts);
        window.PartyBridge.bindLeaveButton(el.btnFinishLounge, leaveOpts);
      }
    }

    el.btnCopyRoom.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(state.roomCode);
        el.btnCopyRoom.textContent = "Kopiert!";
        setTimeout(() => (el.btnCopyRoom.textContent = "Kopier"), 1200);
      } catch (_) {}
    });

    el.btnOpenPairHeader.addEventListener("click", openPairModal);
    el.btnOpenPairSide.addEventListener("click", openPairModal);
    el.btnGamePair.addEventListener("click", openPairModal);
    el.btnClosePairModal.addEventListener("click", () => el.modalPhonePair.classList.add("hidden"));
    el.modalPhonePair.addEventListener("click", (e) => {
      if (e.target === el.modalPhonePair) el.modalPhonePair.classList.add("hidden");
    });

    // Settings
    const sendSetting = async (patch) => {
      if (!state.isHost) return;
      try {
        const res = await postJson("/api/tennis/settings", {
          roomCode: state.roomCode,
          playerId: state.playerId,
          ...patch,
        });
        if (res && res.state) applyServerState(res.state);
      } catch (_) {}
    };

    el.segGames.addEventListener("click", (e) => {
      const btn = e.target.closest(".tn-seg-btn");
      if (!btn || !btn.dataset.games) return;
      sendSetting({ gamesToWin: Number(btn.dataset.games) });
    });
    el.segFormat.addEventListener("click", (e) => {
      const btn = e.target.closest(".tn-seg-btn");
      if (!btn || !btn.dataset.format) return;
      sendSetting({ matchFormat: btn.dataset.format });
    });
    el.segDifficulty.addEventListener("click", (e) => {
      const btn = e.target.closest(".tn-seg-btn");
      if (!btn || !btn.dataset.diff) return;
      sendSetting({ botDifficulty: btn.dataset.diff });
    });

    el.btnStartMatch.addEventListener("click", async () => {
      ensureAudio();
      try {
        const res = await postJson("/api/tennis/start", {
          roomCode: state.roomCode,
          playerId: state.playerId,
        });
        if (res && res.state) {
          state.lastSyncedScoreKey = "";
          applyServerState(res.state);
        }
      } catch (_) {}
    });

    el.btnRematch.addEventListener("click", async () => {
      ensureAudio();
      try {
        const res = await postJson("/api/tennis/rematch", {
          roomCode: state.roomCode,
          playerId: state.playerId,
        });
        if (res && res.state) {
          state.lastSyncedScoreKey = "";
          applyServerState(res.state);
        }
      } catch (_) {}
    });

    el.btnBackToLobby.addEventListener("click", async () => {
      if (fromLivingRoom) {
        returnToLivingRoom();
        return;
      }
      stopControllerPolling();
      try {
        const res = await postJson("/api/tennis/sync", {
          roomCode: state.roomCode,
          playerId: state.playerId,
          status: "lobby",
        });
        if (res && res.state) applyServerState(res.state);
      } catch (_) {
        state.status = "lobby";
        setView("lobby");
      }
    });

    el.btnMuteToggle.addEventListener("click", () => {
      state.muted = !state.muted;
      el.iconSoundOn.classList.toggle("hidden", state.muted);
      el.iconSoundOff.classList.toggle("hidden", !state.muted);
      el.soundToggleLabel.textContent = state.muted ? "Lyd: Av" : "Lyd: På";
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
      const hidden = el.tnControlsHint?.classList.toggle("hidden");
      if (el.hintsLabel) el.hintsLabel.textContent = hidden ? "Tastaturtips: Av" : "Tastaturtips: På";
    });
    el.btnSettingsRematch?.addEventListener("click", async () => {
      closeSettings();
      ensureAudio();
      try {
        const res = await postJson("/api/tennis/rematch", {
          roomCode: state.roomCode,
          playerId: state.playerId,
        });
        if (res && res.state) {
          state.lastSyncedScoreKey = "";
          applyServerState(res.state);
        }
      } catch (_) {}
    });
    window.addEventListener("resize", resizeCanvas);

    // Click/tap canvas to swing for Team A
    el.canvas.addEventListener("pointerdown", () => {
      if (state.status !== "playing") return;
      ensureAudio();
      const actor = getTeamHumanOrFirst("A");
      if (actor) {
        triggerSwing(actor, { swingType: "normal", swingPower: 0.78, swingDir: state.steerBiasA });
      }
    });

    // Keyboard fallback
    window.addEventListener("keydown", (e) => {
      if (e.repeat) return;
      const k = e.key.toLowerCase();
      if (k === "a" || k === "arrowleft") {
        if (k === "a") state.steerBiasA = -0.85;
        else state.steerBiasB = -0.85;
        return;
      }
      if (k === "d" || k === "arrowright") {
        if (k === "d") state.steerBiasA = 0.85;
        else state.steerBiasB = 0.85;
        return;
      }
      if (state.status !== "playing") return;

      if (e.code === "Space" || k === "j" || k === "k" || k === "l") {
        e.preventDefault();
        ensureAudio();
        const actor = getTeamHumanOrFirst("A");
        if (!actor) return;
        const type = k === "k" ? "lob" : k === "l" ? "smash" : "normal";
        const power = k === "l" ? 0.96 : k === "k" ? 0.65 : 0.78;
        triggerSwing(actor, { swingType: type, swingPower: power, swingDir: state.steerBiasA });
      } else if (e.code === "Enter" || e.code === "ArrowUp" || e.code === "ArrowDown") {
        e.preventDefault();
        ensureAudio();
        const actor = getTeamHumanOrFirst("B");
        if (!actor) return;
        const type = e.code === "ArrowUp" ? "lob" : e.code === "ArrowDown" ? "smash" : "normal";
        const power = e.code === "ArrowDown" ? 0.95 : e.code === "ArrowUp" ? 0.65 : 0.78;
        triggerSwing(actor, { swingType: type, swingPower: power, swingDir: state.steerBiasB });
      }
    });

    window.addEventListener("keyup", (e) => {
      const k = e.key.toLowerCase();
      if (k === "a" || k === "d") state.steerBiasA = 0;
      if (k === "arrowleft" || k === "arrowright") state.steerBiasB = 0;
    });
  }

  // ---------------------------------------------------------------------------
  // INIT
  // ---------------------------------------------------------------------------
  async function init() {
    const params = new URLSearchParams(window.location.search);
    const bridgeSess =
      window.PartyBridge && typeof window.PartyBridge.getSession === "function"
        ? window.PartyBridge.getSession()
        : {};

    state.roomCode = (params.get("room") || params.get("code") || bridgeSess.roomCode || "").trim().toUpperCase();
    state.playerId = (params.get("player") || params.get("playerId") || bridgeSess.playerId || "").trim();
    state.playerName = (bridgeSess.playerName || localStorage.getItem("spillhjornet_player_name") || "Vert").trim();
    state.avatar = bridgeSess.avatar || (window.CharacterCreator?.getSavedConfigString?.() || "");

    if (!state.playerId) {
      state.playerId = "tn-" + Math.random().toString(36).slice(2, 10);
    }

    try {
      let data = null;
      if (fromLivingRoom && state.roomCode) {
        const resp = await fetch(`/api/tennis/state?room=${encodeURIComponent(state.roomCode)}&playerId=${encodeURIComponent(state.playerId)}`, { cache: "no-store" });
        const res = await resp.json().catch(() => null);
        if (res && res.ok) {
          state.isHost = true;
          applyServerState(res);
          data = { ok: true, alreadyApplied: true };
        }
      }
      if (!data && state.roomCode) {
        const res = await postJson("/api/tennis/join", {
          roomCode: state.roomCode,
          playerId: state.playerId,
          playerName: state.playerName,
          avatar: state.avatar,
        });
        if (res && res.ok) {
          data = res;
        }
      }
      if (!data) {
        data = await postJson("/api/tennis/create", {
          playerId: state.playerId,
          playerName: state.playerName,
          avatar: state.avatar,
          gamesToWin: 2,
          botDifficulty: "medium",
          matchFormat: "auto",
        });
      }
      if (data && data.ok && !data.alreadyApplied) {
        state.roomCode = data.roomCode;
        state.playerId = data.playerId;
        if (window.PartyBridge && typeof window.PartyBridge.saveSession === "function") {
          window.PartyBridge.saveSession({ roomCode: state.roomCode, playerId: state.playerId });
        }
        applyServerState(data.state);
      }
    } catch (err) {
      console.error("Resort Tennis init error:", err);
    }

    resizeCanvas();
    bindEvents();
    state.statePollTimer = setInterval(pollState, 900);
    render();
    requestAnimationFrame(tick);
  }

  init();
})();
