/**
 * NTNU Games – Fagquiz Core Application (Kahoot-style Storskjerm + Mobilkontroller + Solo)
 * No emojis used anywhere.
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

    // Quick join
    formQuickJoin: document.getElementById("formQuickJoin"),
    inputQuickCode: document.getElementById("inputQuickCode"),
    inputQuickName: document.getElementById("inputQuickName"),
    btnQuickJoin: document.getElementById("btnQuickJoin"),

    // Dedicated phone QR join
    formPhoneJoin: document.getElementById("formPhoneJoin"),
    inputPhoneCode: document.getElementById("inputPhoneCode"),
    inputPhoneName: document.getElementById("inputPhoneName"),
    btnPhoneJoinSubmit: document.getElementById("btnPhoneJoinSubmit"),
    btnSwitchToSetup: document.getElementById("btnSwitchToSetup"),

    // Host Lobby with QR
    hostQrContainer: document.getElementById("hostQrContainer"),
    hostLobbyCode: document.getElementById("hostLobbyCode"),
    hostJoinUrlText: document.getElementById("hostJoinUrlText"),
    hostLobbyTitle: document.getElementById("hostLobbyTitle"),
    hostLobbySub: document.getElementById("hostLobbySub"),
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
    btnTypeHost: document.getElementById("btnTypeHost"),
    btnTypeSolo: document.getElementById("btnTypeSolo"),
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

    // Results
    resultsHeadline: document.getElementById("resultsHeadline"),
    resultsSubline: document.getElementById("resultsSubline"),
    resultsPodium: document.getElementById("resultsPodium"),
    btnPlayAgain: document.getElementById("btnPlayAgain"),
    btnResultsExit: document.getElementById("btnResultsExit"),
    chkOnlyWrong: document.getElementById("chkOnlyWrong"),
    reviewList: document.getElementById("reviewList"),
  };

  const app = {
    subjects: [],
    playType: "host", // "host" (Storskjerm + Mobiler) | "solo"
    role: null,       // "host" | "player" | "solo"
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
    el.viewSetup.classList.toggle("hidden", viewName !== "setup");
    el.viewPhoneJoin.classList.toggle("hidden", viewName !== "phone_join");
    el.viewHostLobby.classList.toggle("hidden", viewName !== "host_lobby");
    el.viewPhoneWait.classList.toggle("hidden", viewName !== "phone_wait");
    el.viewGame.classList.toggle("hidden", viewName !== "game");
    el.viewResults.classList.toggle("hidden", viewName !== "results");

    const showBoardBar = (viewName === "game" && (app.role === "host" || app.role === "solo"));
    el.scoreboardBar.classList.toggle("hidden", !showBoardBar);
    el.headerLiveMeta.classList.toggle("hidden", viewName === "setup" || viewName === "phone_join");
    el.btnBackToSetup.classList.toggle("hidden", !(app.role === "host" || app.role === "solo") || viewName === "setup" || viewName === "phone_join");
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
      const disabledCls = s.ready ? "" : "is-disabled";
      const statusText = s.ready ? `${s.questionCount} spørsmål` : "Kommer snart";
      return `
        <button type="button" class="qz-subject-card ${isSelected ? "active" : ""} ${disabledCls}" data-subject-id="${esc(s.id)}" ${s.ready ? "" : "disabled"}>
          <div class="qz-subject-top">
            <span class="qz-subject-code">${esc(s.code)}</span>
            <span class="qz-subject-status">${esc(statusText)}</span>
          </div>
          <div class="qz-subject-name">${esc(s.name)}</div>
          <div class="qz-subject-full">${esc(s.fullName)}</div>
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
        <button type="button" class="qz-cat-chip ${isSel ? "selected" : ""}" style="--cat-color: ${esc(c.color || "#38bdf8")}" data-cat-id="${esc(c.id)}">
          <span>${esc(c.name)}</span>
          <small>${esc(c.module || "")}</small>
        </button>
      `;
    }).join("");

    el.categoryChips.querySelectorAll("[data-cat-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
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
      });
    });
  }

  function syncSettingsUI() {
    const isJp = app.settings.gamemode === "jeopardy";
    const isHostType = app.playType === "host";

    el.modeCardJeopardy.classList.toggle("active", isJp);
    el.modeCardBezzerwizzer.classList.toggle("active", !isJp);
    el.jeopardySettingsGroup.classList.toggle("hidden", !isJp);
    el.bezzerwizzerSettingsGroup.classList.toggle("hidden", isJp);

    el.btnTypeHost.classList.toggle("active", isHostType);
    el.btnTypeSolo.classList.toggle("active", !isHostType);
    if (el.jpAnswerModeWrap) {
      el.jpAnswerModeWrap.classList.toggle("hidden", !isHostType);
    }

    el.setJpBoardSize.value = String(app.settings.boardSize || 5);
    el.setJpTimer.value = String(app.settings.jpTimer ?? 25);
    el.setJpAnswerMode.value = app.settings.answerMode || "all";
    el.setJpNegative.checked = Boolean(app.settings.negativePoints);
    el.setJpDailyDouble.checked = Boolean(app.settings.dailyDoubles);
    el.setJpFinal.checked = Boolean(app.settings.finalJeopardy);

    el.setBwRounds.value = String(app.settings.rounds || 3);
    el.setBwTimer.value = String(app.settings.bwTimer ?? 30);
    el.setBwChips.checked = Boolean(app.settings.useChips);

    el.btnStartQuiz.disabled = false;
    el.btnStartQuiz.textContent = isHostType
      ? (app.roomCode && app.role === "host" ? "Lagre innstillinger og gå til lobby" : "Opprett spillrom med QR-kode")
      : `Start solo ${isJp ? "Jeopardy" : "Bezzerwizzer"}`;
  }

  // -------------------------------------------------------------------------
  // HOST LOBBY & PHONE WAITING RENDERERS
  // -------------------------------------------------------------------------
  function renderHostLobby(state) {
    const subj = state.subjectInfo;
    const gmName = state.settings.gamemode === "bezzerwizzer" ? "Bezzerwizzer" : "Jeopardy";
    el.hostLobbyCode.textContent = state.roomCode || "----";
    el.hostLobbyTitle.textContent = `${subj ? `${subj.code} ${subj.name}` : state.settings.subject} – ${gmName}`;
    el.hostJoinUrlText.textContent = app.joinUrl || `${window.location.origin}/quiz/?join=${state.roomCode}`;

    if (app.qrSvg && el.hostQrContainer.innerHTML !== app.qrSvg) {
      el.hostQrContainer.innerHTML = app.qrSvg;
    }

    const players = state.players || [];
    el.hostPlayerCount.textContent = String(players.length);

    if (!players.length) {
      el.hostPlayersGrid.innerHTML = `<p class="qz-empty-players">Venter på at spillere skanner QR-koden eller skriver inn koden på mobilen...</p>`;
      el.btnHostStartGame.disabled = true;
      el.btnHostStartGame.textContent = "Start spill (venter på spillere)";
    } else {
      el.hostPlayersGrid.innerHTML = players.map((p) => `
        <span class="qz-lobby-player-pill">
          <span class="qz-score-dot" style="background: ${esc(p.color || "#38bdf8")};"></span>
          <span>${esc(p.name)}</span>
          <button type="button" class="qz-kick-btn" data-kick-pid="${esc(p.id)}" title="Fjern spiller">&times;</button>
        </span>
      `).join("");

      el.hostPlayersGrid.querySelectorAll("[data-kick-pid]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const targetId = btn.dataset.kickPid;
          try {
            const resp = await fetch("/api/quiz/kick", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ roomCode: app.roomCode, hostToken: app.hostToken, targetPlayerId: targetId }),
            });
            const data = await resp.json();
            if (data.ok && data.state) applyRoomState(data.state);
          } catch (_) {}
        });
      });

      el.btnHostStartGame.disabled = false;
      el.btnHostStartGame.textContent = `Start ${gmName} (${players.length} ${players.length === 1 ? "spiller" : "spillere"})`;
    }
  }

  function renderPhoneWait(state) {
    const me = state.me || (state.players || []).find((p) => p.id === app.playerId);
    const subj = state.subjectInfo;
    const gmName = state.settings.gamemode === "bezzerwizzer" ? "Bezzerwizzer" : "Jeopardy";

    el.phoneWaitRoomBadge.textContent = `ROM: ${state.roomCode}`;
    if (me) {
      el.phoneWaitIdentity.innerHTML = `
        <span class="qz-score-dot" style="background:${esc(me.color || "#38bdf8")};"></span>
        <span>${esc(me.name)}</span>
      `;
    }
    el.phoneWaitInfo.textContent = `${subj ? `${subj.code} ${subj.name}` : state.settings.subject} (${gmName}). Se på storskjermen – spillet starter snart.`;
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
        extra = `<span class="qz-score-sub">B: ${bwLeft} • ZWAP: ${zwLeft}</span>`;
      } else if (p.answeredCount > 0) {
        extra = `<span class="qz-score-sub">${p.correctCount}/${p.answeredCount} rett</span>`;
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
    el.pillSubject.textContent = subj ? `${subj.code} ${subj.name}` : state.settings.subject;
    el.pillMode.textContent = state.settings.gamemode === "bezzerwizzer" ? "Bezzerwizzer" : "Jeopardy";
    if (!state.isLocal && state.roomCode) {
      el.pillRoomCode.textContent = `KODE: ${state.roomCode}`;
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
      el.resultsHeadline.textContent = `${winner.score} poeng (${pct}% riktig)`;
      el.resultsSubline.textContent = `Du svarte riktig på ${winner.correctCount} av ${winner.answeredCount} spørsmål.`;
    } else if (winner) {
      el.resultsHeadline.textContent = `${winner.name} vant`;
      el.resultsSubline.textContent = `Førsteplass med ${winner.score} poeng i ${state.subjectInfo?.name || "Exphil"}.`;
    }

    el.resultsPodium.innerHTML = lb.map((p, i) => {
      const acc = p.answeredCount > 0 ? ` (${p.correctCount}/${p.answeredCount} rett)` : "";
      return `
        <div class="qz-podium-row ${i === 0 ? "rank-1" : ""}">
          <div class="qz-podium-left">
            <span class="qz-podium-rank">${i + 1}.</span>
            <span class="qz-score-dot" style="background: ${esc(p.color || "#38bdf8")};"></span>
            <strong>${esc(p.name)}</strong>
            <span style="font-size: 0.8rem; color: #94a3b8;">${esc(acc)}</span>
          </div>
          <span class="qz-podium-score">${p.score} p</span>
        </div>
      `;
    }).join("");

    el.btnPlayAgain.classList.toggle("hidden", app.role === "player");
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
      el.reviewList.innerHTML = `<p style="color: #94a3b8; font-size: 0.9rem;">${onlyWrong ? "Ingen feil å vise." : "Ingen spørsmål registrert."}</p>`;
      return;
    }

    el.reviewList.innerHTML = filtered.map((item, idx) => {
      const myRight = (checkPid && item.results && checkPid in item.results) ? item.results[checkPid] : null;
      const cls = myRight === true ? "is-right" : (myRight === false ? "is-wrong" : "");
      return `
        <div class="qz-review-item ${cls}">
          <div style="display:flex; justify-content:space-between; gap:0.5rem; font-size:0.75rem; color:#94a3b8; font-weight:700;">
            <span>#${idx + 1} • ${esc(item.category)} (${esc(item.value)})</span>
            <span>${esc(item.source || "")}</span>
          </div>
          <div class="qz-review-q">${esc(item.question)}</div>
          <div class="qz-review-ans">Riktig svar: ${esc(item.correctAnswer)}</div>
          <p class="qz-review-exp">${esc(item.explanation)}</p>
        </div>
      `;
    }).join("");
  }

  // -------------------------------------------------------------------------
  // STATE SYNC & POLLING
  // -------------------------------------------------------------------------
  function applyRoomState(state) {
    if (!state || !state.ok) return;
    app.roomState = state;
    app.role = state.role;
    updateHeaderPills(state);

    // If phone player was kicked by host
    if (app.role === "player" && !state.me) {
      stopPolling();
      clearSession();
      showToast("Du ble fjernet fra rommet.");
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
      if (app.role === "host") {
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
      if (app.role === "host" || app.role === "solo") {
        renderScoreboard(state);
      }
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
    } catch (err) {
      console.error("Quiz action error:", err);
    }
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
          showToast("Quiz-rommet er avsluttet.");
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

  // -------------------------------------------------------------------------
  // JOIN & CREATE HANDLERS
  // -------------------------------------------------------------------------
  async function joinRoomFromPhone(rawCode, rawName, btnEl) {
    const code = (rawCode || "").trim().toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
    const name = (rawName || "").trim();
    if (code.length !== 4) {
      showToast("Skriv inn en gyldig romkode på 4 bokstaver.");
      return;
    }
    if (!name) {
      showToast("Skriv inn navnet ditt.");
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
        showToast(data.error || "Kunne ikke koble til rommet.");
        if (btnEl) {
          btnEl.disabled = false;
          btnEl.textContent = oldTxt;
        }
        return;
      }

      try { localStorage.setItem("spillhjornet_player_name", data.playerName); } catch (_) {}
      app.roomCode = data.roomCode;
      app.playerId = data.playerId;
      app.hostToken = null;
      app.role = "player";
      applyRoomState(data.state);
      startPolling();
    } catch (err) {
      showToast("Nettverksfeil ved tilkobling.");
    } finally {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = oldTxt;
      }
    }
  }

  function bindEvents() {
    // Uppercase filter for room code inputs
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

    // Gamemode cards
    [el.modeCardJeopardy, el.modeCardBezzerwizzer].forEach((card) => {
      card?.addEventListener("click", () => {
        const gm = card.dataset.gamemode;
        app.settings.gamemode = gm;
        app.settings.timer = gm === "bezzerwizzer" ? app.settings.bwTimer : app.settings.jpTimer;
        syncSettingsUI();
      });
    });

    // Play type (Host + Phones vs Solo)
    el.btnTypeHost?.addEventListener("click", () => {
      app.playType = "host";
      syncSettingsUI();
    });
    el.btnTypeSolo?.addEventListener("click", () => {
      app.playType = "solo";
      syncSettingsUI();
    });

    el.btnToggleAllCats?.addEventListener("click", () => {
      const subj = getSelectedSubjectObj();
      if (!subj) return;
      app.settings.categories = (subj.categories || []).map((c) => c.id);
      renderCategoryChips();
    });

    // Settings controls
    el.setJpBoardSize?.addEventListener("change", () => { app.settings.boardSize = parseInt(el.setJpBoardSize.value, 10) || 5; });
    el.setJpTimer?.addEventListener("change", () => {
      const v = parseInt(el.setJpTimer.value, 10);
      app.settings.jpTimer = Number.isFinite(v) ? v : 25;
      app.settings.timer = app.settings.jpTimer;
    });
    el.setJpAnswerMode?.addEventListener("change", () => { app.settings.answerMode = el.setJpAnswerMode.value; });
    el.setJpNegative?.addEventListener("change", () => { app.settings.negativePoints = el.setJpNegative.checked; });
    el.setJpDailyDouble?.addEventListener("change", () => { app.settings.dailyDoubles = el.setJpDailyDouble.checked; });
    el.setJpFinal?.addEventListener("change", () => { app.settings.finalJeopardy = el.setJpFinal.checked; });
    el.setBwRounds?.addEventListener("change", () => { app.settings.rounds = parseInt(el.setBwRounds.value, 10) || 3; });
    el.setBwTimer?.addEventListener("change", () => {
      const v = parseInt(el.setBwTimer.value, 10);
      app.settings.bwTimer = Number.isFinite(v) ? v : 30;
      app.settings.timer = app.settings.bwTimer;
    });
    el.setBwChips?.addEventListener("change", () => { app.settings.useChips = el.setBwChips.checked; });

    // Create Host Room OR Start Solo
    el.btnStartQuiz?.addEventListener("click", async () => {
      const rawTimer = app.settings.gamemode === "bezzerwizzer"
        ? parseInt(el.setBwTimer.value, 10)
        : parseInt(el.setJpTimer.value, 10);
      app.settings.timer = Number.isFinite(rawTimer) ? rawTimer : (app.settings.gamemode === "bezzerwizzer" ? 30 : 25);

      el.btnStartQuiz.disabled = true;
      el.btnStartQuiz.textContent = "Starter...";

      try {
        if (app.playType === "host") {
          // If editing settings for an existing host lobby, update in place!
          if (app.roomCode && app.hostToken && app.role === "host") {
            const resp = await fetch("/api/quiz/update-settings", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                roomCode: app.roomCode,
                hostToken: app.hostToken,
                settings: app.settings,
              }),
            });
            const data = await resp.json();
            if (!data.ok) {
              showToast(data.error || "Kunne ikke oppdatere innstillinger.");
              syncSettingsUI();
              return;
            }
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
            }),
          });
          const data = await resp.json();
          if (!data.ok) {
            showToast(data.error || "Kunne ikke opprette spillrom.");
            syncSettingsUI();
            return;
          }
          app.roomCode = data.roomCode;
          app.hostToken = data.hostToken;
          app.playerId = null;
          app.role = "host";
          app.qrSvg = data.qrSvg || "";
          app.joinUrl = data.joinUrl || "";
          applyRoomState(data.state);
          startPolling();
        } else {
          // Solo study session
          const savedName = localStorage.getItem("spillhjornet_player_name") || "Deg";
          const resp = await fetch("/api/quiz/create-local", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName: savedName, settings: app.settings }),
          });
          const data = await resp.json();
          if (!data.ok) {
            showToast(data.error || "Kunne ikke starte solo-økt.");
            syncSettingsUI();
            return;
          }
          app.roomCode = data.roomCode;
          app.playerId = data.playerId;
          app.hostToken = data.hostToken;
          app.role = "solo";
          if (window.JeopardyMode) window.JeopardyMode.reset();
          if (window.BezzerwizzerMode) window.BezzerwizzerMode.reset();
          applyRoomState(data.state);
          startPolling();
        }
      } catch (err) {
        console.error(err);
        showToast("Nettverksfeil.");
        syncSettingsUI();
      }
    });

    // Host Lobby Controls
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
          body: JSON.stringify({ roomCode: app.roomCode, hostToken: app.hostToken }),
        });
        const data = await resp.json();
        if (!data.ok) {
          showToast(data.error || "Kunne ikke starte spillet.");
          el.btnHostStartGame.disabled = false;
          return;
        }
        if (window.JeopardyMode) window.JeopardyMode.reset();
        if (window.BezzerwizzerMode) window.BezzerwizzerMode.reset();
        applyRoomState(data.state);
      } catch (_) {
        showToast("Nettverksfeil ved start.");
        el.btnHostStartGame.disabled = false;
      }
    });

    // Phone Leave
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

    // Header "Innstillinger" & Results "Spill igjen"
    el.btnBackToSetup?.addEventListener("click", () => {
      if (app.role === "host" && app.roomCode) {
        if (app.roomState && app.roomState.status === "playing") {
          if (confirm("Avslutt aktiv runde og gå tilbake til lobbyen?")) {
            sendAction("play_again", {});
          }
        } else {
          stopPolling();
          showView("setup");
          syncSettingsUI();
        }
      } else {
        stopPolling();
        clearSession();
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

    // Prefill saved player name
    const savedName = localStorage.getItem("spillhjornet_player_name") || "";
    if (savedName) {
      if (el.inputQuickName) el.inputQuickName.value = savedName;
      if (el.inputPhoneName) el.inputPhoneName.value = savedName;
    }

    // Load subjects catalog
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
    syncSettingsUI();

    // Check if phone scanned a QR code (/quiz/?join=KANT)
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
