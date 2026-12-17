/**
 * NTNU Games – Studere Core Application (Quiz, Skriverace & Kombo)
 */
(function () {
  "use strict";

  const DIFF_LABELS = {
    easy: "Lett",
    medium: "Middels",
    hard: "Vanskelig",
    mixed: "Blandet",
  };

  const MODE_LABELS = {
    fritekst: "Quiz",
    typeracer: "Skriverace",
    kombo: "Kombo",
  };

  const TIMER_LABELS = {
    kort: "Kort tid",
    normal: "Normal tid",
    lang: "Lang tid",
    ingen: "Ingen tidsgrense",
  };

  const QTYPE_LABELS = {
    all: "Alle oppgaver",
    begrep: "Begrep",
    kort: "Redegjørelse",
    drofting: "Drøfting",
    flervalg: "Flervalg",
    eksempel_kortsvar: "Eksempler på kortsvar",
    kode: "Kode & Systemkall",
    c_prog: "C-programmering",
    beregning: "Beregning & Sporing",
  };

  const ORIGIN_ORDER = ["eksamen", "pensum", "ai"];
  const ORIGIN_LABELS = {
    eksamen: "Tidligere eksamensoppgaver",
    pensum: "Pensumressurser",
    ai: "KI-generert",
  };

  const OS_CAT_TO_BRANCH = {
    kjerne_prosesser: "kjerne",
    trader_synkronisering: "trader",
    virtuelt_minne: "minne",
    planlegging: "planlegging",
    filsystemer: "filsystemer",
    sikkerhet: "sikkerhet",
  };

  function esc(str) {
    return String(str || "").replace(/[&<>"']/g, (m) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
    }[m]));
  }

  const el = {
    btnHeaderHub: document.getElementById("btnHeaderHub"),
    headerLiveMeta: document.getElementById("headerLiveMeta"),
    pillMode: document.getElementById("pillMode"),
    pillSubject: document.getElementById("pillSubject"),
    pillRoomCode: document.getElementById("pillRoomCode"),
    btnOpenProgress: document.getElementById("btnOpenProgress"),
    btnOpenMindmap: document.getElementById("btnOpenMindmap"),
    btnAuthHeader: document.getElementById("btnAuthHeader"),
    btnBackToSetup: document.getElementById("btnBackToSetup"),
    mindmapBackdrop: document.getElementById("mindmapBackdrop"),
    mindmapDrawer: document.getElementById("mindmapDrawer"),
    mindmapFrame: document.getElementById("mindmapFrame"),
    btnMindmapJumpTopic: document.getElementById("btnMindmapJumpTopic"),
    btnMindmapExpand: document.getElementById("btnMindmapExpand"),
    btnMindmapClose: document.getElementById("btnMindmapClose"),

    lbRoundMeta: document.getElementById("lbRoundMeta"),
    lbList: document.getElementById("lbList"),
    subjectProgressAside: document.getElementById("subjectProgressAside"),
    spSubjectName: document.getElementById("spSubjectName"),
    spLoggedIn: document.getElementById("spLoggedIn"),
    spPct: document.getElementById("spPct"),
    spBarAnswered: document.getElementById("spBarAnswered"),
    spBarMastered: document.getElementById("spBarMastered"),
    spAnswered: document.getElementById("spAnswered"),
    spMastered: document.getElementById("spMastered"),
    spAvg: document.getElementById("spAvg"),
    spCatWrap: document.getElementById("spCatWrap"),
    spCatName: document.getElementById("spCatName"),
    spCatMeta: document.getElementById("spCatMeta"),
    spCatBarAnswered: document.getElementById("spCatBarAnswered"),
    spCatBarMastered: document.getElementById("spCatBarMastered"),
    spSessionChips: document.getElementById("spSessionChips"),
    spGuest: document.getElementById("spGuest"),
    btnAsideLogin: document.getElementById("btnAsideLogin"),
    qzToast: document.getElementById("qzToast"),

    viewSetup: document.getElementById("viewSetup"),
    viewLobby: document.getElementById("viewLobby"),
    viewGame: document.getElementById("viewGame"),
    viewResults: document.getElementById("viewResults"),
    viewProgress: document.getElementById("viewProgress"),
    gamemodeMount: document.getElementById("gamemodeMount"),

    tabSolo: document.getElementById("tabSolo"),
    tabCreate: document.getElementById("tabCreate"),
    tabJoin: document.getElementById("tabJoin"),
    panelCreate: document.getElementById("panelCreate"),
    panelJoin: document.getElementById("panelJoin"),

    gamemodeGrid: document.getElementById("gamemodeGrid"),
    fieldHostName: document.getElementById("fieldHostName"),
    inputHostPlayerName: document.getElementById("inputHostPlayerName"),
    subjectGrid: document.getElementById("subjectGrid"),
    setupFilterSummary: document.getElementById("setupFilterSummary"),
    catCountMeta: document.getElementById("catCountMeta"),
    btnToggleAllCats: document.getElementById("btnToggleAllCats"),
    categoryChips: document.getElementById("categoryChips"),
    fieldQuestionType: document.getElementById("fieldQuestionType"),
    qtypeCountMeta: document.getElementById("qtypeCountMeta"),
    btnToggleAllQTypes: document.getElementById("btnToggleAllQTypes"),
    questionTypeGrid: document.getElementById("questionTypeGrid"),
    fieldOrigins: document.getElementById("fieldOrigins"),
    originCountMeta: document.getElementById("originCountMeta"),
    btnToggleSourceGroups: document.getElementById("btnToggleSourceGroups"),
    btnToggleAllOrigins: document.getElementById("btnToggleAllOrigins"),
    originChips: document.getElementById("originChips"),
    fieldSourceGroups: document.getElementById("fieldSourceGroups"),
    sourceGroupCountMeta: document.getElementById("sourceGroupCountMeta"),
    btnClearSourceGroups: document.getElementById("btnClearSourceGroups"),
    sourceGroupChips: document.getElementById("sourceGroupChips"),
    setFtRounds: document.getElementById("setFtRounds"),
    setFtDifficulty: document.getElementById("setFtDifficulty"),
    fieldTimer: document.getElementById("fieldTimer"),
    setFtTimer: document.getElementById("setFtTimer"),
    fieldSoloPracticeToggles: document.getElementById("fieldSoloPracticeToggles"),
    fieldOnlyUnanswered: document.getElementById("fieldOnlyUnanswered"),
    togglePrioritizeWeak: document.getElementById("togglePrioritizeWeak"),
    prioritizeWeakHint: document.getElementById("prioritizeWeakHint"),
    toggleOnlyUnanswered: document.getElementById("toggleOnlyUnanswered"),
    onlyUnansweredHint: document.getElementById("onlyUnansweredHint"),
    setupSelectionSummary: document.getElementById("setupSelectionSummary"),
    btnStartQuiz: document.getElementById("btnStartQuiz"),

    formQuickJoin: document.getElementById("formQuickJoin"),
    inputQuickCode: document.getElementById("inputQuickCode"),
    inputQuickName: document.getElementById("inputQuickName"),
    btnQuickJoin: document.getElementById("btnQuickJoin"),

    lobbyCode: document.getElementById("lobbyCode"),
    lobbyMeta: document.getElementById("lobbyMeta"),
    btnCopyJoinLink: document.getElementById("btnCopyJoinLink"),
    lobbyPlayerCount: document.getElementById("lobbyPlayerCount"),
    lobbyPlayersGrid: document.getElementById("lobbyPlayersGrid"),
    btnLobbyEdit: document.getElementById("btnLobbyEdit"),
    btnLobbyLeave: document.getElementById("btnLobbyLeave"),
    lobbyReadyCount: document.getElementById("lobbyReadyCount"),
    btnLobbyReady: document.getElementById("btnLobbyReady"),

    resultsHeadline: document.getElementById("resultsHeadline"),
    resultsSubline: document.getElementById("resultsSubline"),
    resultsPodium: document.getElementById("resultsPodium"),
    btnReturnToLobby: document.getElementById("btnReturnToLobby"),
    reviewList: document.getElementById("reviewList"),

    progressUsername: document.getElementById("progressUsername"),
    btnProgressBack: document.getElementById("btnProgressBack"),
    btnProgressLogout: document.getElementById("btnProgressLogout"),
    progressSubjectPills: document.getElementById("progressSubjectPills"),
    progressStatsGrid: document.getElementById("progressStatsGrid"),
    progressSectionTabs: document.getElementById("progressSectionTabs"),
    progressQuestionsTabCount: document.getElementById("progressQuestionsTabCount"),
    progressPaneOverview: document.getElementById("progressPaneOverview"),
    progressPaneQuestions: document.getElementById("progressPaneQuestions"),
    progressChartSection: document.getElementById("progressChartSection"),
    progressChartSummary: document.getElementById("progressChartSummary"),
    btnToggleChartFilters: document.getElementById("btnToggleChartFilters"),
    chartFilterDrawer: document.getElementById("chartFilterDrawer"),
    chartCategoryGroup: document.getElementById("chartCategoryGroup"),
    chartTypeGroup: document.getElementById("chartTypeGroup"),
    chartCategoryChips: document.getElementById("chartCategoryChips"),
    btnChartAllCats: document.getElementById("btnChartAllCats"),
    chartTypeChips: document.getElementById("chartTypeChips"),
    btnChartAllTypes: document.getElementById("btnChartAllTypes"),
    progressChartStage: document.getElementById("progressChartStage"),
    progressTypesSection: document.getElementById("progressTypesSection"),
    progressTypeGrid: document.getElementById("progressTypeGrid"),
    progressCategoryGrid: document.getElementById("progressCategoryGrid"),
    progressStatusPills: document.getElementById("progressStatusPills"),
    btnResetProgressFilters: document.getElementById("btnResetProgressFilters"),
    progressCatFilter: document.getElementById("progressCatFilter"),
    progressTypeFilter: document.getElementById("progressTypeFilter"),
    progressSort: document.getElementById("progressSort"),
    progressSearch: document.getElementById("progressSearch"),
    progressListMeta: document.getElementById("progressListMeta"),
    progressQuestionList: document.getElementById("progressQuestionList"),

    authModal: document.getElementById("authModal"),
    authModalBackdrop: document.getElementById("authModalBackdrop"),
    authModalTitle: document.getElementById("authModalTitle"),
    btnAuthClose: document.getElementById("btnAuthClose"),
    authTabLogin: document.getElementById("authTabLogin"),
    authTabRegister: document.getElementById("authTabRegister"),
    formAuth: document.getElementById("formAuth"),
    inputAuthUsername: document.getElementById("inputAuthUsername"),
    inputAuthPassword: document.getElementById("inputAuthPassword"),
    fieldAuthConfirm: document.getElementById("fieldAuthConfirm"),
    inputAuthConfirm: document.getElementById("inputAuthConfirm"),
    authError: document.getElementById("authError"),
    btnAuthSubmit: document.getElementById("btnAuthSubmit"),
  };

  const AUTH_TOKEN_KEY = "studere_auth_token";

  const app = {
    subjects: [],
    setupTab: "solo", // "solo" | "create" | "join"
    currentView: "setup",
    lastNonProgressView: "setup",
    roomCode: null,
    playerId: null,
    hostToken: null,
    isHost: false,
    joinUrl: "",
    settings: {
      gamemode: "fritekst",
      questionType: "all",
      questionTypes: [],
      origins: [],
      sourceGroups: [],
      subject: "EXPHIL",
      categories: [],
      essayRounds: 3,
      difficulty: "medium",
      timer: "normal",
      onlyUnanswered: false,
      prioritizeWeak: true,
    },
    prioritizeWeakUserTouched: false,
    sourceGroupsExpanded: false,
    roomState: null,
    pollTimer: null,
    toastHideTimer: null,
    auth: {
      token: null,
      user: null,
      mode: "login",
      afterLoginOpenProgress: false,
      afterLoginEnableToggle: null,
    },
    progress: {
      data: null,
      subject: null,
      activeTab: "overview",
      statusFilter: "all",
      categoryFilter: "all",
      typeFilter: "all",
      sortBy: "default",
      search: "",
      chartFiltersOpen: false,
      chartCategories: [],
      chartTypes: [],
    },
    mindmap: {
      open: false,
      fullscreen: false,
      loaded: false,
      activeBranchId: null,
      activeCategoryName: "",
      pendingBranchId: null,
    },
  };

  function authHeaders(extra = {}) {
    const h = { ...extra };
    if (app.auth.token) {
      h.Authorization = `Bearer ${app.auth.token}`;
    }
    return h;
  }

  function showToast(msg) {
    if (!msg || !el.qzToast) return;
    el.qzToast.textContent = msg;
    el.qzToast.classList.remove("hidden");
    if (app.toastHideTimer) clearTimeout(app.toastHideTimer);
    app.toastHideTimer = setTimeout(() => el.qzToast.classList.add("hidden"), 2800);
  }

  function showView(viewName) {
    app.currentView = viewName;
    if (viewName !== "progress") {
      app.lastNonProgressView = viewName;
    }
    el.viewSetup.classList.toggle("hidden", viewName !== "setup");
    el.viewLobby.classList.toggle("hidden", viewName !== "lobby");
    el.viewGame.classList.toggle("hidden", viewName !== "game");
    el.viewResults.classList.toggle("hidden", viewName !== "results");
    el.viewProgress?.classList.toggle("hidden", viewName !== "progress");

    const inRoom = viewName !== "setup" && viewName !== "progress";
    el.headerLiveMeta.classList.toggle("hidden", !inRoom);
    el.btnHeaderHub?.classList.toggle("hidden", viewName === "results");
    el.btnBackToSetup.classList.toggle("hidden", !(app.isHost && viewName === "game"));

    const showUserControls = viewName !== "game";
    el.btnOpenProgress?.classList.toggle("hidden", !showUserControls);
    el.btnAuthHeader?.classList.toggle("hidden", !showUserControls);
    if (viewName === "setup") {
      updateMindmapTopicContext(null);
    }
  }

  function postToMindmap(msg) {
    if (!el.mindmapFrame || !el.mindmapFrame.contentWindow) return;
    try {
      el.mindmapFrame.contentWindow.postMessage(msg, "*");
    } catch (_) {}
  }

  function syncMindmapUI() {
    const isOpen = Boolean(app.mindmap.open);
    const isWide = window.innerWidth >= 1024;
    const useFullscreen = isOpen && (app.mindmap.fullscreen || !isWide);
    const useSideSplit = isOpen && !useFullscreen;

    el.mindmapDrawer?.classList.toggle("hidden", !isOpen);
    el.mindmapDrawer?.classList.toggle("is-fullscreen", useFullscreen);
    el.mindmapBackdrop?.classList.toggle("hidden", !useFullscreen);
    document.body.classList.toggle("mindmap-side-open", useSideSplit);
    document.body.classList.toggle("mindmap-fullscreen-open", useFullscreen);
    el.btnOpenMindmap?.classList.toggle("is-active", isOpen);

    if (el.btnMindmapExpand) {
      el.btnMindmapExpand.classList.toggle("hidden", !isWide);
      el.btnMindmapExpand.textContent = app.mindmap.fullscreen ? "Sidepanel" : "Fullskjerm";
    }
  }

  function openMindmap() {
    if (!app.mindmap.loaded && el.mindmapFrame) {
      el.mindmapFrame.src = "/quiz/tankekart.html?v=1.0";
      app.mindmap.loaded = true;
    }
    app.mindmap.open = true;
    syncMindmapUI();
    setTimeout(() => postToMindmap({ type: "mindmap:fit" }), 220);
  }

  function closeMindmap() {
    app.mindmap.open = false;
    syncMindmapUI();
  }

  function toggleMindmap() {
    if (app.mindmap.open) closeMindmap();
    else openMindmap();
  }

  function updateMindmapTopicContext(state) {
    const subj = state?.settings?.subject;
    const q = state?.status === "playing" ? state?.game?.question : null;
    const catId = subj === "OS" && q ? q.category : null;
    const branchId = catId ? (OS_CAT_TO_BRANCH[catId] || null) : null;
    app.mindmap.activeBranchId = branchId;
    app.mindmap.activeCategoryName = (q && q.categoryName) || "";
    if (el.btnMindmapJumpTopic) {
      el.btnMindmapJumpTopic.classList.toggle("hidden", !branchId);
      if (branchId) {
        el.btnMindmapJumpTopic.textContent = `Hopp til: ${app.mindmap.activeCategoryName || branchId}`;
      }
    }
  }

  function updateAuthHeaderUI() {
    const user = app.auth.user;
    if (el.btnAuthHeader) {
      if (user) {
        el.btnAuthHeader.textContent = user.username;
        el.btnAuthHeader.classList.add("is-logged-in");
        el.btnAuthHeader.title = "Åpne progresjon";
      } else {
        el.btnAuthHeader.textContent = "Logg inn";
        el.btnAuthHeader.classList.remove("is-logged-in");
        el.btnAuthHeader.title = "Logg inn for å lagre progresjon";
      }
    }
    if (el.btnOpenProgress) {
      el.btnOpenProgress.textContent = user ? "Min progresjon" : "Progresjon";
    }
    if (el.progressUsername) {
      el.progressUsername.textContent = user ? user.username : "-";
    }
    syncSoloTogglesUI();
  }

  function syncSoloTogglesUI() {
    const showRow = app.setupTab === "solo" && !(app.roomCode && app.isHost);
    el.fieldSoloPracticeToggles?.classList.toggle("hidden", !showRow);
    const loggedIn = Boolean(app.auth.user);
    if (!loggedIn) {
      app.settings.onlyUnanswered = false;
      if (el.toggleOnlyUnanswered) el.toggleOnlyUnanswered.checked = false;
      if (el.togglePrioritizeWeak) el.togglePrioritizeWeak.checked = false;
      if (el.onlyUnansweredHint) {
        el.onlyUnansweredHint.textContent = "Krever innlogging – trykk for å logge inn.";
      }
      if (el.prioritizeWeakHint) {
        el.prioritizeWeakHint.textContent = "Krever innlogging – trykk for å logge inn.";
      }
      return;
    }

    if (!app.prioritizeWeakUserTouched && !app.settings.onlyUnanswered) {
      app.settings.prioritizeWeak = true;
    }
    if (app.settings.onlyUnanswered && app.settings.prioritizeWeak) {
      app.settings.prioritizeWeak = false;
    }

    if (el.toggleOnlyUnanswered) {
      el.toggleOnlyUnanswered.checked = Boolean(app.settings.onlyUnanswered);
    }
    if (el.togglePrioritizeWeak) {
      el.togglePrioritizeWeak.checked = Boolean(app.settings.prioritizeWeak);
    }
    if (el.onlyUnansweredHint) {
      el.onlyUnansweredHint.textContent = "Trekker bare oppgaver du ikke har besvart enda i valgt fag.";
    }
    if (el.prioritizeWeakHint) {
      el.prioritizeWeakHint.textContent = "Gir deg oppgaver under 700p eller som du ikke har svart på først.";
    }
  }

  function switchSetupTab(tab) {
    app.setupTab = tab;
    const isJoin = tab === "join";
    el.tabSolo?.classList.toggle("active", tab === "solo");
    el.tabCreate?.classList.toggle("active", tab === "create");
    el.tabJoin?.classList.toggle("active", isJoin);
    el.panelCreate.classList.toggle("hidden", isJoin);
    el.panelJoin.classList.toggle("hidden", !isJoin);
    el.fieldHostName?.classList.toggle("hidden", tab === "solo");
    syncSettingsUI();
  }

  function getSelectedSubjectObj() {
    return app.subjects.find((s) => s.id === app.settings.subject) || app.subjects.find((s) => s.ready) || null;
  }

  // -------------------------------------------------------------------------
  // AUTH MODAL & METAPROGRESSION
  // -------------------------------------------------------------------------
  function setAuthMode(mode) {
    app.auth.mode = mode === "register" ? "register" : "login";
    const isReg = app.auth.mode === "register";
    el.authTabLogin?.classList.toggle("active", !isReg);
    el.authTabRegister?.classList.toggle("active", isReg);
    el.fieldAuthConfirm?.classList.toggle("hidden", !isReg);
    if (el.inputAuthPassword) {
      el.inputAuthPassword.autocomplete = isReg ? "new-password" : "current-password";
    }
    if (el.btnAuthSubmit) {
      el.btnAuthSubmit.textContent = isReg ? "Opprett bruker" : "Logg inn";
    }
    if (el.authError) {
      el.authError.textContent = "";
      el.authError.classList.add("hidden");
    }
  }

  function openAuthModal(mode = "login", openProgressAfter = false) {
    app.auth.afterLoginOpenProgress = Boolean(openProgressAfter);
    setAuthMode(mode);
    if (el.inputAuthPassword) el.inputAuthPassword.value = "";
    if (el.inputAuthConfirm) el.inputAuthConfirm.value = "";
    el.authModal?.classList.remove("hidden");
    setTimeout(() => el.inputAuthUsername?.focus(), 40);
  }

  function closeAuthModal() {
    el.authModal?.classList.add("hidden");
    if (el.authError) {
      el.authError.textContent = "";
      el.authError.classList.add("hidden");
    }
    app.auth.afterLoginOpenProgress = false;
    app.auth.afterLoginEnableToggle = null;
  }

  function showAuthError(msg) {
    if (!el.authError) return;
    el.authError.textContent = msg;
    el.authError.classList.remove("hidden");
  }

  async function restoreAuthSession() {
    let stored = null;
    try {
      stored = localStorage.getItem(AUTH_TOKEN_KEY);
    } catch (_) {}
    if (!stored) {
      updateAuthHeaderUI();
      return;
    }
    app.auth.token = stored;
    try {
      const resp = await fetch("/api/quiz/auth/me", { headers: authHeaders() });
      const data = await resp.json();
      if (resp.ok && data.ok && data.user) {
        app.auth.user = data.user;
        try {
          if (!localStorage.getItem("spillhjornet_player_name")) {
            localStorage.setItem("spillhjornet_player_name", data.user.username);
          }
        } catch (_) {}
        if (el.inputHostPlayerName && !el.inputHostPlayerName.value) {
          el.inputHostPlayerName.value = data.user.username;
        }
        if (el.inputQuickName && !el.inputQuickName.value) {
          el.inputQuickName.value = data.user.username;
        }
      } else {
        app.auth.token = null;
        app.auth.user = null;
        try { localStorage.removeItem(AUTH_TOKEN_KEY); } catch (_) {}
      }
    } catch (_) {
      app.auth.user = null;
    }
    updateAuthHeaderUI();
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    const username = (el.inputAuthUsername?.value || "").trim();
    const password = el.inputAuthPassword?.value || "";
    const confirm = el.inputAuthConfirm?.value || "";
    const isReg = app.auth.mode === "register";

    if (!username || !password) {
      showAuthError("Fyll inn brukernavn og passord.");
      return;
    }
    if (isReg && password !== confirm) {
      showAuthError("Passordene er ikke like.");
      return;
    }

    if (el.btnAuthSubmit) {
      el.btnAuthSubmit.disabled = true;
      el.btnAuthSubmit.textContent = isReg ? "Oppretter..." : "Logger inn...";
    }
    if (el.authError) el.authError.classList.add("hidden");

    const endpoint = isReg ? "/api/quiz/auth/register" : "/api/quiz/auth/login";
    try {
      const resp = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        showAuthError(data.error || "Kunne ikke logge inn.");
        return;
      }
      app.auth.token = data.token;
      app.auth.user = data.user;
      try {
        localStorage.setItem(AUTH_TOKEN_KEY, data.token);
        if (!localStorage.getItem("spillhjornet_player_name")) {
          localStorage.setItem("spillhjornet_player_name", data.user.username);
        }
      } catch (_) {}
      if (el.inputHostPlayerName && !el.inputHostPlayerName.value) {
        el.inputHostPlayerName.value = data.user.username;
      }
      if (el.inputQuickName && !el.inputQuickName.value) {
        el.inputQuickName.value = data.user.username;
      }
      if (app.auth.afterLoginEnableToggle === "onlyUnanswered") {
        app.prioritizeWeakUserTouched = true;
        app.settings.onlyUnanswered = true;
        app.settings.prioritizeWeak = false;
      } else if (app.auth.afterLoginEnableToggle === "prioritizeWeak") {
        app.prioritizeWeakUserTouched = true;
        app.settings.prioritizeWeak = true;
        app.settings.onlyUnanswered = false;
      }
      updateAuthHeaderUI();
      const shouldOpenProg = app.auth.afterLoginOpenProgress;
      closeAuthModal();
      showToast(isReg ? `Bruker «${data.user.username}» opprettet` : `Logget inn som ${data.user.username}`);
      if (shouldOpenProg) {
        openProgressView(app.progress.subject || app.settings.subject);
      }
    } catch (_) {
      showAuthError("Nettverksfeil. Prøv igjen.");
    } finally {
      if (el.btnAuthSubmit) {
        el.btnAuthSubmit.disabled = false;
        el.btnAuthSubmit.textContent = isReg ? "Opprett bruker" : "Logg inn";
      }
    }
  }

  async function handleLogout() {
    const token = app.auth.token;
    if (token) {
      try {
        await fetch("/api/quiz/auth/logout", {
          method: "POST",
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({}),
        });
      } catch (_) {}
    }
    app.auth.token = null;
    app.auth.user = null;
    app.settings.onlyUnanswered = false;
    app.settings.prioritizeWeak = true;
    app.prioritizeWeakUserTouched = false;
    app.progress.data = null;
    app.progress.activeTab = "overview";
    app.progress.chartFiltersOpen = false;
    app.progress.chartCategories = [];
    app.progress.chartTypes = [];
    try { localStorage.removeItem(AUTH_TOKEN_KEY); } catch (_) {}
    if (el.progressQuestionList) el.progressQuestionList.innerHTML = "";
    updateAuthHeaderUI();
    showToast("Logget ut");
    if (app.currentView === "progress") {
      showView("setup");
    }
  }

  function formatAttemptDate(ts) {
    if (!ts) return "";
    try {
      return new Date(ts * 1000).toLocaleDateString("nb-NO", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch (_) {
      return "";
    }
  }

  function progressScoreClass(q) {
    if (!q.answered) return "is-unanswered";
    const s = Number(q.bestScore || 0);
    if (s >= 700) return "is-high";
    if (s >= 450) return "is-mid";
    return "is-low";
  }

  function formatShortChartDate(ts) {
    if (!ts) return "";
    try {
      return new Date(ts * 1000).toLocaleDateString("nb-NO", {
        day: "2-digit",
        month: "short",
      });
    } catch (_) {
      return "";
    }
  }

  function buildSmoothSvgPath(points, maxY) {
    if (!points.length) return "";
    if (points.length === 1) return `M ${points[0][0].toFixed(1)},${points[0][1].toFixed(1)}`;
    let d = `M ${points[0][0].toFixed(1)},${points[0][1].toFixed(1)}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[Math.max(0, i - 1)];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[Math.min(points.length - 1, i + 2)];
      const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
      const cp1y = Math.max(6, Math.min(maxY, p1[1] + (p2[1] - p0[1]) / 6));
      const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
      const cp2y = Math.max(6, Math.min(maxY, p2[1] - (p3[1] - p1[1]) / 6));
      d += ` C ${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
    }
    return d;
  }

  function renderScoreChart(data) {
    if (!el.progressChartStage || !data) return;
    const subjCatsMap = data.subjectCategories || {};
    const history = data.attemptHistory || [];
    const activeSubj = data.subject || null;
    const activeSubjId = activeSubj ? activeSubj.id : null;

    const subjectCategories = (activeSubj && activeSubj.categories)
      || (activeSubjId && subjCatsMap[activeSubjId])
      || [];
    const catOptions = subjectCategories.map((c) => ({
      value: c.id,
      label: c.shortName || c.name,
    }));

    const validCatVals = new Set(catOptions.map((o) => o.value));
    let selectedCats = Array.isArray(app.progress.chartCategories)
      ? app.progress.chartCategories.filter((v) => validCatVals.has(v))
      : [];
    if (!selectedCats.length) {
      selectedCats = catOptions.map((o) => o.value);
    }
    app.progress.chartCategories = selectedCats;

    if (el.chartCategoryGroup) {
      el.chartCategoryGroup.classList.toggle("hidden", catOptions.length <= 1);
    }
    if (el.chartCategoryChips) {
      const selCatSet = new Set(selectedCats);
      el.chartCategoryChips.innerHTML = catOptions.map((o) => `
        <button type="button" class="qz-cat-chip ${selCatSet.has(o.value) ? "selected" : ""}" data-chart-cat="${esc(o.value)}">
          ${esc(o.label)}
        </button>
      `).join("");
      el.chartCategoryChips.querySelectorAll("[data-chart-cat]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const val = btn.dataset.chartCat;
          if (!val) return;
          const idx = app.progress.chartCategories.indexOf(val);
          if (idx >= 0) {
            if (app.progress.chartCategories.length <= 1) return;
            app.progress.chartCategories.splice(idx, 1);
          } else {
            app.progress.chartCategories.push(val);
          }
          renderScoreChart(data);
        });
      });
    }

    const canonicalTypes = ["flervalg", "eksempel_kortsvar", "begrep", "kort", "kode", "c_prog", "beregning", "drofting"];
    const subjectHistory = activeSubjId
      ? history.filter((pt) => pt.subjectId === activeSubjId)
      : history;
    const subjTypeIds = ((activeSubj && activeSubj.questionTypes) || []).map((t) => t.id);
    const seenTypes = new Set(
      subjTypeIds.length
        ? subjTypeIds
        : [
            ...(data.questions || []).map((q) => q.type || "kort"),
            ...subjectHistory.map((h) => h.type || "kort"),
          ],
    );
    const orderedTypes = canonicalTypes.filter((t) => seenTypes.has(t)).concat(
      Array.from(seenTypes).filter((t) => !canonicalTypes.includes(t)),
    );
    const listTypes = orderedTypes.length ? orderedTypes : ["kort"];
    const validTypeVals = new Set(listTypes);
    let selectedTypes = Array.isArray(app.progress.chartTypes)
      ? app.progress.chartTypes.filter((t) => validTypeVals.has(t))
      : [];
    if (!selectedTypes.length) {
      selectedTypes = [...listTypes];
    }
    app.progress.chartTypes = selectedTypes;

    if (el.chartTypeGroup) {
      el.chartTypeGroup.classList.toggle("hidden", listTypes.length <= 1);
    }
    if (el.chartTypeChips) {
      const selTypeSet = new Set(selectedTypes);
      el.chartTypeChips.innerHTML = listTypes.map((t) => `
        <button type="button" class="qz-cat-chip ${selTypeSet.has(t) ? "selected" : ""}" data-chart-type="${esc(t)}">
          ${esc(QTYPE_LABELS[t] || t)}
        </button>
      `).join("");
      el.chartTypeChips.querySelectorAll("[data-chart-type]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const tid = btn.dataset.chartType;
          if (!tid) return;
          const idx = app.progress.chartTypes.indexOf(tid);
          if (idx >= 0) {
            if (app.progress.chartTypes.length <= 1) return;
            app.progress.chartTypes.splice(idx, 1);
          } else {
            app.progress.chartTypes.push(tid);
          }
          renderScoreChart(data);
        });
      });
    }

    const hasFilterOptions = catOptions.length > 1 || listTypes.length > 1;
    if (!hasFilterOptions) {
      app.progress.chartFiltersOpen = false;
    }
    if (el.btnToggleChartFilters) {
      el.btnToggleChartFilters.classList.toggle("hidden", !hasFilterOptions);
      const narrowCats = catOptions.length > 1 && selectedCats.length < catOptions.length;
      const narrowTypes = listTypes.length > 1 && selectedTypes.length < listTypes.length;
      const isFiltered = narrowCats || narrowTypes;
      let label = "Filtrer kurve";
      if (narrowCats && narrowTypes) {
        label = `Filtrer • ${selectedCats.length} tema, ${selectedTypes.length} typer`;
      } else if (narrowCats) {
        label = `Filtrer • ${selectedCats.length} tema`;
      } else if (narrowTypes) {
        label = `Filtrer • ${selectedTypes.length} ${selectedTypes.length === 1 ? "type" : "typer"}`;
      }
      el.btnToggleChartFilters.textContent = label;
      el.btnToggleChartFilters.classList.toggle("is-filtered", isFiltered);
      el.btnToggleChartFilters.setAttribute(
        "aria-expanded",
        hasFilterOptions && app.progress.chartFiltersOpen ? "true" : "false",
      );
    }
    if (el.chartFilterDrawer) {
      el.chartFilterDrawer.classList.toggle("hidden", !hasFilterOptions || !app.progress.chartFiltersOpen);
    }

    const activeCatSet = new Set(selectedCats);
    const activeTypeSet = new Set(selectedTypes);
    const pts = subjectHistory.filter((pt) => {
      if (catOptions.length && !activeCatSet.has(pt.category)) return false;
      if (!activeTypeSet.has(pt.type || "kort")) return false;
      return true;
    });

    if (!pts.length) {
      if (el.progressChartSummary) {
        el.progressChartSummary.textContent = "Ingen svar matcher valgte filtre";
      }
      el.progressChartStage.innerHTML = `
        <div class="qz-chart-empty">Ingen registrerte svar for dette utvalget enda.</div>
      `;
      return;
    }

    const n = pts.length;
    const scores = pts.map((p) => Math.max(0, Math.min(1000, Number(p.score || 0))));
    const meanRaw = scores.reduce((acc, s) => acc + s, 0) / n;
    const avg = Math.round(meanRaw);
    const sorted = [...scores].sort((a, b) => a - b);
    const midIdx = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 === 1
      ? sorted[midIdx]
      : Math.round((sorted[midIdx - 1] + sorted[midIdx]) / 2);

    const variance = scores.reduce((acc, s) => acc + Math.pow(s - meanRaw, 2), 0) / n;
    const std = Math.sqrt(variance);
    let bw = 75;
    if (n >= 2 && std > 15) {
      bw = Math.max(55, Math.min(115, 1.06 * std * Math.pow(n, -0.2)));
    }

    const gridSteps = 101;
    const densities = [];
    let maxDensity = 0;
    let peakX = avg;
    for (let i = 0; i < gridSteps; i++) {
      const xVal = i * 10;
      let d = 0;
      for (let j = 0; j < n; j++) {
        const s = scores[j];
        const z1 = (xVal - s) / bw;
        const z2 = (xVal + s) / bw;
        const z3 = (2000 - xVal - s) / bw;
        d += Math.exp(-0.5 * z1 * z1) + Math.exp(-0.5 * z2 * z2) + Math.exp(-0.5 * z3 * z3);
      }
      densities.push(d);
      if (d > maxDensity) {
        maxDensity = d;
        peakX = xVal;
      }
    }
    const modeScore = Math.round(peakX / 10) * 10;

    if (el.progressChartSummary) {
      el.progressChartSummary.innerHTML = `${n} svar &bull; Snitt ${avg}p &bull; Median ${median}p &bull; Vanligst ~${modeScore}p`;
    }

    const bins = new Array(10).fill(0);
    scores.forEach((s) => {
      const b = s >= 1000 ? 9 : Math.floor(s / 100);
      bins[b]++;
    });
    const maxBin = Math.max(1, ...bins);

    const W = 800;
    const H = 225;
    const pad = { top: 26, right: 20, bottom: 32, left: 20 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;
    const baseY = pad.top + plotH;

    const toScreenX = (scoreVal) => pad.left + (Math.max(0, Math.min(1000, scoreVal)) / 1000) * plotW;

    const xTicks = [0, 200, 400, 600, 700, 800, 1000];
    const gridHtml = xTicks.map((val) => {
      const x = toScreenX(val);
      const isMastery = val === 700;
      const anchor = val === 0 ? "start" : (val === 1000 ? "end" : "middle");
      return `
        <line x1="${x.toFixed(1)}" y1="${pad.top}" x2="${x.toFixed(1)}" y2="${baseY.toFixed(1)}"
          class="qz-chart-grid${isMastery ? " is-mastery" : ""}" />
        <text x="${x.toFixed(1)}" y="${H - 9}" text-anchor="${anchor}"
          class="qz-chart-axis${isMastery ? " is-mastery" : ""}">${val}${isMastery ? "p" : ""}</text>
      `;
    }).join("");

    const binW = plotW / 10;
    const barsHtml = bins.map((cnt, i) => {
      if (!cnt) return "";
      const bh = (cnt / maxBin) * plotH * 0.42;
      const bx = pad.left + i * binW + 2;
      const by = baseY - bh;
      return `<rect class="qz-dist-bar" x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${(binW - 4).toFixed(1)}" height="${bh.toFixed(1)}" rx="4" />`;
    }).join("");

    const safeMaxD = maxDensity > 0 ? maxDensity : 1;
    const curvePts = densities.map((d, i) => {
      const xVal = i * 10;
      const sx = toScreenX(xVal);
      const sy = baseY - (d / safeMaxD) * (plotH - 6);
      return [sx, sy];
    });

    const linePath = buildSmoothSvgPath(curvePts, baseY);
    const firstX = curvePts[0][0].toFixed(1);
    const lastX = curvePts[curvePts.length - 1][0].toFixed(1);
    const areaPath = `${linePath} L ${lastX},${baseY.toFixed(1)} L ${firstX},${baseY.toFixed(1)} Z`;

    const xMean = toScreenX(avg);
    const meanAnchor = avg < 110 ? "start" : (avg > 890 ? "end" : "middle");
    const meanLineHtml = `
      <line x1="${xMean.toFixed(1)}" y1="${pad.top - 4}" x2="${xMean.toFixed(1)}" y2="${baseY.toFixed(1)}"
        class="qz-dist-mean-line" />
      <text x="${xMean.toFixed(1)}" y="${pad.top - 9}" text-anchor="${meanAnchor}" class="qz-dist-mean-label">Snitt ${avg}p</text>
    `;

    const rugHtml = scores.map((s) => {
      const rx = toScreenX(s);
      return `<line x1="${rx.toFixed(1)}" y1="${(baseY - 4).toFixed(1)}" x2="${rx.toFixed(1)}" y2="${(baseY + 2).toFixed(1)}" class="qz-dist-rug" />`;
    }).join("");

    el.progressChartStage.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" class="qz-chart-svg" role="img" aria-label="Fordelingskurve over score">
        <defs>
          <linearGradient id="qzDistFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.34" />
            <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.02" />
          </linearGradient>
          <linearGradient id="qzDistStroke" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#f59e0b" />
            <stop offset="52%" stop-color="#38bdf8" />
            <stop offset="100%" stop-color="#10b981" />
          </linearGradient>
        </defs>
        <line x1="${pad.left}" y1="${baseY.toFixed(1)}" x2="${W - pad.right}" y2="${baseY.toFixed(1)}" class="qz-chart-grid" />
        ${gridHtml}
        ${barsHtml}
        <path d="${areaPath}" fill="url(#qzDistFill)" />
        <path d="${linePath}" fill="none" stroke="url(#qzDistStroke)" stroke-width="2.6" stroke-linecap="round" />
        ${meanLineHtml}
        ${rugHtml}
        <line id="qzDistCrosshair" x1="0" y1="${pad.top}" x2="0" y2="${baseY.toFixed(1)}" class="qz-dist-crosshair hidden" />
        <circle id="qzDistDot" cx="0" cy="0" r="5" class="qz-dist-dot hidden" />
        <rect id="qzDistHitRect" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="transparent" style="cursor:crosshair;" />
      </svg>
      <div class="qz-chart-tooltip hidden" id="progressChartTooltip"></div>
    `;

    const svgEl = el.progressChartStage.querySelector("svg");
    const hitRect = el.progressChartStage.querySelector("#qzDistHitRect");
    const crosshair = el.progressChartStage.querySelector("#qzDistCrosshair");
    const dotEl = el.progressChartStage.querySelector("#qzDistDot");
    const tipEl = el.progressChartStage.querySelector("#progressChartTooltip");

    function updateHover(clientX) {
      if (!svgEl || !tipEl || !crosshair || !dotEl) return;
      const rect = svgEl.getBoundingClientRect();
      if (!rect.width) return;
      const svgX = ((clientX - rect.left) / rect.width) * W;
      const rel = Math.max(0, Math.min(1, (svgX - pad.left) / plotW));
      const scoreAt = Math.round(rel * 1000);
      const exactIdx = rel * (gridSteps - 1);
      const i0 = Math.floor(exactIdx);
      const i1 = Math.min(gridSteps - 1, i0 + 1);
      const frac = exactIdx - i0;
      const sx = pad.left + rel * plotW;
      const sy = curvePts[i0][1] + (curvePts[i1][1] - curvePts[i0][1]) * frac;

      const bIdx = scoreAt >= 1000 ? 9 : Math.floor(scoreAt / 100);
      const rangeLbl = bIdx === 9 ? "900–1000 p" : `${bIdx * 100}–${bIdx * 100 + 99} p`;
      const cnt = bins[bIdx];
      const pct = Math.round((cnt / n) * 100);

      crosshair.setAttribute("x1", sx.toFixed(1));
      crosshair.setAttribute("x2", sx.toFixed(1));
      crosshair.classList.remove("hidden");

      dotEl.setAttribute("cx", sx.toFixed(1));
      dotEl.setAttribute("cy", sy.toFixed(1));
      dotEl.classList.remove("hidden");

      const scoreColor = scoreAt >= 700 ? "#10b981" : (scoreAt >= 450 ? "#f59e0b" : "#ef4444");
      tipEl.innerHTML = `
        <div class="qz-tip-top">
          <strong style="color:${scoreColor};">${scoreAt} p</strong>
          <span class="qz-muted">Intervall ${rangeLbl}</span>
        </div>
        <div class="qz-tip-meta">${cnt} av ${n} svar (${pct}%)</div>
      `;
      tipEl.style.left = `${(sx / W) * 100}%`;
      tipEl.style.top = `${(sy / H) * 100}%`;
      tipEl.classList.toggle("is-right", sx > 560);
      tipEl.classList.toggle("is-low", sy < 76);
      tipEl.classList.remove("hidden");
    }

    function hideHover() {
      crosshair?.classList.add("hidden");
      dotEl?.classList.add("hidden");
      tipEl?.classList.add("hidden");
    }

    hitRect?.addEventListener("mousemove", (e) => updateHover(e.clientX));
    hitRect?.addEventListener("click", (e) => updateHover(e.clientX));
    hitRect?.addEventListener("mouseleave", hideHover);
  }

  function renderProgressDashboard() {
    const data = app.progress.data;
    if (!data || !data.ok) return;

    const summaries = data.subjectSummaries || [];
    const subj = data.subject || null;
    const allQuestions = data.questions || [];
    if (subj) app.progress.subject = subj.id;

    if (el.progressSubjectPills) {
      el.progressSubjectPills.innerHTML = summaries.map((s) => {
        const active = subj && s.id === subj.id;
        const pct = s.totalQuestions > 0
          ? Math.round((s.answeredQuestions / s.totalQuestions) * 100)
          : 0;
        return `
          <button type="button" class="qz-prog-subj-tab ${active ? "active" : ""}" role="tab" aria-selected="${active ? "true" : "false"}" data-prog-subj="${esc(s.id)}">
            <div class="qz-prog-subj-tab-top">
              <span class="qz-prog-subj-tab-name">${esc(s.name)}</span>
              <span class="qz-prog-subj-tab-meta">${s.answeredQuestions}/${s.totalQuestions}</span>
            </div>
            <div class="qz-prog-subj-tab-bar">
              <div class="qz-prog-subj-tab-fill" style="width:${pct}%"></div>
            </div>
          </button>
        `;
      }).join("");
      el.progressSubjectPills.querySelectorAll("[data-prog-subj]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const sid = btn.dataset.progSubj;
          if (!sid || (subj && sid === subj.id)) return;
          app.progress.statusFilter = "all";
          app.progress.categoryFilter = "all";
          app.progress.typeFilter = "all";
          app.progress.search = "";
          if (el.progressSearch) el.progressSearch.value = "";
          app.progress.chartCategories = [];
          app.progress.chartTypes = [];
          app.progress.chartFiltersOpen = false;
          openProgressView(sid);
        });
      });
    }

    const activeTab = app.progress.activeTab === "questions" ? "questions" : "overview";
    app.progress.activeTab = activeTab;
    if (el.progressQuestionsTabCount) {
      el.progressQuestionsTabCount.textContent = String(allQuestions.length);
    }
    el.progressSectionTabs?.querySelectorAll("[data-prog-tab]").forEach((btn) => {
      const isSel = btn.dataset.progTab === activeTab;
      btn.classList.toggle("active", isSel);
      btn.setAttribute("aria-selected", isSel ? "true" : "false");
    });
    el.progressPaneOverview?.classList.toggle("hidden", activeTab !== "overview");
    el.progressPaneQuestions?.classList.toggle("hidden", activeTab !== "questions");

    const activeSummary = summaries.find((s) => subj && s.id === subj.id) || {
      totalQuestions: allQuestions.length,
      answeredQuestions: allQuestions.filter((q) => q.answered).length,
      masteredQuestions: allQuestions.filter((q) => q.answered && (q.bestScore || 0) >= 700).length,
      avgBestScore: null,
      totalAttempts: allQuestions.reduce((acc, q) => acc + (q.attempts || 0), 0),
    };

    const pctCov = activeSummary.totalQuestions > 0
      ? Math.round((activeSummary.answeredQuestions / activeSummary.totalQuestions) * 100)
      : 0;

    if (el.progressStatsGrid) {
      el.progressStatsGrid.innerHTML = `
        <div class="qz-stat-box">
          <div class="qz-stat-label">Dekning</div>
          <div class="qz-stat-val">${activeSummary.answeredQuestions} / ${activeSummary.totalQuestions}</div>
          <div class="qz-stat-sub">${pctCov}% besvart</div>
        </div>
        <div class="qz-stat-box">
          <div class="qz-stat-label">Mestret (&ge; 700p)</div>
          <div class="qz-stat-val">${activeSummary.masteredQuestions}</div>
          <div class="qz-stat-sub">spørsmål</div>
        </div>
        <div class="qz-stat-box">
          <div class="qz-stat-label">Snitt (beste)</div>
          <div class="qz-stat-val">${activeSummary.avgBestScore !== null && activeSummary.avgBestScore !== undefined ? activeSummary.avgBestScore : "—"}</div>
          <div class="qz-stat-sub">av 1000 poeng</div>
        </div>
        <div class="qz-stat-box">
          <div class="qz-stat-label">Totale forsøk</div>
          <div class="qz-stat-val">${activeSummary.totalAttempts}</div>
          <div class="qz-stat-sub">registrert</div>
        </div>
      `;
    }

    const qtypes = (subj && subj.questionTypes) || [];
    renderScoreChart(data);
    if (el.progressTypesSection && el.progressTypeGrid) {
      el.progressTypesSection.classList.toggle("hidden", !qtypes.length);
      el.progressTypeGrid.innerHTML = qtypes.map((t) => {
        const pct = t.total > 0 ? Math.round((t.answered / t.total) * 100) : 0;
        const isSel = app.progress.typeFilter === t.id;
        return `
          <button type="button" class="qz-prog-cat-card ${isSel ? "is-active" : ""}" data-prog-type="${esc(t.id)}">
            <div class="qz-prog-cat-top">
              <span class="qz-prog-cat-name">${esc(QTYPE_LABELS[t.id] || t.id)}</span>
              <span class="qz-prog-cat-cnt">${t.answered}/${t.total}</span>
            </div>
            <div class="qz-progress-bar-track">
              <div class="qz-progress-bar-fill" style="width:${pct}%"></div>
            </div>
            <div class="qz-prog-cat-sub">
              <span>${pct}% dekket &bull; ${t.mastered} mestret</span>
              <span>${t.avgBestScore !== null && t.avgBestScore !== undefined ? `Snitt ${t.avgBestScore}p` : "Ikke startet"}</span>
            </div>
          </button>
        `;
      }).join("");
      el.progressTypeGrid.querySelectorAll("[data-prog-type]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const tid = btn.dataset.progType;
          if (!tid) return;
          app.progress.typeFilter = tid;
          app.progress.categoryFilter = "all";
          app.progress.statusFilter = "all";
          app.progress.activeTab = "questions";
          if (el.progressTypeFilter) el.progressTypeFilter.value = tid;
          if (el.progressCatFilter) el.progressCatFilter.value = "all";
          renderProgressDashboard();
        });
      });
    }

    const cats = (subj && subj.categories) || [];
    if (el.progressCategoryGrid) {
      el.progressCategoryGrid.innerHTML = cats.map((c) => {
        const pct = c.total > 0 ? Math.round((c.answered / c.total) * 100) : 0;
        const isSel = app.progress.categoryFilter === c.id;
        return `
          <button type="button" class="qz-prog-cat-card ${isSel ? "is-active" : ""}" data-prog-cat="${esc(c.id)}">
            <div class="qz-prog-cat-top">
              <span class="qz-prog-cat-name">${esc(c.shortName || c.name)}</span>
              <span class="qz-prog-cat-cnt">${c.answered}/${c.total}</span>
            </div>
            <div class="qz-progress-bar-track">
              <div class="qz-progress-bar-fill" style="width:${pct}%"></div>
            </div>
            <div class="qz-prog-cat-sub">
              <span>${pct}% dekket</span>
              <span>${c.avgBestScore !== null && c.avgBestScore !== undefined ? `Snitt ${c.avgBestScore}p` : "Ikke startet"}</span>
            </div>
          </button>
        `;
      }).join("");
      el.progressCategoryGrid.querySelectorAll("[data-prog-cat]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const cid = btn.dataset.progCat;
          if (!cid) return;
          app.progress.categoryFilter = cid;
          app.progress.typeFilter = "all";
          app.progress.statusFilter = "all";
          app.progress.activeTab = "questions";
          if (el.progressCatFilter) el.progressCatFilter.value = cid;
          if (el.progressTypeFilter) el.progressTypeFilter.value = "all";
          renderProgressDashboard();
        });
      });
    }

    if (el.progressCatFilter) {
      const catOpts = [`<option value="all">Alle temaer</option>`].concat(
        cats.map((c) => `<option value="${esc(c.id)}">${esc(c.name)} (${c.answered}/${c.total})</option>`),
      );
      el.progressCatFilter.innerHTML = catOpts.join("");
      el.progressCatFilter.value = cats.some((c) => c.id === app.progress.categoryFilter)
        ? app.progress.categoryFilter
        : "all";
    }

    const presentTypes = Array.from(new Set(allQuestions.map((q) => q.type || "kort")));
    if (el.progressTypeFilter) {
      const typeOpts = [`<option value="all">Alle oppgavetyper</option>`].concat(
        presentTypes.map((t) => `<option value="${esc(t)}">${esc(QTYPE_LABELS[t] || t)}</option>`),
      );
      el.progressTypeFilter.innerHTML = typeOpts.join("");
      el.progressTypeFilter.value = presentTypes.includes(app.progress.typeFilter)
        ? app.progress.typeFilter
        : "all";
    }

    if (el.progressSort) {
      el.progressSort.value = app.progress.sortBy || "default";
    }

    el.progressStatusPills?.querySelectorAll("[data-prog-status]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.progStatus === app.progress.statusFilter);
    });

    const searchQ = (app.progress.search || "").trim().toLowerCase();
    const filtered = allQuestions.filter((q) => {
      if (app.progress.statusFilter === "answered" && !q.answered) return false;
      if (app.progress.statusFilter === "unanswered" && q.answered) return false;
      if (app.progress.statusFilter === "weak" && (!q.answered || (q.bestScore || 0) >= 700)) return false;
      if (app.progress.categoryFilter !== "all" && q.category !== app.progress.categoryFilter) return false;
      if (app.progress.typeFilter !== "all" && (q.type || "kort") !== app.progress.typeFilter) return false;
      if (searchQ) {
        const hay = `${q.prompt || ""} ${q.source || ""} ${q.categoryName || ""}`.toLowerCase();
        if (!hay.includes(searchQ)) return false;
      }
      return true;
    });

    const sortBy = app.progress.sortBy || "default";
    if (el.btnResetProgressFilters) {
      const hasActiveFilters = app.progress.statusFilter !== "all"
        || app.progress.categoryFilter !== "all"
        || app.progress.typeFilter !== "all"
        || sortBy !== "default"
        || searchQ.length > 0;
      el.btnResetProgressFilters.classList.toggle("hidden", !hasActiveFilters);
    }
    if (sortBy === "score_asc") {
      filtered.sort((a, b) => {
        if (a.answered !== b.answered) return a.answered ? -1 : 1;
        return ((a.bestScore ?? 0) - (b.bestScore ?? 0)) || ((a.lastScore ?? 0) - (b.lastScore ?? 0));
      });
    } else if (sortBy === "score_desc") {
      filtered.sort((a, b) => {
        if (a.answered !== b.answered) return a.answered ? -1 : 1;
        return ((b.bestScore ?? 0) - (a.bestScore ?? 0)) || ((b.lastScore ?? 0) - (a.lastScore ?? 0));
      });
    } else if (sortBy === "recent") {
      filtered.sort((a, b) => {
        if (a.answered !== b.answered) return a.answered ? -1 : 1;
        return (b.lastAnsweredAt || 0) - (a.lastAnsweredAt || 0);
      });
    } else if (sortBy === "attempts_desc") {
      filtered.sort((a, b) => ((b.attempts || 0) - (a.attempts || 0)) || ((a.bestScore ?? 9999) - (b.bestScore ?? 9999)));
    } else if (sortBy === "unanswered_first") {
      filtered.sort((a, b) => {
        if (a.answered !== b.answered) return a.answered ? 1 : -1;
        return (a.bestScore ?? 0) - (b.bestScore ?? 0);
      });
    }

    if (el.progressListMeta) {
      el.progressListMeta.textContent = `Viser ${filtered.length} av ${allQuestions.length} spørsmål`;
    }

    if (!el.progressQuestionList) return;
    if (!filtered.length) {
      el.progressQuestionList.innerHTML = `<div class="qz-muted" style="padding:1rem 0;">Ingen spørsmål matcher filteret.</div>`;
      return;
    }

    el.progressQuestionList.innerHTML = filtered.map((q) => {
      const typeLbl = QTYPE_LABELS[q.type] || q.type || "Oppgave";
      const diffLbl = DIFF_LABELS[q.difficulty] || q.difficulty || "";
      const scoreCls = progressScoreClass(q);
      const scoreText = q.answered
        ? `${q.bestScore} p`
        : "Ubesvart";
      const metaSub = q.answered
        ? `${q.attempts} ${q.attempts === 1 ? "forsøk" : "forsøk"} &bull; Sist: ${q.lastScore} p${q.lastAnsweredAt ? ` (${formatAttemptDate(q.lastAnsweredAt)})` : ""}`
        : "Ikke besvart enda";

      const attemptsRows = (q.recentAttempts || []).map((a) => {
        const modeTxt = MODE_LABELS[a.gamemode] || a.gamemode || "";
        const timeTxt = a.responseTime != null ? ` &bull; ${Number(a.responseTime).toFixed(1)}s` : "";
        const dateTxt = a.answeredAt ? formatAttemptDate(a.answeredAt) : "";
        return `
          <div class="qz-prog-attempt-row">
            <div class="qz-prog-attempt-top">
              <strong>${a.score} p</strong>
              <span class="qz-muted">${esc(modeTxt)}${a.graderLabel ? ` (${esc(a.graderLabel)})` : ""}${timeTxt}</span>
              <span class="qz-muted">${esc(dateTxt)}</span>
            </div>
            ${a.feedback ? `<div class="qz-prog-attempt-fb">${esc(a.feedback)}</div>` : ""}
          </div>
        `;
      }).join("");

      return `
        <details class="qz-prog-item">
          <summary class="qz-prog-summary">
            <div class="qz-prog-qmain">
              <div class="qz-prog-qbadges">
                <span class="qz-prog-chip">${esc(q.categoryName || q.category || "")}</span>
                <span class="qz-prog-chip">${esc(typeLbl)}</span>
                ${diffLbl ? `<span class="qz-prog-chip">${esc(diffLbl)}</span>` : ""}
                ${q.source ? `<span class="qz-muted" style="font-size:0.78rem;">${esc(q.source)}</span>` : ""}
              </div>
              <div class="qz-prog-qtext">${esc(q.prompt || "")}</div>
              <div class="qz-prog-qsub">${metaSub}</div>
            </div>
            <div class="qz-prog-score-col">
              <span class="qz-prog-score-pill ${scoreCls}">${scoreText}</span>
            </div>
          </summary>
          <div class="qz-prog-details-body">
            ${attemptsRows || `<div class="qz-muted">Ingen registrerte forsøk på dette spørsmålet enda.</div>`}
          </div>
        </details>
      `;
    }).join("");
  }

  async function openProgressView(subjectId = null) {
    if (!app.auth.user || !app.auth.token) {
      openAuthModal("login", true);
      return;
    }
    const targetSubj = subjectId || app.progress.subject || app.settings.subject || "";
    const qs = targetSubj ? `?subject=${encodeURIComponent(targetSubj)}` : "";
    showView("progress");
    if (el.progressQuestionList && !app.progress.data) {
      el.progressQuestionList.innerHTML = `<div class="qz-muted" style="padding:1rem 0;">Laster progresjon...</div>`;
    }
    try {
      const resp = await fetch(`/api/quiz/progress${qs}`, { headers: authHeaders() });
      const data = await resp.json();
      if (resp.status === 401) {
        app.auth.token = null;
        app.auth.user = null;
        try { localStorage.removeItem(AUTH_TOKEN_KEY); } catch (_) {}
        updateAuthHeaderUI();
        showView(app.lastNonProgressView || "setup");
        openAuthModal("login", true);
        return;
      }
      if (!data.ok) {
        showToast(data.error || "Kunne ikke laste progresjon.");
        return;
      }
      app.progress.data = data;
      renderProgressDashboard();
    } catch (_) {
      showToast("Nettverksfeil ved lasting av progresjon.");
    }
  }

  // -------------------------------------------------------------------------
  // SETUP UI
  // -------------------------------------------------------------------------
  const NON_PROSE_TYPES = new Set(["flervalg", "kode", "beregning", "c_prog"]);

  function getModeEligibleBuckets(subj) {
    if (!subj) return [];
    const buckets = Array.isArray(subj.facetBuckets) ? subj.facetBuckets : [];
    if (app.settings.gamemode === "fritekst") return buckets;
    return buckets.filter((b) => !NON_PROSE_TYPES.has(b.t) && !b.g);
  }

  function normalizeFilterSelections(subj) {
    if (!subj) return;
    const cats = subj.categories || [];
    const validCatIds = new Set(cats.map((c) => c.id));
    app.settings.categories = (app.settings.categories || []).filter((id) => validCatIds.has(id));
    if (!app.settings.categories.length) {
      app.settings.categories = cats.map((c) => c.id);
    }

    const typeOpts = getAvailableQuestionTypes(subj);
    const validTypeIds = new Set(typeOpts.map((o) => o.id));
    let selTypes = Array.isArray(app.settings.questionTypes)
      ? app.settings.questionTypes.filter((id) => validTypeIds.has(id))
      : [];
    if (!selTypes.length) {
      if (app.settings.questionType && validTypeIds.has(app.settings.questionType)) {
        selTypes = [app.settings.questionType];
      } else {
        selTypes = typeOpts.map((o) => o.id);
      }
    }
    app.settings.questionTypes = selTypes;
    app.settings.questionType = selTypes.length === 1 ? selTypes[0] : "all";

    const origOpts = getAvailableOrigins(subj);
    const validOrigIds = new Set(origOpts.map((o) => o.id));
    let selOrigs = Array.isArray(app.settings.origins)
      ? app.settings.origins.filter((id) => validOrigIds.has(id))
      : [];
    if (!selOrigs.length) {
      selOrigs = origOpts.map((o) => o.id);
    }
    app.settings.origins = selOrigs;

    const activeOrigSet = new Set(selOrigs);
    const modeBuckets = getModeEligibleBuckets(subj);
    const modeSgSet = new Set();
    modeBuckets.forEach((b) => (b.s || []).forEach((gid) => modeSgSet.add(gid)));
    const validSgIds = new Set(
      (subj.sourceGroups || [])
        .filter((sg) => (!activeOrigSet.size || activeOrigSet.has(sg.origin)) && (!modeBuckets.length || modeSgSet.has(sg.id)))
        .map((sg) => sg.id),
    );
    app.settings.sourceGroups = Array.isArray(app.settings.sourceGroups)
      ? app.settings.sourceGroups.filter((id) => validSgIds.has(id))
      : [];
  }

  function computeCrossCounts(subj) {
    const buckets = getModeEligibleBuckets(subj);
    const selCats = new Set(app.settings.categories || []);
    const selTypes = new Set(app.settings.questionTypes || []);
    const selOrigs = new Set(app.settings.origins || []);
    const selGroups = new Set(app.settings.sourceGroups || []);
    const hasCatFilter = selCats.size > 0;
    const hasTypeFilter = selTypes.size > 0;
    const hasOrigFilter = selOrigs.size > 0;
    const hasGroupFilter = selGroups.size > 0;

    const byCategory = {};
    const byType = {};
    const byOrigin = {};
    const bySourceGroup = {};
    let totalMatching = 0;

    for (const b of buckets) {
      const bGroups = Array.isArray(b.s) ? b.s : [];
      const matchCat = !hasCatFilter || selCats.has(b.c);
      const matchType = !hasTypeFilter || selTypes.has(b.t);
      const matchOrig = !hasOrigFilter || selOrigs.has(b.o);
      const matchGroup = !hasGroupFilter || bGroups.some((g) => selGroups.has(g));

      if (matchType && matchOrig && matchGroup) {
        byCategory[b.c] = (byCategory[b.c] || 0) + b.n;
      }
      if (matchCat && matchOrig && matchGroup) {
        byType[b.t] = (byType[b.t] || 0) + b.n;
      }
      if (matchCat && matchType) {
        byOrigin[b.o] = (byOrigin[b.o] || 0) + b.n;
      }
      if (matchCat && matchType && matchOrig) {
        for (const gid of bGroups) {
          bySourceGroup[gid] = (bySourceGroup[gid] || 0) + b.n;
        }
      }
      if (matchCat && matchType && matchOrig && matchGroup) {
        totalMatching += b.n;
      }
    }
    return { byCategory, byType, byOrigin, bySourceGroup, totalMatching };
  }

  function refreshAllFilterChips() {
    const subj = getSelectedSubjectObj();
    if (!subj) return;
    normalizeFilterSelections(subj);
    const counts = computeCrossCounts(subj);
    renderCategoryChips(counts);
    renderQuestionTypePills(counts);
    renderOriginChips(counts);
    renderSourceGroupChips(counts);
    renderSetupSummary(counts.totalMatching);
  }

  function renderSetupSummary(matchingCount) {
    const subj = getSelectedSubjectObj();
    if (el.setupFilterSummary && subj) {
      const total = typeof matchingCount === "number"
        ? matchingCount
        : computeCrossCounts(subj).totalMatching;
      const parts = [];
      const cats = subj.categories || [];
      const validCatIds = new Set(cats.map((c) => c.id));
      const selCats = (app.settings.categories || []).filter((id) => validCatIds.has(id));
      if (cats.length > 0 && selCats.length > 0 && selCats.length < cats.length) {
        parts.push(`${selCats.length} av ${cats.length} temaer`);
      }

      const availTypes = getAvailableQuestionTypes(subj);
      const selTypes = (app.settings.questionTypes || []).filter((id) => availTypes.some((o) => o.id === id));
      if (availTypes.length > 1 && selTypes.length > 0 && selTypes.length < availTypes.length) {
        parts.push(
          selTypes.length <= 2
            ? selTypes.map((t) => QTYPE_LABELS[t] || t).join(", ")
            : `${selTypes.length} oppgavetyper`,
        );
      }

      const availOrigins = getAvailableOrigins(subj);
      const selOrigins = (app.settings.origins || []).filter((id) => availOrigins.some((o) => o.id === id));
      if (availOrigins.length > 1 && selOrigins.length > 0 && selOrigins.length < availOrigins.length) {
        const shortNames = { eksamen: "Eksamen", pensum: "Pensum", ai: "KI" };
        parts.push(selOrigins.map((o) => shortNames[o] || ORIGIN_LABELS[o] || o).join(", "));
      }

      const selGroups = app.settings.sourceGroups || [];
      if (selGroups.length > 0) {
        const sgMap = new Map((subj.sourceGroups || []).map((sg) => [sg.id, sg.label]));
        parts.push(
          selGroups.length <= 2
            ? selGroups.map((gid) => sgMap.get(gid) || gid).join(", ")
            : `${selGroups.length} sett`,
        );
      }

      const countWord = total === 1 ? "1 oppgave" : `${total} oppgaver`;
      el.setupFilterSummary.textContent = parts.length
        ? `${countWord} • ${parts.join(" • ")}`
        : `Alle oppgaver (${total})`;
      el.setupFilterSummary.classList.toggle("is-empty", total === 0);
    }

    if (el.setupSelectionSummary) {
      const modeLabel = MODE_LABELS[app.settings.gamemode] || "Quiz";
      const roundsVal = app.settings.essayRounds;
      const matchingN = typeof matchingCount === "number"
        ? matchingCount
        : (subj ? computeCrossCounts(subj).totalMatching : 0);
      const roundsTxt = roundsVal === -1
        ? `Alle valgte (${matchingN})`
        : (roundsVal === 0 ? "Uendelig" : `${roundsVal || 3} runder`);
      const diffLabel = DIFF_LABELS[app.settings.difficulty] || "Middels";
      const timerPart = app.settings.gamemode === "typeracer"
        ? ""
        : ` • ${TIMER_LABELS[app.settings.timer] || "Normal tid"}`;
      const subjLabel = subj ? subj.name : app.settings.subject;
      el.setupSelectionSummary.textContent = `${subjLabel} • ${modeLabel} • ${roundsTxt} • ${diffLabel}${timerPart}`;
    }
  }

  function renderGamemodeCards() {
    if (!el.gamemodeGrid) return;
    el.gamemodeGrid.querySelectorAll("[data-gamemode]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.gamemode === app.settings.gamemode);
    });
    if (el.fieldTimer) {
      el.fieldTimer.classList.toggle("hidden", app.settings.gamemode === "typeracer");
    }
    refreshAllFilterChips();
  }

  function renderSubjects() {
    if (!el.subjectGrid) return;
    el.subjectGrid.innerHTML = app.subjects.map((s) => {
      const isSelected = s.id === app.settings.subject;
      const countText = s.ready && s.questionCount ? `${s.questionCount} oppgaver` : "Kommer snart";
      return `
        <button type="button" class="qz-subj-card ${isSelected ? "active" : ""}" data-subject-id="${esc(s.id)}" ${s.ready ? "" : "disabled"}>
          <span class="qz-subj-card-name">${esc(s.name)}</span>
          <span class="qz-subj-card-count">${countText}</span>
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
        app.settings.questionType = "all";
        app.settings.questionTypes = [];
        app.settings.origins = [];
        app.settings.sourceGroups = [];
        app.sourceGroupsExpanded = false;
        renderSubjects();
        refreshAllFilterChips();
      });
    });
  }

  function getAvailableQuestionTypes(subj) {
    if (!subj) return [];
    const opts = [];
    const isFritekst = app.settings.gamemode === "fritekst";
    const begrepCount = subj.begrepCount || 0;
    const droftingCount = subj.droftingCount || 0;
    const shortCount = subj.shortCount || 0;
    const eksempelKortsvarCount = subj.eksempelKortsvarCount || 0;
    const kodeCount = isFritekst ? (subj.kodeCount || 0) : 0;
    const cProgCount = isFritekst ? (subj.cProgCount || 0) : 0;
    const beregningCount = isFritekst ? (subj.beregningCount || 0) : 0;
    const flervalgCount = isFritekst ? (subj.flervalgCount || 0) : 0;

    if (flervalgCount > 0) opts.push({ id: "flervalg", label: `Flervalg (${flervalgCount})` });
    if (eksempelKortsvarCount > 0) opts.push({ id: "eksempel_kortsvar", label: `Eksempler på kortsvar (${eksempelKortsvarCount})` });
    if (begrepCount > 0) opts.push({ id: "begrep", label: `Begrep (${begrepCount})` });
    if (shortCount > 0) opts.push({ id: "kort", label: `Redegjørelse (${shortCount})` });
    if (kodeCount > 0) opts.push({ id: "kode", label: `Kode & Systemkall (${kodeCount})` });
    if (cProgCount > 0) opts.push({ id: "c_prog", label: `C-programmering (${cProgCount})` });
    if (beregningCount > 0) opts.push({ id: "beregning", label: `Beregning & Sporing (${beregningCount})` });
    if (droftingCount > 0) opts.push({ id: "drofting", label: `Drøfting (${droftingCount})` });
    return opts;
  }

  function renderQuestionTypePills(crossCounts) {
    if (!el.fieldQuestionType || !el.questionTypeGrid) return;
    const subj = getSelectedSubjectObj();
    const opts = getAvailableQuestionTypes(subj);

    el.fieldQuestionType.classList.toggle("hidden", opts.length <= 1);
    if (opts.length <= 1) {
      app.settings.questionType = "all";
      app.settings.questionTypes = opts.map((o) => o.id);
      el.btnToggleAllQTypes?.classList.add("hidden");
      return;
    }

    const counts = crossCounts || computeCrossCounts(subj);
    const hasBuckets = Boolean(subj && Array.isArray(subj.facetBuckets));
    const selected = app.settings.questionTypes || [];
    const isNarrowed = selected.length < opts.length;
    if (el.qtypeCountMeta) {
      el.qtypeCountMeta.textContent = isNarrowed ? `${selected.length} av ${opts.length}` : `Alle (${opts.length})`;
      el.qtypeCountMeta.classList.toggle("is-narrowed", isNarrowed);
    }
    el.btnToggleAllQTypes?.classList.toggle("hidden", !isNarrowed);

    el.questionTypeGrid.innerHTML = opts.map((o) => {
      const isSel = selected.includes(o.id);
      const n = hasBuckets ? (counts.byType[o.id] || 0) : null;
      const chipLabel = n !== null ? `${QTYPE_LABELS[o.id] || o.id} (${n})` : o.label;
      return `
        <button type="button" class="qz-cat-chip ${isSel ? "selected" : ""}${n === 0 ? " is-zero" : ""}" data-qtype="${o.id}">
          ${esc(chipLabel)}
        </button>
      `;
    }).join("");

    el.questionTypeGrid.querySelectorAll("[data-qtype]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const qid = btn.dataset.qtype;
        if (!qid) return;
        const idx = app.settings.questionTypes.indexOf(qid);
        if (idx >= 0) {
          if (app.settings.questionTypes.length <= 1) return;
          app.settings.questionTypes.splice(idx, 1);
        } else {
          app.settings.questionTypes.push(qid);
        }
        refreshAllFilterChips();
      });
    });
  }

  function getAvailableOrigins(subj) {
    if (!subj) return [];
    const counts = subj.originCounts || {};
    return ORIGIN_ORDER
      .filter((id) => (counts[id] || 0) > 0)
      .map((id) => ({ id, label: `${ORIGIN_LABELS[id] || id} (${counts[id]})` }));
  }

  function renderOriginChips(crossCounts) {
    if (!el.fieldOrigins || !el.originChips) return;
    const subj = getSelectedSubjectObj();
    const opts = getAvailableOrigins(subj);

    el.fieldOrigins.classList.toggle("hidden", opts.length <= 1);
    if (opts.length <= 1) {
      app.settings.origins = opts.map((o) => o.id);
      el.btnToggleAllOrigins?.classList.add("hidden");
      return;
    }

    const counts = crossCounts || computeCrossCounts(subj);
    const hasBuckets = Boolean(subj && Array.isArray(subj.facetBuckets));
    const selected = app.settings.origins || [];
    const isNarrowed = selected.length < opts.length;
    if (el.originCountMeta) {
      el.originCountMeta.textContent = isNarrowed ? `${selected.length} av ${opts.length}` : `Alle (${opts.length})`;
      el.originCountMeta.classList.toggle("is-narrowed", isNarrowed);
    }
    el.btnToggleAllOrigins?.classList.toggle("hidden", !isNarrowed);

    el.originChips.innerHTML = opts.map((o) => {
      const isSel = selected.includes(o.id);
      const n = hasBuckets ? (counts.byOrigin[o.id] || 0) : null;
      const chipLabel = n !== null ? `${ORIGIN_LABELS[o.id] || o.id} (${n})` : o.label;
      return `
        <button type="button" class="qz-cat-chip ${isSel ? "selected" : ""}${n === 0 ? " is-zero" : ""}" data-origin="${o.id}">
          ${esc(chipLabel)}
        </button>
      `;
    }).join("");

    el.originChips.querySelectorAll("[data-origin]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const oid = btn.dataset.origin;
        if (!oid) return;
        const idx = app.settings.origins.indexOf(oid);
        if (idx >= 0) {
          if (app.settings.origins.length <= 1) return;
          app.settings.origins.splice(idx, 1);
        } else {
          app.settings.origins.push(oid);
        }
        refreshAllFilterChips();
      });
    });
  }

  function renderSourceGroupChips(crossCounts) {
    if (!el.fieldSourceGroups || !el.sourceGroupChips) return;
    const subj = getSelectedSubjectObj();
    if (!subj) {
      el.fieldSourceGroups.classList.add("hidden");
      return;
    }

    const availOrigins = getAvailableOrigins(subj);
    const activeOrigSet = new Set(app.settings.origins || []);
    const isOriginsNarrowed = availOrigins.length > 1 && activeOrigSet.size > 0 && activeOrigSet.size < availOrigins.length;
    const modeBuckets = getModeEligibleBuckets(subj);
    const modeSgSet = new Set();
    modeBuckets.forEach((b) => (b.s || []).forEach((gid) => modeSgSet.add(gid)));

    const availGroups = (subj.sourceGroups || []).filter(
      (sg) => (!activeOrigSet.size || activeOrigSet.has(sg.origin)) && (!modeBuckets.length || modeSgSet.has(sg.id)),
    );
    const canFilterGroups = availGroups.length > 1;
    const selGroups = app.settings.sourceGroups || [];
    const autoOpen = isOriginsNarrowed || selGroups.length > 0;
    const showRow = canFilterGroups && (app.sourceGroupsExpanded || autoOpen);

    if (el.btnToggleSourceGroups) {
      el.btnToggleSourceGroups.classList.toggle("hidden", !canFilterGroups || autoOpen);
      el.btnToggleSourceGroups.innerHTML = app.sourceGroupsExpanded ? "Skjul sett &#9652;" : "Velg sett &#9662;";
    }

    el.fieldSourceGroups.classList.toggle("hidden", !showRow);
    if (!showRow) return;

    const counts = crossCounts || computeCrossCounts(subj);
    const hasBuckets = Boolean(Array.isArray(subj.facetBuckets));
    const isNarrowed = selGroups.length > 0;

    if (el.sourceGroupCountMeta) {
      el.sourceGroupCountMeta.textContent = isNarrowed
        ? `${selGroups.length} valgt`
        : `Alle (${availGroups.length})`;
      el.sourceGroupCountMeta.classList.toggle("is-narrowed", isNarrowed);
    }
    el.btnClearSourceGroups?.classList.toggle("hidden", !isNarrowed);

    el.sourceGroupChips.innerHTML = availGroups.map((sg) => {
      const isSel = selGroups.includes(sg.id);
      const n = hasBuckets ? (counts.bySourceGroup[sg.id] || 0) : sg.count;
      return `
        <button type="button" class="qz-cat-chip ${isSel ? "selected" : ""}${n === 0 ? " is-zero" : ""}" data-sg-id="${esc(sg.id)}">
          ${esc(sg.label)} (${n})
        </button>
      `;
    }).join("");

    el.sourceGroupChips.querySelectorAll("[data-sg-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const gid = btn.dataset.sgId;
        if (!gid) return;
        const cur = Array.isArray(app.settings.sourceGroups) ? [...app.settings.sourceGroups] : [];
        const idx = cur.indexOf(gid);
        if (idx >= 0) {
          cur.splice(idx, 1);
        } else {
          cur.push(gid);
        }
        app.settings.sourceGroups = cur;
        refreshAllFilterChips();
      });
    });
  }

  function renderCategoryChips(crossCounts) {
    const subj = getSelectedSubjectObj();
    if (!subj || !el.categoryChips) return;
    const cats = subj.categories || [];
    const counts = crossCounts || computeCrossCounts(subj);
    const hasBuckets = Boolean(Array.isArray(subj.facetBuckets));

    const isNarrowed = cats.length > 0 && app.settings.categories.length < cats.length;
    if (el.catCountMeta) {
      el.catCountMeta.textContent = isNarrowed ? `${app.settings.categories.length} av ${cats.length}` : `Alle (${cats.length})`;
      el.catCountMeta.classList.toggle("is-narrowed", isNarrowed);
    }
    el.btnToggleAllCats?.classList.toggle("hidden", !isNarrowed);

    el.categoryChips.innerHTML = cats.map((c) => {
      const isSel = app.settings.categories.includes(c.id);
      const n = hasBuckets ? (counts.byCategory[c.id] || 0) : null;
      const name = c.shortName || c.name;
      const chipLabel = n !== null ? `${name} (${n})` : name;
      return `
        <button type="button" class="qz-cat-chip ${isSel ? "selected" : ""}${n === 0 ? " is-zero" : ""}" data-cat-id="${esc(c.id)}">
          ${esc(chipLabel)}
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
        refreshAllFilterChips();
      });
    });
  }

  function syncSettingsUI() {
    if (el.inputHostPlayerName && !el.inputHostPlayerName.value) {
      el.inputHostPlayerName.value = localStorage.getItem("spillhjornet_player_name") || "";
    }
    el.setFtRounds.value = String(
      app.settings.essayRounds === -1 ? -1 : (app.settings.essayRounds === 0 ? 0 : (app.settings.essayRounds || 3)),
    );
    el.setFtDifficulty.value = app.settings.difficulty || "medium";
    el.setFtTimer.value = TIMER_LABELS[app.settings.timer] ? app.settings.timer : "normal";
    renderSubjects();
    renderGamemodeCards();
    syncSoloTogglesUI();
    renderSetupSummary();

    el.btnStartQuiz.disabled = false;
    if (app.roomCode && app.isHost) {
      el.btnStartQuiz.textContent = "Lagre og tilbake";
    } else if (app.setupTab === "solo") {
      el.btnStartQuiz.textContent = "Start nå";
    } else {
      el.btnStartQuiz.textContent = "Opprett party-rom";
    }
  }

  // -------------------------------------------------------------------------
  // UNIFIED ROOM LOBBY
  // -------------------------------------------------------------------------
  function renderLobby(state) {
    const subj = state.subjectInfo;
    const s = state.settings || {};
    const modeLabel = MODE_LABELS[s.gamemode] || "Quiz";
    const diffLabel = DIFF_LABELS[s.difficulty] || "Middels";
    const selTypes = Array.isArray(s.questionTypes) ? s.questionTypes : [];
    const availTypes = getAvailableQuestionTypes(app.subjects.find((x) => x.id === s.subject) || subj);
    let qtypePart = "";
    if (selTypes.length > 0 && (!availTypes.length || selTypes.length < availTypes.length)) {
      qtypePart = selTypes.length <= 2
        ? ` • ${selTypes.map((t) => QTYPE_LABELS[t] || t).join(", ")}`
        : ` • ${selTypes.length} oppgavetyper`;
    } else if (s.questionType && s.questionType !== "all") {
      qtypePart = ` • ${QTYPE_LABELS[s.questionType] || s.questionType}`;
    }
    const selOrigins = Array.isArray(s.origins) ? s.origins : [];
    const availOrigins = getAvailableOrigins(app.subjects.find((x) => x.id === s.subject) || subj);
    let originPart = "";
    if (selOrigins.length > 0 && (!availOrigins.length || selOrigins.length < availOrigins.length)) {
      const shortNames = { eksamen: "Eksamen", pensum: "Pensum", ai: "KI" };
      originPart = ` • ${selOrigins.map((o) => shortNames[o] || ORIGIN_LABELS[o] || o).join(", ")}`;
    }
    const timePart = s.gamemode === "typeracer" ? "" : ` • ${TIMER_LABELS[s.timer] || "Normal tid"}`;
    const unansweredPart = s.onlyUnanswered
      ? " • Kun ubesvarte"
      : (s.prioritizeWeak ? " • Prioriterer svake/ubesvarte" : "");

    el.lobbyCode.textContent = state.roomCode || "----";
    const roundsPart = s.essayRounds === -1
      ? "Alle valgte"
      : (s.essayRounds === 0 ? "Uendelig runder" : `${s.essayRounds || 3} runder`);
    el.lobbyMeta.textContent = `${modeLabel} • ${subj ? subj.name : s.subject}${qtypePart}${originPart} • ${roundsPart} • ${diffLabel}${timePart}${unansweredPart}`;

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
        ? `<span class="qz-lobby-status-badge">Ser resultater</span>`
        : (isReady ? `<span class="ft-ready-badge">Klar</span>` : "");
      return `
        <span class="qz-lobby-player-pill">
          <span class="qz-score-dot" style="background: ${esc(p.color || "#38bdf8")};"></span>
          <span>${esc(p.name)}${isMe ? " (Deg)" : ""}</span>
          ${badgeHtml}
          ${(state.isHost && !isMe)
            ? `<button type="button" class="qz-kick-btn" data-kick-pid="${esc(p.id)}" title="Fjern">&times;</button>`
            : ""}
        </span>
      `;
    }).join("");

    el.lobbyPlayersGrid.querySelectorAll("[data-kick-pid]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          const resp = await fetch("/api/quiz/kick", {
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
      el.btnLobbyReady.classList.toggle("qz-primary-btn", !myReady);
      el.btnLobbyReady.classList.toggle("qz-ghost-btn", myReady);
      el.btnLobbyReady.classList.toggle("is-ready", myReady);
      el.btnLobbyReady.textContent = myReady
        ? "Klar (venter på andre)"
        : "Klar til å starte";
    }
  }

  // -------------------------------------------------------------------------
  // MARGIN LEADERBOARD, HEADER & RESULTS
  // -------------------------------------------------------------------------
  function renderLeaderboard(state) {
    if (!el.lbList || !state) return;
    const g = state.game || {};
    const lb = state.leaderboard || state.players || [];
    const lockedSet = new Set(g.lockedIds || []);
    const readReadySet = new Set(g.readyReadIds || []);
    const readySet = new Set(g.readyNextIds || []);
    const raceMap = {};
    (g.raceLanes || []).forEach((l) => { raceMap[l.playerId] = l; });
    const roundScoreMap = {};
    (g.roundResults || []).forEach((r) => { roundScoreMap[r.playerId] = r.score; });

    if (el.lbRoundMeta) {
      el.lbRoundMeta.textContent = g.totalRounds > 0
        ? `Runde ${g.currentRound}/${g.totalRounds}`
        : (g.currentRound > 0 ? `Runde ${g.currentRound} (∞)` : "");
    }

    el.lbList.innerHTML = lb.map((p, idx) => {
      const isMe = p.id === app.playerId;
      const isLeader = idx === 0 && p.score > 0;
      let statusHtml = "";

      if (g.phase === "reading") {
        statusHtml = readReadySet.has(p.id)
          ? `<span class="qz-lb-status is-done">Klar</span>`
          : `<span class="qz-lb-status">Leser...</span>`;
      } else if (g.phase === "writing") {
        const isMc = g.question && g.question.type === "flervalg";
        statusHtml = lockedSet.has(p.id)
          ? `<span class="qz-lb-status is-done">${isMc ? "Svart" : "Levert"}</span>`
          : `<span class="qz-lb-status">${isMc ? "Velger..." : "Skriver..."}</span>`;
      } else if (g.phase === "racing") {
        const lane = raceMap[p.id];
        if (g.gamemode === "kombo") {
          if (lockedSet.has(p.id)) {
            statusHtml = `<span class="qz-lb-status is-done">Levert</span>`;
          } else if (lane && lane.finished) {
            statusHtml = `<span class="qz-lb-status is-done">Skriver svar...</span>`;
          } else {
            statusHtml = `<span class="qz-lb-status">TypeRace ${Math.round(lane ? lane.progressPct : 0)}%</span>`;
          }
        } else {
          if (lane && lane.finished) {
            statusHtml = `<span class="qz-lb-status is-done">I mål (${lane.wpm} WPM)</span>`;
          } else {
            statusHtml = `<span class="qz-lb-status">${Math.round(lane ? lane.progressPct : 0)}% • ${lane ? lane.wpm : 0} WPM</span>`;
          }
        }
      } else if (g.phase === "grading") {
        statusHtml = `<span class="qz-lb-status">Vurderes...</span>`;
      } else if (g.phase === "reveal") {
        const gained = roundScoreMap[p.id];
        const gainCls = gained !== undefined && gained < 0 ? " is-neg" : "";
        const gainTxt = gained !== undefined ? (gained > 0 ? `+${gained}` : `${gained}`) : "";
        const gainTag = gainTxt ? `<span class="qz-lb-delta${gainCls}">${gainTxt}</span>` : "";
        const readyTag = readySet.has(p.id) ? `<span class="qz-lb-status is-done">Klar</span>` : "";
        statusHtml = `${gainTag}${readyTag}`;
      }

      return `
        <div class="qz-lb-row ${isLeader ? "is-leader" : ""} ${isMe ? "is-me" : ""}">
          <div class="qz-lb-row-top">
            <div class="qz-lb-player">
              <span class="qz-lb-rank">${idx + 1}.</span>
              <span class="qz-score-dot" style="background: ${esc(p.color || "#38bdf8")};"></span>
              <span class="qz-lb-name">${esc(p.name)}${isMe && lb.length > 1 ? " (Deg)" : ""}</span>
            </div>
            <span class="qz-lb-score">${p.score}</span>
          </div>
          ${statusHtml ? `<div class="qz-lb-row-sub">${statusHtml}</div>` : ""}
        </div>
      `;
    }).join("");
  }

  function renderSubjectProgress(state) {
    if (!el.subjectProgressAside || !state) return;
    const sp = state.subjectProgress;
    const subjName = (sp && sp.subjectName) || state.subjectInfo?.name || app.settings.subject || "-";
    if (el.spSubjectName) el.spSubjectName.textContent = subjName;

    if (!sp) {
      el.spLoggedIn?.classList.add("hidden");
      el.spGuest?.classList.remove("hidden");
      return;
    }

    el.spGuest?.classList.add("hidden");
    el.spLoggedIn?.classList.remove("hidden");

    const total = Math.max(1, Number(sp.totalQuestions || 0));
    const answered = Math.max(0, Number(sp.answeredCount || 0));
    const mastered = Math.max(0, Number(sp.masteredCount || 0));
    const ansPct = Math.min(100, Math.round((answered / total) * 100));
    const masPct = Math.min(100, Math.round((mastered / total) * 100));

    if (el.spPct) el.spPct.textContent = `${ansPct}% (${masPct}% mestret)`;
    if (el.spBarAnswered) el.spBarAnswered.style.width = `${ansPct}%`;
    if (el.spBarMastered) el.spBarMastered.style.width = `${masPct}%`;
    if (el.spAnswered) el.spAnswered.textContent = `${answered} / ${sp.totalQuestions || 0}`;
    if (el.spMastered) el.spMastered.textContent = `${mastered}`;
    if (el.spAvg) el.spAvg.textContent = sp.avgBestScore != null ? `${sp.avgBestScore}` : "–";

    const cc = sp.currentCategory;
    if (el.spCatWrap) {
      if (cc && cc.total > 0) {
        el.spCatWrap.classList.remove("hidden");
        const cAns = Math.max(0, Number(cc.answered || 0));
        const cMas = Math.max(0, Number(cc.mastered || 0));
        const cAnsPct = Math.min(100, Math.round((cAns / cc.total) * 100));
        const cMasPct = Math.min(100, Math.round((cMas / cc.total) * 100));
        if (el.spCatName) el.spCatName.textContent = cc.name || cc.id;
        if (el.spCatMeta) el.spCatMeta.textContent = `${cAns} / ${cc.total}`;
        if (el.spCatBarAnswered) el.spCatBarAnswered.style.width = `${cAnsPct}%`;
        if (el.spCatBarMastered) el.spCatBarMastered.style.width = `${cMasPct}%`;
      } else {
        el.spCatWrap.classList.add("hidden");
      }
    }

    if (el.spSessionChips) {
      const sess = sp.session || {};
      const chips = [];
      if (sess.newAnswered > 0) chips.push(`<span class="qz-sp-chip is-new">+${sess.newAnswered} ny besvart</span>`);
      if (sess.improvedCount > 0) chips.push(`<span class="qz-sp-chip is-up">+${sess.improvedCount} ny rekord</span>`);
      if (sess.newlyMastered > 0) chips.push(`<span class="qz-sp-chip is-master">+${sess.newlyMastered} mestret</span>`);
      if (chips.length) {
        el.spSessionChips.innerHTML = chips.join("");
        el.spSessionChips.classList.remove("hidden");
      } else {
        el.spSessionChips.innerHTML = "";
        el.spSessionChips.classList.add("hidden");
      }
    }
  }

  function updateHeaderPills(state) {
    if (!state) return;
    const subj = state.subjectInfo;
    const gm = state.settings?.gamemode || "fritekst";
    if (el.pillMode) el.pillMode.textContent = MODE_LABELS[gm] || "Quiz";
    el.pillSubject.textContent = subj ? subj.name : state.settings.subject;
    el.pillRoomCode.textContent = state.roomCode || "----";
  }

  function renderResults(state) {
    const lb = state.leaderboard || state.players || [];
    const winner = lb[0];
    const gm = state.settings?.gamemode || "fritekst";
    const history = (state.game && state.game.history) || [];
    const rounds = Math.max(1, history.length || (state.settings?.essayRounds > 0 ? state.settings.essayRounds : 1));
    const maxPts = rounds * 1000;

    if (lb.length === 1 && winner) {
      if (gm === "fritekst") {
        el.resultsHeadline.textContent = `${winner.score} / ${maxPts} poeng`;
        el.resultsSubline.textContent = `Snitt: ${Math.round(winner.score / rounds)} / 1000 per oppgave`;
      } else {
        el.resultsHeadline.textContent = `${winner.score} poeng`;
        el.resultsSubline.textContent = `${MODE_LABELS[gm] || "Studere"} • ${rounds} ${rounds === 1 ? "runde" : "runder"} fullført`;
      }
    } else if (winner) {
      el.resultsHeadline.textContent = `${winner.name} vant!`;
      el.resultsSubline.textContent = `${winner.score} poeng • ${MODE_LABELS[gm] || "Studere"}`;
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

    el.reviewList.innerHTML = history.map((item, idx) => `
      <div class="qz-review-item">
        <div class="qz-review-meta">
          <span>${idx + 1}. ${esc(item.category)}</span>
          <span>${esc(item.source || "")}</span>
        </div>
        <div class="qz-review-q">${esc(item.question)}</div>
        ${item.code ? `<pre class="ft-code-block is-compact"><code>${esc(item.code)}</code></pre>` : ""}
        ${item.graph && window.renderStudereGraph ? window.renderStudereGraph(item.graph, { showSolution: true, compact: true }) : ""}
        ${item.correctAnswer ? `<div class="qz-review-ans">Riktig svar / vurdering: <strong>${esc(item.correctAnswer)}</strong></div>` : ""}
        ${item.explanation ? `
          <div class="qz-review-exp-label">Løsningsforslag</div>
          ${item.type === "c_prog"
            ? `<pre class="ft-code-block is-compact"><code>${esc(item.explanation)}</code></pre>`
            : `<p class="qz-review-exp">${esc(item.explanation)}</p>`}
        ` : ""}
      </div>
    `).join("");
  }

  // -------------------------------------------------------------------------
  // SYNC & POLLING
  // -------------------------------------------------------------------------
  function applyRoomState(state) {
    if (!state || !state.ok) return;
    app.roomState = state;
    app.isHost = Boolean(state.isHost);
    if (state.settings) {
      app.settings = { ...app.settings, ...state.settings };
    }
    updateHeaderPills(state);
    updateMindmapTopicContext(state);

    if (!state.isHost && !state.me) {
      stopPolling();
      clearSession();
      showToast("Fjernet fra rommet.");
      showView("setup");
      return;
    }

    if (state.status === "lobby") {
      if (window.FritekstMode) window.FritekstMode.reset();
      renderLobby(state);
      showView("lobby");
      return;
    }

    if (state.status === "playing") {
      showView("game");
      renderLeaderboard(state);
      renderSubjectProgress(state);
      if (window.FritekstMode) {
        window.FritekstMode.render(el.gamemodeMount, {
          state,
          myPlayerId: app.playerId,
          sendAction,
        });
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
        headers: authHeaders({ "Content-Type": "application/json" }),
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
        const resp = await fetch(`/api/quiz/state?${qs.toString()}`, { headers: authHeaders() });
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
      const phase = app.roomState && app.roomState.game && app.roomState.game.phase;
      const fast = app.roomState && app.roomState.status === "playing" && (phase === "reading" || phase === "racing");
      const delay = document.hidden ? 1400 : (fast ? 350 : 750);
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

  function clearSession() {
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
      const resp = await fetch("/api/quiz/join", {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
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
      app.joinUrl = `${window.location.origin}/studere/?join=${data.roomCode}`;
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
    el.tabSolo?.addEventListener("click", () => switchSetupTab("solo"));
    el.tabCreate?.addEventListener("click", () => switchSetupTab("create"));
    el.tabJoin?.addEventListener("click", () => switchSetupTab("join"));

    el.gamemodeGrid?.querySelectorAll("[data-gamemode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        app.settings.gamemode = btn.dataset.gamemode || "fritekst";
        renderGamemodeCards();
      });
    });

    el.formQuickJoin?.addEventListener("submit", (e) => {
      e.preventDefault();
      joinRoom(el.inputQuickCode.value, el.inputQuickName.value, el.btnQuickJoin);
    });

    el.btnToggleAllCats?.addEventListener("click", () => {
      const subj = getSelectedSubjectObj();
      if (!subj) return;
      app.settings.categories = (subj.categories || []).map((c) => c.id);
      refreshAllFilterChips();
    });

    el.btnToggleAllQTypes?.addEventListener("click", () => {
      const subj = getSelectedSubjectObj();
      app.settings.questionTypes = getAvailableQuestionTypes(subj).map((o) => o.id);
      refreshAllFilterChips();
    });

    el.btnToggleSourceGroups?.addEventListener("click", () => {
      app.sourceGroupsExpanded = !app.sourceGroupsExpanded;
      renderSourceGroupChips();
    });

    el.btnClearSourceGroups?.addEventListener("click", () => {
      app.settings.sourceGroups = [];
      refreshAllFilterChips();
    });

    el.btnToggleAllOrigins?.addEventListener("click", () => {
      const subj = getSelectedSubjectObj();
      app.settings.origins = getAvailableOrigins(subj).map((o) => o.id);
      refreshAllFilterChips();
    });

    el.setFtRounds?.addEventListener("change", () => {
      const v = parseInt(el.setFtRounds.value, 10);
      app.settings.essayRounds = Number.isNaN(v) ? 3 : v;
      renderSetupSummary();
    });
    el.setFtDifficulty?.addEventListener("change", () => {
      app.settings.difficulty = el.setFtDifficulty.value || "medium";
      renderSetupSummary();
    });
    el.setFtTimer?.addEventListener("change", () => {
      app.settings.timer = el.setFtTimer.value || "normal";
      renderSetupSummary();
    });
    el.togglePrioritizeWeak?.addEventListener("change", () => {
      const want = Boolean(el.togglePrioritizeWeak.checked);
      if (want && !app.auth.user) {
        el.togglePrioritizeWeak.checked = false;
        app.settings.prioritizeWeak = false;
        app.auth.afterLoginEnableToggle = "prioritizeWeak";
        openAuthModal("login", false);
        return;
      }
      app.prioritizeWeakUserTouched = true;
      app.settings.prioritizeWeak = want;
      if (want) app.settings.onlyUnanswered = false;
      syncSoloTogglesUI();
    });

    el.toggleOnlyUnanswered?.addEventListener("change", () => {
      const want = Boolean(el.toggleOnlyUnanswered.checked);
      if (want && !app.auth.user) {
        el.toggleOnlyUnanswered.checked = false;
        app.settings.onlyUnanswered = false;
        app.auth.afterLoginEnableToggle = "onlyUnanswered";
        openAuthModal("login", false);
        return;
      }
      app.prioritizeWeakUserTouched = true;
      app.settings.onlyUnanswered = want;
      if (want) app.settings.prioritizeWeak = false;
      syncSoloTogglesUI();
    });

    el.btnStartQuiz?.addEventListener("click", async () => {
      const isSolo = app.setupTab === "solo" && !(app.roomCode && app.isHost);
      const rawName = (el.inputHostPlayerName?.value || "").trim();
      const name = rawName || (isSolo ? (localStorage.getItem("spillhjornet_player_name") || "Student") : "");
      if (!name) {
        showToast("Skriv inn navnet ditt først.");
        el.inputHostPlayerName?.focus();
        return;
      }
      if (rawName) {
        try { localStorage.setItem("spillhjornet_player_name", rawName); } catch (_) {}
      }

      const payloadSettings = {
        ...app.settings,
        onlyUnanswered: isSolo ? Boolean(app.settings.onlyUnanswered) : false,
        prioritizeWeak: isSolo && Boolean(app.auth.user) ? Boolean(app.settings.prioritizeWeak) : false,
      };

      el.btnStartQuiz.disabled = true;
      el.btnStartQuiz.textContent = "Starter...";

      try {
        if (app.roomCode && app.isHost) {
          const resp = await fetch("/api/quiz/update-settings", {
            method: "POST",
            headers: authHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({
              roomCode: app.roomCode,
              hostToken: app.hostToken || "",
              playerId: app.playerId || "",
              settings: payloadSettings,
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
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            settings: payloadSettings,
            origin: window.location.origin,
            playerName: name,
            autoStart: isSolo,
          }),
        });
        const data = await resp.json();
        if (!data.ok) { showToast(data.error || "Kunne ikke opprette rom."); syncSettingsUI(); return; }
        app.roomCode = data.roomCode;
        app.hostToken = data.hostToken;
        app.playerId = data.playerId;
        app.isHost = true;
        app.joinUrl = data.joinUrl || `${window.location.origin}/studere/?join=${data.roomCode}`;
        applyRoomState(data.state);
        startPolling();
      } catch (_) {
        showToast("Nettverksfeil.");
        syncSettingsUI();
      }
    });

    el.btnCopyJoinLink?.addEventListener("click", async () => {
      const url = app.joinUrl || `${window.location.origin}/studere/?join=${app.roomCode}`;
      try {
        await navigator.clipboard.writeText(url);
        showToast("Invitasjonslenke kopiert");
      } catch (_) {
        showToast(url);
      }
    });

    el.btnAsideLogin?.addEventListener("click", () => {
      app.auth.afterLoginOpenProgress = false;
      app.auth.afterLoginEnableToggle = null;
      openAuthModal("login", false);
    });

    el.btnLobbyEdit?.addEventListener("click", () => {
      stopPolling();
      showView("setup");
      switchSetupTab("create");
      syncSettingsUI();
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

    el.btnLobbyLeave?.addEventListener("click", async () => {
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
      if (app.isHost && app.roomCode) {
        sendAction("play_again", {});
      } else {
        stopPolling();
        clearSession();
        showView("setup");
        syncSettingsUI();
      }
    });

    el.btnReturnToLobby?.addEventListener("click", () => {
      sendAction("return_to_lobby", {});
    });

    el.btnOpenProgress?.addEventListener("click", () => {
      openProgressView(app.progress.subject || app.settings.subject);
    });

    el.btnAuthHeader?.addEventListener("click", () => {
      if (app.auth.user) {
        openProgressView(app.progress.subject || app.settings.subject);
      } else {
        openAuthModal("login", false);
      }
    });

    el.btnProgressBack?.addEventListener("click", () => {
      if (app.roomCode && app.roomState) {
        applyRoomState(app.roomState);
      } else {
        showView("setup");
      }
    });

    el.btnProgressLogout?.addEventListener("click", () => {
      handleLogout();
    });

    el.progressStatusPills?.querySelectorAll("[data-prog-status]").forEach((btn) => {
      btn.addEventListener("click", () => {
        app.progress.statusFilter = btn.dataset.progStatus || "all";
        renderProgressDashboard();
      });
    });

    el.progressSectionTabs?.querySelectorAll("[data-prog-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextTab = btn.dataset.progTab === "questions" ? "questions" : "overview";
        if (app.progress.activeTab === nextTab) return;
        app.progress.activeTab = nextTab;
        renderProgressDashboard();
      });
    });

    el.btnResetProgressFilters?.addEventListener("click", () => {
      app.progress.statusFilter = "all";
      app.progress.categoryFilter = "all";
      app.progress.typeFilter = "all";
      app.progress.sortBy = "default";
      app.progress.search = "";
      if (el.progressSearch) el.progressSearch.value = "";
      renderProgressDashboard();
    });

    el.progressCatFilter?.addEventListener("change", () => {
      app.progress.categoryFilter = el.progressCatFilter.value || "all";
      renderProgressDashboard();
    });

    el.progressTypeFilter?.addEventListener("change", () => {
      app.progress.typeFilter = el.progressTypeFilter.value || "all";
      renderProgressDashboard();
    });

    el.progressSort?.addEventListener("change", () => {
      app.progress.sortBy = el.progressSort.value || "default";
      renderProgressDashboard();
    });

    el.progressSearch?.addEventListener("input", () => {
      app.progress.search = el.progressSearch.value || "";
      renderProgressDashboard();
    });

    el.btnToggleChartFilters?.addEventListener("click", () => {
      app.progress.chartFiltersOpen = !app.progress.chartFiltersOpen;
      if (el.chartFilterDrawer) {
        el.chartFilterDrawer.classList.toggle("hidden", !app.progress.chartFiltersOpen);
      }
      el.btnToggleChartFilters.setAttribute("aria-expanded", app.progress.chartFiltersOpen ? "true" : "false");
    });

    el.btnChartAllCats?.addEventListener("click", () => {
      app.progress.chartCategories = [];
      if (app.progress.data) renderScoreChart(app.progress.data);
    });

    el.btnChartAllTypes?.addEventListener("click", () => {
      app.progress.chartTypes = [];
      if (app.progress.data) renderScoreChart(app.progress.data);
    });

    el.authTabLogin?.addEventListener("click", () => setAuthMode("login"));
    el.authTabRegister?.addEventListener("click", () => setAuthMode("register"));
    el.btnAuthClose?.addEventListener("click", closeAuthModal);
    el.authModalBackdrop?.addEventListener("click", closeAuthModal);
    el.formAuth?.addEventListener("submit", handleAuthSubmit);

    el.btnOpenMindmap?.addEventListener("click", toggleMindmap);
    el.btnMindmapClose?.addEventListener("click", closeMindmap);
    el.mindmapBackdrop?.addEventListener("click", closeMindmap);
    el.btnMindmapExpand?.addEventListener("click", () => {
      app.mindmap.fullscreen = !app.mindmap.fullscreen;
      syncMindmapUI();
      setTimeout(() => postToMindmap({ type: "mindmap:fit" }), 220);
    });
    el.btnMindmapJumpTopic?.addEventListener("click", () => {
      if (!app.mindmap.activeBranchId) return;
      app.mindmap.pendingBranchId = app.mindmap.activeBranchId;
      postToMindmap({ type: "mindmap:focusBranch", branchId: app.mindmap.activeBranchId });
    });
    el.mindmapFrame?.addEventListener("load", () => {
      if (app.mindmap.pendingBranchId) {
        const bid = app.mindmap.pendingBranchId;
        app.mindmap.pendingBranchId = null;
        postToMindmap({ type: "mindmap:focusBranch", branchId: bid });
      } else {
        postToMindmap({ type: "mindmap:fit" });
      }
    });

    window.addEventListener("message", (e) => {
      if (e.data && e.data.type === "mindmap:close") {
        closeMindmap();
      }
    });
    window.addEventListener("resize", () => {
      if (app.mindmap.open) syncMindmapUI();
    });

    document.addEventListener("keydown", (e) => {
      if (e.altKey && e.key.toLowerCase() === "m") {
        e.preventDefault();
        toggleMindmap();
        return;
      }
      if (e.key === "Escape" && el.authModal && !el.authModal.classList.contains("hidden")) {
        closeAuthModal();
        return;
      }
      if (e.key === "Escape" && app.mindmap.open && document.body.classList.contains("mindmap-fullscreen-open")) {
        closeMindmap();
      }
    });
  }

  async function init() {
    bindEvents();
    await restoreAuthSession();

    const params = new URLSearchParams(window.location.search);
    const joinParam = (params.get("join") || params.get("code") || "").trim().toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
    const modeParam = (params.get("mode") || "").trim().toLowerCase();
    if (["fritekst", "typeracer", "kombo"].includes(modeParam)) {
      app.settings.gamemode = modeParam;
    }

    const savedName = localStorage.getItem("spillhjornet_player_name") || "";
    if (el.inputHostPlayerName && savedName) el.inputHostPlayerName.value = savedName;
    if (el.inputQuickName && savedName) el.inputQuickName.value = savedName;

    try {
      const resp = await fetch("/api/quiz/subjects");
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
    renderGamemodeCards();

    if (joinParam) {
      el.inputQuickCode.value = joinParam;
      switchSetupTab("join");
      showView("setup");
      setTimeout(() => (savedName ? el.btnQuickJoin?.focus() : el.inputQuickName?.focus()), 80);
    } else {
      switchSetupTab("solo");
      showView("setup");
    }
  }

  init();
})();
