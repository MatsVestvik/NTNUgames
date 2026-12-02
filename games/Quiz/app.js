/**
 * NTNU Games – Fagquiz Core Application
 * Manages Setup/Settings, Solo/Local Pass-and-Play, Party Lounge Multi-Device Sync,
 * Gamemode Dispatch (Jeopardy & Bezzerwizzer), Scoreboard, and Study Review.
 */
(function () {
  "use strict";

  function esc(str) {
    return String(str || "").replace(/[&<>"']/g, (m) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
    }[m]));
  }

  const el = {
    btnHeaderBack: document.getElementById("btnHeaderBack"),
    backBtnText: document.getElementById("backBtnText"),
    headerSubtitle: document.getElementById("headerSubtitle"),
    headerLiveMeta: document.getElementById("headerLiveMeta"),
    pillSubject: document.getElementById("pillSubject"),
    pillMode: document.getElementById("pillMode"),
    pillRoomCode: document.getElementById("pillRoomCode"),
    btnBackToSetup: document.getElementById("btnBackToSetup"),

    scoreboardBar: document.getElementById("scoreboardBar"),
    qzToast: document.getElementById("qzToast"),

    viewSetup: document.getElementById("viewSetup"),
    viewGame: document.getElementById("viewGame"),
    viewResults: document.getElementById("viewResults"),
    gamemodeMount: document.getElementById("gamemodeMount"),

    setupContextBadge: document.getElementById("setupContextBadge"),
    setupPartyBadge: document.getElementById("setupPartyBadge"),
    setupPartyRoster: document.getElementById("setupPartyRoster"),
    setupPlayerCount: document.getElementById("setupPlayerCount"),
    setupRosterChips: document.getElementById("setupRosterChips"),
    setupGuestNote: document.getElementById("setupGuestNote"),
    setupHubPartyHint: document.getElementById("setupHubPartyHint"),

    subjectGrid: document.getElementById("subjectGrid"),
    modeCardJeopardy: document.getElementById("modeCardJeopardy"),
    modeCardBezzerwizzer: document.getElementById("modeCardBezzerwizzer"),

    localPlaySection: document.getElementById("localPlaySection"),
    btnTypeSolo: document.getElementById("btnTypeSolo"),
    btnTypeLocal: document.getElementById("btnTypeLocal"),
    localPlayersEditor: document.getElementById("localPlayersEditor"),
    btnRemoveLocalPlayer: document.getElementById("btnRemoveLocalPlayer"),
    btnAddLocalPlayer: document.getElementById("btnAddLocalPlayer"),
    localPlayerCountLabel: document.getElementById("localPlayerCountLabel"),
    localPlayerInputs: document.getElementById("localPlayerInputs"),

    btnToggleAllCats: document.getElementById("btnToggleAllCats"),
    categoryChips: document.getElementById("categoryChips"),

    jeopardySettingsGroup: document.getElementById("jeopardySettingsGroup"),
    bezzerwizzerSettingsGroup: document.getElementById("bezzerwizzerSettingsGroup"),
    jpAnswerModeWrap: document.getElementById("jpAnswerModeWrap"),

    setJpBoardSize: document.getElementById("setJpBoardSize"),
    setJpTimer: document.getElementById("setJpTimer"),
    setJpAnswerMode: document.getElementById("setJpAnswerMode"),
    setJpNegative: document.getElementById("setJpNegative"),
    setJpDailyDouble: document.getElementById("setJpDailyDouble"),
    setJpFinal: document.getElementById("setJpFinal"),

    setBwRounds: document.getElementById("setBwRounds"),
    setBwTimer: document.getElementById("setBwTimer"),
    setBwChips: document.getElementById("setBwChips"),

    btnStartQuiz: document.getElementById("btnStartQuiz"),

    resultsHeadline: document.getElementById("resultsHeadline"),
    resultsSubline: document.getElementById("resultsSubline"),
    resultsPodium: document.getElementById("resultsPodium"),
    btnPlayAgain: document.getElementById("btnPlayAgain"),
    btnResultsExit: document.getElementById("btnResultsExit"),
    chkOnlyWrong: document.getElementById("chkOnlyWrong"),
    reviewList: document.getElementById("reviewList"),
  };

  // App State
  const app = {
    subjects: [],
    isPartyMode: false,
    roomCode: null,
    playerId: null,
    isHost: true,
    playType: "solo", // solo | local
    localNames: ["Spiller 1", "Spiller 2"],
    settings: {
      subject: "EXPHIL",
      gamemode: "jeopardy",
      categories: [],
      boardSize: 5,
      timer: 25,
      negativePoints: false,
      dailyDoubles: true,
      finalJeopardy: true,
      answerMode: "all",
      rounds: 3,
      useChips: true,
    },
    roomState: null,
    pollTimer: null,
    lastToastText: "",
    toastHideTimer: null,
    lastView: "setup",
  };

  function showToast(msg) {
    if (!msg || !el.qzToast) return;
    el.qzToast.textContent = msg;
    el.qzToast.classList.remove("hidden");
    if (app.toastHideTimer) clearTimeout(app.toastHideTimer);
    app.toastHideTimer = setTimeout(() => {
      el.qzToast.classList.add("hidden");
    }, 3600);
  }

  function showView(viewName) {
    app.lastView = viewName;
    el.viewSetup.classList.toggle("hidden", viewName !== "setup");
    el.viewGame.classList.toggle("hidden", viewName !== "game");
    el.viewResults.classList.toggle("hidden", viewName !== "results");
    el.scoreboardBar.classList.toggle("hidden", viewName !== "game");
    el.headerLiveMeta.classList.toggle("hidden", viewName === "setup");
    el.btnBackToSetup.classList.toggle("hidden", viewName === "setup" || !app.isHost);
  }

  // -------------------------------------------------------------------------
  // SETUP / SETTINGS UI
  // -------------------------------------------------------------------------
  function getSelectedSubjectObj() {
    return app.subjects.find((s) => s.id === app.settings.subject) || app.subjects.find((s) => s.ready) || null;
  }

  function renderSubjects() {
    if (!el.subjectGrid) return;
    el.subjectGrid.innerHTML = app.subjects.map((s) => {
      const isSelected = s.id === app.settings.subject;
      const disabledCls = s.ready ? "" : "is-disabled";
      const statusText = s.ready ? `${s.questionCount} spørsmål` : "Kommer snart";
      return `
        <button type="button" class="qz-subject-card ${isSelected ? "active" : ""} ${disabledCls}" data-subject-id="${esc(s.id)}" ${s.ready ? "" : "disabled"}>
          <div class="qz-subject-top">
            <span class="qz-subject-code">${esc(s.icon)} ${esc(s.code)}</span>
            <span class="qz-subject-status">${esc(statusText)}</span>
          </div>
          <div class="qz-subject-name">${esc(s.name)}</div>
          <div class="qz-subject-full">${esc(s.fullName)}</div>
        </button>
      `;
    }).join("");

    el.subjectGrid.querySelectorAll("[data-subject-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (app.isPartyMode && !app.isHost) return;
        const sid = btn.dataset.subjectId;
        const subj = app.subjects.find((s) => s.id === sid && s.ready);
        if (!subj) return;
        app.settings.subject = sid;
        app.settings.categories = (subj.categories || []).map((c) => c.id);
        renderSubjects();
        renderCategoryChips();
        syncHostSettings();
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
        <button type="button" class="qz-cat-chip ${isSel ? "selected" : ""}" style="--cat-color: ${esc(c.color || "#38bdf8")}" data-cat-id="${esc(c.id)}">
          <span>${esc(c.icon || "📘")} ${esc(c.name)}</span>
          <small>${esc(c.module || "")}</small>
        </button>
      `;
    }).join("");

    el.categoryChips.querySelectorAll("[data-cat-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (app.isPartyMode && !app.isHost) return;
        const cid = btn.dataset.catId;
        const idx = app.settings.categories.indexOf(cid);
        if (idx >= 0) {
          if (app.settings.categories.length <= 1) {
            showToast("Du må velge minst én pensumkategori.");
            return;
          }
          app.settings.categories.splice(idx, 1);
        } else {
          app.settings.categories.push(cid);
        }
        renderCategoryChips();
        syncHostSettings();
      });
    });
  }

  function renderLocalPlayerInputs() {
    if (!el.localPlayerInputs) return;
    el.localPlayerCountLabel.textContent = String(app.localNames.length);
    el.localPlayerInputs.innerHTML = app.localNames.map((name, i) => `
      <input type="text" class="qz-local-name-input" data-local-idx="${i}" maxlength="18" value="${esc(name)}" placeholder="Spiller ${i + 1}" />
    `).join("");

    el.localPlayerInputs.querySelectorAll("[data-local-idx]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const i = parseInt(inp.dataset.localIdx, 10);
        app.localNames[i] = inp.value;
      });
    });
  }

  function syncSettingsUI() {
    const isJp = app.settings.gamemode === "jeopardy";
    el.modeCardJeopardy.classList.toggle("active", isJp);
    el.modeCardBezzerwizzer.classList.toggle("active", !isJp);
    el.jeopardySettingsGroup.classList.toggle("hidden", !isJp);
    el.bezzerwizzerSettingsGroup.classList.toggle("hidden", isJp);

    const isMulti = app.isPartyMode ? ((app.roomState?.players?.length || 1) > 1) : (app.playType === "local");
    if (el.jpAnswerModeWrap) {
      el.jpAnswerModeWrap.classList.toggle("hidden", !isMulti);
    }

    el.setJpBoardSize.value = String(app.settings.boardSize || 5);
    el.setJpTimer.value = String(app.settings.timer ?? 25);
    el.setJpAnswerMode.value = app.settings.answerMode || "all";
    el.setJpNegative.checked = Boolean(app.settings.negativePoints);
    el.setJpDailyDouble.checked = Boolean(app.settings.dailyDoubles);
    el.setJpFinal.checked = Boolean(app.settings.finalJeopardy);

    el.setBwRounds.value = String(app.settings.rounds || 3);
    el.setBwTimer.value = String(app.settings.timer ?? 30);
    el.setBwChips.checked = Boolean(app.settings.useChips);

    el.btnStartQuiz.textContent = app.isPartyMode && !app.isHost
      ? "Venter på at verten starter…"
      : `Start ${isJp ? "Jeopardy" : "Bezzerwizzer"} →`;
    el.btnStartQuiz.disabled = app.isPartyMode && !app.isHost;
  }

  let settingsSyncTimer = null;
  function syncHostSettings() {
    if (!app.isPartyMode || !app.isHost || !app.roomCode) return;
    if (settingsSyncTimer) clearTimeout(settingsSyncTimer);
    settingsSyncTimer = setTimeout(async () => {
      try {
        await fetch("/api/quiz/update-settings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            roomCode: app.roomCode,
            playerId: app.playerId,
            settings: app.settings,
          }),
        });
      } catch (_) {}
    }, 120);
  }

  // -------------------------------------------------------------------------
  // SCOREBOARD & HEADER META
  // -------------------------------------------------------------------------
  function renderScoreboard(state) {
    if (!el.scoreboardBar || !state) return;
    const players = state.players || [];
    const g = state.game || {};
    const activePid = g.gamemode === "jeopardy" ? g.pickerId : g.activePlayerId;

    el.scoreboardBar.innerHTML = players.map((p) => {
      const isAct = p.id === activePid && g.phase !== "finished";
      const isMe = !state.isLocal && p.id === app.playerId;
      let extra = "";
      if (g.gamemode === "bezzerwizzer" && g.useChips && players.length > 1) {
        const bwLeft = (g.bwChips && g.bwChips[p.id]) ?? 0;
        const zwLeft = (g.zwapChips && g.zwapChips[p.id]) ?? 0;
        extra = `<span class="qz-score-sub">⚡${bwLeft} • 🔄${zwLeft}</span>`;
      } else if (p.answeredCount > 0) {
        extra = `<span class="qz-score-sub">${p.correctCount}/${p.answeredCount} rett</span>`;
      }
      return `
        <div class="qz-score-chip ${isAct ? "is-active" : ""} ${isMe ? "is-me" : ""}">
          <div class="qz-score-left">
            <span class="qz-score-dot" style="background: ${esc(p.color || "#38bdf8")};"></span>
            <div style="min-width:0;">
              <div class="qz-score-name">${esc(p.name)}${isMe ? " (Deg)" : ""}</div>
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
    el.pillSubject.textContent = subj ? `${subj.icon} ${subj.code} ${subj.name}` : state.settings.subject;
    el.pillMode.textContent = state.settings.gamemode === "bezzerwizzer" ? "⚡ Bezzerwizzer" : "🎯 Jeopardy";
    if (state.isPartyRoom && state.roomCode) {
      el.pillRoomCode.textContent = `ROM: ${state.roomCode}`;
      el.pillRoomCode.classList.remove("hidden");
    } else {
      el.pillRoomCode.classList.add("hidden");
    }
  }

  // -------------------------------------------------------------------------
  // RESULTS & EXPHIL STUDY FASIT REVIEW
  // -------------------------------------------------------------------------
  function renderResults(state) {
    const lb = state.leaderboard || state.players || [];
    const winner = lb[0];
    const isSolo = lb.length === 1;

    if (isSolo && winner) {
      const pct = winner.answeredCount > 0 ? Math.round((winner.correctCount / winner.answeredCount) * 100) : 0;
      el.resultsHeadline.textContent = `${winner.score} poeng (${pct}% riktig)`;
      el.resultsSubline.textContent = `Du svarte riktig på ${winner.correctCount} av ${winner.answeredCount} Exphil-spørsmål!`;
    } else if (winner) {
      el.resultsHeadline.textContent = `🏆 ${winner.name} vant!`;
      el.resultsSubline.textContent = `Førsteplass med ${winner.score} poeng i ${state.subjectInfo?.name || "Exphil"}.`;
    }

    el.resultsPodium.innerHTML = lb.map((p, i) => {
      const rank = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `#${i + 1}`;
      const acc = p.answeredCount > 0 ? ` (${p.correctCount}/${p.answeredCount} rett)` : "";
      return `
        <div class="qz-podium-row ${i === 0 ? "rank-1" : ""}">
          <div class="qz-podium-left">
            <span class="qz-podium-rank">${rank}</span>
            <span class="qz-score-dot" style="background: ${esc(p.color || "#38bdf8")};"></span>
            <strong>${esc(p.name)}</strong>
            <span style="font-size: 0.8rem; color: #94a3b8;">${esc(acc)}</span>
          </div>
          <span class="qz-podium-score">${p.score} p</span>
        </div>
      `;
    }).join("");

    el.btnPlayAgain.classList.toggle("hidden", !app.isHost);
    if (app.isPartyMode) {
      el.btnResultsExit.textContent = "Tilbake til Party Lounge";
      el.btnResultsExit.href = `/party/?room=${encodeURIComponent(app.roomCode)}&player=${encodeURIComponent(app.playerId || "")}`;
    } else {
      el.btnResultsExit.textContent = "Tilbake til Hub";
      el.btnResultsExit.href = "/";
    }

    renderReviewList(state);
  }

  function renderReviewList(state) {
    const history = (state && state.game && state.game.history) || [];
    const onlyWrong = Boolean(el.chkOnlyWrong && el.chkOnlyWrong.checked);
    const checkPid = state.isLocal && state.players.length === 1 ? state.players[0].id : app.playerId;

    const filtered = history.filter((item) => {
      if (!onlyWrong) return true;
      if (item.results && checkPid in item.results) {
        return !item.results[checkPid];
      }
      return Object.values(item.results || {}).some((v) => !v);
    });

    if (!filtered.length) {
      el.reviewList.innerHTML = `<p style="color: #94a3b8; font-size: 0.9rem;">${onlyWrong ? "Ingen feil å vise – råbra jobba! 🎉" : "Ingen spørsmål registrert."}</p>`;
      return;
    }

    el.reviewList.innerHTML = filtered.map((item, idx) => {
      const myRight = item.results && (checkPid in item.results) ? item.results[checkPid] : null;
      const cls = myRight === true ? "is-right" : (myRight === false ? "is-wrong" : "");
      return `
        <div class="qz-review-item ${cls}">
          <div style="display:flex; justify-content:space-between; gap:0.5rem; font-size:0.75rem; color:#94a3b8; font-weight:700;">
            <span>#${idx + 1} • ${esc(item.category)} (${esc(item.value)})</span>
            <span>${esc(item.source || "")}</span>
          </div>
          <div class="qz-review-q">${esc(item.question)}</div>
          <div class="qz-review-ans">✓ Riktig svar: ${esc(item.correctAnswer)}</div>
          <p class="qz-review-exp">${esc(item.explanation)}</p>
        </div>
      `;
    }).join("");
  }

  // -------------------------------------------------------------------------
  // SERVER COMMUNICATION & STATE APPLICATION
  // -------------------------------------------------------------------------
  function applyRoomState(state) {
    if (!state || !state.ok) return;
    app.roomState = state;
    app.isHost = Boolean(state.isHost);
    updateHeaderPills(state);

    // Toast new events
    const evt = state.game && state.game.lastEvent;
    if (evt && evt !== app.lastToastText) {
      app.lastToastText = evt;
      showToast(evt);
    }

    if (state.status === "setup") {
      // Sync live settings from host into UI (especially for guests)
      if (!app.isHost || !app.settings.categories.length) {
        app.settings = { ...app.settings, ...(state.settings || {}) };
        renderSubjects();
        renderCategoryChips();
        syncSettingsUI();
      }
      if (app.isPartyMode) {
        el.setupPartyRoster.classList.remove("hidden");
        el.setupPlayerCount.textContent = String((state.players || []).length);
        el.setupRosterChips.innerHTML = (state.players || []).map((p) => `
          <span class="qz-roster-pill">
            <span class="qz-score-dot" style="background: ${esc(p.color || "#38bdf8")};"></span>
            ${esc(p.name)} ${p.isHost ? "👑" : ""}
          </span>
        `).join("");
        el.setupGuestNote.classList.toggle("hidden", app.isHost);
        el.viewSetup.classList.toggle("qz-guest-readonly", !app.isHost);
        syncSettingsUI();
      }
      if (window.JeopardyMode) window.JeopardyMode.reset();
      if (window.BezzerwizzerMode) window.BezzerwizzerMode.reset();
      showView("setup");
      return;
    }

    if (state.status === "playing") {
      showView("game");
      renderScoreboard(state);
      const gm = state.game && state.game.gamemode;
      const ctx = {
        state,
        myPlayerId: app.playerId,
        sendAction,
      };
      if (gm === "bezzerwizzer" && window.BezzerwizzerMode) {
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
          playerId: app.playerId,
          action,
          payload,
        }),
      });
      const data = await resp.json();
      if (!data.ok) {
        if (data.error) showToast(data.error);
        return;
      }
      if (data.state) {
        applyRoomState(data.state);
      }
    } catch (err) {
      console.error("Quiz action error:", err);
    }
  }

  function startPolling() {
    stopPolling();
    async function poll() {
      if (!app.roomCode) return;
      try {
        const url = `/api/quiz/state?room=${encodeURIComponent(app.roomCode)}&player=${encodeURIComponent(app.playerId || "")}`;
        const resp = await fetch(url);
        if (resp.status === 404) {
          stopPolling();
          if (app.isPartyMode) {
            window.location.replace(`/party/?room=${encodeURIComponent(app.roomCode)}&player=${encodeURIComponent(app.playerId || "")}`);
          }
          return;
        }
        const data = await resp.json();
        if (data.ok) {
          applyRoomState(data);
        }
      } catch (_) {}
      app.pollTimer = setTimeout(poll, app.isPartyMode ? 650 : 900);
    }
    poll();
  }

  function stopPolling() {
    if (app.pollTimer) {
      clearTimeout(app.pollTimer);
      app.pollTimer = null;
    }
  }

  // -------------------------------------------------------------------------
  // EVENT LISTENERS
  // -------------------------------------------------------------------------
  function bindEvents() {
    // Gamemode toggle
    [el.modeCardJeopardy, el.modeCardBezzerwizzer].forEach((card) => {
      card?.addEventListener("click", () => {
        if (app.isPartyMode && !app.isHost) return;
        const gm = card.dataset.gamemode;
        app.settings.gamemode = gm;
        app.settings.timer = gm === "bezzerwizzer" ? parseInt(el.setBwTimer.value, 10) : parseInt(el.setJpTimer.value, 10);
        syncSettingsUI();
        syncHostSettings();
      });
    });

    // Solo vs Local Multi
    el.btnTypeSolo?.addEventListener("click", () => {
      app.playType = "solo";
      el.btnTypeSolo.classList.add("active");
      el.btnTypeLocal.classList.remove("active");
      el.localPlayersEditor.classList.add("hidden");
      syncSettingsUI();
    });

    el.btnTypeLocal?.addEventListener("click", () => {
      app.playType = "local";
      el.btnTypeLocal.classList.add("active");
      el.btnTypeSolo.classList.remove("active");
      el.localPlayersEditor.classList.remove("hidden");
      // Default to turn-based with steal for local pass-and-play Jeopardy
      app.settings.answerMode = "turn";
      renderLocalPlayerInputs();
      syncSettingsUI();
    });

    el.btnAddLocalPlayer?.addEventListener("click", () => {
      if (app.localNames.length >= 6) return;
      app.localNames.push(`Spiller ${app.localNames.length + 1}`);
      renderLocalPlayerInputs();
    });

    el.btnRemoveLocalPlayer?.addEventListener("click", () => {
      if (app.localNames.length <= 2) return;
      app.localNames.pop();
      renderLocalPlayerInputs();
    });

    // Select all categories
    el.btnToggleAllCats?.addEventListener("click", () => {
      if (app.isPartyMode && !app.isHost) return;
      const subj = getSelectedSubjectObj();
      if (!subj) return;
      app.settings.categories = (subj.categories || []).map((c) => c.id);
      renderCategoryChips();
      syncHostSettings();
    });

    // Mode-specific controls
    el.setJpBoardSize?.addEventListener("change", () => {
      app.settings.boardSize = parseInt(el.setJpBoardSize.value, 10);
      syncHostSettings();
    });
    el.setJpTimer?.addEventListener("change", () => {
      app.settings.timer = parseInt(el.setJpTimer.value, 10);
      syncHostSettings();
    });
    el.setJpAnswerMode?.addEventListener("change", () => {
      app.settings.answerMode = el.setJpAnswerMode.value;
      syncHostSettings();
    });
    el.setJpNegative?.addEventListener("change", () => {
      app.settings.negativePoints = el.setJpNegative.checked;
      syncHostSettings();
    });
    el.setJpDailyDouble?.addEventListener("change", () => {
      app.settings.dailyDoubles = el.setJpDailyDouble.checked;
      syncHostSettings();
    });
    el.setJpFinal?.addEventListener("change", () => {
      app.settings.finalJeopardy = el.setJpFinal.checked;
      syncHostSettings();
    });
    el.setBwRounds?.addEventListener("change", () => {
      app.settings.rounds = parseInt(el.setBwRounds.value, 10);
      syncHostSettings();
    });
    el.setBwTimer?.addEventListener("change", () => {
      app.settings.timer = parseInt(el.setBwTimer.value, 10);
      syncHostSettings();
    });
    el.setBwChips?.addEventListener("change", () => {
      app.settings.useChips = el.setBwChips.checked;
      syncHostSettings();
    });

    // Start Quiz!
    el.btnStartQuiz?.addEventListener("click", async () => {
      if (app.isPartyMode && !app.isHost) return;
      el.btnStartQuiz.disabled = true;
      el.btnStartQuiz.textContent = "Starter quiz…";

      // Ensure timer matches selected gamemode dropdown
      app.settings.timer = app.settings.gamemode === "bezzerwizzer"
        ? parseInt(el.setBwTimer.value, 10)
        : parseInt(el.setJpTimer.value, 10);

      try {
        if (app.isPartyMode && app.roomCode) {
          const resp = await fetch("/api/quiz/start", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              roomCode: app.roomCode,
              playerId: app.playerId,
              settings: app.settings,
            }),
          });
          const data = await resp.json();
          if (!data.ok) {
            showToast(data.error || "Kunne ikke starte quiz.");
            syncSettingsUI();
            return;
          }
          if (window.JeopardyMode) window.JeopardyMode.reset();
          if (window.BezzerwizzerMode) window.BezzerwizzerMode.reset();
          applyRoomState(data.state);
        } else {
          // Create Local / Solo room on backend
          const savedName = localStorage.getItem("spillhjornet_player_name") || "Deg";
          const players = app.playType === "local"
            ? app.localNames.map((n, i) => ({ name: (n || "").trim() || `Spiller ${i + 1}` }))
            : [{ name: savedName }];

          const resp = await fetch("/api/quiz/create-local", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ players, settings: app.settings }),
          });
          const data = await resp.json();
          if (!data.ok) {
            showToast(data.error || "Kunne ikke opprette økt.");
            syncSettingsUI();
            return;
          }
          app.roomCode = data.roomCode;
          app.playerId = data.playerId;
          app.isHost = true;
          if (window.JeopardyMode) window.JeopardyMode.reset();
          if (window.BezzerwizzerMode) window.BezzerwizzerMode.reset();
          applyRoomState(data.state);
          startPolling();
        }
      } catch (err) {
        console.error(err);
        showToast("Nettverksfeil ved oppstart av quiz.");
        syncSettingsUI();
      }
    });

    // Back to Setup / Play Again
    el.btnBackToSetup?.addEventListener("click", () => {
      if (app.isPartyMode && app.roomCode) {
        if (confirm("Vil du avslutte runden og gå tilbake til innstillinger?")) {
          sendAction("play_again", {});
        }
      } else {
        stopPolling();
        app.roomCode = null;
        showView("setup");
        syncSettingsUI();
      }
    });

    el.btnPlayAgain?.addEventListener("click", () => {
      if (app.isPartyMode && app.roomCode) {
        sendAction("play_again", {});
      } else {
        stopPolling();
        app.roomCode = null;
        showView("setup");
        syncSettingsUI();
      }
    });

    el.chkOnlyWrong?.addEventListener("change", () => {
      if (app.roomState) renderReviewList(app.roomState);
    });
  }

  // -------------------------------------------------------------------------
  // INIT
  // -------------------------------------------------------------------------
  async function init() {
    bindEvents();

    // Load subjects catalog from backend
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
    } catch (err) {
      console.error("Failed to fetch subjects:", err);
    }

    renderSubjects();
    renderCategoryChips();
    renderLocalPlayerInputs();

    // Detect Party Lounge launch (?room=CODE&player=PID)
    const params = new URLSearchParams(window.location.search);
    const roomParam = (params.get("room") || params.get("code") || "").trim().toUpperCase();
    const playerParam = (params.get("player") || params.get("playerId") || sessionStorage.getItem("party_player_id") || "").trim();

    if (roomParam) {
      app.isPartyMode = true;
      app.roomCode = roomParam;
      app.playerId = playerParam;

      el.setupContextBadge.classList.add("hidden");
      el.setupPartyBadge.classList.remove("hidden");
      el.localPlaySection.classList.add("hidden");
      el.setupHubPartyHint.classList.add("hidden");

      if (el.btnHeaderBack) {
        el.btnHeaderBack.href = `/party/?room=${encodeURIComponent(roomParam)}&player=${encodeURIComponent(playerParam)}`;
        el.btnHeaderBack.title = "Tilbake til Party Lounge";
        if (el.backBtnText) el.backBtnText.textContent = "Lounge";
        if (window.PartyBridge && typeof window.PartyBridge.bindLeaveButton === "function") {
          window.PartyBridge.bindLeaveButton(el.btnHeaderBack, {
            roomCode: roomParam,
            playerId: playerParam,
            beforeLeave: () => stopPolling(),
          });
        }
      }

      startPolling();
    } else {
      syncSettingsUI();
      showView("setup");
    }
  }

  init();
})();
