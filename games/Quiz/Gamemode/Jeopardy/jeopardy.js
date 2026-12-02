/**
 * Jeopardy Gamemode Renderer & Controller
 * - Auto-advance countdown on reveal & final_reveal (no manual Next required)
 * - Clean minimal phone controller UI
 */
(function () {
  "use strict";

  const LETTERS = ["A", "B", "C", "D"];

  function esc(str) {
    return String(str || "").replace(/[&<>"']/g, (m) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
    }[m]));
  }

  let lastRenderedKey = null;

  function renderTimerHtml(timeRemaining, timerTotal, label) {
    if (!timerTotal || timerTotal <= 0 || timeRemaining === null || timeRemaining === undefined) {
      return "";
    }
    const pct = Math.max(0, Math.min(100, (timeRemaining / timerTotal) * 100));
    const low = timeRemaining <= 5 ? "is-low" : "";
    return `
      <div class="qz-timer-wrap" data-timer-wrap>
        <div class="qz-timer-row">
          <span>${esc(label || "")}</span>
          <span data-timer-text>${Math.ceil(Math.max(0, timeRemaining))}s</span>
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
    if (!txt || !fill || !timerTotal || timeRemaining === null || timeRemaining === undefined) return;
    const pct = Math.max(0, Math.min(100, (timeRemaining / timerTotal) * 100));
    txt.textContent = `${Math.ceil(Math.max(0, timeRemaining))}s`;
    fill.style.width = `${pct}%`;
    fill.classList.toggle("is-low", timeRemaining <= 5);
  }

  function getPlayerById(players, pid) {
    return players.find((p) => p.id === pid) || null;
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
    const picker = getPlayerById(players, g.pickerId);
    const pickerName = picker ? picker.name : "Spiller";
    const me = getPlayerById(players, myPlayerId);

    const activeTimerTotal = g.phase === "reveal"
      ? 6
      : (g.phase === "final_reveal" ? 7 : (g.phase === "steal" ? 12 : g.timerTotal));

    const renderKey = `${state.version}:${role}:${g.phase}`;
    if (renderKey === lastRenderedKey) {
      updateTimerOnly(container, g.timeRemaining, activeTimerTotal);
      return;
    }
    lastRenderedKey = renderKey;

    // BOARD
    if (g.phase === "board") {
      const cats = g.categories || [];
      const rows = g.boardSize || 5;

      if (isPhone) {
        if (myPlayerId !== g.pickerId) {
          container.innerHTML = `
            <div class="qz-stage-card is-phone" style="text-align: center;">
              <h2 style="margin: 0 0 0.35rem; font-size: 1.2rem;">${esc(pickerName)} velger</h2>
              ${me ? `<p class="qz-muted">${me.score} p</p>` : ""}
            </div>
          `;
          return;
        }

        const blocksHtml = cats.map((c) => {
          const tiles = g.board[c.id] || [];
          const btns = tiles.map((t) => `
            <button type="button" class="jp-phone-val-btn" data-pick-cat="${esc(c.id)}" data-pick-row="${t.row}" ${t.answered ? "disabled" : ""}>
              ${t.answered ? "-" : t.value}
            </button>
          `).join("");
          return `
            <div class="jp-phone-cat-block">
              <div class="jp-phone-cat-title">${esc(c.shortName || c.name)}</div>
              <div class="jp-phone-row-btns">${btns}</div>
            </div>
          `;
        }).join("");

        container.innerHTML = `
          <div class="qz-stage-card is-phone">
            <h2 style="margin: 0 0 0.85rem; font-size: 1.15rem;">Velg rute</h2>
            ${blocksHtml}
          </div>
        `;

        container.querySelectorAll("[data-pick-cat]").forEach((btn) => {
          btn.addEventListener("click", () => {
            sendAction("pick_tile", { catId: btn.dataset.pickCat, row: parseInt(btn.dataset.pickRow, 10) });
          });
        });
        return;
      }

      const colsStyle = `grid-template-columns: repeat(${cats.length}, minmax(0, 1fr));`;
      let cellsHtml = "";
      cats.forEach((c) => {
        cellsHtml += `<div class="jp-cat-head"><span class="jp-cat-name">${esc(c.shortName || c.name)}</span></div>`;
      });

      for (let r = 0; r < rows; r++) {
        cats.forEach((c) => {
          const tile = (g.board[c.id] || [])[r];
          if (!tile || tile.answered) {
            cellsHtml += `<button type="button" class="jp-tile is-used" disabled>-</button>`;
          } else {
            cellsHtml += `<button type="button" class="jp-tile" data-pick-cat="${esc(c.id)}" data-pick-row="${r}">${tile.value}</button>`;
          }
        });
      }

      container.innerHTML = `
        <div class="jp-turn-banner">
          <span class="jp-turn-text">${isSolo ? "Velg rute" : `${esc(pickerName)} velger`}</span>
          <span class="jp-remaining-tag">${g.remainingTiles} igjen</span>
        </div>
        <div class="jp-board" style="${colsStyle}">${cellsHtml}</div>
      `;

      container.querySelectorAll("[data-pick-cat]").forEach((btn) => {
        btn.addEventListener("click", () => {
          sendAction("pick_tile", { catId: btn.dataset.pickCat, row: parseInt(btn.dataset.pickRow, 10) });
        });
      });
      return;
    }

    // DAILY DOUBLE WAGER
    if (g.phase === "wager") {
      const catObj = (g.categories || []).find((c) => c.id === g.activeTile?.catId);
      const pScore = picker ? picker.score : 0;
      const maxWager = Math.max(pScore, (g.boardSize || 5) * 100);
      const defaultWager = Math.min(maxWager, Math.max(100, (g.activeTile?.value || 200) * 2));
      const canWager = isSolo || (isPhone && myPlayerId === g.pickerId);

      container.innerHTML = `
        <div class="qz-stage-card ${isPhone ? "is-phone" : ""} jp-wager-card">
          <div class="jp-dd-banner">DOBBEL SJANSE</div>
          <h2 style="margin: 0.2rem 0 0.6rem;">${esc(catObj ? (catObj.shortName || catObj.name) : "")}</h2>
          ${canWager ? `
            <div class="jp-wager-amount" id="ddWagerVal">${defaultWager} p</div>
            <input type="range" class="jp-wager-range" id="ddWagerSlider" min="100" max="${maxWager}" step="50" value="${defaultWager}" />
            <div style="margin-top: 0.9rem;">
              <button type="button" class="qz-primary-btn" id="btnLockDDWager">Lås</button>
            </div>
          ` : `
            <p class="qz-muted">${esc(pickerName)} satser...</p>
            ${isHostDisplay ? `<div style="margin-top: 1rem;"><button type="button" class="qz-ghost-btn" id="btnHostDefaultWager">Bruk ${defaultWager} p</button></div>` : ""}
          `}
        </div>
      `;

      const slider = container.querySelector("#ddWagerSlider");
      const valEl = container.querySelector("#ddWagerVal");
      if (slider && valEl) {
        slider.addEventListener("input", () => { valEl.textContent = `${slider.value} p`; });
      }
      container.querySelector("#btnLockDDWager")?.addEventListener("click", () => {
        sendAction("submit_wager", { wager: parseInt(slider?.value || String(defaultWager), 10) });
      });
      container.querySelector("#btnHostDefaultWager")?.addEventListener("click", () => {
        sendAction("submit_wager", { wager: defaultWager });
      });
      return;
    }

    // QUESTION / STEAL / REVEAL
    if (g.phase === "question" || g.phase === "steal" || g.phase === "reveal") {
      const q = g.activeQuestion;
      if (!q) return;
      const catObj = (g.categories || []).find((c) => c.id === g.activeTile?.catId);
      const isDD = Boolean(g.activeTile?.isDailyDouble);
      const isSteal = g.phase === "steal";
      const isReveal = g.phase === "reveal";

      const displayVal = isSteal
        ? `Stjel ${Math.max(50, Math.floor((g.activeTile?.value || 100) / 2))} p`
        : `${g.activeWager || g.activeTile?.value} p`;

      // CLEAN PHONE VIEW
      if (isPhone) {
        const myAns = isSteal ? g.stealAnswers[myPlayerId] : g.answers[myPlayerId];
        const hasSubmitted = Boolean(myAns);
        let canAnswer = false;
        if (g.phase === "question") {
          canAnswer = (isDD || g.answerMode === "turn")
            ? (myPlayerId === g.pickerId && !hasSubmitted)
            : !hasSubmitted;
        } else if (isSteal) {
          canAnswer = (myPlayerId !== g.pickerId && !hasSubmitted);
        }

        if (isReveal) {
          const finalAns = g.answers[myPlayerId];
          let fbCls = "is-neutral";
          let fbTitle = "Ferdig";
          if (finalAns) {
            const sign = finalAns.delta > 0 ? "+" : "";
            fbCls = finalAns.correct ? "is-right" : "is-wrong";
            fbTitle = finalAns.correct ? `Riktig  ${sign}${finalAns.delta} p` : `Feil  ${sign}${finalAns.delta} p`;
          }
          const correctText = (q.options && q.correctIndex !== undefined) ? q.options[q.correctIndex] : "";

          container.innerHTML = `
            <div class="qz-stage-card is-phone">
              ${renderTimerHtml(g.timeRemaining, 6, "Neste")}
              <div class="qz-phone-feedback ${fbCls}">
                <div class="qz-phone-fb-title">${esc(fbTitle)}</div>
                <p class="qz-muted">${me ? `${me.score} p` : ""}</p>
              </div>
              <div class="qz-fasit-box" style="margin-top:0;">
                <div class="qz-fasit-title">${LETTERS[q.correctIndex]}: ${esc(correctText)}</div>
              </div>
            </div>
          `;
          return;
        }

        const optionsHtml = (q.options || []).map((opt, idx) => {
          let cls = "qz-option-btn";
          if (myAns && myAns.optionIndex === idx) cls += " is-selected";
          return `
            <button type="button" class="${cls}" data-opt-idx="${idx}" ${canAnswer ? "" : "disabled"}>
              <span class="qz-option-letter">${LETTERS[idx]}</span>
              <span>${esc(opt)}</span>
            </button>
          `;
        }).join("");

        container.innerHTML = `
          <div class="qz-stage-card is-phone">
            <div class="qz-q-meta">
              <span class="qz-q-cat">${esc(catObj ? (catObj.shortName || catObj.name) : q.category)}</span>
              <span class="qz-q-value">${esc(displayVal)}</span>
            </div>
            ${renderTimerHtml(g.timeRemaining, isSteal ? 12 : g.timerTotal)}
            ${hasSubmitted
              ? `<p class="qz-muted" style="text-align:center; padding: 1.5rem 0; font-size:1rem;">Låst (${LETTERS[myAns.optionIndex]})</p>`
              : (canAnswer
                ? `<div class="qz-options-grid">${optionsHtml}</div>`
                : `<p class="qz-muted" style="text-align:center; padding: 1.5rem 0;">${isSteal ? "Motspillerne kan stjele" : `${esc(pickerName)} svarer`}</p>`)}
          </div>
        `;

        container.querySelectorAll("[data-opt-idx]").forEach((btn) => {
          btn.addEventListener("click", () => {
            sendAction("submit_answer", { optionIndex: parseInt(btn.dataset.optIdx, 10) });
          });
        });
        return;
      }

      // HOST BIG SCREEN & SOLO
      const myAns = isSolo ? (isSteal ? g.stealAnswers[myPlayerId] : g.answers[myPlayerId]) : null;
      const canClickSolo = isSolo && !isReveal && !myAns;

      const optionsHtml = (q.options || []).map((opt, idx) => {
        let cls = "qz-option-btn";
        if (isReveal) {
          if (idx === q.correctIndex) cls += " is-correct";
          else if (myAns && myAns.optionIndex === idx) cls += " is-wrong";
          else cls += " is-dimmed";
        } else if (myAns && myAns.optionIndex === idx) {
          cls += " is-selected";
        }
        return `
          <button type="button" class="${cls}" data-opt-idx="${idx}" ${canClickSolo ? "" : "disabled"}>
            <span class="qz-option-letter">${LETTERS[idx]}</span>
            <span>${esc(opt)}</span>
          </button>
        `;
      }).join("");

      let hostStatusHtml = "";
      if (isHostDisplay && !isReveal) {
        const expectedCount = isSteal
          ? Math.max(0, players.length - 1)
          : ((isDD || g.answerMode === "turn") ? 1 : players.length);
        const answeredCount = isSteal
          ? Object.keys(g.stealAnswers || {}).length
          : Object.keys(g.answers || {}).length;
        hostStatusHtml = `
          <div class="qz-host-status-bar">
            <span class="qz-host-counter">${answeredCount} / ${expectedCount} svart</span>
            <button type="button" class="qz-ghost-btn" id="btnJpForceReveal">Vis fasit</button>
          </div>
        `;
      }

      let revealHtml = "";
      if (isReveal) {
        const deltas = players
          .filter((p) => g.answers && g.answers[p.id])
          .map((p) => {
            const a = g.answers[p.id];
            const sign = a.delta > 0 ? "+" : "";
            const cls = a.correct ? "is-pos" : (a.delta < 0 ? "is-neg" : "");
            return `<span class="qz-delta-pill ${cls}">${esc(p.name)} ${sign}${a.delta}</span>`;
          }).join("");

        revealHtml = `
          <div class="qz-fasit-box">
            <div class="qz-fasit-title">Fasit • ${esc(q.source || "EXPH0600")}</div>
            <p class="qz-fasit-text">${esc(q.explanation || "")}</p>
          </div>
          ${deltas ? `<div class="qz-results-strip">${deltas}</div>` : ""}
          <div style="margin-top: 1rem;">
            ${renderTimerHtml(g.timeRemaining, 6, "Går videre")}
          </div>
        `;
      }

      container.innerHTML = `
        <div class="qz-stage-card">
          <div class="qz-q-meta">
            <div class="qz-q-badges">
              <span class="qz-q-cat">${esc(catObj ? catObj.name : q.category)}</span>
              <span class="qz-q-value">${esc(displayVal)}</span>
            </div>
            <span>${esc(q.source || "")}</span>
          </div>

          ${!isReveal ? renderTimerHtml(g.timeRemaining, isSteal ? 12 : g.timerTotal) : ""}
          <h2 class="qz-q-text">${esc(q.question)}</h2>
          <div class="qz-options-grid">${optionsHtml}</div>

          ${hostStatusHtml}
          ${revealHtml}

          ${isReveal ? `
            <div class="qz-stage-footer">
              <span></span>
              <button type="button" class="qz-ghost-btn" id="btnJpNext">Hopp over</button>
            </div>
          ` : ""}
        </div>
      `;

      container.querySelectorAll("[data-opt-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          sendAction("submit_answer", { optionIndex: parseInt(btn.dataset.optIdx, 10) });
        });
      });
      container.querySelector("#btnJpForceReveal")?.addEventListener("click", () => sendAction("reveal_now", {}));
      container.querySelector("#btnJpNext")?.addEventListener("click", () => sendAction("next_step", {}));
      return;
    }

    // FINAL WAGER
    if (g.phase === "final_wager") {
      if (isHostDisplay) {
        const locked = Object.keys(g.finalWagers || {}).length;
        container.innerHTML = `
          <div class="qz-stage-card jp-wager-card">
            <div class="jp-dd-banner">FINALE</div>
            <h2 style="margin: 0.25rem 0 0.6rem;">${esc(g.finalCategory?.name || "Exphil")}</h2>
            <div class="qz-host-counter">${locked} / ${players.length} klar</div>
          </div>
        `;
        return;
      }

      const hasWagered = myPlayerId && (myPlayerId in (g.finalWagers || {}));
      const maxW = Math.max(me ? me.score : 0, 500);
      const defW = Math.min(maxW, Math.max(100, Math.floor(maxW / 2)));

      container.innerHTML = `
        <div class="qz-stage-card ${isPhone ? "is-phone" : ""} jp-wager-card">
          <div class="jp-dd-banner">FINALE</div>
          <h2 style="margin: 0.25rem 0 0.6rem;">${esc(g.finalCategory?.shortName || g.finalCategory?.name || "Exphil")}</h2>
          ${!hasWagered ? `
            <div class="jp-wager-amount" id="finalWagerVal">${defW} p</div>
            <input type="range" class="jp-wager-range" id="finalWagerSlider" min="0" max="${maxW}" step="50" value="${defW}" />
            <div style="margin-top: 0.9rem;">
              <button type="button" class="qz-primary-btn" id="btnLockFinalWager">Lås</button>
            </div>
          ` : `<p class="qz-muted">Låst</p>`}
        </div>
      `;

      const slider = container.querySelector("#finalWagerSlider");
      const valEl = container.querySelector("#finalWagerVal");
      if (slider && valEl) {
        slider.addEventListener("input", () => { valEl.textContent = `${slider.value} p`; });
      }
      container.querySelector("#btnLockFinalWager")?.addEventListener("click", () => {
        sendAction("submit_final_wager", { wager: parseInt(slider?.value || String(defW), 10) });
      });
      return;
    }

    // FINAL QUESTION / REVEAL
    if (g.phase === "final_question" || g.phase === "final_reveal") {
      const q = g.finalQuestion;
      if (!q) return;
      const isReveal = g.phase === "final_reveal";
      const myAns = g.finalAnswers[myPlayerId];
      const canAnswer = !isHostDisplay && !isReveal && !myAns;

      const optionsHtml = (q.options || []).map((opt, idx) => {
        let cls = "qz-option-btn";
        if (isReveal) {
          if (idx === q.correctIndex) cls += " is-correct";
          else if (myAns && myAns.optionIndex === idx) cls += " is-wrong";
          else cls += " is-dimmed";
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
          return `<span class="qz-delta-pill ${cls}">${esc(p.name)} ${sign}${a.delta}</span>`;
        }).join("");
        revealHtml = `
          <div class="qz-fasit-box">
            <div class="qz-fasit-title">Fasit • ${esc(q.source || "EXPH0600")}</div>
            <p class="qz-fasit-text">${esc(q.explanation || "")}</p>
          </div>
          <div class="qz-results-strip">${deltas}</div>
          <div style="margin-top: 1rem;">
            ${renderTimerHtml(g.timeRemaining, 7, "Resultater")}
          </div>
        `;
      }

      container.innerHTML = `
        <div class="qz-stage-card ${isPhone ? "is-phone" : ""}">
          <div class="qz-q-meta">
            <span class="qz-q-cat">FINALE</span>
            <span>${esc(q.source || "")}</span>
          </div>
          ${!isReveal ? renderTimerHtml(g.timeRemaining, Math.max(g.timerTotal || 30, 30)) : ""}
          ${isPhone && !isReveal ? "" : `<h2 class="qz-q-text">${esc(q.question)}</h2>`}
          <div class="qz-options-grid">${optionsHtml}</div>
          ${revealHtml}
          <div class="qz-stage-footer">
            <span class="qz-muted">${isReveal ? "" : `${Object.keys(g.finalAnswers || {}).length}/${players.length} svart`}</span>
            <div>
              ${!isReveal && (isHostDisplay || isSolo) ? `<button type="button" class="qz-ghost-btn" id="btnJpForceFinal">Vis fasit</button>` : ""}
              ${isReveal && (isHostDisplay || isSolo) ? `<button type="button" class="qz-ghost-btn" id="btnJpFinish">Hopp over</button>` : ""}
            </div>
          </div>
        </div>
      `;

      container.querySelectorAll("[data-fopt-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          sendAction("submit_final_answer", { optionIndex: parseInt(btn.dataset.foptIdx, 10) });
        });
      });
      container.querySelector("#btnJpForceFinal")?.addEventListener("click", () => sendAction("reveal_now", {}));
      container.querySelector("#btnJpFinish")?.addEventListener("click", () => sendAction("next_step", {}));
    }
  }

  function reset() {
    lastRenderedKey = null;
  }

  window.JeopardyMode = { render, reset };
})();
