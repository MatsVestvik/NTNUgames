/**
 * NTNU Games – Fagquiz Core Application (Clean & Minimal)
 */
(function () {
  "use strict";

  function esc(str) {
    return String(str || "").replace(/[&<>"']/g, (m) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
    }[m]));
  }

  const el = {
    headerLiveMeta: document.getElementById("headerLiveMeta"),
    pillSubject: document.getElementById("pillSubject"),
    pillMode: document.getElementById("pillMode"),
    pillRoomCode: document.getElementById("pillRoomCode"),
    btnBackToSetup: document.getElementById("btnBackToSetup"),

    scoreboardBar: document.getElementById("scoreboardBar"),
    qzToast: document.getElementById("qzToast"),

    viewSetup: document.getElementById("viewSetup"),
    viewPhoneJoin: document.getElementById("viewPhoneJoin"),
    viewHostLobby: document.getElementById("viewHostLobby"),
    viewPhoneWait: document.getElementById("viewPhoneWait"),
    viewGame: document.getElementById("viewGame"),
    viewResults: document.getElementById("viewResults"),
    gamemodeMount: document.getElementById("gamemodeMount"),

    // Setup tabs
    tabCreate: document.getElementById("tabCreate"),
    tabJoin: document.getElementById("tabJoin"),
    panelCreate: document.getElementById("panelCreate"),
    panelJoin: document.getElementById("panelJoin"),

    // Join forms
    formQuickJoin: document.getElementById("formQuickJoin"),
    inputQuickCode: document.getElementById("inputQuickCode"),
    inputQuickName: document.getElementById("inputQuickName"),
    btnQuickJoin: document.getElementById("btnQuickJoin"),

    formPhoneJoin: document.getElementById("formPhoneJoin"),
    inputPhoneCode: document.getElementById("inputPhoneCode"),
    inputPhoneName: document.getElementById("inputPhoneName"),
    btnPhoneJoinSubmit: document.getElementById("btnPhoneJoinSubmit"),
    btnSwitchToSetup: document.getElementById("btnSwitchToSetup"),

    // Host Lobby
    hostQrContainer: document.getElementById("hostQrContainer"),
    hostLobbyCode: document.getElementById("hostLobbyCode"),
    hostJoinUrlText: document.getElementById("hostJoinUrlText"),
    btnCopyJoinLink: document.getElementById("btnCopyJoinLink"),
    hostLobbyTitle: document.getElementById("hostLobbyTitle"),
    hostPlayerCount: document.getElementById("hostPlayerCount"),
    hostPlayersGrid: document.getElementById("hostPlayersGrid"),
    btnHostEditSettings: document.getElementById("btnHostEditSettings"),
    btnHostStartGame: document.getElementById("btnHostStartGame"),

    // Phone Waiting
    phoneWaitRoomBadge: document.getElementById("phoneWaitRoomBadge"),
    phoneWaitIdentity: document.getElementById("phoneWaitIdentity"),
    phoneWaitInfo: document.getElementById("phoneWaitInfo"),
    phoneWaitRoster: document.getElementById("phoneWaitRoster"),
    btnPhoneLeave: document.getElementById("btnPhoneLeave"),

    // Setup controls
    subjectGrid: document.getElementById("subjectGrid"),
    modeCardJeopardy: document.getElementById("modeCardJeopardy"),
    modeCardBezzerwizzer: document.getElementById("modeCardBezzerwizzer"),
    modeCardFritekst: document.getElementById("modeCardFritekst"),
    screenTypeBlock: document.getElementById("screenTypeBlock"),
    hostNameBlock: document.getElementById("hostNameBlock"),
    inputHostPlayerName: document.getElementById("inputHostPlayerName"),
    btnTypeHost: document.getElementById("btnTypeHost"),
    btnTypeSolo: document.getElementById("btnTypeSolo"),
    btnToggleAllCats: document.getElementById("btnToggleAllCats"),
    categoryChips: document.getElementById("categoryChips"),

    jeopardySettingsGroup: document.getElementById("jeopardySettingsGroup"),
    bezzerwizzerSettingsGroup: document.getElementById("bezzerwizzerSettingsGroup"),
    fritekstSettingsGroup: document.getElementById("fritekstSettingsGroup"),
    jpAnswerModeWrap: document.getElementById("jpAnswerModeWrap"),

    setJpBoardSize: document.getElementById("setJpBoardSize"),
    setJpTimer: document.getElementById("setJpTimer"),
    setJpAnswerMode: document.getElementById("setJpAnswerMode"),
    setJpNegative: document.getElementById("setJpNegative"),

    setBwTarget: document.getElementById("setBwTarget"),
    setBwTimer: document.getElementById("setBwTimer"),
    setBwChips: document.getElementById("setBwChips"),

    setFtRounds: document.getElementById("setFtRounds"),
    setFtDifficulty: document.getElementById("setFtDifficulty"),
    setFtTimer: document.getElementById("setFtTimer"),
    btnStartQuiz: document.getElementById("btnStartQuiz"),

    // Results
    resultsHeadline: document.getElementById("resultsHeadline"),
    resultsSubline: document.getElementById("resultsSubline"),
    resultsPodium: document.getElementById("resultsPodium"),
    btnPlayAgain: document.getElementById("btnPlayAgain"),
    chkOnlyWrong: document.getElementById("chkOnlyWrong"),
    reviewList: document.getElementById("reviewList"),
  };

  const app = {
    subjects: [],
    playType: "host",
    role: null,
    roomCode: null,
    playerId: null,
    hostToken: null,
    qrSvg: "",
    joinUrl: "",
    settings: {
      subject: "EXPHIL",
      gamemode: "jeopardy",
      categories: [],
      boardSize: 5,
      timer: 25,
      jpTimer: 25,
      bwTimer: 30,
      ftTimer: 120,
      negativePoints: false,
      dailyDoubles: true,
      finalJeopardy: true,
      answerMode: "all",
      targetScore: 20,
      useChips: true,
      essayRounds: 3,
      difficulty: "medium",
    },
    roomState: null,
    pollTimer: null,
    lastToastText: "",
    toastHideTimer: null,
  };

  function showToast(msg) {
    if (!msg || !el.qzToast) return;
    el.qzToast.textContent = msg;
    el.qzToast.classList.remove("hidden");
    if (app.toastHideTimer) clearTimeout(app.toastHideTimer);
    app.toastHideTimer = setTimeout(() => el.qzToast.classList.add("hidden"), 3200);
  }

  function showView(viewName) {
    el.viewSetup.classList.toggle("hidden", viewName !== "setup");
    el.viewPhoneJoin.classList.toggle("hidden", viewName !== "phone_join");
    el.viewHostLobby.classList.toggle("hidden", viewName !== "host_lobby");
    el.viewPhoneWait.classList.toggle("hidden", viewName !== "phone_wait");
    el.viewGame.classList.toggle("hidden", viewName !== "game");
    el.viewResults.classList.toggle("hidden", viewName !== "results");

    const activeGm = app.roomState?.settings?.gamemode || app.settings.gamemode;
    const isBwGame = activeGm === "bezzerwizzer";
    const isFtGame = activeGm === "fritekst";
    const isHostRole = (app.role === "host" || app.role === "host_player" || app.role === "solo");
    const isPhoneView = (app.role === "player" && !isFtGame && (viewName === "game" || viewName === "phone_wait"));

    const showBoardBar = (viewName === "game" && !isBwGame && (isHostRole || isFtGame));
    document.body.classList.toggle("is-phone-mode", isPhoneView);
    el.scoreboardBar.classList.toggle("hidden", !showBoardBar);
    el.headerLiveMeta.classList.toggle("hidden", viewName === "setup" || viewName === "phone_join" || isPhoneView);
    el.btnBackToSetup.classList.toggle("hidden", !isHostRole || viewName === "setup" || viewName === "phone_join");
  }

  function getSelectedSubjectObj() {
    return app.subjects.find((s) => s.id === app.settings.subject) || app.subjects.find((s) => s.ready) || null;
  }

  // -------------------------------------------------------------------------
  // SETUP UI
  // -------------------------------------------------------------------------
  function renderSubjects() {
    if (!el.subjectGrid) return;
    el.subjectGrid.innerHTML = app.subjects.map((s) => {
      const isSelected = s.id === app.settings.subject;
      return `
        <button type="button" class="qz-choice-pill ${isSelected ? "active" : ""}" data-subject-id="${esc(s.id)}" ${s.ready ? "" : "disabled"}>
          ${esc(s.name)}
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
        <button type="button" class="qz-cat-chip ${isSel ? "selected" : ""}" data-cat-id="${esc(c.id)}">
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

  function syncSettingsUI() {
    const gm = app.settings.gamemode;
    const isJp = gm === "jeopardy";
    const isBw = gm === "bezzerwizzer";
    const isFt = gm === "fritekst";
    const isHostType = app.playType === "host";

    el.modeCardJeopardy.classList.toggle("active", isJp);
    el.modeCardBezzerwizzer.classList.toggle("active", isBw);
    el.modeCardFritekst?.classList.toggle("active", isFt);

    el.jeopardySettingsGroup.classList.toggle("hidden", !isJp);
    el.bezzerwizzerSettingsGroup.classList.toggle("hidden", !isBw);
    el.fritekstSettingsGroup?.classList.toggle("hidden", !isFt);

    el.screenTypeBlock?.classList.toggle("hidden", isFt);
    el.hostNameBlock?.classList.toggle("hidden", !isFt);
    if (isFt && el.inputHostPlayerName && !el.inputHostPlayerName.value) {
      el.inputHostPlayerName.value = localStorage.getItem("spillhjornet_player_name") || "";
    }

    el.btnTypeHost.classList.toggle("active", isHostType);
    el.btnTypeSolo.classList.toggle("active", !isHostType);
    if (el.jpAnswerModeWrap) {
      el.jpAnswerModeWrap.classList.toggle("hidden", !isHostType);
    }

    el.setJpBoardSize.value = String(app.settings.boardSize || 5);
    el.setJpTimer.value = String(app.settings.jpTimer ?? 25);
    el.setJpAnswerMode.value = app.settings.answerMode || "all";
    el.setJpNegative.checked = Boolean(app.settings.negativePoints);

    el.setBwTarget.value = String(app.settings.targetScore || 20);
    el.setBwTimer.value = String(app.settings.bwTimer ?? 30);
    el.setBwChips.checked = Boolean(app.settings.useChips);

    if (el.setFtRounds) el.setFtRounds.value = String(app.settings.essayRounds || 3);
    if (el.setFtDifficulty) el.setFtDifficulty.value = app.settings.difficulty || "medium";
    if (el.setFtTimer) el.setFtTimer.value = String(app.settings.ftTimer ?? 120);

    el.btnStartQuiz.disabled = false;
    if (isFt) {
      el.btnStartQuiz.textContent = (app.roomCode && app.hostToken) ? "Lagre og tilbake" : "Opprett PC-rom";
    } else {
      el.btnStartQuiz.textContent = isHostType
        ? (app.roomCode && app.role === "host" ? "Lagre og tilbake" : "Opprett rom")
        : "Start";
    }
  }

  function modeDisplayName(gm) {
    if (gm === "bezzerwizzer") return "Bezzerwizzer";
    if (gm === "fritekst") return "Fritekst (KI)";
    return "Jeopardy";
  }

  // -------------------------------------------------------------------------
  // HOST LOBBY & PHONE WAITING
  // -------------------------------------------------------------------------
  function renderHostLobby(state) {
    const subj = state.subjectInfo;
    const gmName = modeDisplayName(state.settings.gamemode);
    el.hostLobbyCode.textContent = state.roomCode || "----";
    el.hostLobbyTitle.textContent = `${subj ? subj.name : state.settings.subject} – ${gmName}`;
    el.hostJoinUrlText.textContent = app.joinUrl || `${window.location.origin}/quiz/?join=${state.roomCode}`;

    if (app.qrSvg && el.hostQrContainer.innerHTML !== app.qrSvg) {
      el.hostQrContainer.innerHTML = app.qrSvg;
    }

    const players = state.players || [];
    el.hostPlayerCount.textContent = String(players.length);

    if (!players.length) {
      el.hostPlayersGrid.innerHTML = `<p class="qz-empty-players">Venter på spillere...</p>`;
      el.btnHostStartGame.disabled = true;
      el.btnHostStartGame.textContent = "Start";
    } else {
      el.hostPlayersGrid.innerHTML = players.map((p) => {
        const isMe = app.playerId && p.id === app.playerId;
        return `
          <span class="qz-lobby-player-pill">
            <span class="qz-score-dot" style="background: ${esc(p.color || "#38bdf8")};"></span>
            <span>${esc(p.name)}${isMe ? " (Deg)" : ""}</span>
            ${!isMe ? `<button type="button" class="qz-kick-btn" data-kick-pid="${esc(p.id)}" title="Fjern">&times;</button>` : ""}
          </span>
        `;
      }).join("");

      el.hostPlayersGrid.querySelectorAll("[data-kick-pid]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          try {
            const resp = await fetch("/api/quiz/kick", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                roomCode: app.roomCode,
                hostToken: app.hostToken,
                playerId: app.playerId || "",
                targetPlayerId: btn.dataset.kickPid,
              }),
            });
            const data = await resp.json();
            if (data.ok && data.state) applyRoomState(data.state);
          } catch (_) {}
        });
      });

      el.btnHostStartGame.disabled = false;
      el.btnHostStartGame.textContent = `Start (${players.length})`;
    }
  }

  function renderPhoneWait(state) {
    const me = state.me || (state.players || []).find((p) => p.id === app.playerId);
    const subj = state.subjectInfo;
    const gmName = modeDisplayName(state.settings.gamemode);

    el.phoneWaitRoomBadge.textContent = state.roomCode;
    if (me) {
      el.phoneWaitIdentity.innerHTML = `
        <span class="qz-score-dot" style="background:${esc(me.color || "#38bdf8")};"></span>
        <span>${esc(me.name)}</span>
      `;
    }
    el.phoneWaitInfo.textContent = `${subj ? subj.name : state.settings.subject} • ${gmName} – venter på start`;
    el.phoneWaitRoster.innerHTML = (state.players || []).map((p) => `
      <span class="qz-delta-pill">${esc(p.name)}</span>
    `).join("");
  }

  // -------------------------------------------------------------------------
  // SCOREBOARD, HEADER & RESULTS
  // -------------------------------------------------------------------------
  function renderScoreboard(state) {
    if (!el.scoreboardBar || !state) return;
    const players = state.players || [];
    const g = state.game || {};
    const activePid = g.gamemode === "jeopardy" ? g.pickerId : g.activePlayerId;

    el.scoreboardBar.innerHTML = players.map((p) => {
      const isAct = p.id === activePid && g.phase !== "finished";
      let extra = "";
      if (g.gamemode === "bezzerwizzer" && g.useChips && players.length > 1) {
        const bwLeft = (g.bwChips && g.bwChips[p.id]) ?? 0;
        const zwLeft = (g.zwapChips && g.zwapChips[p.id]) ?? 0;
        extra = `<span class="qz-score-sub">B:${bwLeft} Z:${zwLeft}</span>`;
      }
      return `
        <div class="qz-score-chip ${isAct ? "is-active" : ""}">
          <div class="qz-score-left">
            <span class="qz-score-dot" style="background: ${esc(p.color || "#38bdf8")};"></span>
            <div style="min-width:0;">
              <div class="qz-score-name">${esc(p.name)}</div>
              ${extra}
            </div>
          </div>
          <div class="qz-score-val">${p.score}</div>
        </div>
      `;
    }).join("");
  }

  function updateHeaderPills(state) {
    if (!state) return;
    const subj = state.subjectInfo;
    el.pillSubject.textContent = subj ? subj.name : state.settings.subject;
    el.pillMode.textContent = modeDisplayName(state.settings.gamemode);
    if (!state.isLocal && state.roomCode) {
      el.pillRoomCode.textContent = state.roomCode;
      el.pillRoomCode.classList.remove("hidden");
    } else {
      el.pillRoomCode.classList.add("hidden");
    }
  }

  function renderResults(state) {
    const lb = state.leaderboard || state.players || [];
    const winner = lb[0];
    const isSolo = state.role === "solo";

    if (isSolo && winner) {
      const pct = winner.answeredCount > 0 ? Math.round((winner.correctCount / winner.answeredCount) * 100) : 0;
      el.resultsHeadline.textContent = `${winner.score} poeng`;
      el.resultsSubline.textContent = `${winner.correctCount} av ${winner.answeredCount} riktig (${pct}%)`;
    } else if (winner) {
      el.resultsHeadline.textContent = `${winner.name} vant`;
      el.resultsSubline.textContent = `${winner.score} poeng`;
    }

    el.resultsPodium.innerHTML = lb.map((p, i) => `
      <div class="qz-podium-row ${i === 0 ? "rank-1" : ""}">
        <div class="qz-podium-left">
          <span class="qz-podium-rank">${i + 1}.</span>
          <span class="qz-score-dot" style="background: ${esc(p.color || "#38bdf8")};"></span>
          <strong>${esc(p.name)}</strong>
        </div>
        <span class="qz-podium-score">${p.score} p</span>
      </div>
    `).join("");

    el.btnPlayAgain.classList.toggle("hidden", !state.isHost);
    renderReviewList(state);
  }

  function renderReviewList(state) {
    const history = (state && state.game && state.game.history) || [];
    const onlyWrong = Boolean(el.chkOnlyWrong && el.chkOnlyWrong.checked);
    const checkPid = app.playerId;

    const filtered = history.filter((item) => {
      if (!onlyWrong) return true;
      if (checkPid && item.results && checkPid in item.results) {
        return !item.results[checkPid];
      }
      return Object.values(item.results || {}).some((v) => !v);
    });

    if (!filtered.length) {
      el.reviewList.innerHTML = `<p class="qz-muted">${onlyWrong ? "Ingen feil." : "Ingen spørsmål."}</p>`;
      return;
    }

    el.reviewList.innerHTML = filtered.map((item, idx) => {
      const myRight = (checkPid && item.results && checkPid in item.results) ? item.results[checkPid] : null;
      const cls = myRight === true ? "is-right" : (myRight === false ? "is-wrong" : "");
      return `
        <div class="qz-review-item ${cls}">
          <div style="display:flex; justify-content:space-between; font-size:0.74rem; color:#64748b; font-weight:700;">
            <span>${idx + 1}. ${esc(item.category)}</span>
            <span>${esc(item.source || "")}</span>
          </div>
          <div class="qz-review-q">${esc(item.question)}</div>
          <div class="qz-review-ans">${esc(item.correctAnswer)}</div>
          <p class="qz-review-exp">${esc(item.explanation)}</p>
        </div>
      `;
    }).join("");
  }

  // -------------------------------------------------------------------------
  // SYNC & POLLING
  // -------------------------------------------------------------------------
  function applyRoomState(state) {
    if (!state || !state.ok) return;
    app.roomState = state;
    app.role = state.role;
    updateHeaderPills(state);

    if (app.role === "player" && !state.me) {
      stopPolling();
      clearSession();
      showToast("Fjernet fra rommet.");
      showView("setup");
      return;
    }

    const evt = state.game && state.game.lastEvent;
    if (evt && evt !== app.lastToastText) {
      app.lastToastText = evt;
      showToast(evt);
    }

    if (state.status === "lobby") {
      if (window.JeopardyMode) window.JeopardyMode.reset();
      if (window.BezzerwizzerMode) window.BezzerwizzerMode.reset();
      if (window.FritekstMode) window.FritekstMode.reset();
      if (app.role === "host" || app.role === "host_player") {
        renderHostLobby(state);
        showView("host_lobby");
      } else {
        renderPhoneWait(state);
        showView("phone_wait");
      }
      return;
    }

    if (state.status === "playing") {
      showView("game");
      const gm = state.game && state.game.gamemode;
      if (app.role === "host" || app.role === "host_player" || app.role === "solo" || gm === "fritekst") {
        renderScoreboard(state);
      }
      const ctx = { state, myPlayerId: app.playerId, sendAction };
      if (gm === "fritekst" && window.FritekstMode) {
        window.FritekstMode.render(el.gamemodeMount, ctx);
      } else if (gm === "bezzerwizzer" && window.BezzerwizzerMode) {
        window.BezzerwizzerMode.render(el.gamemodeMount, ctx);
      } else if (window.JeopardyMode) {
        window.JeopardyMode.render(el.gamemodeMount, ctx);
      }
      return;
    }

    if (state.status === "finished") {
      showView("results");
      renderResults(state);
    }
  }

  async function sendAction(action, payload = {}) {
    if (!app.roomCode) return;
    try {
      const resp = await fetch("/api/quiz/action", {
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
        if (data.error) showToast(data.error);
        return;
      }
      if (data.state) applyRoomState(data.state);
    } catch (_) {}
  }

  function startPolling() {
    stopPolling();
    async function poll() {
      if (!app.roomCode) return;
      try {
        const qs = new URLSearchParams({ room: app.roomCode });
        if (app.playerId) qs.set("player", app.playerId);
        if (app.hostToken) qs.set("hostToken", app.hostToken);
        const resp = await fetch(`/api/quiz/state?${qs.toString()}`);
        if (resp.status === 404) {
          stopPolling();
          clearSession();
          showView("setup");
          syncSettingsUI();
          return;
        }
        const data = await resp.json();
        if (data.ok) applyRoomState(data);
      } catch (_) {}
      app.pollTimer = setTimeout(poll, 650);
    }
    poll();
  }

  function stopPolling() {
    if (app.pollTimer) {
      clearTimeout(app.pollTimer);
      app.pollTimer = null;
    }
  }

  function clearSession() {
    app.roomCode = null;
    app.playerId = null;
    app.hostToken = null;
    app.role = null;
    app.roomState = null;
    app.qrSvg = "";
    app.joinUrl = "";
  }

  async function joinRoomFromPhone(rawCode, rawName, btnEl) {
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
      const resp = await fetch("/api/quiz/join", {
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
      app.role = "player";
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

  function bindEvents() {
    // Tabs
    el.tabCreate?.addEventListener("click", () => {
      el.tabCreate.classList.add("active");
      el.tabJoin.classList.remove("active");
      el.panelCreate.classList.remove("hidden");
      el.panelJoin.classList.add("hidden");
    });
    el.tabJoin?.addEventListener("click", () => {
      el.tabJoin.classList.add("active");
      el.tabCreate.classList.remove("active");
      el.panelJoin.classList.remove("hidden");
      el.panelCreate.classList.add("hidden");
      el.inputQuickCode?.focus();
    });

    [el.inputQuickCode, el.inputPhoneCode].forEach((inp) => {
      inp?.addEventListener("input", () => {
        inp.value = inp.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
      });
    });

    el.formQuickJoin?.addEventListener("submit", (e) => {
      e.preventDefault();
      joinRoomFromPhone(el.inputQuickCode.value, el.inputQuickName.value, el.btnQuickJoin);
    });
    el.formPhoneJoin?.addEventListener("submit", (e) => {
      e.preventDefault();
      joinRoomFromPhone(el.inputPhoneCode.value, el.inputPhoneName.value, el.btnPhoneJoinSubmit);
    });
    el.btnSwitchToSetup?.addEventListener("click", () => {
      history.replaceState(null, "", "/quiz/");
      showView("setup");
      syncSettingsUI();
    });

    [el.modeCardJeopardy, el.modeCardBezzerwizzer, el.modeCardFritekst].forEach((card) => {
      card?.addEventListener("click", () => {
        const gm = card.dataset.gamemode;
        app.settings.gamemode = gm;
        if (gm === "fritekst") app.settings.timer = app.settings.ftTimer;
        else if (gm === "bezzerwizzer") app.settings.timer = app.settings.bwTimer;
        else app.settings.timer = app.settings.jpTimer;
        syncSettingsUI();
      });
    });

    el.btnTypeHost?.addEventListener("click", () => { app.playType = "host"; syncSettingsUI(); });
    el.btnTypeSolo?.addEventListener("click", () => { app.playType = "solo"; syncSettingsUI(); });

    el.btnToggleAllCats?.addEventListener("click", () => {
      const subj = getSelectedSubjectObj();
      if (!subj) return;
      app.settings.categories = (subj.categories || []).map((c) => c.id);
      renderCategoryChips();
    });

    el.setJpBoardSize?.addEventListener("change", () => { app.settings.boardSize = parseInt(el.setJpBoardSize.value, 10) || 5; });
    el.setJpTimer?.addEventListener("change", () => {
      const v = parseInt(el.setJpTimer.value, 10);
      app.settings.jpTimer = Number.isFinite(v) ? v : 25;
      app.settings.timer = app.settings.jpTimer;
    });
    el.setJpAnswerMode?.addEventListener("change", () => { app.settings.answerMode = el.setJpAnswerMode.value; });
    el.setJpNegative?.addEventListener("change", () => { app.settings.negativePoints = el.setJpNegative.checked; });
    el.setBwTarget?.addEventListener("change", () => { app.settings.targetScore = parseInt(el.setBwTarget.value, 10) || 20; });
    el.setBwTimer?.addEventListener("change", () => {
      const v = parseInt(el.setBwTimer.value, 10);
      app.settings.bwTimer = Number.isFinite(v) ? v : 30;
      app.settings.timer = app.settings.bwTimer;
    });
    el.setBwChips?.addEventListener("change", () => { app.settings.useChips = el.setBwChips.checked; });
    el.setFtRounds?.addEventListener("change", () => { app.settings.essayRounds = parseInt(el.setFtRounds.value, 10) || 3; });
    el.setFtDifficulty?.addEventListener("change", () => { app.settings.difficulty = el.setFtDifficulty.value || "medium"; });
    el.setFtTimer?.addEventListener("change", () => {
      const v = parseInt(el.setFtTimer.value, 10);
      app.settings.ftTimer = Number.isFinite(v) ? v : 120;
      app.settings.timer = app.settings.ftTimer;
    });

    el.btnCopyJoinLink?.addEventListener("click", async () => {
      const url = el.hostJoinUrlText?.textContent?.trim();
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
        showToast("Lenke kopiert");
      } catch (_) {
        showToast(url);
      }
    });

    el.btnStartQuiz?.addEventListener("click", async () => {
      const gm = app.settings.gamemode;
      if (gm === "fritekst") {
        const v = parseInt(el.setFtTimer?.value || "120", 10);
        app.settings.timer = Number.isFinite(v) ? v : 120;
      } else if (gm === "bezzerwizzer") {
        const v = parseInt(el.setBwTimer?.value || "30", 10);
        app.settings.timer = Number.isFinite(v) ? v : 30;
      } else {
        const v = parseInt(el.setJpTimer?.value || "25", 10);
        app.settings.timer = Number.isFinite(v) ? v : 25;
      }

      const isFt = gm === "fritekst";
      let hostPlayerName = "";
      if (isFt) {
        hostPlayerName = (el.inputHostPlayerName?.value || "").trim();
        if (!hostPlayerName) {
          showToast("Skriv inn navnet ditt først.");
          el.inputHostPlayerName?.focus();
          return;
        }
        try { localStorage.setItem("spillhjornet_player_name", hostPlayerName); } catch (_) {}
      }

      el.btnStartQuiz.disabled = true;
      el.btnStartQuiz.textContent = "Starter...";

      try {
        if (isFt || app.playType === "host") {
          if (app.roomCode && app.hostToken && (app.role === "host" || app.role === "host_player")) {
            const resp = await fetch("/api/quiz/update-settings", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                roomCode: app.roomCode,
                hostToken: app.hostToken,
                playerId: app.playerId || "",
                settings: app.settings,
              }),
            });
            const data = await resp.json();
            if (!data.ok) { showToast(data.error || "Feil."); syncSettingsUI(); return; }
            applyRoomState(data.state);
            startPolling();
            return;
          }

          const resp = await fetch("/api/quiz/create-host", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              settings: app.settings,
              origin: window.location.origin,
              joinAsPlayer: isFt,
              playerName: hostPlayerName,
            }),
          });
          const data = await resp.json();
          if (!data.ok) { showToast(data.error || "Kunne ikke opprette rom."); syncSettingsUI(); return; }
          app.roomCode = data.roomCode;
          app.hostToken = data.hostToken;
          app.playerId = data.playerId || null;
          app.role = data.playerId ? "host_player" : "host";
          app.qrSvg = data.qrSvg || "";
          app.joinUrl = data.joinUrl || "";
          applyRoomState(data.state);
          startPolling();
        } else {
          const savedName = localStorage.getItem("spillhjornet_player_name") || "Deg";
          const resp = await fetch("/api/quiz/create-local", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName: savedName, settings: app.settings }),
          });
          const data = await resp.json();
          if (!data.ok) { showToast(data.error || "Kunne ikke starte."); syncSettingsUI(); return; }
          app.roomCode = data.roomCode;
          app.playerId = data.playerId;
          app.hostToken = data.hostToken;
          app.role = "solo";
          if (window.JeopardyMode) window.JeopardyMode.reset();
          if (window.BezzerwizzerMode) window.BezzerwizzerMode.reset();
          if (window.FritekstMode) window.FritekstMode.reset();
          applyRoomState(data.state);
          startPolling();
        }
      } catch (_) {
        showToast("Nettverksfeil.");
        syncSettingsUI();
      }
    });

    el.btnHostEditSettings?.addEventListener("click", () => {
      stopPolling();
      showView("setup");
      syncSettingsUI();
    });

    el.btnHostStartGame?.addEventListener("click", async () => {
      if (!app.roomCode || !app.hostToken) return;
      el.btnHostStartGame.disabled = true;
      try {
        const resp = await fetch("/api/quiz/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ roomCode: app.roomCode, hostToken: app.hostToken, playerId: app.playerId || "" }),
        });
        const data = await resp.json();
        if (!data.ok) { showToast(data.error || "Feil."); el.btnHostStartGame.disabled = false; return; }
        if (window.JeopardyMode) window.JeopardyMode.reset();
        if (window.BezzerwizzerMode) window.BezzerwizzerMode.reset();
        if (window.FritekstMode) window.FritekstMode.reset();
        applyRoomState(data.state);
      } catch (_) {
        el.btnHostStartGame.disabled = false;
      }
    });

    el.btnPhoneLeave?.addEventListener("click", async () => {
      if (app.roomCode && app.playerId) {
        try {
          await fetch("/api/quiz/leave", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ roomCode: app.roomCode, playerId: app.playerId }),
          });
        } catch (_) {}
      }
      stopPolling();
      clearSession();
      showView("setup");
      syncSettingsUI();
    });

    el.btnBackToSetup?.addEventListener("click", () => {
      if ((app.role === "host" || app.role === "host_player") && app.roomCode && app.roomState?.status === "playing") {
        sendAction("play_again", {});
      } else {
        stopPolling();
        if (app.role !== "host" && app.role !== "host_player") clearSession();
        showView("setup");
        syncSettingsUI();
      }
    });

    el.btnPlayAgain?.addEventListener("click", () => {
      if (app.role === "host" && app.roomCode) {
        sendAction("play_again", {});
      } else {
        stopPolling();
        clearSession();
        showView("setup");
        syncSettingsUI();
      }
    });

    el.chkOnlyWrong?.addEventListener("change", () => {
      if (app.roomState) renderReviewList(app.roomState);
    });
  }

  async function init() {
    bindEvents();

    const savedName = localStorage.getItem("spillhjornet_player_name") || "";
    if (savedName) {
      if (el.inputQuickName) el.inputQuickName.value = savedName;
      if (el.inputPhoneName) el.inputPhoneName.value = savedName;
    }

    try {
      const resp = await fetch("/api/quiz/subjects");
      const data = await resp.json();
      if (data.ok && Array.isArray(data.subjects)) {
        app.subjects = data.subjects;
        const defaultSubj = app.subjects.find((s) => s.id === "EXPHIL" && s.ready) || app.subjects.find((s) => s.ready);
        if (defaultSubj) {
          app.settings.subject = defaultSubj.id;
          app.settings.categories = (defaultSubj.categories || []).map((c) => c.id);
        }
      }
    } catch (_) {}

    renderSubjects();
    renderCategoryChips();
    syncSettingsUI();

    const params = new URLSearchParams(window.location.search);
    const joinParam = (params.get("join") || params.get("code") || params.get("room") || "")
      .trim().toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);

    if (joinParam && joinParam.length === 4) {
      el.inputPhoneCode.value = joinParam;
      showView("phone_join");
      if (el.inputPhoneName) el.inputPhoneName.focus();
    } else {
      showView("setup");
    }
  }

  init();
})();
