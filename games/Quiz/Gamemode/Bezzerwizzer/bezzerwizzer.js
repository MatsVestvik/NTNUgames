/**
 * Bezzerwizzer Gamemode Renderer & Controller (No Emojis)
 * Role-aware:
 * - role === "host": Big-screen overview (Planning readiness + ZWAP log, Big-screen question + B-chip badges, Reveal + Fasit, Round summary)
 * - role === "player": Phone controller (Prioritize 1-4p slots + ZWAP swap, Answer on your turn, Play B-brikke to steal on opponents' turns)
 * - role === "solo": Combined 1-screen study mode with 2x Bonus chip
 */
(function () {
  "use strict";

  const LETTERS = ["A", "B", "C", "D"];

  function esc(str) {
    return String(str || "").replace(/[&<>"']/g, (m) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
    }[m]));
  }

  let zwapMySlotIdx = null;
  let challengeMode = false;
  let lastRenderedKey = null;

  function renderTimerHtml(timeRemaining, timerTotal) {
    if (!timerTotal || timerTotal <= 0 || timeRemaining === null || timeRemaining === undefined) {
      return "";
    }
    const pct = Math.max(0, Math.min(100, (timeRemaining / timerTotal) * 100));
    const low = timeRemaining <= 5 ? "is-low" : "";
    return `
      <div class="qz-timer-wrap" data-timer-wrap>
        <div class="qz-timer-row">
          <span>Tid igjen</span>
          <span data-timer-text>${Math.ceil(timeRemaining)}s</span>
        </div>
        <div class="qz-timer-track">
          <div class="qz-timer-fill ${low}" data-timer-fill style="width: ${pct}%"></div>
        </div>
      </div>
    `;
  }

  function updateTimerOnly(container, timeRemaining, timerTotal) {
    const txt = container.querySelector("[data-timer-text]");
    const fill = container.querySelector("[data-timer-fill]");
    if (!txt || !fill || !timerTotal) return;
    const pct = Math.max(0, Math.min(100, (timeRemaining / timerTotal) * 100));
    txt.textContent = `${Math.ceil(Math.max(0, timeRemaining))}s`;
    fill.style.width = `${pct}%`;
    fill.classList.toggle("is-low", timeRemaining <= 5);
  }

  function render(container, ctx) {
    const { state, myPlayerId, sendAction } = ctx;
    const g = state.game;
    if (!g) return;

    const role = state.role || "solo"; // "host" | "player" | "solo"
    const isHostDisplay = role === "host";
    const isPhone = role === "player";
    const isSolo = role === "solo";

    const players = state.players || [];
    const catMap = {};
    (g.categories || []).forEach((c) => { catMap[c.id] = c; });

    const renderKey = `${state.version}:${role}:${g.phase}:${zwapMySlotIdx}:${challengeMode}`;
    if (renderKey === lastRenderedKey) {
      updateTimerOnly(container, g.timeRemaining, g.phase === "steal_window" ? 10 : g.timerTotal);
      return;
    }
    lastRenderedKey = renderKey;

    // -----------------------------------------------------------------------
    // PHASE: PLANNING
    // -----------------------------------------------------------------------
    if (g.phase === "planning") {
      challengeMode = false;
      const lockedCount = players.filter((p) => g.playerLocked && g.playerLocked[p.id]).length;

      // HOST BIG SCREEN PLANNING VIEW
      if (isHostDisplay) {
        const cardsHtml = players.map((p) => {
          const isReady = Boolean(g.playerLocked && g.playerLocked[p.id]);
          const slots = (g.playerSlots && g.playerSlots[p.id]) || [];
          const catList = slots.map((cid, i) => {
            const c = catMap[cid];
            return `<div style="font-size:0.78rem; color:#cbd5e1;">${i + 1}p: ${esc(c ? (c.shortName || c.name) : cid)}</div>`;
          }).join("");
          return `
            <div class="bw-host-player-card ${isReady ? "is-ready" : ""}">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.45rem;">
                <strong style="color:#f8fafc;">${esc(p.name)}</strong>
                <span class="qz-badge ${isReady ? "qz-badge-blue" : "qz-badge-gold"}">${isReady ? "Klar" : "Planlegger"}</span>
              </div>
              ${isReady ? `<div style="font-size:0.8rem; color:#6ee7b7; font-weight:700;">Rekkefølge låst inn</div>` : catList}
            </div>
          `;
        }).join("");

        const logHtml = (g.eventLog && g.eventLog.length)
          ? `<div class="bw-zwap-panel" style="margin-top:0.85rem;">${g.eventLog.map((e) => `<div style="font-weight:700; font-size:0.86rem; color:#7dd3fc;">${esc(e)}</div>`).join("")}</div>`
          : "";

        container.innerHTML = `
          <div class="bw-header-bar">
            <div class="bw-round-title">Bezzerwizzer – Runde ${g.currentRound} av ${g.totalRounds}: Planleggingsfase</div>
            <span class="qz-badge qz-badge-blue">${lockedCount} / ${players.length} klare</span>
          </div>
          <div class="qz-stage-card">
            <p style="margin:0 0 0.75rem; color:#cbd5e1;">
              Spillerne prioriterer sine 4 Exphil-kategorier fra 1 til 4 poeng på telefonene sine og kan bruke ZWAP-brikken sin.
            </p>
            <div class="bw-host-status-grid">${cardsHtml}</div>
            ${logHtml}
            <div class="qz-stage-footer">
              <span style="font-size:0.86rem; color:#94a3b8;">Runden starter automatisk når alle er klare.</span>
              <button type="button" class="qz-outline-btn" id="btnForceBwStart">Start runden nå</button>
            </div>
          </div>
        `;
        container.querySelector("#btnForceBwStart")?.addEventListener("click", () => sendAction("force_start_round", {}));
        return;
      }

      // PHONE & SOLO PLANNING VIEW
      const mySlots = (g.playerSlots && g.playerSlots[myPlayerId]) || [];
      const isLocked = Boolean(g.playerLocked && g.playerLocked[myPlayerId]);
      const myZwaps = (g.zwapChips && g.zwapChips[myPlayerId]) || 0;
      const myBws = (g.bwChips && g.bwChips[myPlayerId]) || 0;

      const slotsHtml = mySlots.map((catId, idx) => {
        const c = catMap[catId] || { name: catId, shortName: catId, color: "#38bdf8", module: "" };
        const pts = idx + 1;
        const isDoubled = isSolo && g.useChips && g.soloDoubleSlot === idx;
        const isZwapSelected = zwapMySlotIdx === idx;

        return `
          <div class="bw-slot-card ${isDoubled ? "is-doubled" : ""}" style="--cat-color: ${esc(c.color || "#38bdf8")}">
            <div>
              <div class="bw-slot-points">
                <span>${isDoubled ? `${pts * 2} POENG (2x)` : `${pts} POENG`}</span>
                <span>Plass ${idx + 1}</span>
              </div>
              <div class="bw-slot-cat" style="margin-top: 0.3rem;">${esc(c.shortName || c.name)}</div>
              <div class="bw-slot-mod">${esc(c.module || "")}</div>
            </div>

            ${!isLocked ? `
              <div>
                <div class="bw-slot-actions">
                  <button type="button" class="bw-move-btn" data-move-from="${idx}" data-move-to="${idx - 1}" ${idx === 0 ? "disabled" : ""}>Lavere</button>
                  <button type="button" class="bw-move-btn" data-move-from="${idx}" data-move-to="${idx + 1}" ${idx === 3 ? "disabled" : ""}>Høyere</button>
                </div>
                ${isSolo && g.useChips ? `
                  <button type="button" class="bw-double-btn ${isDoubled ? "active" : ""}" data-solo-double="${idx}">
                    ${isDoubled ? "2x Bonus aktiv" : "Sett 2x Bonus"}
                  </button>
                ` : ""}
                ${isPhone && players.length > 1 && myZwaps > 0 ? `
                  <button type="button" class="bw-double-btn ${isZwapSelected ? "active" : ""}" data-zwap-pick="${idx}">
                    ${isZwapSelected ? "Velg motspiller under" : "ZWAP denne"}
                  </button>
                ` : ""}
              </div>
            ` : `<span style="font-size: 0.78rem; color: #6ee7b7; font-weight: 700;">Låst inn</span>`}
          </div>
        `;
      }).join("");

      let zwapPanelHtml = "";
      if (isPhone && !isLocked && zwapMySlotIdx !== null && myZwaps > 0) {
        const myCat = catMap[mySlots[zwapMySlotIdx]];
        const oppCards = players
          .filter((p) => p.id !== myPlayerId)
          .map((opp) => {
            const oSlots = (g.playerSlots && g.playerSlots[opp.id]) || [];
            return `
              <div class="bw-opp-card">
                <div style="font-weight: 800; font-size: 0.88rem; color: #f8fafc;">${esc(opp.name)}</div>
                <div class="bw-opp-slots">
                  ${oSlots.map((ocid, oidx) => {
                    const oc = catMap[ocid] || { shortName: ocid };
                    return `
                      <button type="button" class="bw-opp-tile-btn" data-zwap-target-pid="${esc(opp.id)}" data-zwap-target-idx="${oidx}">
                        ${esc(oc.shortName || oc.name)} (${oidx + 1}p)
                      </button>
                    `;
                  }).join("")}
                </div>
              </div>
            `;
          }).join("");

        zwapPanelHtml = `
          <div class="bw-zwap-panel">
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <strong style="color: #7dd3fc;">ZWAP: Bytt bort "${esc(myCat?.shortName || myCat?.name || "")}"</strong>
              <button type="button" class="qz-link-btn" id="btnCancelZwap">Avbryt</button>
            </div>
            <div class="bw-opponents-grid">${oppCards}</div>
          </div>
        `;
      }

      container.innerHTML = `
        <div class="bw-header-bar">
          <div>
            <div class="bw-round-title">Runde ${g.currentRound} av ${g.totalRounds} – Planlegging</div>
            <div style="font-size: 0.8rem; color: #94a3b8;">Sett svakeste kategori på 1 poeng og sterkeste på 4 poeng.</div>
          </div>
          <div class="bw-chips-tray">
            ${isPhone && g.useChips && players.length > 1 ? `
              <span class="bw-chip-badge bw-chip-zwap">ZWAP: ${myZwaps}</span>
              <span class="bw-chip-badge bw-chip-bw">B-brikker: ${myBws}</span>
            ` : (isSolo && g.useChips ? `<span class="bw-chip-badge bw-chip-bw">1x Dobbelbrikke (2x)</span>` : "")}
          </div>
        </div>

        <div class="qz-stage-card ${isPhone ? "is-phone" : ""}">
          <div class="bw-plan-grid">${slotsHtml}</div>
          ${zwapPanelHtml}
          <div class="qz-stage-footer">
            <span style="font-size: 0.84rem; color: #94a3b8; font-weight: 600;">
              ${isLocked ? `Klar! Venter på de andre (${lockedCount}/${players.length})...` : `Klare: ${lockedCount}/${players.length}`}
            </span>
            ${!isLocked ? `<button type="button" class="qz-start-btn" id="btnLockBwPlan">Lås inn rekkefølge</button>` : ""}
          </div>
        </div>
      `;

      container.querySelectorAll("[data-move-from]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const from = parseInt(btn.dataset.moveFrom, 10);
          const to = parseInt(btn.dataset.moveTo, 10);
          if (to < 0 || to > 3) return;
          const next = mySlots.slice();
          const tmp = next[from];
          next[from] = next[to];
          next[to] = tmp;
          zwapMySlotIdx = null;
          sendAction("set_order", { slots: next });
        });
      });

      container.querySelectorAll("[data-solo-double]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = parseInt(btn.dataset.soloDouble, 10);
          sendAction("set_solo_double", { slotIndex: g.soloDoubleSlot === idx ? null : idx });
        });
      });

      container.querySelectorAll("[data-zwap-pick]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = parseInt(btn.dataset.zwapPick, 10);
          zwapMySlotIdx = (zwapMySlotIdx === idx) ? null : idx;
          lastRenderedKey = null;
          render(container, ctx);
        });
      });

      container.querySelector("#btnCancelZwap")?.addEventListener("click", () => {
        zwapMySlotIdx = null;
        lastRenderedKey = null;
        render(container, ctx);
      });

      container.querySelectorAll("[data-zwap-target-pid]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const targetPid = btn.dataset.zwapTargetPid;
          const targetIdx = parseInt(btn.dataset.zwapTargetIdx, 10);
          const myIdx = zwapMySlotIdx;
          zwapMySlotIdx = null;
          sendAction("zwap", { mySlotIndex: myIdx, targetPlayerId: targetPid, targetSlotIndex: targetIdx });
        });
      });

      container.querySelector("#btnLockBwPlan")?.addEventListener("click", () => {
        zwapMySlotIdx = null;
        sendAction("lock_plan", { slots: mySlots, doubleSlot: g.soloDoubleSlot });
      });
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE: QUESTION / STEAL WINDOW / REVEAL
    // -----------------------------------------------------------------------
    if (g.phase === "question" || g.phase === "steal_window" || g.phase === "reveal") {
      zwapMySlotIdx = null;
      const q = g.activeQuestion;
      if (!q) return;

      const activePlayer = players.find((p) => p.id === g.activePlayerId);
      const activeName = activePlayer ? activePlayer.name : "Spiller";
      const catObj = catMap[g.activeCatId] || { name: g.activeCatId };
      const isReveal = g.phase === "reveal";
      const isStealWindow = g.phase === "steal_window";
      const activeWrongIdx = (isStealWindow && g.activeAnswer && !g.activeAnswer.correct) ? g.activeAnswer.optionIndex : -1;

      // PHONE CONTROLLER VIEW
      if (isPhone) {
        const isMyTurn = myPlayerId === g.activePlayerId;
        const myBws = (g.bwChips && g.bwChips[myPlayerId]) || 0;
        const myChallenge = g.bwChallenges && g.bwChallenges[myPlayerId];
        const me = players.find((p) => p.id === myPlayerId);

        if (isReveal) {
          let fbCls = "is-neutral";
          let fbTitle = `${activeName} er ferdig`;
          if (isMyTurn && g.activeAnswer) {
            fbCls = g.activeAnswer.correct ? "is-right" : "is-wrong";
            fbTitle = g.activeAnswer.correct ? `Riktig! +${g.activePoints} p` : "Feil svar (0 p)";
          } else if (myChallenge) {
            const sign = myChallenge.delta > 0 ? "+" : "";
            fbCls = myChallenge.delta > 0 ? "is-right" : (myChallenge.delta < 0 ? "is-wrong" : "is-neutral");
            fbTitle = `B-brikke: ${sign}${myChallenge.delta} p`;
          }
          const correctText = (q.options && q.correctIndex !== undefined) ? q.options[q.correctIndex] : "";

          container.innerHTML = `
            <div class="qz-stage-card is-phone">
              <div class="qz-phone-feedback ${fbCls}">
                <div class="qz-phone-fb-title">${esc(fbTitle)}</div>
                <div style="font-size:0.9rem; color:#e2e8f0;">Din poengsum: <strong>${me ? me.score : 0} p</strong></div>
              </div>
              <div class="qz-fasit-box" style="margin-top:0;">
                <div class="qz-fasit-title">Riktig svar (${esc(q.source || "EXPH0600")})</div>
                <p style="margin:0 0 0.35rem; font-weight:800; color:#6ee7b7;">${LETTERS[q.correctIndex]}: ${esc(correctText)}</p>
                <p class="qz-fasit-text">${esc(q.explanation || "")}</p>
              </div>
              <p style="text-align:center; color:#94a3b8; font-size:0.84rem; margin: 0.9rem 0 0;">Se på storskjermen for neste tur.</p>
            </div>
          `;
          return;
        }

        // Active Phone Question / Steal Controller
        let canClickOption = false;
        let clickMode = "none";
        if (g.phase === "question") {
          if (isMyTurn) {
            canClickOption = true;
            clickMode = "active";
          } else if (challengeMode && myBws > 0 && !myChallenge) {
            canClickOption = true;
            clickMode = "bw_chip";
          }
        } else if (isStealWindow && !isMyTurn && myBws > 0 && !myChallenge && !(g.stealPasses || []).includes(myPlayerId)) {
          canClickOption = true;
          clickMode = "bw_chip";
        }

        const optionsHtml = (q.options || []).map((opt, idx) => {
          let cls = `qz-option-btn opt-${idx}`;
          let disabled = !canClickOption;
          if (isStealWindow && idx === activeWrongIdx) {
            cls += " is-eliminated";
            disabled = true;
          } else if (myChallenge && myChallenge.optionIndex === idx) {
            cls += " is-selected";
          }
          return `
            <button type="button" class="${cls}" data-bw-opt="${idx}" ${disabled ? "disabled" : ""}>
              <span class="qz-option-letter">${LETTERS[idx]}</span>
              <span>${esc(opt)}</span>
            </button>
          `;
        }).join("");

        let challengeBoxHtml = "";
        if (!isMyTurn && g.useChips && players.length > 1) {
          if (myChallenge) {
            challengeBoxHtml = `
              <div class="bw-challenge-box">
                <div class="bw-challenge-title">B-brikke låst inn (${LETTERS[myChallenge.optionIndex]})</div>
                <p class="bw-challenge-sub" style="margin:0;">Se på storskjermen for fasit.</p>
              </div>
            `;
          } else if (myBws > 0) {
            if (isStealWindow) {
              const passed = (g.stealPasses || []).includes(myPlayerId);
              challengeBoxHtml = passed ? `
                <div class="bw-challenge-box"><div class="bw-challenge-title">Du stod over stjel-muligheten.</div></div>
              ` : `
                <div class="bw-challenge-box">
                  <div class="bw-challenge-title">${esc(activeName)} bommet – stjel med B-brikke (+2p / -1p)?</div>
                  <p class="bw-challenge-sub">Trykk på riktig alternativ over for å bruke en B-brikke (${myBws} igjen), eller stå over:</p>
                  <button type="button" class="qz-outline-btn" id="btnBwPassSteal" style="padding:0.45rem 0.9rem; font-size:0.82rem;">Stå over</button>
                </div>
              `;
            } else {
              challengeBoxHtml = `
                <div class="bw-challenge-box">
                  <div class="bw-challenge-title">Bezzerwizzer-brikker igjen: ${myBws}</div>
                  <p class="bw-challenge-sub">
                    ${challengeMode
                      ? "B-brikke AKTIV: Trykk på riktig svaralternativ over (+3p ved stjel, -1p ved feil)."
                      : `Tror du ${esc(activeName)} bommer? Aktiver B-brikke før svaret låses for +3 bonuspoeng.`}
                  </p>
                  <button type="button" class="${challengeMode ? "qz-outline-btn" : "qz-start-btn"}" id="btnToggleBwChallenge" style="padding:0.48rem 1rem; font-size:0.86rem;">
                    ${challengeMode ? "Avbryt B-brikke" : "Spill B-brikke (+3p)"}
                  </button>
                </div>
              `;
            }
          }
        }

        container.innerHTML = `
          <div class="qz-stage-card is-phone">
            <div class="qz-q-meta">
              <div class="qz-q-badges">
                <span class="qz-q-cat">${esc(catObj.shortName || catObj.name || g.activeCatId)}</span>
                <span class="qz-q-value">${g.activePoints} poeng</span>
              </div>
              <span class="qz-q-source">${isMyTurn ? "Din tur" : `Tur: ${esc(activeName)}`}</span>
            </div>
            ${renderTimerHtml(g.timeRemaining, isStealWindow ? 10 : g.timerTotal)}
            <h2 class="qz-q-text">${esc(q.question)}</h2>
            <div class="qz-options-grid">${optionsHtml}</div>
            ${challengeBoxHtml}
          </div>
        `;

        container.querySelectorAll("[data-bw-opt]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const optIdx = parseInt(btn.dataset.bwOpt, 10);
            if (clickMode === "active") {
              sendAction("submit_answer", { optionIndex: optIdx });
            } else if (clickMode === "bw_chip") {
              challengeMode = false;
              sendAction("use_bw_chip", { optionIndex: optIdx });
            }
          });
        });
        container.querySelector("#btnToggleBwChallenge")?.addEventListener("click", () => {
          challengeMode = !challengeMode;
          lastRenderedKey = null;
          render(container, ctx);
        });
        container.querySelector("#btnBwPassSteal")?.addEventListener("click", () => sendAction("pass_steal", {}));
        return;
      }

      // BIG SCREEN HOST & SOLO QUESTION / REVEAL VIEW
      const canClickSolo = isSolo && !isReveal;
      const optionsHtml = (q.options || []).map((opt, idx) => {
        let cls = `qz-option-btn opt-${idx}`;
        if (isReveal) {
          if (idx === q.correctIndex) cls += " is-correct";
          else if (g.activeAnswer && g.activeAnswer.optionIndex === idx) cls += " is-wrong";
          else cls += " is-dimmed";
        } else if (isStealWindow && idx === activeWrongIdx) {
          cls += " is-eliminated";
        }
        return `
          <button type="button" class="${cls}" data-bw-opt="${idx}" ${canClickSolo ? "" : "disabled"}>
            <span class="qz-option-letter">${LETTERS[idx]}</span>
            <span>${esc(opt)}</span>
          </button>
        `;
      }).join("");

      let hostStatusHtml = "";
      if (isHostDisplay && !isReveal) {
        const challengers = Object.keys(g.bwChallenges || {}).map((cpid) => {
          const cp = players.find((p) => p.id === cpid);
          return `<span class="qz-delta-pill is-pos">B-brikke: ${esc(cp?.name || "Spiller")}</span>`;
        }).join("");
        hostStatusHtml = `
          <div class="qz-host-status-bar">
            <div>
              <div class="qz-host-counter">
                ${isStealWindow
                  ? `${esc(activeName)} bommet – stjel-vindu åpent på telefonene`
                  : `${esc(activeName)} svarer fra telefonen`}
              </div>
              ${challengers ? `<div class="qz-results-strip" style="margin-top:0.45rem;">${challengers}</div>` : ""}
            </div>
            <button type="button" class="qz-outline-btn" id="btnBwForceReveal">Vis fasit nå</button>
          </div>
        `;
      }

      let revealHtml = "";
      if (isReveal) {
        const aRight = Boolean(g.activeAnswer && g.activeAnswer.correct);
        const pills = [
          `<span class="qz-delta-pill ${aRight ? "is-pos" : "is-neg"}">${esc(activeName)}: ${aRight ? `Riktig (+${g.activePoints} p)` : "Feil (0 p)"}</span>`,
        ];
        Object.entries(g.bwChallenges || {}).forEach(([cpid, ch]) => {
          const cp = players.find((p) => p.id === cpid);
          const sign = ch.delta > 0 ? "+" : "";
          const cls = ch.delta > 0 ? "is-pos" : (ch.delta < 0 ? "is-neg" : "");
          pills.push(`<span class="qz-delta-pill ${cls}">${esc(cp?.name || "Spiller")} (B-brikke): ${sign}${ch.delta} p</span>`);
        });
        revealHtml = `
          <div class="qz-fasit-box">
            <div class="qz-fasit-title">Fasit (${esc(q.source || "EXPH0600")})</div>
            <p class="qz-fasit-text">${esc(q.explanation || "")}</p>
          </div>
          <div class="qz-results-strip">${pills.join("")}</div>
        `;
      }

      container.innerHTML = `
        <div class="bw-header-bar">
          <div class="bw-round-title">Runde ${g.currentRound}/${g.totalRounds} • Spørsmål ${g.turnSlotIndex + 1}/4 (${g.activePoints} poeng)</div>
          <div style="font-size: 0.9rem; font-weight: 800; color: #fde68a;">Aktiv spiller: ${esc(activeName)}</div>
        </div>

        <div class="qz-stage-card">
          <div class="qz-q-meta">
            <div class="qz-q-badges">
              <span class="qz-q-cat">${esc(catObj.name || g.activeCatId)}</span>
              <span class="qz-q-value">${g.activePoints} poeng</span>
            </div>
            <span class="qz-q-source">${esc(q.source || "")}</span>
          </div>

          ${!isReveal ? renderTimerHtml(g.timeRemaining, isStealWindow ? 10 : g.timerTotal) : ""}
          <h2 class="qz-q-text">${esc(q.question)}</h2>
          <div class="qz-options-grid">${optionsHtml}</div>

          ${hostStatusHtml}
          ${revealHtml}

          ${isReveal ? `
            <div class="qz-stage-footer">
              <span style="font-size: 0.85rem; color: #94a3b8;">Klar for neste spørsmål</span>
              <button type="button" class="qz-start-btn" id="btnBwNext">Neste</button>
            </div>
          ` : ""}
        </div>
      `;

      container.querySelectorAll("[data-bw-opt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          sendAction("submit_answer", { optionIndex: parseInt(btn.dataset.bwOpt, 10) });
        });
      });
      container.querySelector("#btnBwForceReveal")?.addEventListener("click", () => sendAction("reveal_now", {}));
      container.querySelector("#btnBwNext")?.addEventListener("click", () => sendAction("next_step", {}));
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE: ROUND SUMMARY
    // -----------------------------------------------------------------------
    if (g.phase === "round_summary") {
      const lb = state.leaderboard || players;
      const rowsHtml = lb.map((p, i) => `
        <div class="qz-podium-row ${i === 0 ? "rank-1" : ""}">
          <div class="qz-podium-left">
            <span class="qz-podium-rank">${i + 1}.</span>
            <span class="qz-score-dot" style="background: ${esc(p.color || "#38bdf8")};"></span>
            <strong>${esc(p.name)}</strong>
          </div>
          <span class="qz-podium-score">${p.score} p</span>
        </div>
      `).join("");

      container.innerHTML = `
        <div class="qz-stage-card ${isPhone ? "is-phone" : ""}" style="text-align: center;">
          <span class="qz-badge qz-badge-gold">Runde ${g.currentRound} ferdig</span>
          <h2 style="margin: 0.45rem 0 1rem;">Stillingen etter runde ${g.currentRound} av ${g.totalRounds}</h2>
          <div class="qz-podium">${rowsHtml}</div>
          ${(isHostDisplay || isSolo)
            ? `<button type="button" class="qz-start-btn" id="btnBwNextRound">Start runde ${g.currentRound + 1}</button>`
            : `<p style="color: #fde68a; font-weight: 700;">Se storskjermen – venter på neste runde...</p>`}
        </div>
      `;
      container.querySelector("#btnBwNextRound")?.addEventListener("click", () => sendAction("next_step", {}));
    }
  }

  function reset() {
    zwapMySlotIdx = null;
    challengeMode = false;
    lastRenderedKey = null;
  }

  window.BezzerwizzerMode = { render, reset };
})();
