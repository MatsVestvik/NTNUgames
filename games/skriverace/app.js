/**
 * NTNU Games – Skriverace (TypeRacer på pensum)
 * Supports instant Singleplayer (with PB ghost pace) and 1-16 player Party Rooms.
 */
(function () {
  "use strict";

  const LEN_LABELS = {
    any: "Blandet lengde",
    short: "Kort tekst",
    medium: "Middels tekst",
    long: "Lang tekst",
  };

  function esc(str) {
    return String(str || "").replace(/[&<>"']/g, (m) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
    }[m]));
  }

  // =========================================================================
  // SUBTLE WEB AUDIO FEEDBACK (ZERO DEPENDENCY)
  // =========================================================================
  let audioCtx = null;
  function beep(freq, dur = 0.09, gainVal = 0.08, type = "sine") {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === "suspended") audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      g.gain.setValueAtTime(0.001, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(gainVal, audioCtx.currentTime + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
      osc.connect(g);
      g.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + dur + 0.02);
    } catch (_) {}
  }

  function playFinishFanfare() {
    beep(523.25, 0.14, 0.09, "triangle");
    setTimeout(() => beep(659.25, 0.14, 0.09, "triangle"), 75);
    setTimeout(() => beep(1046.5, 0.24, 0.1, "triangle"), 150);
  }

  // =========================================================================
  // DOM ELEMENTS
  // =========================================================================
  const el = {
    btnHeaderHub: document.getElementById("btnHeaderHub"),
    headerLiveMeta: document.getElementById("headerLiveMeta"),
    pillSubject: document.getElementById("pillSubject"),
    pillRoomCode: document.getElementById("pillRoomCode"),
    pillRound: document.getElementById("pillRound"),
    btnHeaderExit: document.getElementById("btnHeaderExit"),
    srToast: document.getElementById("srToast"),

    viewSetup: document.getElementById("viewSetup"),
    viewLobby: document.getElementById("viewLobby"),
    viewRace: document.getElementById("viewRace"),
    viewResults: document.getElementById("viewResults"),

    tabSolo: document.getElementById("tabSolo"),
    tabCreate: document.getElementById("tabCreate"),
    tabJoin: document.getElementById("tabJoin"),
    panelConfig: document.getElementById("panelConfig"),
    panelJoin: document.getElementById("panelJoin"),

    fieldHostName: document.getElementById("fieldHostName"),
    inputHostName: document.getElementById("inputHostName"),
    subjectGrid: document.getElementById("subjectGrid"),
    btnToggleAllCats: document.getElementById("btnToggleAllCats"),
    categoryChips: document.getElementById("categoryChips"),
    selectLength: document.getElementById("selectLength"),
    fieldRounds: document.getElementById("fieldRounds"),
    selectRounds: document.getElementById("selectRounds"),
    soloPbBox: document.getElementById("soloPbBox"),
    soloPbValue: document.getElementById("soloPbValue"),
    btnPrimarySetup: document.getElementById("btnPrimarySetup"),

    formJoin: document.getElementById("formJoin"),
    inputJoinCode: document.getElementById("inputJoinCode"),
    inputJoinName: document.getElementById("inputJoinName"),
    btnJoinRoom: document.getElementById("btnJoinRoom"),

    lobbyCode: document.getElementById("lobbyCode"),
    lobbyMeta: document.getElementById("lobbyMeta"),
    btnCopyJoinLink: document.getElementById("btnCopyJoinLink"),
    lobbyPlayerCount: document.getElementById("lobbyPlayerCount"),
    lobbyPlayersGrid: document.getElementById("lobbyPlayersGrid"),
    btnLobbyEdit: document.getElementById("btnLobbyEdit"),
    btnLobbyLeave: document.getElementById("btnLobbyLeave"),
    lobbyReadyCount: document.getElementById("lobbyReadyCount"),
    btnLobbyReady: document.getElementById("btnLobbyReady"),

    raceBadgeCategory: document.getElementById("raceBadgeCategory"),
    raceMetaSource: document.getElementById("raceMetaSource"),
    statWpm: document.getElementById("statWpm"),
    statAcc: document.getElementById("statAcc"),
    statTime: document.getElementById("statTime"),
    raceLanes: document.getElementById("raceLanes"),
    racePromptTitle: document.getElementById("racePromptTitle"),
    countdownOverlay: document.getElementById("countdownOverlay"),
    countdownNumber: document.getElementById("countdownNumber"),
    countdownLabel: document.getElementById("countdownLabel"),
    passageDisplay: document.getElementById("passageDisplay"),
    raceInput: document.getElementById("raceInput"),
    raceInputHint: document.getElementById("raceInputHint"),

    roundSummaryBox: document.getElementById("roundSummaryBox"),
    summaryTitle: document.getElementById("summaryTitle"),
    summarySubtitle: document.getElementById("summarySubtitle"),
    summaryPbChip: document.getElementById("summaryPbChip"),
    summaryMetrics: document.getElementById("summaryMetrics"),
    summaryKeyPointsBox: document.getElementById("summaryKeyPointsBox"),
    summaryKeyPointsList: document.getElementById("summaryKeyPointsList"),
    summaryActions: document.getElementById("summaryActions"),

    resultsHeadline: document.getElementById("resultsHeadline"),
    resultsSubline: document.getElementById("resultsSubline"),
    resultsPodium: document.getElementById("resultsPodium"),
    btnReturnToLobby: document.getElementById("btnReturnToLobby"),
    reviewList: document.getElementById("reviewList"),
  };

  // =========================================================================
  // APP STATE
  // =========================================================================
  const app = {
    mode: "solo", // "solo" | "party"
    setupTab: "solo", // "solo" | "create" | "join"
    subjects: [],
    settings: {
      subject: "EXPHIL",
      categories: [],
      length: "any",
      rounds: 3,
    },

    // Party state
    roomCode: null,
    playerId: null,
    hostToken: null,
    isHost: false,
    joinUrl: "",
    roomState: null,
    pollTimer: null,
    isPolling: false,

    // Active typing race state (shared between solo & party)
    raceKey: null,
    passage: null,
    words: [],
    wordStarts: [],
    totalChars: 0,
    wordIndex: 0,
    prevInput: "",
    totalKeys: 0,
    mistakeKeys: 0,
    startedAtMs: 0,
    finishedAtMs: 0,
    isRacing: false,
    isFinished: false,
    countdownEndMs: 0,
    lastCountdownInt: 0,
    tickRafId: null,
    lastProgressSyncMs: 0,
    lastSentCharIdx: -1,
    soloSeenIds: [],
    soloRaceNum: 0,
    lastRoundSummaryKey: null,

    toastTimer: null,
  };

  function showToast(msg) {
    if (!msg || !el.srToast) return;
    el.srToast.textContent = msg;
    el.srToast.classList.remove("hidden");
    clearTimeout(app.toastTimer);
    app.toastTimer = setTimeout(() => el.srToast.classList.add("hidden"), 2800);
  }

  function getPbKey(subjectId) {
    return `skriverace_pb_v1_${(subjectId || "EXPHIL").toUpperCase()}`;
  }

  function loadPersonalBest(subjectId) {
    try {
      const raw = localStorage.getItem(getPbKey(subjectId));
      if (!raw) return null;
      const obj = JSON.parse(raw);
      return obj && typeof obj.wpm === "number" ? obj : null;
    } catch (_) {
      return null;
    }
  }

  function savePersonalBest(subjectId, wpm, accuracy) {
    const prev = loadPersonalBest(subjectId);
    if (!prev || wpm > prev.wpm) {
      try {
        localStorage.setItem(getPbKey(subjectId), JSON.stringify({ wpm, accuracy, ts: Date.now() }));
      } catch (_) {}
      return true;
    }
    return false;
  }

  function showView(viewName) {
    el.viewSetup.classList.toggle("hidden", viewName !== "setup");
    el.viewLobby.classList.toggle("hidden", viewName !== "lobby");
    el.viewRace.classList.toggle("hidden", viewName !== "race");
    el.viewResults.classList.toggle("hidden", viewName !== "results");

    const inLive = viewName !== "setup";
    el.headerLiveMeta.classList.toggle("hidden", !inLive);
    el.btnHeaderHub?.classList.toggle("hidden", viewName === "results");

    const showExit = (app.mode === "solo" && viewName === "race") || (app.mode === "party" && app.isHost && viewName === "race");
    el.btnHeaderExit.classList.toggle("hidden", !showExit);
    el.btnHeaderExit.textContent = app.mode === "party" ? "Avslutt løp" : "Bytt fag";
  }

  // =========================================================================
  // SETUP UI
  // =========================================================================
  function getSelectedSubjectObj() {
    return app.subjects.find((s) => s.id === app.settings.subject) || app.subjects.find((s) => s.ready) || null;
  }

  function switchSetupTab(tab) {
    app.setupTab = tab;
    el.tabSolo.classList.toggle("active", tab === "solo");
    el.tabCreate.classList.toggle("active", tab === "create");
    el.tabJoin.classList.toggle("active", tab === "join");

    const isJoin = tab === "join";
    const isCreate = tab === "create";
    el.panelConfig.classList.toggle("hidden", isJoin);
    el.panelJoin.classList.toggle("hidden", !isJoin);

    el.fieldHostName.classList.toggle("hidden", !isCreate);
    el.fieldRounds.classList.toggle("hidden", !isCreate);
    el.soloPbBox.classList.toggle("hidden", isCreate);

    syncSetupUI();
  }

  function renderSubjects() {
    if (!el.subjectGrid) return;
    el.subjectGrid.innerHTML = app.subjects.map((s) => {
      const isSelected = s.id === app.settings.subject;
      const cnt = s.ready && s.passageCount ? ` (${s.passageCount})` : "";
      return `
        <button type="button" class="sr-choice-pill ${isSelected ? "active" : ""}" data-subject-id="${esc(s.id)}" ${s.ready ? "" : "disabled"}>
          ${esc(s.name)}${cnt}
        </button>
      `;
    }).join("");

    el.subjectGrid.querySelectorAll("[data-subject-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sid = btn.dataset.subjectId;
        const subj = app.subjects.find((s) => s.id === sid && s.ready);
        if (!subj) return;
        app.settings.subject = sid;
        app.settings.categories = (subj.categories || []).map((c) => c.id);
        renderSubjects();
        renderCategoryChips();
        updateSoloPbDisplay();
      });
    });
  }

  function renderCategoryChips() {
    const subj = getSelectedSubjectObj();
    if (!subj || !el.categoryChips) return;
    const cats = subj.categories || [];
    if (!app.settings.categories.length) {
      app.settings.categories = cats.map((c) => c.id);
    }

    el.categoryChips.innerHTML = cats.map((c) => {
      const isSel = app.settings.categories.includes(c.id);
      return `
        <button type="button" class="sr-cat-chip ${isSel ? "selected" : ""}" data-cat-id="${esc(c.id)}">
          ${esc(c.shortName || c.name)}
        </button>
      `;
    }).join("");

    el.categoryChips.querySelectorAll("[data-cat-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cid = btn.dataset.catId;
        const idx = app.settings.categories.indexOf(cid);
        if (idx >= 0) {
          if (app.settings.categories.length <= 1) return;
          app.settings.categories.splice(idx, 1);
        } else {
          app.settings.categories.push(cid);
        }
        renderCategoryChips();
      });
    });
  }

  function updateSoloPbDisplay() {
    const pb = loadPersonalBest(app.settings.subject);
    if (el.soloPbValue) {
      el.soloPbValue.textContent = pb ? `${pb.wpm} WPM (${pb.accuracy}%)` : "Ingen rekord enda";
    }
  }

  function syncSetupUI() {
    if (el.inputHostName && !el.inputHostName.value) {
      el.inputHostName.value = localStorage.getItem("spillhjornet_player_name") || "";
    }
    el.selectLength.value = app.settings.length || "any";
    el.selectRounds.value = String(app.settings.rounds || 3);
    updateSoloPbDisplay();

    el.btnPrimarySetup.disabled = false;
    if (app.roomCode && app.isHost && app.setupTab === "create") {
      el.btnPrimarySetup.textContent = "Lagre og tilbake";
    } else if (app.setupTab === "create") {
      el.btnPrimarySetup.textContent = "Opprett party-rom";
    } else {
      el.btnPrimarySetup.textContent = "Start solo-løp";
    }
  }

  // =========================================================================
  // TYPERACER CORE ENGINE (SHARED FOR SOLO & PARTY)
  // =========================================================================
  function stopRaceLoop() {
    if (app.tickRafId) {
      cancelAnimationFrame(app.tickRafId);
      app.tickRafId = null;
    }
  }

  function preparePassage(passage, raceKey, countdownSeconds = 3.0) {
    stopRaceLoop();
    app.raceKey = raceKey;
    app.passage = passage;
    app.words = (passage.text || "").split(" ").filter(Boolean);
    app.wordStarts = [];
    let pos = 0;
    for (let i = 0; i < app.words.length; i++) {
      app.wordStarts.push(pos);
      pos += app.words[i].length + (i < app.words.length - 1 ? 1 : 0);
    }
    app.totalChars = pos;
    app.wordIndex = 0;
    app.prevInput = "";
    app.totalKeys = 0;
    app.mistakeKeys = 0;
    app.isFinished = false;
    app.lastSentCharIdx = -1;
    app.lastProgressSyncMs = 0;
    app.lastRoundSummaryKey = null;

    const now = performance.now();
    if (countdownSeconds > 0.15) {
      app.isRacing = false;
      app.countdownEndMs = now + countdownSeconds * 1000;
      app.startedAtMs = app.countdownEndMs;
      app.lastCountdownInt = Math.ceil(countdownSeconds);
    } else {
      app.isRacing = true;
      app.countdownEndMs = 0;
      app.startedAtMs = now;
      app.lastCountdownInt = 0;
    }

    el.raceBadgeCategory.textContent = passage.categoryName || passage.category || "Pensum";
    el.raceMetaSource.textContent = passage.source ? `${passage.source} • ${passage.wordCount} ord` : `${passage.wordCount} ord`;
    el.racePromptTitle.textContent = passage.prompt || "Skriv teksten nedenfor så raskt og presist som mulig.";

    el.raceInput.value = "";
    el.raceInput.classList.remove("has-error");
    el.raceInput.disabled = !app.isRacing;
    el.raceInput.placeholder = app.isRacing ? "Skriv ordet her..." : "Gjør deg klar...";
    el.raceInputHint.textContent = "Trykk mellomrom etter hvert ord";
    el.roundSummaryBox.classList.add("hidden");

    el.statWpm.textContent = "0";
    el.statAcc.textContent = "100%";
    el.statTime.textContent = "0.0s";

    renderPassageText();
    updateCountdownUI(now);
    if (app.isRacing) {
      el.raceInput.focus();
    }
    app.tickRafId = requestAnimationFrame(raceFrameLoop);
  }

  function computeTypingMetrics(nowMs = performance.now()) {
    const typed = el.raceInput ? el.raceInput.value : "";
    const target = app.words[app.wordIndex] || "";
    let prefixOk = 0;
    while (prefixOk < typed.length && prefixOk < target.length && typed[prefixOk] === target[prefixOk]) {
      prefixOk++;
    }
    const baseChars = app.wordIndex < app.words.length ? app.wordStarts[app.wordIndex] : app.totalChars;
    const correctChars = app.isFinished ? app.totalChars : Math.min(app.totalChars, baseChars + prefixOk);
    const pct = app.totalChars > 0 ? Math.min(100, (correctChars / app.totalChars) * 100) : 0;

    const endRef = app.isFinished ? app.finishedAtMs : nowMs;
    const elapsedSec = app.startedAtMs && endRef > app.startedAtMs ? (endRef - app.startedAtMs) / 1000 : 0;
    const wpm = elapsedSec >= 0.45 ? Math.round((correctChars / 5) / (elapsedSec / 60)) : 0;
    const acc = app.totalKeys > 0
      ? Math.max(0, Math.min(100, Math.round(((app.totalKeys - app.mistakeKeys) / app.totalKeys) * 100)))
      : 100;

    return {
      correctChars,
      pct,
      elapsedSec,
      wpm: Math.max(0, Math.min(260, wpm)),
      acc,
      hasError: typed.length > prefixOk,
    };
  }

  function renderPassageText() {
    if (!el.passageDisplay || !app.words.length) return;
    const typed = el.raceInput ? el.raceInput.value : "";
    const parts = [];

    if (app.wordIndex > 0) {
      parts.push(`<span class="sr-w-done">${esc(app.words.slice(0, app.wordIndex).join(" "))}</span>`);
      if (app.wordIndex < app.words.length) parts.push(" ");
    }

    if (app.wordIndex < app.words.length) {
      const target = app.words[app.wordIndex];
      let prefixOk = 0;
      while (prefixOk < typed.length && prefixOk < target.length && typed[prefixOk] === target[prefixOk]) {
        prefixOk++;
      }
      const hasErr = typed.length > prefixOk;
      const errEnd = hasErr ? Math.min(target.length, Math.max(prefixOk + 1, typed.length)) : prefixOk;

      const okPart = target.slice(0, prefixOk);
      const errPart = hasErr ? target.slice(prefixOk, errEnd) : "";
      const remPart = target.slice(errEnd);

      let curHtml = "";
      if (okPart) curHtml += `<span class="sr-ch-ok">${esc(okPart)}</span>`;
      if (errPart) curHtml += `<span class="sr-ch-err">${esc(errPart)}</span>`;
      if (remPart) curHtml += `<span class="sr-ch-rem">${esc(remPart)}</span>`;

      parts.push(`<span class="sr-w-cur${hasErr ? " has-err" : ""}">${curHtml}</span>`);

      if (app.wordIndex + 1 < app.words.length) {
        parts.push(" ");
        parts.push(esc(app.words.slice(app.wordIndex + 1).join(" ")));
      }
    }

    el.passageDisplay.innerHTML = parts.join("");
  }

  function updateCountdownUI(nowMs) {
    if (app.isRacing || app.isFinished) {
      el.countdownOverlay.classList.add("hidden");
      return;
    }
    const remSec = Math.max(0, (app.countdownEndMs - nowMs) / 1000);
    if (remSec <= 0) {
      app.isRacing = true;
      app.startedAtMs = nowMs;
      el.countdownOverlay.classList.add("hidden");
      el.raceInput.disabled = false;
      el.raceInput.placeholder = "Skriv ordet her...";
      el.raceInput.focus();
      beep(880, 0.14, 0.1, "triangle");
      return;
    }

    const ceilSec = Math.ceil(remSec);
    if (ceilSec !== app.lastCountdownInt && ceilSec >= 1 && ceilSec <= 3) {
      app.lastCountdownInt = ceilSec;
      beep(440, 0.08, 0.07, "sine");
    }
    el.countdownOverlay.classList.remove("hidden");
    el.countdownNumber.textContent = String(Math.max(1, ceilSec));
    el.countdownLabel.textContent = ceilSec === 1 ? "Klar..." : "Gjør deg klar til å skrive...";
  }

  function renderLanes(nowMs = performance.now()) {
    if (!el.raceLanes) return;
    const m = computeTypingMetrics(nowMs);

    if (app.mode === "solo") {
      const pb = loadPersonalBest(app.settings.subject);
      const ghostWpm = pb ? pb.wpm : 50;
      const ghostLabel = pb ? `Din rekord (${pb.wpm} WPM)` : `Måltempo (${ghostWpm} WPM)`;
      const ghostChars = app.isRacing || app.isFinished
        ? Math.min(app.totalChars, (ghostWpm * 5) * (m.elapsedSec / 60))
        : 0;
      const ghostPct = app.totalChars > 0 ? Math.min(100, (ghostChars / app.totalChars) * 100) : 0;

      const lanes = [
        {
          id: "me",
          name: "Deg",
          color: "#38bdf8",
          pct: m.pct,
          wpm: m.wpm,
          finished: app.isFinished,
          rank: app.isFinished ? 1 : null,
          isMe: true,
          isGhost: false,
          icon: "⚡",
        },
        {
          id: "ghost",
          name: ghostLabel,
          color: "#f59e0b",
          pct: ghostPct,
          wpm: ghostWpm,
          finished: ghostPct >= 100,
          rank: null,
          isMe: false,
          isGhost: true,
          icon: "👻",
        },
      ];
      paintLanesHtml(lanes);
      return;
    }

    // Party mode lanes from server state (with local instant progress for self)
    const players = (app.roomState && app.roomState.players) || [];
    const lanes = players.map((p) => {
      const isMe = p.id === app.playerId;
      const pct = isMe ? Math.max(p.progressPct || 0, m.pct) : (p.progressPct || 0);
      const wpm = isMe && !p.finished ? m.wpm : (p.wpm || 0);
      const finished = isMe ? (app.isFinished || p.finished) : Boolean(p.finished);
      return {
        id: p.id,
        name: p.name + (isMe ? " (Deg)" : ""),
        color: p.color || "#38bdf8",
        pct,
        wpm,
        finished,
        rank: p.finishRank,
        isMe,
        isGhost: false,
        icon: finished && p.finishRank === 1 ? "🏆" : "🏎",
      };
    });
    paintLanesHtml(lanes);
  }

  function paintLanesHtml(lanes) {
    // Update in-place if lane IDs match so CSS transitions stay silky smooth!
    const existingIds = Array.from(el.raceLanes.children).map((n) => n.dataset.laneId);
    const nextIds = lanes.map((l) => l.id);
    const sameOrder = existingIds.length === nextIds.length && existingIds.every((id, i) => id === nextIds[i]);

    if (!sameOrder) {
      el.raceLanes.innerHTML = lanes.map((l) => `
        <div class="sr-lane ${l.isMe ? "is-me" : ""} ${l.isGhost ? "is-ghost" : ""}" data-lane-id="${esc(l.id)}">
          <div class="sr-lane-player">
            <span class="sr-dot" style="background:${esc(l.color)};"></span>
            <span class="sr-lane-name">${esc(l.name)}</span>
          </div>
          <div class="sr-lane-track">
            <div class="sr-lane-rail">
              <div class="sr-lane-fill" data-fill style="width:0%; background:${esc(l.color)};"></div>
            </div>
            <div class="sr-lane-racer" data-racer style="left:2%; background:${esc(l.color)};">${l.icon}</div>
            <span class="sr-lane-finish" aria-hidden="true">🏁</span>
          </div>
          <div class="sr-lane-wpm" data-wpm>0 WPM</div>
        </div>
      `).join("");
    }

    lanes.forEach((l, idx) => {
      const row = el.raceLanes.children[idx];
      if (!row) return;
      const clamped = Math.max(0, Math.min(100, l.pct));
      const visualLeft = 2 + clamped * 0.94;
      const fillEl = row.querySelector("[data-fill]");
      const racerEl = row.querySelector("[data-racer]");
      const wpmEl = row.querySelector("[data-wpm]");
      if (fillEl) fillEl.style.width = `${clamped.toFixed(1)}%`;
      if (racerEl) {
        racerEl.style.left = `${visualLeft.toFixed(1)}%`;
        racerEl.textContent = l.icon;
      }
      if (wpmEl) {
        wpmEl.classList.toggle("is-finished", l.finished);
        if (l.finished && l.rank) {
          const medal = l.rank === 1 ? "🥇" : (l.rank === 2 ? "🥈" : (l.rank === 3 ? "🥉" : `${l.rank}.`));
          wpmEl.textContent = `${medal} ${l.wpm} WPM`;
        } else {
          wpmEl.textContent = `${l.wpm} WPM`;
        }
      }
    });
  }

  function raceFrameLoop(nowMs) {
    if (!app.passage) return;
    if (!app.isRacing && !app.isFinished) {
      updateCountdownUI(nowMs);
    }

    const m = computeTypingMetrics(nowMs);
    if (app.isRacing || app.isFinished) {
      el.statWpm.textContent = String(m.wpm);
      el.statAcc.textContent = `${m.acc}%`;
      el.statTime.textContent = `${m.elapsedSec.toFixed(1)}s`;
    }

    renderLanes(nowMs);

    if (app.mode === "party" && app.isRacing && !app.isFinished) {
      if (nowMs - app.lastProgressSyncMs >= 300 && m.correctChars !== app.lastSentCharIdx) {
        app.lastProgressSyncMs = nowMs;
        app.lastSentCharIdx = m.correctChars;
        sendAction("progress", {
          charIndex: m.correctChars,
          wpm: m.wpm,
          accuracy: m.acc,
          mistakes: app.mistakeKeys,
          finished: false,
        }, true);
      }
    }

    if (!app.isFinished || app.mode === "party") {
      app.tickRafId = requestAnimationFrame(raceFrameLoop);
    }
  }

  function handleTypingInput() {
    if (!app.isRacing || app.isFinished || !app.words.length) return;
    const raw = el.raceInput.value;
    const target = app.words[app.wordIndex] || "";
    const isLastWord = app.wordIndex === app.words.length - 1;

    // Count newly added keys for accuracy calculation
    if (raw.length > app.prevInput.length) {
      const added = raw.length - app.prevInput.length;
      app.totalKeys += added;
      const compareVal = raw.endsWith(" ") && !isLastWord ? raw.slice(0, -1) : raw;
      if (!target.startsWith(compareVal)) {
        app.mistakeKeys += added;
      }
    }

    // Check word completion: Space after exact match, or exact match on final word
    if (!isLastWord && raw.endsWith(" ")) {
      const candidate = raw.slice(0, -1);
      if (candidate === target) {
        app.wordIndex++;
        el.raceInput.value = "";
        app.prevInput = "";
        el.raceInput.classList.remove("has-error");
        renderPassageText();
        return;
      }
    } else if (isLastWord && raw === target) {
      app.wordIndex++;
      el.raceInput.value = "";
      app.prevInput = "";
      el.raceInput.classList.remove("has-error");
      renderPassageText();
      finishCurrentRace();
      return;
    }

    app.prevInput = raw;
    const hasErr = !target.startsWith(raw);
    el.raceInput.classList.toggle("has-error", hasErr);
    el.raceInputHint.textContent = hasErr
      ? "Rett opp skrivefeilen før du går videre"
      : "Trykk mellomrom etter hvert ord";
    renderPassageText();
  }

  function finishCurrentRace() {
    app.isFinished = true;
    app.isRacing = false;
    app.finishedAtMs = performance.now();
    el.raceInput.disabled = true;
    el.raceInput.placeholder = "Fullført!";
    el.raceInputHint.textContent = "";
    playFinishFanfare();

    const m = computeTypingMetrics(app.finishedAtMs);
    el.statWpm.textContent = String(m.wpm);
    el.statAcc.textContent = `${m.acc}%`;
    el.statTime.textContent = `${m.elapsedSec.toFixed(1)}s`;
    renderLanes(app.finishedAtMs);

    if (app.mode === "solo") {
      stopRaceLoop();
      const isNewPb = savePersonalBest(app.settings.subject, m.wpm, m.acc);
      showSoloSummary(m, isNewPb);
    } else {
      sendAction("progress", {
        charIndex: app.totalChars,
        wpm: m.wpm,
        accuracy: m.acc,
        mistakes: app.mistakeKeys,
        finished: true,
      });
      showPartyWaitingSummary(m);
    }
  }

  function renderKeyPoints(kps) {
    if (kps && kps.length) {
      el.summaryKeyPointsBox.classList.remove("hidden");
      el.summaryKeyPointsList.innerHTML = kps.map((kp) => `<li>${esc(kp)}</li>`).join("");
    } else {
      el.summaryKeyPointsBox.classList.add("hidden");
    }
  }

  function showSoloSummary(m, isNewPb) {
    el.roundSummaryBox.classList.remove("hidden");
    el.summaryTitle.textContent = `Løp #${app.soloRaceNum} fullført!`;
    el.summarySubtitle.textContent = `${app.passage.subjectName} • ${app.passage.categoryName}`;
    el.summaryPbChip.classList.toggle("hidden", !isNewPb);

    el.summaryMetrics.innerHTML = `
      <div class="sr-metric-card"><span class="sr-metric-num">${m.wpm}</span><span class="sr-metric-lbl">WPM</span></div>
      <div class="sr-metric-card"><span class="sr-metric-num">${m.acc}%</span><span class="sr-metric-lbl">Presisjon</span></div>
      <div class="sr-metric-card"><span class="sr-metric-num">${m.elapsedSec.toFixed(1)}s</span><span class="sr-metric-lbl">Tid</span></div>
      <div class="sr-metric-card"><span class="sr-metric-num">${app.mistakeKeys}</span><span class="sr-metric-lbl">Feiltast</span></div>
    `;
    renderKeyPoints(app.passage.keyPoints);

    el.summaryActions.innerHTML = `
      <button type="button" class="sr-ghost-btn" id="btnSoloBackSetup">Bytt fag / innstillinger</button>
      <button type="button" class="sr-primary-btn" id="btnSoloNext">Neste tekst →</button>
    `;
    document.getElementById("btnSoloBackSetup")?.addEventListener("click", () => {
      stopRaceLoop();
      showView("setup");
      syncSetupUI();
    });
    const nextBtn = document.getElementById("btnSoloNext");
    nextBtn?.addEventListener("click", startSoloRace);
    nextBtn?.focus();
  }

  function showPartyWaitingSummary(m) {
    el.roundSummaryBox.classList.remove("hidden");
    el.summaryTitle.textContent = "Du er i mål!";
    el.summarySubtitle.textContent = "Venter på at resten av partyet fullfører...";
    el.summaryPbChip.classList.add("hidden");
    el.summaryMetrics.innerHTML = `
      <div class="sr-metric-card"><span class="sr-metric-num">${m.wpm}</span><span class="sr-metric-lbl">WPM</span></div>
      <div class="sr-metric-card"><span class="sr-metric-num">${m.acc}%</span><span class="sr-metric-lbl">Presisjon</span></div>
      <div class="sr-metric-card"><span class="sr-metric-num">${m.elapsedSec.toFixed(1)}s</span><span class="sr-metric-lbl">Tid</span></div>
    `;
    renderKeyPoints(app.passage?.keyPoints);
    el.summaryActions.innerHTML = app.isHost
      ? `<span class="sr-muted">Venter på andre spillere...</span><button type="button" class="sr-ghost-btn" id="btnForceFinishRound">Avslutt runden nå</button>`
      : `<span class="sr-muted">Venter på at alle kommer i mål...</span>`;
    document.getElementById("btnForceFinishRound")?.addEventListener("click", () => {
      sendAction("force_finish", {});
    });
  }

  function renderPartyRoundEnd(state) {
    const readySet = new Set(state.readyNextIds || []);
    const players = state.players || [];
    const myReady = Boolean(state.myReadyNext);
    const summaryKey = `round_end:${state.currentRound}:${myReady}:${readySet.size}:${players.length}`;

    el.roundSummaryBox.classList.remove("hidden");
    el.countdownOverlay.classList.add("hidden");
    el.raceInput.disabled = true;

    if (app.lastRoundSummaryKey === summaryKey) return;
    app.lastRoundSummaryKey = summaryKey;

    const me = state.me || {};
    el.summaryTitle.textContent = `Løp ${state.currentRound} av ${state.totalRounds} fullført!`;
    el.summarySubtitle.textContent = me.finishRank ? `Du kom på ${me.finishRank}. plass (+${me.roundPoints || 0} poeng)` : "Runden er ferdig";
    el.summaryPbChip.classList.add("hidden");

    el.summaryMetrics.innerHTML = `
      <div class="sr-metric-card"><span class="sr-metric-num">${me.wpm || 0}</span><span class="sr-metric-lbl">Din WPM</span></div>
      <div class="sr-metric-card"><span class="sr-metric-num">${me.accuracy ?? 100}%</span><span class="sr-metric-lbl">Presisjon</span></div>
      <div class="sr-metric-card"><span class="sr-metric-num">${me.points || 0}</span><span class="sr-metric-lbl">Totalt poeng</span></div>
    `;
    renderKeyPoints(app.passage?.keyPoints);

    const btnCls = myReady ? "sr-ghost-btn is-ready" : "sr-primary-btn";
    const btnLbl = myReady ? "Klar (venter på andre)" : "Klar til neste løp";
    el.summaryActions.innerHTML = `
      <span class="sr-muted">${readySet.size} / ${players.length} klar</span>
      <button type="button" class="${btnCls}" id="btnReadyNextRace">${btnLbl}</button>
    `;
    document.getElementById("btnReadyNextRace")?.addEventListener("click", () => {
      sendAction("ready_next", {});
    });
  }

  // =========================================================================
  // SOLO MODE LAUNCHER
  // =========================================================================
  async function startSoloRace() {
    app.mode = "solo";
    const subj = getSelectedSubjectObj();
    const qs = new URLSearchParams({
      subject: app.settings.subject,
      length: app.settings.length || "any",
    });
    if (app.settings.categories.length) {
      qs.set("categories", app.settings.categories.join(","));
    }
    if (app.soloSeenIds.length) {
      qs.set("exclude", app.soloSeenIds.slice(-15).join(","));
    }

    try {
      const resp = await fetch(`/api/skriverace/passage?${qs.toString()}`);
      const data = await resp.json();
      if (!data.ok || !data.passage) {
        showToast(data.error || "Fant ingen tekst.");
        return;
      }
      app.soloRaceNum++;
      app.soloSeenIds.push(data.passage.id);

      el.pillSubject.textContent = subj ? subj.name : app.settings.subject;
      el.pillRoomCode.classList.add("hidden");
      el.pillRound.textContent = `Solo • Løp #${app.soloRaceNum}`;
      el.pillRound.classList.remove("hidden");

      showView("race");
      preparePassage(data.passage, `solo:${app.soloRaceNum}:${data.passage.id}`, 3.0);
    } catch (_) {
      showToast("Kunne ikke hente tekst.");
    }
  }

  // =========================================================================
  // PARTY ROOM UI, POLLING & RESULTS
  // =========================================================================
  function renderLobby(state) {
    const subj = state.subjectInfo;
    const s = state.settings || {};
    const lenLabel = LEN_LABELS[s.length] || "Blandet lengde";

    el.lobbyCode.textContent = state.roomCode || "----";
    el.lobbyMeta.textContent = `${subj ? subj.name : s.subject} • ${s.rounds || 3} løp • ${lenLabel}`;

    const players = state.players || [];
    const readySet = new Set(state.readyStartIds || []);
    const inResultsSet = new Set(state.inResultsIds || []);
    const myReady = Boolean(state.myReadyStart);

    el.lobbyPlayerCount.textContent = String(players.length);
    el.lobbyPlayersGrid.innerHTML = players.map((p) => {
      const isMe = app.playerId && p.id === app.playerId;
      const isReady = readySet.has(p.id);
      const isViewingResults = inResultsSet.has(p.id);
      const badgeHtml = isViewingResults
        ? `<span class="sr-status-badge">Ser resultater</span>`
        : (isReady ? `<span class="sr-ready-badge">Klar</span>` : "");
      return `
        <span class="sr-player-pill">
          <span class="sr-dot" style="background:${esc(p.color || "#38bdf8")};"></span>
          <span>${esc(p.name)}${isMe ? " (Deg)" : ""}</span>
          ${badgeHtml}
          ${(state.isHost && !isMe)
            ? `<button type="button" class="sr-kick-btn" data-kick-pid="${esc(p.id)}" title="Fjern">&times;</button>`
            : ""}
        </span>
      `;
    }).join("");

    el.lobbyPlayersGrid.querySelectorAll("[data-kick-pid]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          const resp = await fetch("/api/skriverace/kick", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              roomCode: app.roomCode,
              hostToken: app.hostToken || "",
              playerId: app.playerId || "",
              targetPlayerId: btn.dataset.kickPid,
            }),
          });
          const data = await resp.json();
          if (data.ok && data.state) applyRoomState(data.state);
        } catch (_) {}
      });
    });

    el.btnLobbyEdit.classList.toggle("hidden", !state.isHost);
    el.btnLobbyLeave.classList.remove("hidden");

    if (el.lobbyReadyCount) {
      el.lobbyReadyCount.classList.toggle("hidden", players.length <= 1);
      el.lobbyReadyCount.textContent = `${readySet.size} / ${players.length} klar`;
    }
    if (el.btnLobbyReady) {
      el.btnLobbyReady.disabled = players.length === 0;
      el.btnLobbyReady.classList.toggle("sr-primary-btn", !myReady);
      el.btnLobbyReady.classList.toggle("sr-ghost-btn", myReady);
      el.btnLobbyReady.classList.toggle("is-ready", myReady);
      el.btnLobbyReady.textContent = myReady ? "Klar (venter på andre)" : "Klar til å starte";
    }
  }

  function renderResults(state) {
    const lb = state.leaderboard || state.players || [];
    const winner = lb[0];

    if (lb.length === 1 && winner) {
      el.resultsHeadline.textContent = `${winner.avgWpm} WPM i snitt`;
      el.resultsSubline.textContent = `Beste løp: ${winner.bestWpm} WPM • Presisjon: ${winner.avgAccuracy}%`;
    } else if (winner) {
      el.resultsHeadline.textContent = `🏆 ${winner.name} vant!`;
      el.resultsSubline.textContent = `${winner.points} poeng • ${winner.avgWpm} WPM i snitt (beste: ${winner.bestWpm} WPM)`;
    }

    el.resultsPodium.innerHTML = lb.map((p, idx) => `
      <div class="sr-podium-row ${idx === 0 ? "rank-1" : ""}">
        <div class="sr-podium-left">
          <span class="sr-podium-rank">${idx === 0 ? "🥇" : (idx === 1 ? "🥈" : (idx === 2 ? "🥉" : `${idx + 1}.`))}</span>
          <span class="sr-dot" style="background:${esc(p.color || "#38bdf8")};"></span>
          <strong>${esc(p.name)}</strong>
        </div>
        <div class="sr-podium-right">
          <span class="sr-podium-wpm">${p.avgWpm} WPM</span>
          <span class="sr-podium-pts">${p.avgAccuracy}% • ${p.points} p</span>
        </div>
      </div>
    `).join("");

    const history = state.history || [];
    el.reviewList.innerHTML = history.map((item) => `
      <div class="sr-review-item">
        <div class="sr-review-meta">
          <span>Løp ${item.round} • ${esc(item.category)}</span>
          <span>${esc(item.source || "")}</span>
        </div>
        <div class="sr-review-q">${esc(item.prompt)}</div>
        <p class="sr-review-text">${esc(item.text)}</p>
      </div>
    `).join("");
  }

  function applyRoomState(state) {
    if (!state || !state.ok) return;
    app.mode = "party";
    app.roomState = state;
    app.isHost = Boolean(state.isHost);

    const subj = state.subjectInfo;
    el.pillSubject.textContent = subj ? subj.name : state.settings.subject;
    el.pillRoomCode.textContent = state.roomCode || "----";
    el.pillRoomCode.classList.remove("hidden");

    if (!state.isHost && !state.me) {
      stopPolling();
      stopRaceLoop();
      clearPartySession();
      showToast("Fjernet fra rommet.");
      showView("setup");
      return;
    }

    if (state.status === "lobby") {
      stopRaceLoop();
      app.raceKey = null;
      app.passage = null;
      el.pillRound.classList.add("hidden");
      renderLobby(state);
      showView("lobby");
      return;
    }

    if (state.status === "playing") {
      el.pillRound.textContent = `Løp ${state.currentRound} / ${state.totalRounds}`;
      el.pillRound.classList.remove("hidden");
      showView("race");

      const nextRaceKey = `party:${state.roomCode}:${state.currentRound}:${state.passage ? state.passage.id : ""}`;
      if (state.passage && app.raceKey !== nextRaceKey) {
        const cd = state.phase === "countdown" ? Math.max(0.2, state.countdownLeft || 3.0) : 0;
        preparePassage(state.passage, nextRaceKey, cd);
      }

      if (state.phase === "racing" && !app.isRacing && !app.isFinished) {
        app.isRacing = true;
        app.countdownEndMs = 0;
        app.startedAtMs = performance.now();
        el.countdownOverlay.classList.add("hidden");
        el.raceInput.disabled = false;
        el.raceInput.placeholder = "Skriv ordet her...";
        el.raceInput.focus();
      }

      if (state.phase === "round_end") {
        app.isRacing = false;
        renderPartyRoundEnd(state);
      }

      renderLanes();
      return;
    }

    if (state.status === "finished") {
      stopRaceLoop();
      el.pillRound.classList.add("hidden");
      showView("results");
      renderResults(state);
    }
  }

  async function sendAction(action, payload = {}, silent = false) {
    if (!app.roomCode) return;
    try {
      const resp = await fetch("/api/skriverace/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: app.roomCode,
          playerId: app.playerId || "",
          hostToken: app.hostToken || "",
          action,
          payload,
        }),
      });
      const data = await resp.json();
      if (!data.ok) {
        if (!silent && data.error) showToast(data.error);
        return;
      }
      if (data.state) applyRoomState(data.state);
    } catch (_) {}
  }

  function startPolling() {
    stopPolling();
    async function poll() {
      if (!app.roomCode) return;
      if (!app.isPolling) {
        app.isPolling = true;
        try {
          const qs = new URLSearchParams({ room: app.roomCode });
          if (app.playerId) qs.set("player", app.playerId);
          if (app.hostToken) qs.set("hostToken", app.hostToken);
          const resp = await fetch(`/api/skriverace/state?${qs.toString()}`);
          if (resp.status === 404) {
            stopPolling();
            stopRaceLoop();
            clearPartySession();
            showView("setup");
            syncSetupUI();
            return;
          }
          const data = await resp.json();
          if (data.ok) applyRoomState(data);
        } catch (_) {} finally {
          app.isPolling = false;
        }
      }
      const fast = app.roomState && app.roomState.status === "playing";
      const delay = document.hidden ? 1500 : (fast ? 350 : 750);
      app.pollTimer = setTimeout(poll, delay);
    }
    poll();
  }

  function stopPolling() {
    if (app.pollTimer) {
      clearTimeout(app.pollTimer);
      app.pollTimer = null;
    }
  }

  function clearPartySession() {
    app.roomCode = null;
    app.playerId = null;
    app.hostToken = null;
    app.isHost = false;
    app.roomState = null;
    app.joinUrl = "";
  }

  async function joinRoom(rawCode, rawName, btnEl) {
    const code = (rawCode || "").trim().toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
    const name = (rawName || "").trim();
    if (code.length !== 4 || !name) {
      showToast("Skriv inn romkode (4 bokstaver) og navn.");
      return;
    }
    const oldTxt = btnEl ? btnEl.textContent : "";
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = "Kobler til...";
    }
    try {
      const resp = await fetch("/api/skriverace/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomCode: code, playerName: name }),
      });
      const data = await resp.json();
      if (!data.ok) {
        showToast(data.error || "Kunne ikke koble til.");
        return;
      }
      try { localStorage.setItem("spillhjornet_player_name", data.playerName); } catch (_) {}
      app.roomCode = data.roomCode;
      app.playerId = data.playerId;
      app.hostToken = null;
      app.isHost = false;
      app.joinUrl = `${window.location.origin}/skriverace/?join=${data.roomCode}`;
      applyRoomState(data.state);
      startPolling();
    } catch (_) {
      showToast("Nettverksfeil.");
    } finally {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = oldTxt;
      }
    }
  }

  // =========================================================================
  // EVENT BINDINGS & INIT
  // =========================================================================
  function bindEvents() {
    el.tabSolo?.addEventListener("click", () => switchSetupTab("solo"));
    el.tabCreate?.addEventListener("click", () => switchSetupTab("create"));
    el.tabJoin?.addEventListener("click", () => switchSetupTab("join"));

    el.btnToggleAllCats?.addEventListener("click", () => {
      const subj = getSelectedSubjectObj();
      if (!subj) return;
      app.settings.categories = (subj.categories || []).map((c) => c.id);
      renderCategoryChips();
    });

    el.selectLength?.addEventListener("change", () => {
      app.settings.length = el.selectLength.value || "any";
    });
    el.selectRounds?.addEventListener("change", () => {
      app.settings.rounds = parseInt(el.selectRounds.value, 10) || 3;
    });

    el.btnPrimarySetup?.addEventListener("click", async () => {
      if (app.setupTab === "solo") {
        await startSoloRace();
        return;
      }

      const name = (el.inputHostName?.value || "").trim();
      if (!name) {
        showToast("Skriv inn navnet ditt først.");
        el.inputHostName?.focus();
        return;
      }
      try { localStorage.setItem("spillhjornet_player_name", name); } catch (_) {}

      el.btnPrimarySetup.disabled = true;
      el.btnPrimarySetup.textContent = "Starter...";

      try {
        if (app.roomCode && app.isHost) {
          const resp = await fetch("/api/skriverace/update-settings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              roomCode: app.roomCode,
              hostToken: app.hostToken || "",
              playerId: app.playerId || "",
              settings: app.settings,
            }),
          });
          const data = await resp.json();
          if (!data.ok) { showToast(data.error || "Feil."); syncSetupUI(); return; }
          applyRoomState(data.state);
          startPolling();
          return;
        }

        const resp = await fetch("/api/skriverace/create-host", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            settings: app.settings,
            origin: window.location.origin,
            playerName: name,
          }),
        });
        const data = await resp.json();
        if (!data.ok) { showToast(data.error || "Kunne ikke opprette rom."); syncSetupUI(); return; }
        app.roomCode = data.roomCode;
        app.hostToken = data.hostToken;
        app.playerId = data.playerId;
        app.isHost = true;
        app.joinUrl = data.joinUrl || `${window.location.origin}/skriverace/?join=${data.roomCode}`;
        applyRoomState(data.state);
        startPolling();
      } catch (_) {
        showToast("Nettverksfeil.");
        syncSetupUI();
      }
    });

    el.formJoin?.addEventListener("submit", (e) => {
      e.preventDefault();
      joinRoom(el.inputJoinCode.value, el.inputJoinName.value, el.btnJoinRoom);
    });

    el.btnCopyJoinLink?.addEventListener("click", async () => {
      const url = app.joinUrl || `${window.location.origin}/skriverace/?join=${app.roomCode}`;
      try {
        await navigator.clipboard.writeText(url);
        showToast("Invitasjonslenke kopiert");
      } catch (_) {
        showToast(url);
      }
    });

    el.btnLobbyEdit?.addEventListener("click", () => {
      stopPolling();
      showView("setup");
      switchSetupTab("create");
      syncSetupUI();
    });

    el.btnLobbyLeave?.addEventListener("click", async () => {
      if (app.roomCode && app.playerId) {
        try {
          await fetch("/api/skriverace/leave", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ roomCode: app.roomCode, playerId: app.playerId }),
          });
        } catch (_) {}
      }
      stopPolling();
      stopRaceLoop();
      clearPartySession();
      showView("setup");
      syncSetupUI();
    });

    el.btnLobbyReady?.addEventListener("click", async () => {
      if (!app.roomCode || !app.playerId) return;
      el.btnLobbyReady.disabled = true;
      try {
        await sendAction("ready_start", {});
      } finally {
        if (el.btnLobbyReady) el.btnLobbyReady.disabled = false;
      }
    });

    el.btnHeaderExit?.addEventListener("click", () => {
      if (app.mode === "party" && app.isHost && app.roomCode) {
        sendAction("abort_to_lobby", {});
      } else {
        stopRaceLoop();
        showView("setup");
        syncSetupUI();
      }
    });

    el.btnReturnToLobby?.addEventListener("click", () => {
      sendAction("return_to_lobby", {});
    });

    el.raceInput?.addEventListener("input", handleTypingInput);
    // Keep typing focused when clicking the passage text
    el.passageDisplay?.addEventListener("click", () => {
      if (app.isRacing && !app.isFinished) el.raceInput?.focus();
    });
  }

  async function init() {
    bindEvents();

    const params = new URLSearchParams(window.location.search);
    const joinParam = (params.get("join") || params.get("code") || "").trim().toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
    const savedName = localStorage.getItem("spillhjornet_player_name") || "";

    if (el.inputHostName && savedName) el.inputHostName.value = savedName;
    if (el.inputJoinName && savedName) el.inputJoinName.value = savedName;

    try {
      const resp = await fetch("/api/skriverace/subjects");
      const data = await resp.json();
      if (data.ok && Array.isArray(data.subjects)) {
        app.subjects = data.subjects;
        const firstReady = app.subjects.find((s) => s.ready);
        if (firstReady) {
          app.settings.subject = firstReady.id;
          app.settings.categories = (firstReady.categories || []).map((c) => c.id);
        }
      }
    } catch (_) {}

    renderSubjects();
    renderCategoryChips();

    if (joinParam) {
      el.inputJoinCode.value = joinParam;
      switchSetupTab("join");
      showView("setup");
      setTimeout(() => (savedName ? el.btnJoinRoom?.focus() : el.inputJoinName?.focus()), 80);
    } else {
      switchSetupTab("solo");
      showView("setup");
    }
  }

  init();
})();

