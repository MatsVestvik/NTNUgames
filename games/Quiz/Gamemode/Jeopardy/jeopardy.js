/**
 * Jeopardy Gamemode Frontend Renderer & Controller
 * Handles: Board, Daily Double Wager, Question (All / Turn), Steal, Reveal + Fasit, Final Jeopardy.
 */
(function () {
  "use strict";

  const LETTERS = ["A", "B", "C", "D"];

  function esc(str) {
    return String(str || "").replace(/[&<>"']/g, (m) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
    }[m]));
  }

  // Local pass-and-play state for multi-player on 1 screen
  let localSelectedResponder = null;
  let lastRenderedKey = null;

  function renderTimerHtml(timeRemaining, timerTotal) {
    if (!timerTotal || timerTotal <= 0 || timeRemaining === null || timeRemaining === undefined) {
      return "";
    }
    const pct = Math.max(0, Math.min(100, (timeRemaining / timerTotal) * 100));
    const low = timeRemaining <= 6 ? "is-low" : "";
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
    fill.classList.toggle("is-low", timeRemaining <= 6);
  }

  function getPlayerById(players, pid) {
    return players.find((p) => p.id === pid) || null;
  }

  function render(container, ctx) {
    const { state, myPlayerId, sendAction } = ctx;
    const g = state.game;
    if (!g) return;

    const players = state.players || [];
    const isLocal = Boolean(state.isLocal);
    const isLocalMulti = isLocal && players.length > 1;
    const isHost = Boolean(state.isHost);
    const picker = getPlayerById(players, g.pickerId);
    const pickerName = picker ? picker.name : "Spiller";

    const renderKey = `${state.version}:${g.phase}:${localSelectedResponder || ""}`;
    if (renderKey === lastRenderedKey) {
      updateTimerOnly(container, g.timeRemaining, g.timerTotal);
      return;
    }
    lastRenderedKey = renderKey;

    // -----------------------------------------------------------------------
    // PHASE: BOARD
    // -----------------------------------------------------------------------
    if (g.phase === "board") {
      localSelectedResponder = null;
      const canPick = isLocal || myPlayerId === g.pickerId || isHost;
      const cats = g.categories || [];
      const rows = g.boardSize || 5;

      const colsStyle = `grid-template-columns: repeat(${cats.length}, minmax(0, 1fr));`;
      let cellsHtml = "";

      // Header Row
      cats.forEach((c) => {
        cellsHtml += `
          <div class="jp-cat-head" style="--cat-color: ${esc(c.color || "#38bdf8")}">
            <span class="jp-cat-icon">${esc(c.icon || "📘")}</span>
            <span class="jp-cat-name">${esc(c.shortName || c.name)}</span>
          </div>
        `;
      });

      // Tile Rows
      for (let r = 0; r < rows; r++) {
        cats.forEach((c) => {
          const tile = (g.board[c.id] || [])[r];
          if (!tile || tile.answered) {
            cellsHtml += `<button type="button" class="jp-tile is-used" disabled>—</button>`;
          } else {
            cellsHtml += `
              <button type="button" class="jp-tile" data-pick-cat="${esc(c.id)}" data-pick-row="${r}" ${canPick ? "" : "disabled"}>
                ${tile.value}
              </button>
            `;
          }
        });
      }

      const turnMsg = players.length === 1
        ? "Velg kategori og poengverdi på brettet:"
        : (myPlayerId === g.pickerId || isLocal)
          ? `🎯 ${esc(pickerName)} velger neste spørsmål!`
          : `Venter på at ${esc(pickerName)} velger rute…`;

      container.innerHTML = `
        <div class="jp-turn-banner">
          <span class="jp-turn-text">${turnMsg}</span>
          <span class="jp-remaining-tag">${g.remainingTiles} spørsmål igjen</span>
        </div>
        <div class="jp-board" style="${colsStyle}">
          ${cellsHtml}
        </div>
      `;

      container.querySelectorAll("[data-pick-cat]").forEach((btn) => {
        btn.addEventListener("click", () => {
          sendAction("pick_tile", {
            catId: btn.dataset.pickCat,
            row: parseInt(btn.dataset.pickRow, 10),
            asPlayerId: isLocal ? g.pickerId : undefined,
          });
        });
      });
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE: DAILY DOUBLE WAGER
    // -----------------------------------------------------------------------
    if (g.phase === "wager") {
      const canWager = isLocal || myPlayerId === g.pickerId || isHost;
      const pScore = picker ? picker.score : 0;
      const maxWager = Math.max(pScore, (g.boardSize || 5) * 100);
      const defaultWager = Math.min(maxWager, Math.max(100, (g.activeTile?.value || 200) * 2));
      const catObj = (g.categories || []).find((c) => c.id === g.activeTile?.catId);

      container.innerHTML = `
        <div class="qz-stage-card jp-wager-card">
          <div class="jp-dd-banner">✨ DOBBEL SJANSE (DAILY DOUBLE) ✨</div>
          <h2 style="margin: 0.25rem 0 0.4rem;">${esc(catObj ? catObj.name : "")}</h2>
          <p style="color: #cbd5e1; margin: 0 0 1rem;">
            ${esc(pickerName)} fant en skjult Dobbel sjanse! Velg hvor mye du tør å satse (riktig = +innsats, feil = −innsats).
          </p>
          ${canWager ? `
            <div class="jp-wager-amount" id="ddWagerVal">${defaultWager} p</div>
            <input type="range" class="jp-wager-range" id="ddWagerSlider" min="100" max="${maxWager}" step="50" value="${defaultWager}" />
            <div style="margin-top: 1rem;">
              <button type="button" class="qz-start-btn" id="btnLockDDWager">Lås innsats &amp; vis spørsmål →</button>
            </div>
          ` : `
            <p style="color: #fde68a; font-weight: 700;">Venter på at ${esc(pickerName)} velger innsats…</p>
          `}
        </div>
      `;

      const slider = container.querySelector("#ddWagerSlider");
      const valEl = container.querySelector("#ddWagerVal");
      if (slider && valEl) {
        slider.addEventListener("input", () => {
          valEl.textContent = `${slider.value} p`;
        });
      }
      container.querySelector("#btnLockDDWager")?.addEventListener("click", () => {
        const w = parseInt(slider?.value || String(defaultWager), 10);
        sendAction("submit_wager", {
          wager: w,
          asPlayerId: isLocal ? g.pickerId : undefined,
        });
      });
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE: QUESTION / STEAL / REVEAL
    // -----------------------------------------------------------------------
    if (g.phase === "question" || g.phase === "steal" || g.phase === "reveal") {
      const q = g.activeQuestion;
      if (!q) return;
      const catObj = (g.categories || []).find((c) => c.id === g.activeTile?.catId);
      const isDD = Boolean(g.activeTile?.isDailyDouble);
      const isSteal = g.phase === "steal";
      const isReveal = g.phase === "reveal";

      // Determine active local responder in Local Pass-and-Play
      let actingPid = myPlayerId;
      if (isLocal) {
        if (isDD || g.answerMode === "turn") {
          if (isSteal) {
            const stealCandidates = players.filter((p) => p.id !== g.pickerId && !g.stealAnswers[p.id]);
            if (!localSelectedResponder || !stealCandidates.some((p) => p.id === localSelectedResponder)) {
              localSelectedResponder = stealCandidates[0] ? stealCandidates[0].id : null;
            }
            actingPid = localSelectedResponder;
          } else {
            actingPid = g.pickerId;
          }
        } else {
          // Local multi with answerMode === "all"
          const pending = players.filter((p) => !g.answers[p.id]);
          if (!localSelectedResponder || !pending.some((p) => p.id === localSelectedResponder)) {
            localSelectedResponder = pending[0] ? pending[0].id : players[0]?.id;
          }
          actingPid = localSelectedResponder;
        }
      }

      const actingPlayer = getPlayerById(players, actingPid);
      const myAns = isSteal ? g.stealAnswers[actingPid] : g.answers[actingPid];
      const hasSubmitted = Boolean(myAns);

      let canAnswer = false;
      if (g.phase === "question") {
        if (isDD || g.answerMode === "turn") {
          canAnswer = (actingPid === g.pickerId) && !hasSubmitted;
        } else {
          canAnswer = Boolean(actingPid) && !hasSubmitted;
        }
      } else if (isSteal) {
        canAnswer = Boolean(actingPid && actingPid !== g.pickerId && !hasSubmitted);
      }

      const displayVal = isSteal
        ? `STJEL: ${Math.max(50, Math.floor((g.activeTile?.value || 100) / 2))} p`
        : `${g.activeWager || g.activeTile?.value} poeng${isDD ? " (Dobbel sjanse!)" : ""}`;

      // Local responder selector bar (when multiple local players can answer/steal)
      let localBarHtml = "";
      if (isLocalMulti && !isReveal) {
        if (isSteal) {
          const candidates = players.filter((p) => p.id !== g.pickerId);
          localBarHtml = `
            <div class="bw-challenge-box" style="margin: 0 0 1rem;">
              <div class="bw-challenge-title">⚡ ${esc(pickerName)} bommet! Hvem vil stjele?</div>
              <div class="bw-local-steal-row">
                ${candidates.map((p) => `
                  <button type="button" class="bw-challenger-pill ${p.id === actingPid ? "active" : ""}" data-local-resp="${esc(p.id)}" ${g.stealAnswers[p.id] ? "disabled" : ""}>
                    ${esc(p.name)} ${g.stealAnswers[p.id] ? "✓" : ""}
                  </button>
                `).join("")}
              </div>
            </div>
          `;
        } else if (g.answerMode === "all" && !isDD) {
          localBarHtml = `
            <div class="bw-challenge-box" style="margin: 0 0 1rem;">
              <div class="bw-challenge-title">Svarer nå (Lokal flerspiller): ${esc(actingPlayer ? actingPlayer.name : "")}</div>
              <div class="bw-local-steal-row">
                ${players.map((p) => `
                  <button type="button" class="bw-challenger-pill ${p.id === actingPid ? "active" : ""}" data-local-resp="${esc(p.id)}" ${g.answers[p.id] ? "disabled" : ""}>
                    ${esc(p.name)} ${g.answers[p.id] ? "✓" : ""}
                  </button>
                `).join("")}
              </div>
            </div>
          `;
        }
      }

      // Options Grid
      const optionsHtml = (q.options || []).map((opt, idx) => {
        let cls = "qz-option-btn";
        if (isReveal) {
          if (idx === q.correctIndex) cls += " is-correct";
          else if (myAns && myAns.optionIndex === idx) cls += " is-wrong";
        } else if (myAns && myAns.optionIndex === idx) {
          cls += " is-selected";
        }
        return `
          <button type="button" class="${cls}" data-opt-idx="${idx}" ${canAnswer ? "" : "disabled"}>
            <span class="qz-option-letter">${LETTERS[idx]}</span>
            <span>${esc(opt)}</span>
          </button>
        `;
      }).join("");

      // Waiting / Status line
      let statusLine = "";
      if (g.phase === "question") {
        if (isDD || g.answerMode === "turn") {
          statusLine = actingPid === g.pickerId
            ? `${esc(pickerName)} svarer nå…`
            : `Venter på at ${esc(pickerName)} skal svare…`;
        } else {
          const answeredCount = Object.keys(g.answers || {}).length;
          statusLine = hasSubmitted
            ? `Svar låst! Venter på de andre (${answeredCount}/${players.length})…`
            : `Velg riktig svaralternativ! (${answeredCount}/${players.length} har svart)`;
        }
      } else if (isSteal) {
        statusLine = actingPid === g.pickerId
          ? "Du bommet – motspillerne har sjansen til å stjele!"
          : "Stjel-mulighet! Svar riktig for halve poengsummen.";
      }

      // Reveal Fasit + Deltas
      let revealHtml = "";
      if (isReveal) {
        const deltas = players
          .filter((p) => g.answers && g.answers[p.id])
          .map((p) => {
            const a = g.answers[p.id];
            const sign = a.delta > 0 ? "+" : "";
            const cls = a.correct ? "is-pos" : (a.delta < 0 ? "is-neg" : "");
            return `<span class="qz-delta-pill ${cls}">${esc(p.name)}: ${a.correct ? "✓" : "✕"} (${sign}${a.delta}p)</span>`;
          }).join("");

        revealHtml = `
          <div class="qz-fasit-box">
            <div class="qz-fasit-title">📚 Fasit (${esc(q.source || "EXPH0600")})</div>
            <p class="qz-fasit-text">${esc(q.explanation || "")}</p>
          </div>
          ${deltas ? `<div class="qz-results-strip">${deltas}</div>` : ""}
        `;
      }

      const showNextBtn = isReveal && (isLocal || isHost || myPlayerId === g.pickerId);
      const showForceReveal = !isReveal && isHost && (players.length > 1 || isSteal);

      container.innerHTML = `
        <div class="qz-stage-card">
          <div class="qz-q-meta">
            <div class="qz-q-badges">
              <span class="qz-q-cat">${esc(catObj ? `${catObj.icon} ${catObj.name}` : q.category)}</span>
              <span class="qz-q-value">${esc(displayVal)}</span>
            </div>
            <span class="qz-q-source">${esc(q.source || "")}</span>
          </div>

          ${!isReveal ? renderTimerHtml(g.timeRemaining, isSteal ? 12 : g.timerTotal) : ""}
          ${localBarHtml}

          <h2 class="qz-q-text">${esc(q.question)}</h2>

          <div class="qz-options-grid">
            ${optionsHtml}
          </div>

          ${revealHtml}

          <div class="qz-stage-footer">
            <span style="font-size: 0.85rem; color: #94a3b8; font-weight: 600;">${esc(statusLine)}</span>
            <div style="display: flex; gap: 0.5rem;">
              ${showForceReveal ? `<button type="button" class="qz-outline-btn" id="btnJpForceReveal">Vis fasit nå</button>` : ""}
              ${showNextBtn ? `<button type="button" class="qz-start-btn" id="btnJpNext">${g.remainingTiles <= 0 ? "Gå videre →" : "Tilbake til brettet →"}</button>` : ""}
            </div>
          </div>
        </div>
      `;

      container.querySelectorAll("[data-local-resp]").forEach((btn) => {
        btn.addEventListener("click", () => {
          localSelectedResponder = btn.dataset.localResp;
          lastRenderedKey = null;
          render(container, ctx);
        });
      });

      container.querySelectorAll("[data-opt-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          sendAction("submit_answer", {
            optionIndex: parseInt(btn.dataset.optIdx, 10),
            asPlayerId: isLocal ? actingPid : undefined,
          });
        });
      });

      container.querySelector("#btnJpForceReveal")?.addEventListener("click", () => {
        sendAction("reveal_now", {});
      });

      container.querySelector("#btnJpNext")?.addEventListener("click", () => {
        sendAction("next_step", {});
      });
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE: FINAL JEOPARDY WAGER
    // -----------------------------------------------------------------------
    if (g.phase === "final_wager") {
      let actingPid = myPlayerId;
      if (isLocal) {
        const pending = players.filter((p) => !(p.id in (g.finalWagers || {})));
        actingPid = pending[0] ? pending[0].id : players[0]?.id;
      }
      const actingPlayer = getPlayerById(players, actingPid);
      const hasWagered = actingPid && (actingPid in (g.finalWagers || {}));
      const maxW = Math.max(actingPlayer ? actingPlayer.score : 0, 500);
      const defW = Math.min(maxW, Math.max(100, Math.floor(maxW / 2)));

      container.innerHTML = `
        <div class="qz-stage-card jp-wager-card">
          <div class="jp-dd-banner">🏆 FINALESPØRSMÅL (FINAL JEOPARDY) 🏆</div>
          <h2 style="margin: 0.35rem 0;">Kategori: ${esc(g.finalCategory?.name || "Exphil")}</h2>
          <p style="color: #cbd5e1; margin: 0 0 1rem;">
            ${isLocalMulti ? `<strong>${esc(actingPlayer?.name || "")}</strong> setter innsats:` : "Sats opptil hele poengsummen din før finalespørsmålet vises!"}
          </p>
          ${!hasWagered ? `
            <div class="jp-wager-amount" id="finalWagerVal">${defW} p</div>
            <input type="range" class="jp-wager-range" id="finalWagerSlider" min="0" max="${maxW}" step="50" value="${defW}" />
            <div style="margin-top: 1rem;">
              <button type="button" class="qz-start-btn" id="btnLockFinalWager">Lås finale-innsats →</button>
            </div>
          ` : `
            <p style="color: #6ee7b7; font-weight: 700;">Innsats låst! Venter på de andre spillerne (${Object.keys(g.finalWagers || {}).length}/${players.length})…</p>
          `}
        </div>
      `;

      const slider = container.querySelector("#finalWagerSlider");
      const valEl = container.querySelector("#finalWagerVal");
      if (slider && valEl) {
        slider.addEventListener("input", () => {
          valEl.textContent = `${slider.value} p`;
        });
      }
      container.querySelector("#btnLockFinalWager")?.addEventListener("click", () => {
        sendAction("submit_final_wager", {
          wager: parseInt(slider?.value || String(defW), 10),
          asPlayerId: isLocal ? actingPid : undefined,
        });
      });
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE: FINAL JEOPARDY QUESTION / REVEAL
    // -----------------------------------------------------------------------
    if (g.phase === "final_question" || g.phase === "final_reveal") {
      const q = g.finalQuestion;
      if (!q) return;
      const isReveal = g.phase === "final_reveal";
      let actingPid = myPlayerId;
      if (isLocal && !isReveal) {
        const pending = players.filter((p) => !g.finalAnswers[p.id]);
        actingPid = pending[0] ? pending[0].id : players[0]?.id;
      }
      const actingPlayer = getPlayerById(players, actingPid);
      const myAns = g.finalAnswers[actingPid];
      const canAnswer = !isReveal && Boolean(actingPid) && !myAns;

      const optionsHtml = (q.options || []).map((opt, idx) => {
        let cls = "qz-option-btn";
        if (isReveal) {
          if (idx === q.correctIndex) cls += " is-correct";
          else if (myAns && myAns.optionIndex === idx) cls += " is-wrong";
        } else if (myAns && myAns.optionIndex === idx) {
          cls += " is-selected";
        }
        return `
          <button type="button" class="${cls}" data-fopt-idx="${idx}" ${canAnswer ? "" : "disabled"}>
            <span class="qz-option-letter">${LETTERS[idx]}</span>
            <span>${esc(opt)}</span>
          </button>
        `;
      }).join("");

      let revealHtml = "";
      if (isReveal) {
        const deltas = players.map((p) => {
          const a = g.finalAnswers[p.id];
          if (!a) return "";
          const sign = a.delta > 0 ? "+" : "";
          const cls = a.correct ? "is-pos" : "is-neg";
          return `<span class="qz-delta-pill ${cls}">${esc(p.name)}: ${a.correct ? "✓" : "✕"} (${sign}${a.delta}p)</span>`;
        }).join("");
        revealHtml = `
          <div class="qz-fasit-box">
            <div class="qz-fasit-title">📚 Finalefasit (${esc(q.source || "EXPH0600")})</div>
            <p class="qz-fasit-text">${esc(q.explanation || "")}</p>
          </div>
          <div class="qz-results-strip">${deltas}</div>
        `;
      }

      container.innerHTML = `
        <div class="qz-stage-card">
          <div class="qz-q-meta">
            <div class="qz-q-badges">
              <span class="qz-q-cat">🏆 FINALE • ${esc(g.finalCategory?.name || "")}</span>
              ${isLocalMulti && !isReveal ? `<span class="qz-q-value">Svarer nå: ${esc(actingPlayer?.name || "")}</span>` : ""}
            </div>
            <span class="qz-q-source">${esc(q.source || "")}</span>
          </div>

          ${!isReveal ? renderTimerHtml(g.timeRemaining, Math.max(g.timerTotal || 30, 30)) : ""}
          <h2 class="qz-q-text">${esc(q.question)}</h2>

          <div class="qz-options-grid">${optionsHtml}</div>
          ${revealHtml}

          <div class="qz-stage-footer">
            <span style="font-size: 0.85rem; color: #94a3b8;">
              ${isReveal ? "Finalen er avgjort!" : `Avgitte svar: ${Object.keys(g.finalAnswers || {}).length}/${players.length}`}
            </span>
            <div style="display: flex; gap: 0.5rem;">
              ${!isReveal && isHost ? `<button type="button" class="qz-outline-btn" id="btnJpForceFinal">Vis finalefasit</button>` : ""}
              ${isReveal && (isLocal || isHost) ? `<button type="button" class="qz-start-btn" id="btnJpFinish">Se sluttresultater 🏆</button>` : ""}
            </div>
          </div>
        </div>
      `;

      container.querySelectorAll("[data-fopt-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          sendAction("submit_final_answer", {
            optionIndex: parseInt(btn.dataset.foptIdx, 10),
            asPlayerId: isLocal ? actingPid : undefined,
          });
        });
      });
      container.querySelector("#btnJpForceFinal")?.addEventListener("click", () => sendAction("reveal_now", {}));
      container.querySelector("#btnJpFinish")?.addEventListener("click", () => sendAction("next_step", {}));
    }
  }

  function reset() {
    localSelectedResponder = null;
    lastRenderedKey = null;
  }

  window.JeopardyMode = { render, reset };
})();
