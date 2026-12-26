(() => {
  "use strict";

  const SESSION_KEY = "quizshow_player_session_v1";

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function avatarSrc(avatar, fallbackColor) {
    const av = avatar || `char:h1:c_${String(fallbackColor || "#ffd166").replace("#", "")}:r1:e1:m1`;
    if (window.CharacterCreator && typeof window.CharacterCreator.getAvatarImgSrc === "function") {
      try {
        return window.CharacterCreator.getAvatarImgSrc(av);
      } catch (_) {}
    }
    return "";
  }

  function avatarImg(avatar, fallbackColor, size = 30) {
    const src = avatarSrc(avatar, fallbackColor);
    if (!src) {
      return `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${esc(fallbackColor || "#ffd166")};"></div>`;
    }
    return `<img src="${esc(src)}" alt="" class="qp-pixel-avatar" width="${size}" height="${size}" style="width:${size}px;height:${size}px;" />`;
  }

  function extractHexFromAvatar(av) {
    if (!av || !String(av).startsWith("char:")) return "#ffd166";
    for (const p of String(av).slice(5).split(":")) {
      if (p.startsWith("c_")) return "#" + p.slice(2);
      if (p.startsWith("c") && !p.startsWith("char")) return "#" + p.slice(1);
    }
    return "#ffd166";
  }

  const params = new URLSearchParams(window.location.search);
  const urlRoom = (params.get("room") || params.get("code") || "").trim().toUpperCase();

  const app = {
    roomCode: "",
    playerId: "",
    selectedAvatar: "",
    joinCharWidget: null,
    state: null,
    lastKey: "",
    toastTimer: null,
    pollTimer: null,
    pollInFlight: false,
    actionInFlight: false,
    lastVersion: 0,
    draftOrder: null,
    draftOrderKey: "",
    zwapMySlot: null,
    zwapTargetPlayer: null,
    zwapTargetSlot: null,
    wagerVal: null,
    pappskalleConfirming: false,
    pappskalleLandscape: true,
    pappskalleLastCardKey: "",
    tegneLocalOps: [],
    tegneBg: "#ffffff",
    tegnePendingOps: [],
    tegneFlushTimer: null,
    tegneFlushing: false,
    tegneStrokeCounter: 0,
    tegneColor: "#14151a",
    tegneSize: 0.012,
    tegneTool: "pen",
    tegneLastGuessSeq: -1,
    tegneLastHint: "",
    tegneTurnSeq: -1,
    sportToken: "",
    sportMode: "",
    sportAim: 0,
    sportBowlingMode: "move",
    sportBowlingHold: false,
    sportSwingSeq: 0,
    sportSwingPower: 0,
    sportSwingSpin: 0,
    sportSwingDir: 0,
    sportSwingType: "normal",
    sportSendTimer: null,
    sportSending: false,
    sportMotionAttached: false,
    sportMotionPerm: "unknown",
    sportLastSwingAt: 0,
    sportBowlPeakAccel: 0,
    sportBowlPeakRot: 0,
    sportBowlLastGamma: 0,
    sportBowlHoldStartAt: 0,
    sportHud: null,
    phonePitch: 0,
    phoneRoll: 0,
    phoneYaw: 0,
    motionEnergy: 0,
    swingArm: 0,
    yawBaseAlpha: null,
  };

  const el = {
    viewJoin: document.getElementById("viewJoin"),
    joinForm: document.getElementById("joinForm"),
    joinCharCreator: document.getElementById("joinCharCreator"),
    inputRoom: document.getElementById("inputRoom"),
    inputName: document.getElementById("inputName"),
    btnJoin: document.getElementById("btnJoin"),
    joinError: document.getElementById("joinError"),

    viewShell: document.getElementById("viewShell"),
    hudAvatarWrap: document.getElementById("hudAvatarWrap"),
    hudName: document.getElementById("hudName"),
    hudVip: document.getElementById("hudVip"),
    hudScore: document.getElementById("hudScore"),
    hudRoom: document.getElementById("hudRoom"),
    qpToast: document.getElementById("qpToast"),
    qpMain: document.getElementById("qpMain"),
  };

  function vibrate(pattern) {
    if (navigator.vibrate) {
      try { navigator.vibrate(pattern); } catch (_) {}
    }
  }

  function showToast(msg) {
    if (!msg) return;
    el.qpToast.textContent = msg;
    el.qpToast.classList.remove("hidden");
    clearTimeout(app.toastTimer);
    app.toastTimer = setTimeout(() => el.qpToast.classList.add("hidden"), 2600);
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
    if (!res.ok) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function applyPlayerState(st) {
    if (!st) return;
    if (typeof st.version === "number" && st.version < app.lastVersion) return;
    app.lastVersion = st.version || app.lastVersion;
    app.state = st;
    render();
  }

  async function sendAction(action, payload = {}) {
    if (app.actionInFlight) return false;
    app.actionInFlight = true;
    try {
      const res = await apiPost("/api/quizshow/action", {
        roomCode: app.roomCode,
        playerId: app.playerId,
        action,
        payload,
      });
      applyPlayerState(res.state);
      return true;
    } catch (err) {
      if (action === "buzz" && String(err.message).includes("ikke åpen")) {
        showToast("For sent! Noen andre buzzet inn først.");
      } else {
        showToast(err.message);
      }
      return false;
    } finally {
      app.actionInFlight = false;
    }
  }

  function initJoinCharacterCreator() {
    if (!window.CharacterCreator || !el.joinCharCreator) return;
    try {
      const initialCfg = window.CharacterCreator.getSavedCharacter();
      app.selectedAvatar = window.CharacterCreator.encodeConfig(initialCfg);
      app.joinCharWidget = window.CharacterCreator.renderSkribblWidget(el.joinCharCreator, {
        initialConfig: initialCfg,
        showRandomize: false,
        autoSave: true,
        showConfirmButton: false,
        persist: true,
        onChange: (encoded) => {
          app.selectedAvatar = encoded;
        },
      });
    } catch (err) {
      console.warn("Could not mount CharacterCreator widget:", err);
    }
  }

  function saveSession() {
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ roomCode: app.roomCode, playerId: app.playerId, name: app.state?.me?.name || "" })
    );
    if (app.state?.me?.name) localStorage.setItem("quizshow_last_name", app.state.me.name);
  }

  function updateHud(st) {
    const me = st.me || {};
    el.hudAvatarWrap.style.background = me.color || "#ffd166";
    el.hudAvatarWrap.innerHTML = avatarImg(me.avatar, me.color, 30);
    el.hudName.textContent = me.name || "Spiller";
    el.hudVip.classList.toggle("hidden", !me.isVip);
    if (st.modeId === "bezzerwizzer" && st.game && typeof st.game.goalSpaces === "number" && st.status === "playing") {
      el.hudScore.textContent = `Felt ${st.game.myPosition ?? 0}/${st.game.goalSpaces}`;
    } else {
      el.hudScore.textContent = `${me.score ?? 0} p`;
    }
    el.hudRoom.textContent = st.roomCode || "----";
  }

  function timerFillPct(g) {
    if (!g || !g.phaseDuration || g.phaseDuration <= 0) return 100;
    return Math.max(0, Math.min(100, (g.timeLeft / g.phaseDuration) * 100));
  }

  function updateTimerLine(timeLeft, duration) {
    const fill = el.qpMain.querySelector(".qp-timer-fill");
    if (fill && duration > 0) {
      const pct = Math.max(0, Math.min(100, (timeLeft / duration) * 100));
      fill.style.width = `${pct.toFixed(1)}%`;
    }
  }

  function renderLobby(st) {
    const key = `lobby:${st.modeId}:${st.me.isVip}:${st.selectedCategories.length}:${st.players.length}:${st.me.avatar}`;
    if (key === app.lastKey) return;
    app.lastKey = key;

    const modeNames = {
      jeopardy: "Jeopardy",
      bezzerwizzer: "Bezzerwizzer",
      pappskalle: "Pappskalle",
      tegne: "Tegn & Gjett",
      bowling: "Bowling",
      tennis: "Tennis",
    };
    const modeName = modeNames[st.modeId] || "Living Room";
    const isSport = st.modeId === "bowling" || st.modeId === "tennis";
    const subText = isSport
      ? `Sving mobilen som kontroll på storskjermen • ${st.players.length} spiller(e) klar`
      : `${st.selectedCategories.length} felles kategorier • ${st.players.length} spiller(e) klar`;
    el.qpMain.innerHTML = `
      <div class="qp-card">
        <div class="qp-kicker">Du er på scenen!</div>
        <div class="qp-lobby-avatar-hero">
          <div class="qp-lobby-avatar-box" style="background:${esc(st.me.color)}">
            ${avatarImg(st.me.avatar, st.me.color, 102)}
          </div>
          <button type="button" class="qp-chip-btn" id="btnEditAvatar">Tilpass figur</button>
        </div>
        <div class="qp-title">${esc(modeName)}</div>
        <div class="qp-subtitle">${esc(subText)}</div>
        ${st.me.isVip
          ? `<button type="button" class="qp-btn-primary" id="btnVipStart">START ${esc(modeName.toUpperCase())}!</button>`
          : `<div class="qp-subtitle">Se på storskjermen. Venter på at spillet starter…</div>`}
        <button type="button" class="qp-btn-secondary" id="btnSwitchRoom">Bytt rom</button>
      </div>
    `;

    const editBtn = document.getElementById("btnEditAvatar");
    if (editBtn && window.CharacterCreator) {
      editBtn.addEventListener("click", () => {
        window.CharacterCreator.openModal({
          initialConfig: st.me.avatar,
          title: "Tilpass spillfiguren din",
          persist: true,
          onSave: async (_cfg, _dataUrl, encoded) => {
            try {
              const res = await apiPost("/api/quizshow/update-avatar", {
                roomCode: app.roomCode,
                playerId: app.playerId,
                avatar: encoded,
              });
              app.lastKey = "";
              applyPlayerState(res.state);
            } catch (err) {
              showToast(err.message);
            }
          },
        });
      });
    }

    const btnStart = document.getElementById("btnVipStart");
    if (btnStart) btnStart.addEventListener("click", () => sendAction("start_game"));
    const btnSwitch = document.getElementById("btnSwitchRoom");
    if (btnSwitch) {
      btnSwitch.addEventListener("click", () => {
        sessionStorage.removeItem(SESSION_KEY);
        clearInterval(app.pollTimer);
        app.roomCode = "";
        app.playerId = "";
        app.lastVersion = 0;
        app.lastKey = "";
        el.joinError.classList.add("hidden");
        el.viewShell.classList.add("hidden");
        el.viewJoin.classList.remove("hidden");
      });
    }
  }

  function renderAnswerPad(clue, answerMode, titleLabel) {
    const choices = clue.choices || [];
    const pct = timerFillPct(app.state?.game).toFixed(1);
    if (answerMode === "choice" && choices.length === 4) {
      el.qpMain.innerHTML = `
        <div class="qp-card">
          <div class="qp-kicker">${esc(titleLabel)}</div>
          <div class="qp-subtitle" style="color:#14151a;font-weight:800;">${esc(clue.question || "")}</div>
          <div class="qp-timer-line"><div class="qp-timer-fill" style="width:${pct}%"></div></div>
          <div class="qp-choices">
            ${choices
              .map(
                (ch, i) => `
                <button type="button" class="qp-choice-btn c${i}" data-choice="${esc(ch)}">
                  <span class="qp-choice-letter">${"ABCD"[i]}</span>
                  <span>${esc(ch)}</span>
                </button>
              `
              )
              .join("")}
          </div>
        </div>
      `;
      const armedAt = performance.now() + 450;
      el.qpMain.querySelectorAll("[data-choice]").forEach((btn) => {
        btn.addEventListener("pointerdown", () => {
          if (performance.now() >= armedAt) {
            btn.dataset.armedDown = "1";
          } else {
            delete btn.dataset.armedDown;
          }
        });
        btn.addEventListener("pointercancel", () => {
          delete btn.dataset.armedDown;
        });
        btn.addEventListener("click", async (e) => {
          if (performance.now() < armedAt) return;
          if (e.detail !== 0 && btn.dataset.armedDown !== "1") return;
          delete btn.dataset.armedDown;
          vibrate(25);
          el.qpMain.querySelectorAll("[data-choice]").forEach((b) => (b.disabled = true));
          const ok = await sendAction("submit_answer", { answer: btn.dataset.choice });
          if (!ok) el.qpMain.querySelectorAll("[data-choice]").forEach((b) => (b.disabled = false));
        });
      });
      return;
    }

    el.qpMain.innerHTML = `
      <div class="qp-card">
        <div class="qp-kicker">${esc(titleLabel)}</div>
        <div class="qp-subtitle" style="color:#14151a;font-weight:800;">${esc(clue.question || "")}</div>
        <div class="qp-timer-line"><div class="qp-timer-fill" style="width:${pct}%"></div></div>
        <form id="answerForm" class="qp-form">
          <input type="text" id="inputAnswer" class="qp-input" placeholder="Skriv svaret ditt…" autocomplete="off" autofocus />
          <button type="submit" id="btnSubmitAnswer" class="qp-btn-primary">Send svar</button>
        </form>
      </div>
    `;
    const form = document.getElementById("answerForm");
    const inp = document.getElementById("inputAnswer");
    const subBtn = document.getElementById("btnSubmitAnswer");
    setTimeout(() => inp && inp.focus(), 60);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const val = inp.value.trim();
      if (!val) {
        showToast("Skriv inn et svar først!");
        inp.focus();
        return;
      }
      vibrate(25);
      subBtn.disabled = true;
      const ok = await sendAction("submit_answer", { answer: val });
      if (!ok) subBtn.disabled = false;
    });
  }

  function renderWagerPad(kicker, subtitle, minVal, maxVal, defaultVal) {
    if (app.wagerVal === null || app.wagerVal < minVal || app.wagerVal > maxVal) {
      app.wagerVal = Math.max(minVal, Math.min(maxVal, defaultVal));
    }
    const pct = timerFillPct(app.state?.game).toFixed(1);
    el.qpMain.innerHTML = `
      <div class="qp-card">
        <div class="qp-kicker">${esc(kicker)}</div>
        <div class="qp-subtitle">${esc(subtitle)}</div>
        <div class="qp-timer-line"><div class="qp-timer-fill" style="width:${pct}%"></div></div>
        <div class="qp-wager-val" id="wagerDisplay">${app.wagerVal}</div>
        <input type="range" class="qp-slider" id="wagerSlider" min="${minVal}" max="${maxVal}" step="50" value="${app.wagerVal}" />
        <div class="qp-quick-bets">
          <button type="button" class="qp-chip-btn" data-bet="${minVal}">Min (${minVal})</button>
          <button type="button" class="qp-chip-btn" data-bet="${Math.round((minVal + maxVal) / 2 / 50) * 50}">Halvpart</button>
          <button type="button" class="qp-chip-btn" data-bet="${maxVal}">All-in (${maxVal})</button>
        </div>
        <button type="button" class="qp-btn-primary" id="btnLockWager">Bekreft innsats</button>
      </div>
    `;
    const slider = document.getElementById("wagerSlider");
    const disp = document.getElementById("wagerDisplay");
    slider.addEventListener("input", () => {
      app.wagerVal = Number(slider.value);
      disp.textContent = String(app.wagerVal);
    });
    el.qpMain.querySelectorAll("[data-bet]").forEach((btn) => {
      btn.addEventListener("click", () => {
        app.wagerVal = Math.max(minVal, Math.min(maxVal, Number(btn.dataset.bet)));
        slider.value = String(app.wagerVal);
        disp.textContent = String(app.wagerVal);
      });
    });
    document.getElementById("btnLockWager").addEventListener("click", () => {
      vibrate(30);
      const val = app.wagerVal;
      app.wagerVal = null;
      sendAction("submit_wager", { wager: val });
    });
  }

  function renderJeopardy(st) {
    const g = st.game;
    if (!g) return;
    updateTimerLine(g.timeLeft, g.phaseDuration);

    const key = `j:${g.phase}:${g.isController}:${g.isBuzzed}:${g.isPickerTurn}:${g.nextControllerId || ""}:${g.canBuzz}:${g.hasAttempted}:${g.activeClue?.tileKey || ""}:${g.final?.hasWagered}:${g.final?.hasAnswered}:${g.reveal?.winnerId || ""}:${g.reveal?.correct}:${g.reveal?.delta}:${(g.board || []).map((c) => c.tiles.map((t) => (t.used ? 1 : 0)).join("")).join("|")}`;
    if (key === app.lastKey) return;
    app.lastKey = key;

    if (g.phase !== "daily_double_wager" && g.phase !== "final_wager") {
      app.wagerVal = null;
    }

    if (g.phase === "board") {
      if (g.isController && (g.board || []).length) {
        el.qpMain.innerHTML = `
          <div class="qp-kicker">Din tur! Velg en rute</div>
          ${g.board
            .map(
              (col) => `
              <div class="qp-picker-cat">
                <div class="qp-picker-cat-head">${esc(col.name)}</div>
                <div class="qp-picker-row">
                  ${col.tiles
                    .map(
                      (t) => `<button type="button" class="qp-picker-tile ${t.used ? "used" : ""}" data-pick="${esc(t.key)}" ${t.used ? "disabled" : ""}>${t.used ? "" : t.value}</button>`
                    )
                    .join("")}
                </div>
              </div>
            `
            )
            .join("")}
        `;
        el.qpMain.querySelectorAll("[data-pick]").forEach((btn) => {
          btn.addEventListener("click", () => {
            vibrate(25);
            sendAction("pick_tile", { tileKey: btn.dataset.pick });
          });
        });
      } else {
        const nextHint =
          g.nextControllerId === st.me.id
            ? "Du har neste tur til å velge rute!"
            : g.nextControllerName
              ? `Neste tur: ${esc(g.nextControllerName)}`
              : "Gjør deg klar!";
        el.qpMain.innerHTML = `
          <div class="qp-card">
            <div class="qp-kicker">Jeopardy</div>
            <div class="qp-title">${esc(g.controllerName || "Spiller")} velger rute</div>
            <div class="qp-subtitle">${nextHint}</div>
          </div>
        `;
      }
      return;
    }

    if (g.phase === "daily_double_wager") {
      if (g.isBuzzed) {
        renderWagerPad("Daily Double!", g.activeClue?.categoryName || "", 100, g.maxWager || 500, g.activeClue?.value || 300);
      } else {
        el.qpMain.innerHTML = `<div class="qp-card"><div class="qp-kicker">Daily Double</div><div class="qp-title">${esc(g.buzzedPlayerName || "Spiller")} setter innsats…</div></div>`;
      }
      return;
    }

    if (g.phase === "clue_reading") {
      el.qpMain.innerHTML = `
        <div class="qp-card">
          <div class="qp-kicker">${esc(g.activeClue?.categoryName || "")} • ${g.activeClue?.value || 0}p</div>
          <div class="qp-title">${g.isController ? "Les spørsmålet – du svarer først!" : `Les spørsmålet – ${esc(g.controllerName || "Spiller")} svarer først`}</div>
          ${g.activeClue?.question ? `<div class="qp-subtitle" style="color:#14151a;font-weight:800;">${esc(g.activeClue.question)}</div>` : ""}
          <div class="qp-timer-line"><div class="qp-timer-fill" style="width:${timerFillPct(g).toFixed(1)}%"></div></div>
          ${st.me.isVip ? `<button type="button" class="qp-btn-primary" id="btnVipStartAnswer">Start svar nå →</button>` : ""}
        </div>
      `;
      const btnStart = document.getElementById("btnVipStartAnswer");
      if (btnStart) btnStart.addEventListener("click", () => sendAction("next"));
      return;
    }

    if (g.phase === "buzzing") {
      if (g.canBuzz) {
        el.qpMain.innerHTML = `
          <div class="qp-kicker">STJEL! • ${esc(g.activeClue?.categoryName || "")} • ${g.activeClue?.value || 0}p</div>
          ${g.activeClue?.question ? `<div class="qp-subtitle" style="color:#14151a;font-weight:800;margin-bottom:0.5rem;">${esc(g.activeClue.question)}</div>` : ""}
          <div class="qp-timer-line"><div class="qp-timer-fill" style="width:${timerFillPct(g).toFixed(1)}%"></div></div>
          <button type="button" class="qp-buzz-btn" id="btnBuzz">BUZZ!</button>
        `;
        const buzzBtn = document.getElementById("btnBuzz");
        buzzBtn.addEventListener("touchstart", (e) => {
          e.preventDefault();
        }, { passive: false });
        buzzBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
        });
        buzzBtn.addEventListener("pointerdown", async (e) => {
          e.preventDefault();
          if (buzzBtn.disabled) return;
          buzzBtn.disabled = true;
          vibrate(45);
          const ok = await sendAction("buzz");
          if (!ok) buzzBtn.disabled = false;
        });
      } else {
        el.qpMain.innerHTML = `<div class="qp-card"><div class="qp-kicker">Vent…</div><div class="qp-title">Du har allerede prøvd denne</div></div>`;
      }
      return;
    }

    if (g.phase === "answering") {
      if (g.isBuzzed && g.activeClue) {
        renderAnswerPad(
          g.activeClue,
          g.answerMode,
          g.isPickerTurn ? `Din tur • ${g.activeClue.value}p` : `Stjelesjanse • ${g.activeClue.value}p`
        );
      } else {
        const kicker = g.isPickerTurn ? "Svarer først" : "Stjelesjanse!";
        const sub =
          g.isPickerTurn && !g.activeClue?.dailyDouble
            ? `<div class="qp-subtitle">Bommer de, åpnes buzzeren for å stjele!</div>`
            : "";
        el.qpMain.innerHTML = `<div class="qp-card"><div class="qp-kicker">${kicker}</div><div class="qp-title">${esc(g.buzzedPlayerName || "Spiller")} svarer…</div>${sub}</div>`;
      }
      return;
    }

    if (g.phase === "judging") {
      el.qpMain.innerHTML = `<div class="qp-card"><div class="qp-kicker">Vurdering</div><div class="qp-title">Sjekker svar…</div></div>`;
      return;
    }

    if (g.phase === "reveal" && g.reveal) {
      const rv = g.reveal;
      const myDelta = rv.delta;
      let cls = "neutral", txt = "Runde ferdig";
      if (myDelta !== null && myDelta !== undefined) {
        cls = myDelta > 0 ? "good" : "bad";
        txt = myDelta > 0 ? `+${myDelta} poeng!` : `${myDelta} poeng`;
      }
      el.qpMain.innerHTML = `
        <div class="qp-card">
          <div class="qp-result-badge ${cls}">${esc(txt)}</div>
          <div class="qp-subtitle">Fasit</div>
          <div class="qp-title">${esc(rv.answer)}</div>
          ${g.remainingTiles > 0 && g.nextControllerName ? `<div class="qp-subtitle">${g.nextControllerId === st.me.id ? "Du velger rute neste gang!" : `Neste tur: ${esc(g.nextControllerName)}`}</div>` : ""}
          ${st.me.isVip ? `<button type="button" class="qp-btn-primary" id="btnVipNext">Neste →</button>` : ""}
        </div>
      `;
      const btnNext = document.getElementById("btnVipNext");
      if (btnNext) btnNext.addEventListener("click", () => sendAction("next"));
      return;
    }

    if (g.phase === "final_wager" && g.final) {
      if (g.final.hasWagered) {
        el.qpMain.innerHTML = `<div class="qp-card"><div class="qp-kicker">Final Jeopardy</div><div class="qp-title">Innsats låst: ${g.final.myWager}p</div></div>`;
      } else {
        renderWagerPad("Final Jeopardy", g.final.category?.name || "", 0, g.final.maxWager || 500, Math.round((g.final.maxWager || 500) / 2 / 50) * 50);
      }
      return;
    }

    if (g.phase === "final_answer" && g.final) {
      if (g.final.hasAnswered) {
        el.qpMain.innerHTML = `<div class="qp-card"><div class="qp-kicker">Final Jeopardy</div><div class="qp-title">Svar sendt!</div></div>`;
      } else {
        renderAnswerPad(g.final, g.answerMode, "Final Jeopardy");
      }
      return;
    }

    if (g.phase === "final_reveal" && g.final) {
      const mr = g.final.myResult;
      el.qpMain.innerHTML = `
        <div class="qp-card">
          <div class="qp-kicker">Final Jeopardy</div>
          <div class="qp-result-badge ${mr && mr.correct ? "good" : "bad"}">${mr ? `${mr.delta >= 0 ? "+" : ""}${mr.delta} poeng` : "Avslørt!"}</div>
          <div class="qp-subtitle">Fasit: <strong>${esc(g.final.answer || "")}</strong></div>
          ${st.me.isVip ? `<button type="button" class="qp-btn-primary" id="btnVipFinalNext">Vis pallplasser →</button>` : ""}
        </div>
      `;
      const btnFN = document.getElementById("btnVipFinalNext");
      if (btnFN) btnFN.addEventListener("click", () => sendAction("next"));
    }
  }

  function renderBezzerwizzer(st) {
    const g = st.game;
    if (!g) return;
    updateTimerLine(g.timeLeft, g.phaseDuration);

    if (g.phase !== "zwap_phase") {
      app.zwapMySlot = null;
      app.zwapTargetPlayer = null;
      app.zwapTargetSlot = null;
    }

    if (g.phase === "round_order") {
      if (g.orderLocked) {
        const key = `b:order_locked:${g.roundNum}:${g.myPosition}`;
        if (key === app.lastKey) return;
        app.lastKey = key;
        el.qpMain.innerHTML = `<div class="qp-card"><div class="qp-kicker">Runde ${g.roundNum} • Mål ${g.goalSpaces} felt</div><div class="qp-title">Rekkefølge låst!</div><div class="qp-subtitle">Du er på felt ${g.myPosition} av ${g.goalSpaces}</div></div>`;
        return;
      }

      const trackSig = `${g.roundNum}:${(g.myTrack || []).map((t) => t.id).sort().join(",")}`;
      if (app.draftOrderKey !== trackSig || !app.draftOrder) {
        app.draftOrderKey = trackSig;
        app.draftOrder = (g.myTrack || []).map((t) => t.id);
      }

      const key = `b:order:${g.roundNum}:${app.draftOrder.join(",")}`;
      if (key === app.lastKey) return;
      app.lastKey = key;

      const byId = Object.fromEntries((g.myTrack || []).map((t) => [t.id, t]));
      el.qpMain.innerHTML = `
        <div class="qp-card">
          <div class="qp-kicker">Runde ${g.roundNum} • Mål ${g.goalSpaces} felt</div>
          <div class="qp-title">Ranger kategoriene</div>
          <div class="qp-subtitle">Sett kategorien du kan BEST på <strong>4 felt</strong>.</div>
          <div class="qp-timer-line"><div class="qp-timer-fill" style="width:${timerFillPct(g).toFixed(1)}%"></div></div>
          <div class="qp-rank-list">
            ${app.draftOrder
              .map((cid, idx) => {
                const c = byId[cid] || { name: cid, color: "#ffd13b" };
                return `
                  <div class="qp-rank-item" style="--slot-color:${esc(c.color)}">
                    <span class="qp-rank-pts">${idx + 1}p</span>
                    <span class="qp-rank-name">${esc(c.name)}</span>
                    <div class="qp-rank-arrows">
                      <button type="button" class="qp-arrow-btn" data-move-up="${idx}" ${idx === 0 ? "disabled" : ""}>↑</button>
                      <button type="button" class="qp-arrow-btn" data-move-down="${idx}" ${idx === app.draftOrder.length - 1 ? "disabled" : ""}>↓</button>
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>
          <button type="button" class="qp-btn-primary" id="btnLockOrder">Lås rekkefølge</button>
        </div>
      `;
      el.qpMain.querySelectorAll("[data-move-up]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const i = Number(btn.dataset.moveUp);
          if (i > 0) {
            [app.draftOrder[i - 1], app.draftOrder[i]] = [app.draftOrder[i], app.draftOrder[i - 1]];
            app.lastKey = "";
            renderBezzerwizzer(app.state);
          }
        });
      });
      el.qpMain.querySelectorAll("[data-move-down]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const i = Number(btn.dataset.moveDown);
          if (i < app.draftOrder.length - 1) {
            [app.draftOrder[i + 1], app.draftOrder[i]] = [app.draftOrder[i], app.draftOrder[i + 1]];
            app.lastKey = "";
            renderBezzerwizzer(app.state);
          }
        });
      });
      document.getElementById("btnLockOrder").addEventListener("click", () => {
        vibrate(30);
        sendAction("submit_order", { order: [...app.draftOrder] });
      });
      return;
    }

    if (g.phase === "zwap_phase") {
      if (!g.isZwapTurn) {
        const key = `b:zwap_wait:${g.zwapPlayerName}`;
        if (key === app.lastKey) return;
        app.lastKey = key;
        el.qpMain.innerHTML = `<div class="qp-card"><div class="qp-kicker">ZWAP</div><div class="qp-title">${esc(g.zwapPlayerName || "Spiller")} vurderer et bytte…</div></div>`;
        return;
      }

      const mySig = (g.myTrack || []).map((s) => s.id).join(",");
      const opSig = (g.opponentsTracks || []).map((op) => `${op.playerId}:${op.slots.map((s) => s.id).join(",")}`).join("|");
      const key = `b:zwap_me:${g.roundNum}:${mySig}:${opSig}:${app.zwapMySlot}:${app.zwapTargetPlayer}:${app.zwapTargetSlot}`;
      if (key === app.lastKey) return;
      app.lastKey = key;

      el.qpMain.innerHTML = `
        <div class="qp-card">
          <div class="qp-kicker">Din ZWAP-tur!</div>
          <div class="qp-timer-line"><div class="qp-timer-fill" style="width:${timerFillPct(g).toFixed(1)}%"></div></div>
          <div class="qp-subtitle">1. Velg din kategori som du vil gi bort:</div>
          <div class="qp-zwap-grid">
            ${(g.myTrack || []).map((s, i) => `<button type="button" class="qp-zwap-chip ${app.zwapMySlot === i ? "selected" : ""}" data-my-slot="${i}">${s.points}p: ${esc(s.shortName)}</button>`).join("")}
          </div>
          <div class="qp-subtitle">2. Velg motstanderens kategori du vil ha:</div>
          ${(g.opponentsTracks || [])
            .map(
              (op) => `
              <div>
                <div style="font-size:0.78rem;font-weight:800;margin-bottom:0.25rem;">${esc(op.name)}</div>
                <div class="qp-zwap-grid">
                  ${op.slots.map((s, i) => `<button type="button" class="qp-zwap-chip ${app.zwapTargetPlayer === op.playerId && app.zwapTargetSlot === i ? "selected" : ""}" data-t-player="${esc(op.playerId)}" data-t-slot="${i}">${s.points}p: ${esc(s.shortName)}</button>`).join("")}
                </div>
              </div>
            `
            )
            .join("")}
          <button type="button" class="qp-btn-primary" id="btnDoZwap" ${app.zwapMySlot !== null && app.zwapTargetPlayer !== null ? "" : "disabled"}>Bytt med ZWAP!</button>
          <button type="button" class="qp-btn-secondary" id="btnSkipZwap">Hopp over</button>
        </div>
      `;
      el.qpMain.querySelectorAll("[data-my-slot]").forEach((btn) => {
        btn.addEventListener("click", () => {
          app.zwapMySlot = Number(btn.dataset.mySlot);
          app.lastKey = "";
          renderBezzerwizzer(app.state);
        });
      });
      el.qpMain.querySelectorAll("[data-t-player]").forEach((btn) => {
        btn.addEventListener("click", () => {
          app.zwapTargetPlayer = btn.dataset.tPlayer;
          app.zwapTargetSlot = Number(btn.dataset.tSlot);
          app.lastKey = "";
          renderBezzerwizzer(app.state);
        });
      });
      document.getElementById("btnDoZwap").addEventListener("click", async () => {
        vibrate(40);
        const ok = await sendAction("submit_zwap", {
          mySlot: app.zwapMySlot,
          targetPlayerId: app.zwapTargetPlayer,
          targetSlot: app.zwapTargetSlot,
        });
        if (ok) {
          app.zwapMySlot = null;
          app.zwapTargetPlayer = null;
          app.zwapTargetSlot = null;
        }
      });
      document.getElementById("btnSkipZwap").addEventListener("click", () => {
        app.zwapMySlot = null;
        app.zwapTargetPlayer = null;
        app.zwapTargetSlot = null;
        sendAction("skip_zwap");
      });
      return;
    }

    if (g.phase === "zwap_banner") {
      const z = g.lastZwap;
      const key = `b:zwap_banner:${z?.fromPlayerId}:${z?.targetPlayerId}`;
      if (key === app.lastKey) return;
      app.lastKey = key;
      el.qpMain.innerHTML = `<div class="qp-card"><div class="qp-kicker">ZWAP!</div><div class="qp-title">${z ? `${esc(z.fromPlayerName)} ↔ ${esc(z.targetPlayerName)}` : "Kategori byttet!"}</div></div>`;
      return;
    }

    if (g.phase === "question") {
      const q = g.activeQuestion || {};
      const key = `b:q:${g.roundNum}:${g.slotPoints}:${g.activePlayerId || ""}:${q.id || ""}:${g.isActivePlayer}:${g.hasPlayedBzw}:${g.canPlayBzw}:${g.bzwLeft}`;
      if (key === app.lastKey) return;
      app.lastKey = key;

      if (g.isActivePlayer) {
        renderAnswerPad(q, g.answerMode, `Din tur • ${q.categoryName} (${q.points}p)`);
      } else {
        el.qpMain.innerHTML = `
          <div class="qp-card">
            <div class="qp-kicker">${esc(g.activePlayerName || "Spiller")} svarer</div>
            <div class="qp-subtitle" style="color:#14151a;font-weight:800;">${esc(q.categoryName || "")} (${q.points || 0}p)</div>
            <div class="qp-timer-line"><div class="qp-timer-fill" style="width:${timerFillPct(g).toFixed(1)}%"></div></div>
            ${g.hasPlayedBzw
              ? `<div class="qp-result-badge neutral">BZW lagt inn! Venter på svar…</div>`
              : g.canPlayBzw
                ? `<button type="button" class="qp-bzw-btn" id="btnPlayBzw">SPILL BZW! (+2p)</button><div class="qp-subtitle">${g.bzwLeft} igjen denne runden</div>`
                : `<div class="qp-subtitle">Ingen BZW igjen denne runden.</div>`}
          </div>
        `;
        const bzwBtn = document.getElementById("btnPlayBzw");
        if (bzwBtn) bzwBtn.addEventListener("click", () => { vibrate(40); sendAction("play_bzw"); });
      }
      return;
    }

    if (g.phase === "judging") {
      if (app.lastKey === "b:judging") return;
      app.lastKey = "b:judging";
      el.qpMain.innerHTML = `<div class="qp-card"><div class="qp-kicker">Vurdering</div><div class="qp-title">Sjekker svar…</div></div>`;
      return;
    }

    if (g.phase === "bzw_steal") {
      const q = g.activeQuestion || {};
      const key = `b:steal:${g.roundNum}:${g.activePlayerId || ""}:${q.id || ""}:${g.hasPlayedBzw}:${g.hasAnsweredBzw}`;
      if (key === app.lastKey) return;
      app.lastKey = key;
      if (g.hasPlayedBzw && !g.hasAnsweredBzw) {
        renderAnswerPad(q, g.answerMode, `BZW-stjel! (+2p) • Feil: «${g.activeWrongAnswer || "-"}»`);
      } else if (g.hasAnsweredBzw) {
        el.qpMain.innerHTML = `<div class="qp-card"><div class="qp-kicker">BZW</div><div class="qp-title">Svar sendt!</div></div>`;
      } else {
        el.qpMain.innerHTML = `<div class="qp-card"><div class="qp-kicker">BZW-stjel</div><div class="qp-title">${esc(g.activePlayerName)} svarte feil!</div></div>`;
      }
      return;
    }

    if (g.phase === "turn_reveal" && g.reveal) {
      const rv = g.reveal;
      const key = `b:rev:${rv.activePlayerId}:${rv.slotPoints}:${rv.correct}:${rv.delta}:${rv.reachedGoal}:${rv.myBzwResult?.correct}:${rv.myBzwResult?.blocked}`;
      if (key === app.lastKey) return;
      app.lastKey = key;
      let cls = "neutral", txt = `Fasit: ${rv.answer}`;
      if (rv.activePlayerId === st.me.id) {
        cls = rv.correct ? "good" : "bad";
        txt = rv.correct ? `+${rv.delta} felt!` : "0 felt";
      } else if (rv.myBzwResult) {
        cls = rv.myBzwResult.correct ? "good" : "bad";
        txt = rv.myBzwResult.blocked ? "BZW blokkert" : (rv.myBzwResult.correct ? "BZW +2 felt!" : "BZW bom");
      }
      el.qpMain.innerHTML = `
        <div class="qp-card">
          ${rv.reachedGoal ? `<div class="qp-kicker">MÅL! ${esc((rv.goalWinners || []).join(", "))} er i mål!</div>` : `<div class="qp-kicker">Felt ${g.myPosition} / ${g.goalSpaces}</div>`}
          <div class="qp-result-badge ${cls}">${esc(txt)}</div>
          <div class="qp-subtitle">Riktig svar</div>
          <div class="qp-title">${esc(rv.answer)}</div>
          ${st.me.isVip ? `<button type="button" class="qp-btn-primary" id="btnBzwVipNext">${rv.reachedGoal ? "Vis vinneren! →" : "Neste →"}</button>` : ""}
        </div>
      `;
      const nBtn = document.getElementById("btnBzwVipNext");
      if (nBtn) nBtn.addEventListener("click", () => sendAction("next"));
    }
  }

  function updateForeheadRotation() {
    const shell = el.qpMain.querySelector(".qp-forehead-shell");
    if (!shell) return;
    const isPortrait = window.innerHeight > window.innerWidth;
    shell.classList.toggle("is-rotated", app.pappskalleLandscape && isPortrait);
  }

  function renderPappskalle(st) {
    const g = st.game;
    if (!g) return;
    const cardKey = `${g.cardSeq}:${g.myStatus}`;
    if (cardKey !== app.pappskalleLastCardKey) {
      app.pappskalleLastCardKey = cardKey;
      app.pappskalleConfirming = false;
    }

    const key = `p:${g.myStatus}:${g.cardSeq}:${g.myCard?.word || ""}:${g.myScore}:${app.pappskalleConfirming}:${app.pappskalleLandscape}:${g.lastSolved || ""}`;
    if (key === app.lastKey) return;
    app.lastKey = key;

    const card = g.myCard || {};
    if (g.myStatus === "hidden") {
      document.body.classList.remove("is-forehead");
      el.qpMain.innerHTML = `
        <button type="button" class="qp-forehead-ready" id="btnPappReveal">
          <span class="qp-kicker" style="background:${esc(card.deckColor || "#ec4899")};color:#fff;padding:0.28rem 0.85rem;border-radius:999px;border:2.5px solid #14151a;">${esc(card.deckName || "Pappskalle")}</span>
          <div class="qp-title" style="font-size:1.75rem;">Hold mobilen mot pannen!</div>
          <div class="qp-subtitle" style="max-width:260px;">Vend skjermen bort fra deg og trykk her for å vise ordet til de andre.</div>
          <span class="qp-btn-primary" style="display:inline-flex;align-items:center;justify-content:center;width:auto;padding:0.75rem 1.45rem;margin-top:0.5rem;">Trykk for å vise kort</span>
        </button>
      `;
      const btnRev = document.getElementById("btnPappReveal");
      if (btnRev) {
        btnRev.addEventListener("click", () => {
          vibrate(25);
          if (navigator.wakeLock && navigator.wakeLock.request) {
            navigator.wakeLock.request("screen").catch(() => {});
          }
          sendAction("reveal_card");
        });
      }
      return;
    }

    if (g.myStatus === "showing") {
      document.body.classList.add("is-forehead");
      const word = String(card.word || "");
      const len = word.length;
      const sizeClass = len <= 6 ? "is-huge" : (len <= 12 ? "is-lg" : (len <= 20 ? "is-md" : "is-sm"));
      const isPortrait = window.innerHeight > window.innerWidth;
      const rotCls = app.pappskalleLandscape && isPortrait ? "is-rotated" : "";
      el.qpMain.innerHTML = `
        <div class="qp-forehead-shell ${rotCls}" style="--deck-color:${esc(card.deckColor || "#ec4899")}">
          <div class="qp-forehead-top">
            <span class="qp-forehead-deck">${esc(card.deckName || "Pappskalle")}</span>
            <button type="button" class="qp-forehead-rot-btn" id="btnPappRotate" title="Roter" aria-label="Roter skjerm">↻</button>
          </div>
          <div class="qp-forehead-word-wrap">
            <div class="qp-forehead-word ${sizeClass}">${esc(word)}</div>
          </div>
          <div class="qp-forehead-bottom">
            ${app.pappskalleConfirming ? `
              <div class="qp-forehead-confirm-bar">
                <button type="button" class="qp-forehead-act is-confirm" id="btnPappConfirm">Bekreft riktig ✓</button>
                <button type="button" class="qp-forehead-act is-cancel" id="btnPappCancel">Avbryt</button>
                <button type="button" class="qp-forehead-act is-skip" id="btnPappSkip">Bytt kort</button>
              </div>
            ` : `
              <button type="button" class="qp-forehead-small-btn" id="btnPappGotIt">Riktig ✓</button>
            `}
          </div>
        </div>
      `;
      const btnRot = document.getElementById("btnPappRotate");
      if (btnRot) {
        btnRot.addEventListener("click", (e) => {
          e.stopPropagation();
          app.pappskalleLandscape = !app.pappskalleLandscape;
          updateForeheadRotation();
        });
      }
      const btnGot = document.getElementById("btnPappGotIt");
      if (btnGot) {
        btnGot.addEventListener("click", (e) => {
          e.stopPropagation();
          vibrate(20);
          app.pappskalleConfirming = true;
          renderPappskalle(app.state);
        });
      }
      const btnConfirm = document.getElementById("btnPappConfirm");
      if (btnConfirm) {
        btnConfirm.addEventListener("click", (e) => {
          e.stopPropagation();
          vibrate([35, 30, 50]);
          btnConfirm.disabled = true;
          sendAction("confirm_correct").then((ok) => {
            if (!ok) btnConfirm.disabled = false;
          });
        });
      }
      const btnCancel = document.getElementById("btnPappCancel");
      if (btnCancel) {
        btnCancel.addEventListener("click", (e) => {
          e.stopPropagation();
          app.pappskalleConfirming = false;
          renderPappskalle(app.state);
        });
      }
      const btnSkip = document.getElementById("btnPappSkip");
      if (btnSkip) {
        btnSkip.addEventListener("click", (e) => {
          e.stopPropagation();
          vibrate(20);
          btnSkip.disabled = true;
          app.pappskalleConfirming = false;
          sendAction("skip_card").then((ok) => {
            if (!ok) btnSkip.disabled = false;
          });
        });
      }
      return;
    }

    // solved
    document.body.classList.remove("is-forehead");
    el.qpMain.innerHTML = `
      <div class="qp-card">
        <div class="qp-result-badge good">Riktig!</div>
        <div class="qp-subtitle">Du var:</div>
        <div class="qp-title" style="font-size:1.8rem;">${esc(g.lastSolved || "")}</div>
        <div class="qp-subtitle">${g.myScore} riktige hittil</div>
        <button type="button" class="qp-btn-primary" id="btnPappNextCard">Neste kort →</button>
      </div>
    `;
    const btnNext = document.getElementById("btnPappNextCard");
    if (btnNext) {
      btnNext.addEventListener("click", () => {
        vibrate(25);
        btnNext.disabled = true;
        sendAction("next_card").then((ok) => {
          if (!ok) btnNext.disabled = false;
        });
      });
    }
  }

  const TEGNE_COLORS = [
    "#14151a", "#64748b", "#ffffff", "#ef4444",
    "#f97316", "#facc15", "#22c55e", "#14b8a6",
    "#3b82f6", "#8b5cf6", "#ec4899", "#92400e",
  ];
  const TEGNE_SIZES = [
    { label: "S", val: 0.006 },
    { label: "M", val: 0.013 },
    { label: "L", val: 0.026 },
  ];

  function resetTegneLocal() {
    if (app.tegneFlushTimer) {
      clearTimeout(app.tegneFlushTimer);
      app.tegneFlushTimer = null;
    }
    app.tegneLocalOps = [];
    app.tegneBg = "#ffffff";
    app.tegnePendingOps = [];
    app.tegneLastGuessSeq = -1;
    app.tegneLastHint = "";
    app.tegneTurnSeq = -1;
  }

  function drawTegneLocalCanvas(canvasEl) {
    if (!canvasEl) return;
    const ctx = canvasEl.getContext("2d");
    if (!ctx) return;
    const w = canvasEl.width;
    const h = canvasEl.height;
    ctx.fillStyle = app.tegneBg || "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const op of app.tegneLocalOps) {
      if (op.t === "f") {
        ctx.fillStyle = op.c || "#ffffff";
        ctx.fillRect(0, 0, w, h);
      } else if (op.t === "s" && op.pts && op.pts.length) {
        const lw = Math.max(1.5, (op.w || 0.012) * w);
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

  function scheduleTegneFlush(delayMs = 100) {
    if (app.tegneFlushTimer || app.tegneFlushing) return;
    app.tegneFlushTimer = setTimeout(() => {
      app.tegneFlushTimer = null;
      flushTegneOps();
    }, delayMs);
  }

  async function flushTegneOps() {
    if (app.tegneFlushing || !app.tegnePendingOps.length || !app.roomCode || !app.playerId) return;
    app.tegneFlushing = true;
    const batch = app.tegnePendingOps.splice(0, 20);
    try {
      await apiPost("/api/quizshow/action", {
        roomCode: app.roomCode,
        playerId: app.playerId,
        action: "draw_ops",
        payload: { ops: batch },
      });
    } catch (_) {
      // Re-queue dropped batch at front so strokes stay consistent
      app.tegnePendingOps.unshift(...batch);
    } finally {
      app.tegneFlushing = false;
      if (app.tegnePendingOps.length) scheduleTegneFlush(90);
    }
  }

  function renderTegnePhoneGuesses(guesses) {
    if (!guesses || !guesses.length) return "";
    return guesses
      .slice(-8)
      .map((m) => `<div class="qp-tegne-msg is-${esc(m.kind)}"><strong>${esc(m.playerName)}:</strong> ${esc(m.text)}</div>`)
      .join("");
  }

  function formatHintText(hint) {
    if (!hint) return "";
    return Array.from(hint).join(" ");
  }

  function renderTegne(st) {
    const g = st.game;
    if (!g) return;
    updateTimerLine(g.timeLeft, g.phaseDuration);

    if (g.phase === "choosing") {
      if (g.turnSeq !== app.tegneTurnSeq) {
        resetTegneLocal();
        app.tegneTurnSeq = g.turnSeq;
      }
      const key = `t:choose:${g.turnSeq}:${g.isDrawer}:${(g.wordChoices || []).map((c) => c.word).join("|")}`;
      if (key === app.lastKey) return;
      app.lastKey = key;

      if (g.isDrawer) {
        el.qpMain.innerHTML = `
          <div class="qp-card">
            <div class="qp-kicker">Runde ${g.roundNum}/${g.totalRounds} • Din tur å tegne!</div>
            <div class="qp-title">Velg et ord</div>
            <div class="qp-timer-line"><div class="qp-timer-fill" style="width:${timerFillPct(g).toFixed(1)}%"></div></div>
            <div class="qp-word-choices">
              ${(g.wordChoices || []).map((c, i) => `
                <button type="button" class="qp-word-choice-btn" data-widx="${i}">
                  <span>${esc(c.word)}</span>
                  <small>${esc(c.deckName || "")}</small>
                </button>
              `).join("")}
            </div>
          </div>
        `;
        el.qpMain.querySelectorAll("[data-widx]").forEach((btn) => {
          btn.addEventListener("click", () => {
            vibrate(25);
            el.qpMain.querySelectorAll("[data-widx]").forEach((b) => (b.disabled = true));
            sendAction("choose_word", { index: Number(btn.dataset.widx) });
          });
        });
      } else {
        el.qpMain.innerHTML = `
          <div class="qp-card">
            <div class="qp-kicker">Runde ${g.roundNum}/${g.totalRounds}</div>
            <div class="qp-title">${esc(g.drawerName || "Spiller")} velger et ord…</div>
            <div class="qp-subtitle">Se på storskjermen og gjør deg klar til å gjette!</div>
            <div class="qp-timer-line"><div class="qp-timer-fill" style="width:${timerFillPct(g).toFixed(1)}%"></div></div>
          </div>
        `;
      }
      return;
    }

    if (g.phase === "drawing") {
      if (g.turnSeq !== app.tegneTurnSeq) {
        resetTegneLocal();
        app.tegneTurnSeq = g.turnSeq;
      }

      if (g.isDrawer) {
        const key = `t:draw:${g.turnSeq}:${g.word}`;
        if (key === app.lastKey) {
          const metaEl = document.getElementById("tegneDrawerMeta");
          if (metaEl) metaEl.textContent = `${g.guessedCount || 0}/${g.totalGuessers || 0} klarte det`;
          return;
        }
        app.lastKey = key;

        el.qpMain.innerHTML = `
          <div class="qp-tegne-wrap">
            <div class="qp-tegne-top">
              <div>
                <div class="qp-kicker" style="margin:0;">Tegn dette ordet</div>
                <div class="qp-tegne-secret">${esc(g.word)}</div>
              </div>
              <span class="qp-tegne-solved" id="tegneDrawerMeta">${g.guessedCount || 0}/${g.totalGuessers || 0} klarte det</span>
            </div>
            <div class="qp-timer-line"><div class="qp-timer-fill" style="width:${timerFillPct(g).toFixed(1)}%"></div></div>
            <div class="qp-tegne-canvas-box">
              <canvas id="tegneDrawCanvas" width="800" height="500"></canvas>
            </div>
            <div class="qp-tegne-swatches">
              ${TEGNE_COLORS.map((c) => `<button type="button" class="qp-swatch ${app.tegneColor === c && app.tegneTool !== "eraser" ? "active" : ""}" data-color="${c}" style="background:${c};" aria-label="${c}"></button>`).join("")}
            </div>
            <div class="qp-tegne-tools">
              ${TEGNE_SIZES.map((s) => `<button type="button" class="qp-tool-btn ${Math.abs(app.tegneSize - s.val) < 0.002 ? "active" : ""}" data-size="${s.val}">${s.label}</button>`).join("")}
              <button type="button" class="qp-tool-btn ${app.tegneTool === "pen" ? "active" : ""}" data-tool="pen">Blyant</button>
              <button type="button" class="qp-tool-btn ${app.tegneTool === "eraser" ? "active" : ""}" data-tool="eraser">Visk</button>
              <button type="button" class="qp-tool-btn ${app.tegneTool === "fill" ? "active" : ""}" data-tool="fill">Fyll</button>
              <button type="button" class="qp-tool-btn" id="btnTegneUndo">Angre</button>
              <button type="button" class="qp-tool-btn is-danger" id="btnTegneClear">Tøm</button>
            </div>
          </div>
        `;

        const canvas = document.getElementById("tegneDrawCanvas");
        drawTegneLocalCanvas(canvas);

        let activePtr = null;
        let activeStrokeId = null;
        let lastX = -1;
        let lastY = -1;

        const normPos = (e) => {
          const rect = canvas.getBoundingClientRect();
          const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
          const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
          return [Number(x.toFixed(4)), Number(y.toFixed(4))];
        };

        const activeColor = () => (app.tegneTool === "eraser" ? app.tegneBg : app.tegneColor);

        canvas.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          const [x, y] = normPos(e);
          if (app.tegneTool === "fill") {
            app.tegneStrokeCounter += 1;
            const fid = `f_${app.tegneStrokeCounter}`;
            const op = { id: fid, t: "f", c: app.tegneColor };
            app.tegneLocalOps.push(op);
            app.tegneBg = app.tegneColor;
            drawTegneLocalCanvas(canvas);
            app.tegnePendingOps.push(op);
            flushTegneOps();
            vibrate(15);
            return;
          }
          activePtr = e.pointerId;
          try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
          app.tegneStrokeCounter += 1;
          activeStrokeId = `s_${app.tegneStrokeCounter}`;
          lastX = x;
          lastY = y;
          const col = activeColor();
          const lw = app.tegneTool === "eraser" ? Math.max(0.022, app.tegneSize * 1.9) : app.tegneSize;
          app.tegneLocalOps.push({ id: activeStrokeId, t: "s", c: col, w: lw, pts: [[x, y]] });
          drawTegneLocalCanvas(canvas);
          app.tegnePendingOps.push({ id: activeStrokeId, t: "s", c: col, w: lw, pts: [[x, y]] });
          scheduleTegneFlush(100);
        });

        canvas.addEventListener("pointermove", (e) => {
          if (activePtr !== e.pointerId || !activeStrokeId) return;
          e.preventDefault();
          const [x, y] = normPos(e);
          if (Math.hypot(x - lastX, y - lastY) < 0.004) return;
          lastX = x;
          lastY = y;
          const col = activeColor();
          const lw = app.tegneTool === "eraser" ? Math.max(0.022, app.tegneSize * 1.9) : app.tegneSize;
          const lastOp = app.tegneLocalOps[app.tegneLocalOps.length - 1];
          if (lastOp && lastOp.t === "s" && lastOp.id === activeStrokeId) {
            lastOp.pts.push([x, y]);
          }
          drawTegneLocalCanvas(canvas);
          const lastPend = app.tegnePendingOps[app.tegnePendingOps.length - 1];
          if (lastPend && lastPend.t === "s" && lastPend.id === activeStrokeId && lastPend.pts.length < 60) {
            lastPend.pts.push([x, y]);
          } else {
            app.tegnePendingOps.push({ id: activeStrokeId, t: "s", c: col, w: lw, pts: [[x, y]] });
          }
          scheduleTegneFlush(100);
        });

        const endStroke = (e) => {
          if (activePtr !== e.pointerId) return;
          activePtr = null;
          activeStrokeId = null;
          if (app.tegneFlushTimer) {
            clearTimeout(app.tegneFlushTimer);
            app.tegneFlushTimer = null;
          }
          flushTegneOps();
        };
        canvas.addEventListener("pointerup", endStroke);
        canvas.addEventListener("pointercancel", endStroke);

        const refreshToolbar = () => {
          el.qpMain.querySelectorAll("[data-color]").forEach((b) => {
            b.classList.toggle("active", b.dataset.color === app.tegneColor && app.tegneTool !== "eraser");
          });
          el.qpMain.querySelectorAll("[data-size]").forEach((b) => {
            b.classList.toggle("active", Math.abs(Number(b.dataset.size) - app.tegneSize) < 0.002);
          });
          el.qpMain.querySelectorAll("[data-tool]").forEach((b) => {
            b.classList.toggle("active", b.dataset.tool === app.tegneTool);
          });
        };

        el.qpMain.querySelectorAll("[data-color]").forEach((btn) => {
          btn.addEventListener("click", () => {
            app.tegneColor = btn.dataset.color;
            if (app.tegneTool === "eraser") app.tegneTool = "pen";
            refreshToolbar();
          });
        });
        el.qpMain.querySelectorAll("[data-size]").forEach((btn) => {
          btn.addEventListener("click", () => {
            app.tegneSize = Number(btn.dataset.size);
            refreshToolbar();
          });
        });
        el.qpMain.querySelectorAll("[data-tool]").forEach((btn) => {
          btn.addEventListener("click", () => {
            app.tegneTool = btn.dataset.tool;
            refreshToolbar();
          });
        });
        document.getElementById("btnTegneUndo").addEventListener("click", () => {
          if (!app.tegneLocalOps.length) return;
          app.tegneLocalOps.pop();
          let bg = "#ffffff";
          for (const op of app.tegneLocalOps) {
            if (op.t === "f") bg = op.c;
          }
          app.tegneBg = bg;
          drawTegneLocalCanvas(canvas);
          app.tegnePendingOps.push({ t: "undo" });
          flushTegneOps();
        });
        document.getElementById("btnTegneClear").addEventListener("click", () => {
          app.tegneLocalOps = [];
          app.tegneBg = "#ffffff";
          drawTegneLocalCanvas(canvas);
          app.tegnePendingOps.push({ t: "clear" });
          flushTegneOps();
        });
        return;
      }

      // Guesser view
      const key = `t:guess:${g.turnSeq}:${g.hasGuessed}`;
      if (key !== app.lastKey) {
        app.lastKey = key;
        app.tegneLastHint = "";
        app.tegneLastGuessSeq = -1;

        if (g.hasGuessed) {
          el.qpMain.innerHTML = `
            <div class="qp-card">
              <div class="qp-result-badge good">Riktig! +${g.turnDelta || 0}p</div>
              <div class="qp-subtitle">Ordet var</div>
              <div class="qp-title">${esc(g.word)}</div>
              <div class="qp-timer-line"><div class="qp-timer-fill" style="width:${timerFillPct(g).toFixed(1)}%"></div></div>
              <div class="qp-subtitle" id="tegneGuessWait">${g.guessedCount || 0}/${g.totalGuessers || 0} har gjettet riktig</div>
              <div class="qp-tegne-feed" id="tegnePhoneGuesses"></div>
            </div>
          `;
        } else {
          el.qpMain.innerHTML = `
            <div class="qp-card">
              <div class="qp-kicker">${esc(g.drawerName || "Spiller")} tegner • ${g.wordLength || 0} bokstaver</div>
              <div class="qp-tegne-hint" id="tegnePhoneHint">${esc(formatHintText(g.wordHint))}</div>
              <div class="qp-timer-line"><div class="qp-timer-fill" style="width:${timerFillPct(g).toFixed(1)}%"></div></div>
              <form id="tegneGuessForm" class="qp-form">
                <input type="text" id="inputTegneGuess" class="qp-input" placeholder="Skriv gjettet ditt…" autocomplete="off" />
                <button type="submit" id="btnTegneGuess" class="qp-btn-primary">Gjett!</button>
              </form>
              <div class="qp-tegne-feed" id="tegnePhoneGuesses"></div>
            </div>
          `;
          const form = document.getElementById("tegneGuessForm");
          const inp = document.getElementById("inputTegneGuess");
          form.addEventListener("submit", async (e) => {
            e.preventDefault();
            const val = inp.value.trim();
            if (!val) return;
            inp.value = "";
            vibrate(20);
            await sendAction("guess", { text: val });
            if (document.getElementById("inputTegneGuess")) {
              document.getElementById("inputTegneGuess").focus();
            }
          });
        }
      }

      const hintEl = document.getElementById("tegnePhoneHint");
      if (hintEl && g.wordHint !== app.tegneLastHint) {
        app.tegneLastHint = g.wordHint;
        hintEl.textContent = formatHintText(g.wordHint);
      }
      const waitEl = document.getElementById("tegneGuessWait");
      if (waitEl) waitEl.textContent = `${g.guessedCount || 0}/${g.totalGuessers || 0} har gjettet riktig`;
      const feedEl = document.getElementById("tegnePhoneGuesses");
      if (feedEl && g.guessSeq !== app.tegneLastGuessSeq) {
        app.tegneLastGuessSeq = g.guessSeq;
        feedEl.innerHTML = renderTegnePhoneGuesses(g.guesses || []);
      }
      return;
    }

    if (g.phase === "turn_reveal") {
      const key = `t:rev:${g.turnSeq}:${g.revealedWord}:${g.turnDelta}`;
      if (key === app.lastKey) return;
      app.lastKey = key;
      resetTegneLocal();
      el.qpMain.innerHTML = `
        <div class="qp-card">
          <div class="qp-kicker">Runde ${g.roundNum}/${g.totalRounds} ferdig</div>
          <div class="qp-subtitle">Ordet var</div>
          <div class="qp-title" style="font-size:1.75rem;">${esc(g.revealedWord || "")}</div>
          ${g.turnDelta > 0 ? `<div class="qp-result-badge good">+${g.turnDelta} poeng!</div>` : ""}
          <div class="qp-timer-line"><div class="qp-timer-fill" style="width:${timerFillPct(g).toFixed(1)}%"></div></div>
          ${st.me.isVip ? `<button type="button" class="qp-btn-primary" id="btnTegneVipNext">Neste →</button>` : ""}
        </div>
      `;
      const btnN = document.getElementById("btnTegneVipNext");
      if (btnN) btnN.addEventListener("click", () => sendAction("next"));
    }
  }

  function renderFinished(st) {
    const lb = st.game?.leaderboard || [];
    const rank = lb.findIndex((r) => r.id === st.me.id) + 1;
    const key = `fin:${rank}:${st.me.score}:${st.me.isVip}`;
    if (key === app.lastKey) return;
    app.lastKey = key;
    const unit = st.modeId === "bezzerwizzer" ? "felt" : (st.modeId === "pappskalle" ? "riktige" : "p");
    el.qpMain.innerHTML = `
      <div class="qp-card">
        <div class="qp-kicker">Finale</div>
        <div class="qp-lobby-avatar-hero">
          <div class="qp-lobby-avatar-box" style="background:${esc(st.me.color)}">
            ${avatarImg(st.me.avatar, st.me.color, 98)}
          </div>
        </div>
        <div class="qp-title">${rank > 0 ? `${rank}. plass!` : "Bra spilt!"}</div>
        <div class="qp-wager-val">${st.me.score} ${unit}</div>
        ${st.me.isVip ? `
          <button type="button" class="qp-btn-primary" id="btnVipPlayAgain">Spill igjen!</button>
          <button type="button" class="qp-btn-secondary" id="btnVipReturnLobby">Tilbake til lobby</button>
        ` : `<div class="qp-subtitle">Venter på verten eller VIP…</div>`}
      </div>
    `;
    const pa = document.getElementById("btnVipPlayAgain");
    if (pa) pa.addEventListener("click", () => sendAction("play_again"));
    const rl = document.getElementById("btnVipReturnLobby");
    if (rl) rl.addEventListener("click", () => sendAction("return_lobby"));
  }

  // ---------------------------------------------------------------------------
  // LIVING ROOM SPORT CONTROLLERS (Bowling & Tennis)
  // ---------------------------------------------------------------------------
  function needsSportMotionPermission() {
    return (
      (typeof DeviceMotionEvent !== "undefined" && typeof DeviceMotionEvent.requestPermission === "function") ||
      (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function")
    ) && app.sportMotionPerm !== "granted";
  }

  function onSportOrient(e) {
    if (e.gamma != null) {
      app.sportBowlLastGamma = Number(e.gamma) || 0;
      app.phoneRoll = Math.max(-1, Math.min(1, Number(e.gamma) / 50));
    }
    if (e.beta != null) {
      app.phonePitch = Math.max(-1, Math.min(1, (Number(e.beta) - 45) / 55));
    }
    if (e.alpha != null) {
      const a = Number(e.alpha) || 0;
      if (app.yawBaseAlpha === null) app.yawBaseAlpha = a;
      let diff = ((a - app.yawBaseAlpha + 540) % 360) - 180;
      app.yawBaseAlpha = (app.yawBaseAlpha + diff * 0.015 + 360) % 360;
      diff = ((a - app.yawBaseAlpha + 540) % 360) - 180;
      app.phoneYaw = Math.max(-1, Math.min(1, -diff / 55));
    }
  }

  function onSportMotion(e) {
    if (!app.sportMode || !app.sportToken) return;
    const acc = e.acceleration || e.accelerationIncludingGravity;
    const rot = e.rotationRate;
    if (!acc && !rot) return;
    const ax = Number(acc?.x || 0);
    const ay = Number(acc?.y || 0);
    const az = Number(acc?.z || 0);
    const hasLin = Boolean(e.acceleration && (e.acceleration.x != null || e.acceleration.y != null));
    const linMag = hasLin ? Math.hypot(ax, ay, az) : Math.max(0, Math.hypot(ax, ay, az) - 9.81);
    const rAlpha = Number(rot?.alpha || 0);
    const rBeta = Number(rot?.beta || 0);
    const rGamma = Number(rot?.gamma || 0);
    const rotMag = Math.hypot(rAlpha, rBeta, rGamma);
    const liveEnergy = Math.max(0, Math.min(1, Math.max(linMag / 16, rotMag / 340)));
    if (liveEnergy > app.motionEnergy) app.motionEnergy = liveEnergy;
    const liveArm = Math.max(-1, Math.min(1, (ay / 14) + (rBeta / 240)));
    app.swingArm = app.swingArm * 0.45 + liveArm * 0.55;

    if (app.sportMode === "bowling" && app.sportBowlingHold) {
      if (linMag > app.sportBowlPeakAccel) app.sportBowlPeakAccel = linMag;
      if (rotMag > app.sportBowlPeakRot) app.sportBowlPeakRot = rotMag;
      const now = performance.now();
      if (now - app.sportBowlHoldStartAt > 240 && (linMag > 14.5 || rotMag > 300) && now - app.sportLastSwingAt > 750) {
        const power = Math.max(0.45, Math.min(1.0, Math.max(linMag / 22, rotMag / 480)));
        const spin = Math.max(-1, Math.min(1, (-rGamma / 260) + (app.sportBowlLastGamma / 55)));
        const dir = Math.max(-0.85, Math.min(0.85, -ax / 18));
        app.sportBowlingHold = false;
        const pad = document.getElementById("qpBowlPad");
        if (pad) pad.classList.remove("is-holding");
        fireSportSwing(power, spin, dir, "normal");
      }
      return;
    }

    if (app.sportMode === "tennis") {
      const now = performance.now();
      if (now - app.sportLastSwingAt < 320) return;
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

  function attachSportMotionListeners() {
    if (app.sportMotionAttached) return;
    app.sportMotionAttached = true;
    if (typeof DeviceOrientationEvent !== "undefined") {
      window.addEventListener("deviceorientation", onSportOrient);
    }
    if (typeof DeviceMotionEvent !== "undefined") {
      window.addEventListener("devicemotion", onSportMotion);
    }
  }

  async function requestSportMotionPermission() {
    const reqM = typeof DeviceMotionEvent !== "undefined" && typeof DeviceMotionEvent.requestPermission === "function";
    const reqO = typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function";
    if (!reqM && !reqO) {
      app.sportMotionPerm = "granted";
      attachSportMotionListeners();
      const btn = document.getElementById("btnSportEnableMotion");
      if (btn) btn.classList.add("hidden");
      return true;
    }
    try {
      let ok = false;
      if (reqO) {
        const r = await DeviceOrientationEvent.requestPermission();
        if (r === "granted") ok = true;
      }
      if (reqM) {
        const r2 = await DeviceMotionEvent.requestPermission();
        if (r2 === "granted") ok = true;
      }
      app.sportMotionPerm = ok ? "granted" : "denied";
      if (ok) {
        attachSportMotionListeners();
        const btn = document.getElementById("btnSportEnableMotion");
        if (btn) btn.classList.add("hidden");
      }
      return ok;
    } catch (_) {
      app.sportMotionPerm = "denied";
      return false;
    }
  }

  function fireSportSwing(power, spin, dir, swingType) {
    app.sportSwingSeq += 1;
    app.sportSwingPower = Math.max(0.25, Math.min(1.0, Number(power) || 0.72));
    app.sportSwingSpin = Math.max(-1.0, Math.min(1.0, Number(spin) || 0.0));
    app.sportSwingDir = Math.max(-1.0, Math.min(1.0, Number(dir) || 0.0));
    app.sportSwingType = swingType || "normal";
    app.sportLastSwingAt = performance.now();
    vibrate(swingType === "smash" ? [35, 20, 50] : 34);
    const padId = app.sportMode === "bowling" ? "qpBowlPad" : "qpTennisPad";
    const pad = document.getElementById(padId);
    if (pad) {
      pad.classList.add("is-swing-flash");
      setTimeout(() => pad.classList.remove("is-swing-flash"), 180);
    }
    if (!app.sportSending) sendSportInput();
  }

  function updateSportHudUi(hud) {
    if (!hud) return;
    app.sportHud = hud;
    if (hud.activeGame === "bowling") {
      const banner = document.getElementById("qpBowlBanner");
      const title = document.getElementById("qpBowlPadTitle");
      if (banner) {
        const myTurn = Boolean(hud.isMyTurn);
        banner.classList.toggle("is-active", myTurn);
        banner.textContent = hud.sportPrompt || (myTurn ? `DIN TUR! Frame ${hud.bowlingFrame || 1} • Kast ${hud.bowlingRoll || 1}` : `Venter på ${hud.turnPlayerName || "spiller"}…`);
      }
      if (title) title.textContent = hud.isMyTurn ? "HOLD & SVING" : "VENT PÅ TUR";
      if (typeof hud.bowlingScore === "number") {
        el.hudScore.textContent = `${hud.bowlingScore} p`;
      }
    } else if (hud.activeGame === "tennis") {
      const banner = document.getElementById("qpTennisBanner");
      const title = document.getElementById("qpTennisPadTitle");
      if (banner) {
        banner.classList.toggle("is-serve", Boolean(hud.canServe));
        banner.textContent = hud.sportPrompt || (hud.canServe ? "SERV! Sving for å serve!" : "Klar til å svinge!");
      }
      if (title) title.textContent = hud.canServe ? "SVING FOR SERV" : "SVING MOBILEN";
      if (hud.tennisPoints) {
        el.hudScore.textContent = `${hud.tennisGamesA ?? 0}–${hud.tennisGamesB ?? 0} (${hud.tennisPoints})`;
      }
    }
  }

  async function sendSportInput() {
    if (!app.sportToken || !app.sportMode || app.sportSending) return;
    app.sportSending = true;
    try {
      const resp = await fetch("/api/f1/controller/input", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          controllerToken: app.sportToken,
          seq: app.sportSwingSeq + Math.floor(performance.now()),
          aim: Number(app.sportAim.toFixed(3)),
          bowlingMode: app.sportBowlingMode,
          bowlingHold: app.sportBowlingHold,
          swingSeq: app.sportSwingSeq,
          swingPower: Number(app.sportSwingPower.toFixed(3)),
          swingSpin: Number(app.sportSwingSpin.toFixed(3)),
          swingDir: Number(app.sportSwingDir.toFixed(3)),
          swingType: app.sportSwingType,
          phonePitch: Number(app.phonePitch.toFixed(3)),
          phoneRoll: Number(app.phoneRoll.toFixed(3)),
          phoneYaw: Number(app.phoneYaw.toFixed(3)),
          motionEnergy: Number(app.motionEnergy.toFixed(3)),
          swingArm: Number(app.swingArm.toFixed(3)),
        }),
      });
      app.motionEnergy *= 0.84;
      app.swingArm *= 0.78;
      const data = await resp.json().catch(() => ({}));
      if (data && data.ok && data.hud) {
        updateSportHudUi(data.hud);
      }
    } catch (_) {
    } finally {
      app.sportSending = false;
    }
  }

  function startSportLoop(mode, token) {
    const same = app.sportMode === mode && app.sportToken === token && app.sportSendTimer;
    app.sportMode = mode;
    app.sportToken = token || "";
    if (!same) {
      if (app.sportSendTimer) clearInterval(app.sportSendTimer);
      app.sportBowlingHold = false;
      app.sportAim = 0;
      if (app.sportToken) {
        app.sportSendTimer = setInterval(sendSportInput, 33);
      }
    }
    if (!needsSportMotionPermission()) {
      app.sportMotionPerm = "granted";
      attachSportMotionListeners();
    }
  }

  function stopSportLoop() {
    if (app.sportSendTimer) {
      clearInterval(app.sportSendTimer);
      app.sportSendTimer = null;
    }
    app.sportMode = "";
    app.sportToken = "";
    app.sportBowlingHold = false;
  }

  function renderBowlingController(st) {
    if (st.controllerToken) startSportLoop("bowling", st.controllerToken);
    const key = `sport:bowling:${st.controllerToken ? "1" : "0"}:${needsSportMotionPermission() ? "p" : "g"}`;
    if (key !== app.lastKey) {
      app.lastKey = key;
      const showMotionBtn = needsSportMotionPermission();
      el.qpMain.innerHTML = `
        <div class="qp-sport-wrap is-bowling">
          <div class="qp-sport-banner" id="qpBowlBanner">Gjør klar på banen…</div>
          ${showMotionBtn ? `<button type="button" class="qp-motion-btn" id="btnSportEnableMotion">Aktiver bevegelsessensor</button>` : ""}
          <div class="qp-bowl-aim-box">
            <div class="qp-bowl-aim-top">
              <button type="button" class="qp-chip-btn" id="qpBtnBowlMode">Posisjon</button>
              <span class="qp-bowl-aim-val" id="qpBowlAimVal">Senter</span>
            </div>
            <div class="qp-bowl-aim-row">
              <button type="button" class="qp-nudge-btn" id="qpBtnBowlLeft" aria-label="Venstre">‹</button>
              <input type="range" id="qpBowlSlider" class="qp-bowl-slider" min="-1" max="1" step="0.02" value="${app.sportAim}" aria-label="Sikting" />
              <button type="button" class="qp-nudge-btn" id="qpBtnBowlRight" aria-label="Høyre">›</button>
            </div>
          </div>
          <div class="qp-sport-pad is-bowling" id="qpBowlPad" aria-label="Hold inne og sving eller dra oppover">
            <div class="qp-bowl-ball"><span class="h1"></span><span class="h2"></span><span class="h3"></span></div>
            <div class="qp-sport-pad-title" id="qpBowlPadTitle">HOLD &amp; SVING</div>
            <div class="qp-sport-pad-sub">Eller dra fingeren rett opp</div>
          </div>
        </div>
      `;

      const motionBtn = document.getElementById("btnSportEnableMotion");
      if (motionBtn) motionBtn.addEventListener("click", () => requestSportMotionPermission());

      const modeBtn = document.getElementById("qpBtnBowlMode");
      const aimVal = document.getElementById("qpBowlAimVal");
      const slider = document.getElementById("qpBowlSlider");
      const syncAim = () => {
        if (slider) slider.value = String(app.sportAim);
        if (aimVal) {
          if (Math.abs(app.sportAim) < 0.06) aimVal.textContent = "Senter";
          else aimVal.textContent = `${app.sportAim < 0 ? "Venstre" : "Høyre"} ${Math.round(Math.abs(app.sportAim) * 100)}%`;
        }
      };
      modeBtn?.addEventListener("click", () => {
        app.sportBowlingMode = app.sportBowlingMode === "move" ? "angle" : "move";
        modeBtn.textContent = app.sportBowlingMode === "move" ? "Posisjon" : "Vinkel";
        vibrate(14);
      });
      slider?.addEventListener("input", () => {
        app.sportAim = Math.max(-1, Math.min(1, Number(slider.value) || 0));
        syncAim();
      });
      document.getElementById("qpBtnBowlLeft")?.addEventListener("click", () => {
        app.sportAim = Math.max(-1, app.sportAim - 0.14);
        syncAim();
        vibrate(12);
      });
      document.getElementById("qpBtnBowlRight")?.addEventListener("click", () => {
        app.sportAim = Math.min(1, app.sportAim + 0.14);
        syncAim();
        vibrate(12);
      });
      const pad = document.getElementById("qpBowlPad");
      if (pad) {
        let ptr = null;
        let startY = 0;
        let startX = 0;
        let midX = 0;
        pad.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          if (needsSportMotionPermission()) requestSportMotionPermission();
          ptr = e.pointerId;
          try { pad.setPointerCapture(e.pointerId); } catch (_) {}
          app.sportBowlingHold = true;
          app.sportBowlPeakAccel = 0;
          app.sportBowlPeakRot = 0;
          app.sportBowlHoldStartAt = performance.now();
          startY = e.clientY;
          startX = e.clientX;
          midX = e.clientX;
          pad.classList.add("is-holding");
          vibrate(16);
        });
        pad.addEventListener("pointermove", (e) => {
          if (ptr !== e.pointerId) return;
          midX = midX * 0.7 + e.clientX * 0.3;
          app.phoneRoll = Math.max(-1, Math.min(1, (e.clientX - startX) / 110));
          app.phonePitch = Math.max(-1, Math.min(1, (e.clientY - startY) / 120));
          app.motionEnergy = Math.max(app.motionEnergy, Math.min(1, Math.hypot(e.clientX - startX, e.clientY - startY) / 130));
          app.swingArm = Math.max(-1, Math.min(1, (startY - e.clientY) / 120));
        });
        const endBowl = (e) => {
          if (ptr !== e.pointerId) return;
          ptr = null;
          const was = app.sportBowlingHold;
          app.sportBowlingHold = false;
          pad.classList.remove("is-holding");
          if (!was) return;
          const dt = Math.max(0.08, (performance.now() - app.sportBowlHoldStartAt) / 1000);
          const dy = startY - e.clientY;
          const dx = e.clientX - startX;
          const curve = (e.clientX - midX) / 60;
          if (app.sportBowlPeakAccel > 7.5 || app.sportBowlPeakRot > 130) {
            const pwr = Math.max(0.42, Math.min(1.0, Math.max(app.sportBowlPeakAccel / 21, app.sportBowlPeakRot / 450)));
            const spn = Math.max(-1, Math.min(1, app.sportBowlLastGamma / 45));
            fireSportSwing(pwr, spn, Math.max(-0.7, Math.min(0.7, dx / 180)), "normal");
          } else if (dy > 40) {
            const pwr = Math.max(0.42, Math.min(1.0, (dy / dt) / 950));
            fireSportSwing(pwr, Math.max(-1, Math.min(1, curve)), Math.max(-0.85, Math.min(0.85, dx / 140)), "normal");
          }
        };
        pad.addEventListener("pointerup", endBowl);
        pad.addEventListener("pointercancel", endBowl);
      }
    }
    if (st.sportHud) updateSportHudUi(st.sportHud);
  }

  function renderTennisController(st) {
    if (st.controllerToken) startSportLoop("tennis", st.controllerToken);
    const key = `sport:tennis:${st.controllerToken ? "1" : "0"}:${needsSportMotionPermission() ? "p" : "g"}`;
    if (key !== app.lastKey) {
      app.lastKey = key;
      const showMotionBtn = needsSportMotionPermission();
      el.qpMain.innerHTML = `
        <div class="qp-sport-wrap is-tennis">
          <div class="qp-sport-banner is-tennis" id="qpTennisBanner">Klar til kamp!</div>
          ${showMotionBtn ? `<button type="button" class="qp-motion-btn" id="btnSportEnableMotion">Aktiver bevegelsessensor</button>` : ""}
          <div class="qp-sport-pad is-tennis" id="qpTennisPad" aria-label="Sving mobilen eller sveip for å slå">
            <div class="qp-racket-visual">
              <svg viewBox="0 0 120 120" aria-hidden="true">
                <rect x="52" y="70" width="16" height="42" rx="5" fill="#14151a" stroke="#fff" stroke-width="2.5"/>
                <path d="M44 62L60 76L76 62" stroke="#14151a" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
                <ellipse cx="60" cy="40" rx="28" ry="33" fill="rgba(255,255,255,0.45)" stroke="#14151a" stroke-width="5"/>
                <path d="M42 18v44M51 9v62M60 7v66M69 9v62M78 18v44M34 26h52M32 40h56M34 54h52" stroke="#14151a" stroke-width="2" opacity="0.5"/>
              </svg>
            </div>
            <div class="qp-sport-pad-title" id="qpTennisPadTitle">SVING MOBILEN</div>
            <div class="qp-sport-pad-sub">Eller sveip venstre / opp / høyre</div>
          </div>
          <div class="qp-tennis-quick-row">
            <button type="button" class="qp-sport-action is-lob" id="qpBtnTennisLob">LOB</button>
            <button type="button" class="qp-sport-action is-smash" id="qpBtnTennisSmash">SMASH</button>
          </div>
        </div>
      `;

      const motionBtn = document.getElementById("btnSportEnableMotion");
      if (motionBtn) motionBtn.addEventListener("click", () => requestSportMotionPermission());

      const pad = document.getElementById("qpTennisPad");
      if (pad) {
        let ptr = null;
        let sx = 0;
        let sy = 0;
        let sat = 0;
        pad.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          if (needsSportMotionPermission()) requestSportMotionPermission();
          ptr = e.pointerId;
          sx = e.clientX;
          sy = e.clientY;
          sat = performance.now();
          try { pad.setPointerCapture(e.pointerId); } catch (_) {}
          pad.classList.add("is-holding");
        });
        pad.addEventListener("pointermove", (e) => {
          if (ptr !== e.pointerId) return;
          const dx = e.clientX - sx;
          const dy = sy - e.clientY;
          app.phoneRoll = Math.max(-1, Math.min(1, dx / 110));
          app.phonePitch = Math.max(-1, Math.min(1, dy / 110));
          app.motionEnergy = Math.max(app.motionEnergy, Math.min(1, Math.hypot(dx, dy) / 120));
          app.swingArm = Math.max(-1, Math.min(1, dy / 110));
        });
        const endT = (e) => {
          if (ptr !== e.pointerId) return;
          ptr = null;
          pad.classList.remove("is-holding");
          const dt = Math.max(0.06, (performance.now() - sat) / 1000);
          const dx = e.clientX - sx;
          const dy = sy - e.clientY;
          const dist = Math.hypot(dx, dy);
          const pwr = dist > 20 ? Math.max(0.48, Math.min(1.0, (dist / dt) / 1050)) : 0.78;
          let stype = dx < -35 ? "backhand" : "forehand";
          if (dy > 110 && Math.abs(dx) < 55) stype = "smash";
          fireSportSwing(pwr, Math.max(-1, Math.min(1, (dy - 40) / 140)), Math.max(-1, Math.min(1, dx / 120)), stype);
        };
        pad.addEventListener("pointerup", endT);
        pad.addEventListener("pointercancel", endT);
      }
      document.getElementById("qpBtnTennisLob")?.addEventListener("click", () => {
        if (needsSportMotionPermission()) requestSportMotionPermission();
        fireSportSwing(0.62, -0.3, 0, "lob");
      });
      document.getElementById("qpBtnTennisSmash")?.addEventListener("click", () => {
        if (needsSportMotionPermission()) requestSportMotionPermission();
        fireSportSwing(1.0, 0.55, 0, "smash");
      });
    }
    if (st.sportHud) updateSportHudUi(st.sportHud);
  }

  function render() {
    const st = app.state;
    if (!st) return;
    updateHud(st);
    el.viewJoin.classList.add("hidden");
    el.viewShell.classList.remove("hidden");

    const isSport = st.status === "playing" && (st.modeId === "bowling" || st.modeId === "tennis");
    el.viewShell.classList.toggle("is-sport-ctrl", isSport);
    if (!isSport) stopSportLoop();

    if (st.status === "lobby") {
      document.body.classList.remove("is-forehead");
      resetTegneLocal();
      app.draftOrder = null;
      app.draftOrderKey = "";
      app.wagerVal = null;
      app.zwapMySlot = null;
      app.zwapTargetPlayer = null;
      app.zwapTargetSlot = null;
      app.pappskalleConfirming = false;
      app.pappskalleLastCardKey = "";
      renderLobby(st);
    } else if (st.status === "finished") {
      document.body.classList.remove("is-forehead");
      resetTegneLocal();
      renderFinished(st);
    } else if (st.modeId === "jeopardy") {
      document.body.classList.remove("is-forehead");
      resetTegneLocal();
      renderJeopardy(st);
    } else if (st.modeId === "bezzerwizzer") {
      document.body.classList.remove("is-forehead");
      resetTegneLocal();
      renderBezzerwizzer(st);
    } else if (st.modeId === "pappskalle") {
      resetTegneLocal();
      renderPappskalle(st);
    } else if (st.modeId === "tegne") {
      document.body.classList.remove("is-forehead");
      renderTegne(st);
    } else if (st.modeId === "bowling") {
      document.body.classList.remove("is-forehead");
      resetTegneLocal();
      renderBowlingController(st);
    } else if (st.modeId === "tennis") {
      document.body.classList.remove("is-forehead");
      resetTegneLocal();
      renderTennisController(st);
    }
  }

  async function poll() {
    if (!app.roomCode || !app.playerId || app.pollInFlight) return;
    app.pollInFlight = true;
    try {
      const st = await apiGet(
        `/api/quizshow/player-state?room=${encodeURIComponent(app.roomCode)}&playerId=${encodeURIComponent(app.playerId)}`
      );
      applyPlayerState(st);
    } catch (err) {
      if (err && err.status === 404) {
        clearInterval(app.pollTimer);
        sessionStorage.removeItem(SESSION_KEY);
        app.lastVersion = 0;
        el.viewShell.classList.add("hidden");
        el.viewJoin.classList.remove("hidden");
        el.joinError.textContent = "Koblingen til rommet ble avsluttet. Bli med på nytt.";
        el.joinError.classList.remove("hidden");
      }
    } finally {
      app.pollInFlight = false;
    }
  }

  window.addEventListener("resize", updateForeheadRotation);
  window.addEventListener("orientationchange", updateForeheadRotation);

  window.addEventListener("character-creator-ready", () => {
    app.lastKey = "";
    if (app.state) render();
  });

  el.joinForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    el.joinError.classList.add("hidden");
    const code = el.inputRoom.value.trim().toUpperCase();
    const name = el.inputName.value.trim();
    if (!code || !name) return;

    let avatarStr = app.selectedAvatar;
    if (app.joinCharWidget && window.CharacterCreator) {
      const cfg = app.joinCharWidget.getConfig();
      avatarStr = window.CharacterCreator.encodeConfig(cfg);
      try { window.CharacterCreator.saveCharacter(cfg); } catch (_) {}
    }

    el.btnJoin.disabled = true;
    try {
      const res = await apiPost("/api/quizshow/join", {
        roomCode: code,
        name,
        color: extractHexFromAvatar(avatarStr),
        avatar: avatarStr,
      });
      app.roomCode = res.roomCode;
      app.playerId = res.playerId;
      app.lastVersion = res.state?.version || 0;
      app.state = res.state;
      app.lastKey = "";
      saveSession();
      render();
      clearInterval(app.pollTimer);
      app.pollTimer = setInterval(poll, 350);
    } catch (err) {
      el.joinError.textContent = err.message;
      el.joinError.classList.remove("hidden");
    } finally {
      el.btnJoin.disabled = false;
    }
  });

  // Boot
  initJoinCharacterCreator();
  if (urlRoom) el.inputRoom.value = urlRoom;
  const lastName = localStorage.getItem("quizshow_last_name");
  if (lastName) el.inputName.value = lastName;

  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null"); } catch (_) {}
  if (saved && saved.roomCode && saved.playerId && (!urlRoom || urlRoom === saved.roomCode)) {
    (async () => {
      try {
        const st = await apiGet(
          `/api/quizshow/player-state?room=${encodeURIComponent(saved.roomCode)}&playerId=${encodeURIComponent(saved.playerId)}`
        );
        app.roomCode = saved.roomCode;
        app.playerId = saved.playerId;
        applyPlayerState(st);
        app.pollTimer = setInterval(poll, 350);
      } catch (_) {
        sessionStorage.removeItem(SESSION_KEY);
      }
    })();
  }
})();
