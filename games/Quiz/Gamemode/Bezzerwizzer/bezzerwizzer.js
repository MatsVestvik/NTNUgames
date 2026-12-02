/**
 * Bezzerwizzer Gamemode Renderer & Controller (Calm & Minimal, No Emojis)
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
        <div class="qz-timer-row"><span data-timer-text>${Math.ceil(timeRemaining)}s</span></div>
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

    const role = state.role || "solo";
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

    // PLANNING
    if (g.phase === "planning") {
      challengeMode = false;
      const lockedCount = players.filter((p) => g.playerLocked && g.playerLocked[p.id]).length;

      if (isHostDisplay) {
        const cardsHtml = players.map((p) => {
          const isReady = Boolean(g.playerLocked && g.playerLocked[p.id]);
          const slots = (g.playerSlots && g.playerSlots[p.id]) || [];
          const catList = slots.map((cid, i) => {
            const c = catMap[cid];
            return `<div style="font-size:0.78rem; color:#94a3b8;">${i + 1}p: ${esc(c ? (c.shortName || c.name) : cid)}</div>`;
          }).join("");
          return `
            <div class="bw-host-player-card ${isReady ? "is-ready" : ""}">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.4rem;">
                <strong>${esc(p.name)}</strong>
                <span class="qz-muted" style="color:${isReady ? "#6ee7b7" : "#94a3b8"};">${isReady ? "Klar" : "..."}</span>
              </div>
              ${isReady ? "" : catList}
            </div>
          `;
        }).join("");

        const logHtml = (g.eventLog && g.eventLog.length)
          ? `<div class="bw-zwap-panel">${g.eventLog.map((e) => `<div style="font-size:0.84rem; color:#cbd5e1;">${esc(e)}</div>`).join("")}</div>`
          : "";

        container.innerHTML = `
          <div class="bw-header-bar">
            <div class="bw-round-title">Runde ${g.currentRound}/${g.totalRounds} – Planlegging</div>
            <span class="qz-muted">${lockedCount}/${players.length} klar</span>
          </div>
          <div class="qz-stage-card">
            <div class="bw-host-status-grid">${cardsHtml}</div>
            ${logHtml}
            <div class="qz-stage-footer">
              <span></span>
              <button type="button" class="qz-ghost-btn" id="btnForceBwStart">Start nå</button>
            </div>
          </div>
        `;
        container.querySelector("#btnForceBwStart")?.addEventListener("click", () => sendAction("force_start_round", {}));
        return;
      }

      const mySlots = (g.playerSlots && g.playerSlots[myPlayerId]) || [];
      const isLocked = Boolean(g.playerLocked && g.playerLocked[myPlayerId]);
      const myZwaps = (g.zwapChips && g.zwapChips[myPlayerId]) || 0;
      const myBws = (g.bwChips && g.bwChips[myPlayerId]) || 0;

      const slotsHtml = mySlots.map((catId, idx) => {
        const c = catMap[catId] || { name: catId, shortName: catId };
        const pts = idx + 1;
        const isDoubled = isSolo && g.useChips && g.soloDoubleSlot === idx;
        const isZwapSelected = zwapMySlotIdx === idx;

        return `
          <div class="bw-slot-card ${isDoubled ? "is-doubled" : ""}">
            <div>
              <div class="bw-slot-points">${isDoubled ? `${pts * 2}p (2x)` : `${pts}p`}</div>
              <div class="bw-slot-cat" style="margin-top: 0.25rem;">${esc(c.shortName || c.name)}</div>
            </div>
            ${!isLocked ? `
              <div>
                <div class="bw-slot-actions">
                  <button type="button" class="bw-move-btn" data-move-from="${idx}" data-move-to="${idx - 1}" ${idx === 0 ? "disabled" : ""}>&lsaquo;</button>
                  <button type="button" class="bw-move-btn" data-move-from="${idx}" data-move-to="${idx + 1}" ${idx === 3 ? "disabled" : ""}>&rsaquo;</button>
                </div>
                ${isSolo && g.useChips ? `
                  <button type="button" class="bw-double-btn ${isDoubled ? "active" : ""}" data-solo-double="${idx}">2x</button>
                ` : ""}
                ${isPhone && players.length > 1 && myZwaps > 0 ? `
                  <button type="button" class="bw-double-btn ${isZwapSelected ? "active" : ""}" data-zwap-pick="${idx}">ZWAP</button>
                ` : ""}
              </div>
            ` : `<span class="qz-muted">Låst</span>`}
          </div>
        `;
      }).join("");

      let zwapPanelHtml = "";
      if (isPhone && !isLocked && zwapMySlotIdx !== null && myZwaps > 0) {
        const oppCards = players
          .filter((p) => p.id !== myPlayerId)
          .map((opp) => {
            const oSlots = (g.playerSlots && g.playerSlots[opp.id]) || [];
            return `
              <div class="bw-opp-card">
                <div style="font-weight: 700; font-size: 0.84rem;">${esc(opp.name)}</div>
                <div class="bw-opp-slots">
                  ${oSlots.map((ocid, oidx) => {
                    const oc = catMap[ocid] || { shortName: ocid };
                    return `<button type="button" class="bw-opp-tile-btn" data-zwap-target-pid="${esc(opp.id)}" data-zwap-target-idx="${oidx}">${esc(oc.shortName || oc.name)}</button>`;
                  }).join("")}
                </div>
              </div>
            `;
          }).join("");

        zwapPanelHtml = `
          <div class="bw-zwap-panel">
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <span style="font-size:0.84rem; font-weight:700;">Velg brikke å bytte med</span>
              <button type="button" class="qz-link-btn" id="btnCancelZwap">Avbryt</button>
            </div>
            <div class="bw-opponents-grid">${oppCards}</div>
          </div>
        `;
      }

      container.innerHTML = `
        <div class="bw-header-bar">
          <div class="bw-round-title">Runde ${g.currentRound}/${g.totalRounds} • 1–4 poeng</div>
          <div class="bw-chips-tray">
            ${isPhone && g.useChips && players.length > 1 ? `
              <span class="qz-pill">ZWAP: ${myZwaps}</span>
              <span class="qz-pill">B: ${myBws}</span>
            ` : ""}
          </div>
        </div>

        <div class="qz-stage-card ${isPhone ? "is-phone" : ""}">
          <div class="bw-plan-grid">${slotsHtml}</div>
          ${zwapPanelHtml}
          <div class="qz-stage-footer">
            <span class="qz-muted">${lockedCount}/${players.length} klar</span>
            ${!isLocked ? `<button type="button" class="qz-primary-btn" id="btnLockBwPlan">Lås inn</button>` : ""}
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

    // QUESTION / STEAL / REVEAL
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

      if (isPhone) {
        const isMyTurn = myPlayerId === g.activePlayerId;
        const myBws = (g.bwChips && g.bwChips[myPlayerId]) || 0;
        const myChallenge = g.bwChallenges && g.bwChallenges[myPlayerId];
        const me = players.find((p) => p.id === myPlayerId);

        if (isReveal) {
          let fbCls = "is-neutral";
          let fbTitle = `${activeName} ferdig`;
          if (isMyTurn && g.activeAnswer) {
            fbCls = g.activeAnswer.correct ? "is-right" : "is-wrong";
            fbTitle = g.activeAnswer.correct ? `Riktig (+${g.activePoints} p)` : "Feil (0 p)";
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
                <p class="qz-muted">Sum: ${me ? me.score : 0} p</p>
              </div>
              <div class="qz-fasit-box" style="margin-top:0;">
                <div class="qz-fasit-title">${LETTERS[q.correctIndex]}: ${esc(correctText)}</div>
                <p class="qz-fasit-text">${esc(q.explanation || "")}</p>
              </div>
            </div>
          `;
          return;
        }

        let canClickOption = false;
        let clickMode = "none";
        if (g.phase === "question") {
          if (isMyTurn) { canClickOption = true; clickMode = "active"; }
          else if (challengeMode && myBws > 0 && !myChallenge) { canClickOption = true; clickMode = "bw_chip"; }
        } else if (isStealWindow && !isMyTurn && myBws > 0 && !myChallenge && !(g.stealPasses || []).includes(myPlayerId)) {
          canClickOption = true;
          clickMode = "bw_chip";
        }

        const optionsHtml = (q.options || []).map((opt, idx) => {
          let cls = "qz-option-btn";
          let disabled = !canClickOption;
          if (isStealWindow && idx === activeWrongIdx) { cls += " is-eliminated"; disabled = true; }
          else if (myChallenge && myChallenge.optionIndex === idx) { cls += " is-selected"; }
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
            challengeBoxHtml = `<div class="bw-challenge-box"><span>B-brikke låst (${LETTERS[myChallenge.optionIndex]})</span></div>`;
          } else if (myBws > 0) {
            if (isStealWindow) {
              const passed = (g.stealPasses || []).includes(myPlayerId);
              challengeBoxHtml = passed
                ? `<div class="bw-challenge-box"><span class="qz-muted">Stod over</span></div>`
                : `<div class="bw-challenge-box">
                    <span style="font-size:0.86rem; font-weight:700;">Stjel med B-brikke (+2p / -1p)</span>
                    <button type="button" class="qz-ghost-btn" id="btnBwPassSteal" style="padding:0.4rem 0.8rem;">Stå over</button>
                  </div>`;
            } else {
              challengeBoxHtml = `
                <div class="bw-challenge-box">
                  <span style="font-size:0.84rem; font-weight:700;">B-brikker: ${myBws}</span>
                  <button type="button" class="${challengeMode ? "qz-ghost-btn" : "qz-primary-btn"}" id="btnToggleBwChallenge" style="padding:0.45rem 0.9rem; font-size:0.84rem;">
                    ${challengeMode ? "Avbryt" : "Spill B-brikke"}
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
                <span class="qz-q-value">${g.activePoints} p</span>
              </div>
              <span>${isMyTurn ? "Din tur" : esc(activeName)}</span>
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
            if (clickMode === "active") sendAction("submit_answer", { optionIndex: optIdx });
            else if (clickMode === "bw_chip") { challengeMode = false; sendAction("use_bw_chip", { optionIndex: optIdx }); }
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

      // HOST BIG SCREEN & SOLO
      const canClickSolo = isSolo && !isReveal;
      const optionsHtml = (q.options || []).map((opt, idx) => {
        let cls = "qz-option-btn";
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
          return `<span class="qz-delta-pill">B-brikke: ${esc(cp?.name || "")}</span>`;
        }).join("");
        hostStatusHtml = `
          <div class="qz-host-status-bar">
            <div>
              <span class="qz-host-counter">${isStealWindow ? "Stjel-vindu" : `${esc(activeName)} svarer`}</span>
              ${challengers ? `<div class="qz-results-strip" style="margin-top:0.35rem;">${challengers}</div>` : ""}
            </div>
            <button type="button" class="qz-ghost-btn" id="btnBwForceReveal">Vis fasit</button>
          </div>
        `;
      }

      let revealHtml = "";
      if (isReveal) {
        const aRight = Boolean(g.activeAnswer && g.activeAnswer.correct);
        const pills = [
          `<span class="qz-delta-pill ${aRight ? "is-pos" : "is-neg"}">${esc(activeName)} ${aRight ? `+${g.activePoints}` : "0"}</span>`,
        ];
        Object.entries(g.bwChallenges || {}).forEach(([cpid, ch]) => {
          const cp = players.find((p) => p.id === cpid);
          const sign = ch.delta > 0 ? "+" : "";
          const cls = ch.delta > 0 ? "is-pos" : (ch.delta < 0 ? "is-neg" : "");
          pills.push(`<span class="qz-delta-pill ${cls}">${esc(cp?.name || "")} (B) ${sign}${ch.delta}</span>`);
        });
        revealHtml = `
          <div class="qz-fasit-box">
            <div class="qz-fasit-title">Fasit • ${esc(q.source || "EXPH0600")}</div>
            <p class="qz-fasit-text">${esc(q.explanation || "")}</p>
          </div>
          <div class="qz-results-strip">${pills.join("")}</div>
        `;
      }

      container.innerHTML = `
        <div class="bw-header-bar">
          <div class="bw-round-title">Runde ${g.currentRound}/${g.totalRounds} • ${g.activePoints} poeng</div>
          <span class="qz-muted">${esc(activeName)}</span>
        </div>

        <div class="qz-stage-card">
          <div class="qz-q-meta">
            <span class="qz-q-cat">${esc(catObj.name || g.activeCatId)}</span>
            <span>${esc(q.source || "")}</span>
          </div>
          ${!isReveal ? renderTimerHtml(g.timeRemaining, isStealWindow ? 10 : g.timerTotal) : ""}
          <h2 class="qz-q-text">${esc(q.question)}</h2>
          <div class="qz-options-grid">${optionsHtml}</div>
          ${hostStatusHtml}
          ${revealHtml}
          ${isReveal ? `
            <div class="qz-stage-footer">
              <span></span>
              <button type="button" class="qz-primary-btn" id="btnBwNext">Neste</button>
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

    // ROUND SUMMARY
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
          <h2 style="margin: 0 0 1rem;">Runde ${g.currentRound}/${g.totalRounds}</h2>
          <div class="qz-podium">${rowsHtml}</div>
          ${(isHostDisplay || isSolo)
            ? `<button type="button" class="qz-primary-btn" id="btnBwNextRound">Runde ${g.currentRound + 1}</button>`
            : `<p class="qz-muted">Venter på neste runde...</p>`}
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
