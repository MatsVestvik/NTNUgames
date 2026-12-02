/**
 * Jeopardy Gamemode Renderer & Controller (No Emojis)
 * Role-aware:
 * - role === "host": Big-screen display (Board, Kahoot question & 4 colored tiles, live answer count, Reveal + Fasit)
 * - role === "player": Phone controller (Pick tile on your turn, Wager slider, Big thumb A/B/C/D buttons, Personal feedback)
 * - role === "solo": Combined 1-screen study mode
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

    const role = state.role || "solo"; // "host" | "player" | "solo"
    const isHostDisplay = role === "host";
    const isPhone = role === "player";
    const isSolo = role === "solo";

    const players = state.players || [];
    const picker = getPlayerById(players, g.pickerId);
    const pickerName = picker ? picker.name : "Spiller";
    const me = getPlayerById(players, myPlayerId);

    const renderKey = `${state.version}:${role}:${g.phase}`;
    if (renderKey === lastRenderedKey) {
      updateTimerOnly(container, g.timeRemaining, g.phase === "steal" ? 12 : g.timerTotal);
      return;
    }
    lastRenderedKey = renderKey;

    // -----------------------------------------------------------------------
    // PHASE: BOARD
    // -----------------------------------------------------------------------
    if (g.phase === "board") {
      const cats = g.categories || [];
      const rows = g.boardSize || 5;

      // PHONE VIEW ON BOARD
      if (isPhone) {
        const isMyPick = myPlayerId === g.pickerId;
        if (!isMyPick) {
          container.innerHTML = `
            <div class="qz-stage-card is-phone" style="text-align: center;">
              <span class="qz-badge qz-badge-blue">Se på storskjermen</span>
              <h2 style="margin: 0.7rem 0 0.35rem;">${esc(pickerName)} velger rute</h2>
              <p style="color: #94a3b8; margin: 0 0 1rem;">
                Gjør deg klar til neste spørsmål. (${g.remainingTiles} spørsmål igjen på brettet)
              </p>
              ${me ? `<div class="qz-delta-pill">Din poengsum: <strong>${me.score} p</strong></div>` : ""}
            </div>
          `;
          return;
        }

        // Active picker's phone: clean category/value picker!
        const blocksHtml = cats.map((c) => {
          const tiles = g.board[c.id] || [];
          const btns = tiles.map((t) => `
            <button type="button" class="jp-phone-val-btn" data-pick-cat="${esc(c.id)}" data-pick-row="${t.row}" ${t.answered ? "disabled" : ""}>
              ${t.answered ? "-" : t.value}
            </button>
          `).join("");
          return `
            <div class="jp-phone-cat-block" style="--cat-color: ${esc(c.color || "#38bdf8")}">
              <div class="jp-phone-cat-title">${esc(c.name)}</div>
              <div class="jp-phone-row-btns">${btns}</div>
            </div>
          `;
        }).join("");

        container.innerHTML = `
          <div class="qz-stage-card is-phone">
            <div style="margin-bottom: 0.85rem;">
              <span class="qz-badge qz-badge-gold">Din tur</span>
              <h2 style="margin: 0.35rem 0 0.2rem; font-size: 1.25rem;">Velg kategori og poengverdi</h2>
              <p style="margin: 0; font-size: 0.84rem; color: #94a3b8;">Trykk på en ledig rute for å åpne spørsmålet på storskjermen.</p>
            </div>
            ${blocksHtml}
          </div>
        `;

        container.querySelectorAll("[data-pick-cat]").forEach((btn) => {
          btn.addEventListener("click", () => {
            sendAction("pick_tile", {
              catId: btn.dataset.pickCat,
              row: parseInt(btn.dataset.pickRow, 10),
            });
          });
        });
        return;
      }

      // BIG SCREEN HOST & SOLO BOARD
      const colsStyle = `grid-template-columns: repeat(${cats.length}, minmax(0, 1fr));`;
      let cellsHtml = "";
      cats.forEach((c) => {
        cellsHtml += `
          <div class="jp-cat-head" style="--cat-color: ${esc(c.color || "#38bdf8")}">
            <span class="jp-cat-name">${esc(c.shortName || c.name)}</span>
          </div>
        `;
      });

      for (let r = 0; r < rows; r++) {
        cats.forEach((c) => {
          const tile = (g.board[c.id] || [])[r];
          if (!tile || tile.answered) {
            cellsHtml += `<button type="button" class="jp-tile is-used" disabled>-</button>`;
          } else {
            cellsHtml += `
              <button type="button" class="jp-tile" data-pick-cat="${esc(c.id)}" data-pick-row="${r}">
                ${tile.value}
              </button>
            `;
          }
        });
      }

      const turnMsg = isSolo
        ? "Velg kategori og poengverdi på brettet"
        : `${esc(pickerName)} velger neste rute (på mobil eller klikk her på brettet)`;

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
          });
        });
      });
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE: DAILY DOUBLE WAGER
    // -----------------------------------------------------------------------
    if (g.phase === "wager") {
      const catObj = (g.categories || []).find((c) => c.id === g.activeTile?.catId);
      const pScore = picker ? picker.score : 0;
      const maxWager = Math.max(pScore, (g.boardSize || 5) * 100);
      const defaultWager = Math.min(maxWager, Math.max(100, (g.activeTile?.value || 200) * 2));
      const canWager = isSolo || (isPhone && myPlayerId === g.pickerId);

      container.innerHTML = `
        <div class="qz-stage-card ${isPhone ? "is-phone" : ""} jp-wager-card">
          <div class="jp-dd-banner">DOBBEL SJANSE</div>
          <h2 style="margin: 0.25rem 0 0.4rem;">${esc(catObj ? catObj.name : "")}</h2>
          <p style="color: #cbd5e1; margin: 0 0 1rem;">
            ${canWager
              ? "Du fant en skjult Dobbel sjanse. Velg innsats (riktig = +innsats, feil = -innsats)."
              : `${esc(pickerName)} fant en Dobbel sjanse og velger innsats på telefonen sin...`}
          </p>
          ${canWager ? `
            <div class="jp-wager-amount" id="ddWagerVal">${defaultWager} p</div>
            <input type="range" class="jp-wager-range" id="ddWagerSlider" min="100" max="${maxWager}" step="50" value="${defaultWager}" />
            <div style="margin-top: 1rem;">
              <button type="button" class="qz-start-btn" id="btnLockDDWager">Lås innsats</button>
            </div>
          ` : (isHostDisplay ? `
            <div style="margin-top: 1rem;">
              <button type="button" class="qz-outline-btn" id="btnHostDefaultWager">Bruk standardinnsats (${defaultWager} p)</button>
            </div>
          ` : "")}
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

      const displayVal = isSteal
        ? `STJEL: ${Math.max(50, Math.floor((g.activeTile?.value || 100) / 2))} p`
        : `${g.activeWager || g.activeTile?.value} poeng${isDD ? " (Dobbel sjanse)" : ""}`;

      // PHONE CONTROLLER VIEW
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
          let fbTitle = "Spørsmål fullført";
          if (finalAns) {
            const sign = finalAns.delta > 0 ? "+" : "";
            fbCls = finalAns.correct ? "is-right" : "is-wrong";
            fbTitle = finalAns.correct ? `Riktig! ${sign}${finalAns.delta} p` : `Feil (${sign}${finalAns.delta} p)`;
          }
          const correctText = (q.options && q.correctIndex !== undefined) ? q.options[q.correctIndex] : "";

          container.innerHTML = `
            <div class="qz-stage-card is-phone">
              <div class="qz-phone-feedback ${fbCls}">
                <div class="qz-phone-fb-title">${esc(fbTitle)}</div>
                <div style="font-size: 0.9rem; color: #e2e8f0;">Din totalsum: <strong>${me ? me.score : 0} p</strong></div>
              </div>
              <div class="qz-fasit-box" style="margin-top: 0;">
                <div class="qz-fasit-title">Riktig svar (${esc(q.source || "EXPH0600")})</div>
                <p style="margin: 0 0 0.4rem; font-weight: 800; color: #6ee7b7;">${LETTERS[q.correctIndex]}: ${esc(correctText)}</p>
                <p class="qz-fasit-text">${esc(q.explanation || "")}</p>
              </div>
              ${myPlayerId === g.pickerId ? `
                <div style="margin-top: 1rem; text-align: center;">
                  <button type="button" class="qz-start-btn" id="btnPhoneJpNext" style="width:100%;">
                    ${g.remainingTiles <= 0 ? "Gå videre" : "Tilbake til brettet"}
                  </button>
                </div>
              ` : `<p style="text-align:center; color:#94a3b8; font-size:0.84rem; margin: 0.9rem 0 0;">Se på storskjermen for neste spørsmål.</p>`}
            </div>
          `;
          container.querySelector("#btnPhoneJpNext")?.addEventListener("click", () => sendAction("next_step", {}));
          return;
        }

        // Phone answering screen
        const optionsHtml = (q.options || []).map((opt, idx) => {
          let cls = `qz-option-btn opt-${idx}`;
          if (myAns && myAns.optionIndex === idx) cls += " is-selected";
          return `
            <button type="button" class="${cls}" data-opt-idx="${idx}" ${canAnswer ? "" : "disabled"}>
              <span class="qz-option-letter">${LETTERS[idx]}</span>
              <span>${esc(opt)}</span>
            </button>
          `;
        }).join("");

        let phoneStatus = "";
        if (hasSubmitted) {
          phoneStatus = `Svar låst (${LETTERS[myAns.optionIndex]}). Se på storskjermen.`;
        } else if (!canAnswer && g.phase === "question") {
          phoneStatus = `Venter på at ${pickerName} svarer...`;
        } else if (!canAnswer && isSteal) {
          phoneStatus = "Du bommet. Motspillerne kan nå stjele.";
        } else if (isSteal) {
          phoneStatus = "Stjel-mulighet! Svar riktig for halve poengsummen.";
        } else {
          phoneStatus = "Trykk på riktig svaralternativ:";
        }

        container.innerHTML = `
          <div class="qz-stage-card is-phone">
            <div class="qz-q-meta">
              <div class="qz-q-badges">
                <span class="qz-q-cat">${esc(catObj ? catObj.shortName || catObj.name : q.category)}</span>
                <span class="qz-q-value">${esc(displayVal)}</span>
              </div>
            </div>
            ${renderTimerHtml(g.timeRemaining, isSteal ? 12 : g.timerTotal)}
            <h2 class="qz-q-text">${esc(q.question)}</h2>
            <p style="margin: 0 0 0.75rem; font-size: 0.85rem; color: #fde68a; font-weight: 700;">${esc(phoneStatus)}</p>
            <div class="qz-options-grid">${optionsHtml}</div>
          </div>
        `;

        container.querySelectorAll("[data-opt-idx]").forEach((btn) => {
          btn.addEventListener("click", () => {
            sendAction("submit_answer", { optionIndex: parseInt(btn.dataset.optIdx, 10) });
          });
        });
        return;
      }

      // BIG SCREEN HOST & SOLO QUESTION / REVEAL VIEW
      const myAns = isSolo ? (isSteal ? g.stealAnswers[myPlayerId] : g.answers[myPlayerId]) : null;
      const canClickSolo = isSolo && !isReveal && !myAns;

      const optionsHtml = (q.options || []).map((opt, idx) => {
        let cls = `qz-option-btn opt-${idx}`;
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

      // Live answer counter for Host big screen
      let hostStatusHtml = "";
      if (isHostDisplay && !isReveal) {
        const expectedCount = isSteal
          ? Math.max(0, players.length - 1)
          : ((isDD || g.answerMode === "turn") ? 1 : players.length);
        const answeredCount = isSteal
          ? Object.keys(g.stealAnswers || {}).length
          : Object.keys(g.answers || {}).length;
        const msg = isSteal
          ? `${pickerName} bommet – motspillerne kan stjele på mobilen`
          : ((isDD || g.answerMode === "turn")
            ? `Venter på svar fra ${pickerName} på mobilen...`
            : `Spillere svarer fra telefonen`);

        hostStatusHtml = `
          <div class="qz-host-status-bar">
            <div>
              <div class="qz-host-counter">${answeredCount} / ${expectedCount} har svart</div>
              <div style="font-size: 0.82rem; color: #94a3b8;">${esc(msg)}</div>
            </div>
            <button type="button" class="qz-outline-btn" id="btnJpForceReveal">Vis fasit nå</button>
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
            return `<span class="qz-delta-pill ${cls}">${esc(p.name)}: ${a.correct ? "Riktig" : "Feil"} (${sign}${a.delta} p)</span>`;
          }).join("");

        revealHtml = `
          <div class="qz-fasit-box">
            <div class="qz-fasit-title">Fasit (${esc(q.source || "EXPH0600")})</div>
            <p class="qz-fasit-text">${esc(q.explanation || "")}</p>
          </div>
          ${deltas ? `<div class="qz-results-strip">${deltas}</div>` : ""}
        `;
      }

      container.innerHTML = `
        <div class="qz-stage-card">
          <div class="qz-q-meta">
            <div class="qz-q-badges">
              <span class="qz-q-cat">${esc(catObj ? catObj.name : q.category)}</span>
              <span class="qz-q-value">${esc(displayVal)}</span>
            </div>
            <span class="qz-q-source">${esc(q.source || "")}</span>
          </div>

          ${!isReveal ? renderTimerHtml(g.timeRemaining, isSteal ? 12 : g.timerTotal) : ""}
          <h2 class="qz-q-text">${esc(q.question)}</h2>
          <div class="qz-options-grid">${optionsHtml}</div>

          ${hostStatusHtml}
          ${revealHtml}

          ${isReveal ? `
            <div class="qz-stage-footer">
              <span style="font-size: 0.85rem; color: #94a3b8; font-weight: 600;">Klar for neste rute</span>
              <button type="button" class="qz-start-btn" id="btnJpNext">
                ${g.remainingTiles <= 0 ? "Gå videre" : "Tilbake til brettet"}
              </button>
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

    // -----------------------------------------------------------------------
    // PHASE: FINAL JEOPARDY WAGER
    // -----------------------------------------------------------------------
    if (g.phase === "final_wager") {
      if (isHostDisplay) {
        const locked = Object.keys(g.finalWagers || {}).length;
        container.innerHTML = `
          <div class="qz-stage-card jp-wager-card">
            <div class="jp-dd-banner">FINALESPØRSMÅL</div>
            <h2 style="margin: 0.35rem 0;">Kategori: ${esc(g.finalCategory?.name || "Exphil")}</h2>
            <p style="color: #cbd5e1; margin: 0 0 1rem;">
              Spillerne setter hemmelig innsats på telefonene sine nå!
            </p>
            <div class="qz-host-counter">${locked} / ${players.length} har låst innsats</div>
          </div>
        `;
        return;
      }

      const hasWagered = myPlayerId && (myPlayerId in (g.finalWagers || {}));
      const maxW = Math.max(me ? me.score : 0, 500);
      const defW = Math.min(maxW, Math.max(100, Math.floor(maxW / 2)));

      container.innerHTML = `
        <div class="qz-stage-card ${isPhone ? "is-phone" : ""} jp-wager-card">
          <div class="jp-dd-banner">FINALESPØRSMÅL</div>
          <h2 style="margin: 0.35rem 0;">Kategori: ${esc(g.finalCategory?.name || "Exphil")}</h2>
          <p style="color: #cbd5e1; margin: 0 0 1rem;">Sats opptil hele poengsummen din før finalespørsmålet vises.</p>
          ${!hasWagered ? `
            <div class="jp-wager-amount" id="finalWagerVal">${defW} p</div>
            <input type="range" class="jp-wager-range" id="finalWagerSlider" min="0" max="${maxW}" step="50" value="${defW}" />
            <div style="margin-top: 1rem;">
              <button type="button" class="qz-start-btn" id="btnLockFinalWager">Lås finale-innsats</button>
            </div>
          ` : `
            <p style="color: #6ee7b7; font-weight: 700;">Innsats låst! Venter på de andre (${Object.keys(g.finalWagers || {}).length}/${players.length})...</p>
          `}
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

    // -----------------------------------------------------------------------
    // PHASE: FINAL JEOPARDY QUESTION / REVEAL
    // -----------------------------------------------------------------------
    if (g.phase === "final_question" || g.phase === "final_reveal") {
      const q = g.finalQuestion;
      if (!q) return;
      const isReveal = g.phase === "final_reveal";
      const myAns = g.finalAnswers[myPlayerId];
      const canAnswer = !isHostDisplay && !isReveal && !myAns;

      const optionsHtml = (q.options || []).map((opt, idx) => {
        let cls = `qz-option-btn opt-${idx}`;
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
          return `<span class="qz-delta-pill ${cls}">${esc(p.name)}: ${a.correct ? "Riktig" : "Feil"} (${sign}${a.delta} p)</span>`;
        }).join("");
        revealHtml = `
          <div class="qz-fasit-box">
            <div class="qz-fasit-title">Finalefasit (${esc(q.source || "EXPH0600")})</div>
            <p class="qz-fasit-text">${esc(q.explanation || "")}</p>
          </div>
          <div class="qz-results-strip">${deltas}</div>
        `;
      }

      container.innerHTML = `
        <div class="qz-stage-card ${isPhone ? "is-phone" : ""}">
          <div class="qz-q-meta">
            <div class="qz-q-badges">
              <span class="qz-q-cat">FINALE • ${esc(g.finalCategory?.name || "")}</span>
            </div>
            <span class="qz-q-source">${esc(q.source || "")}</span>
          </div>

          ${!isReveal ? renderTimerHtml(g.timeRemaining, Math.max(g.timerTotal || 30, 30)) : ""}
          <h2 class="qz-q-text">${esc(q.question)}</h2>
          <div class="qz-options-grid">${optionsHtml}</div>
          ${revealHtml}

          <div class="qz-stage-footer">
            <span style="font-size: 0.85rem; color: #94a3b8; font-weight: 700;">
              ${isReveal ? "Finalen er avgjort." : `Avgitte svar: ${Object.keys(g.finalAnswers || {}).length} / ${players.length}`}
            </span>
            <div style="display: flex; gap: 0.5rem;">
              ${!isReveal && (isHostDisplay || isSolo) ? `<button type="button" class="qz-outline-btn" id="btnJpForceFinal">Vis finalefasit</button>` : ""}
              ${isReveal && (isHostDisplay || isSolo) ? `<button type="button" class="qz-start-btn" id="btnJpFinish">Se sluttresultater</button>` : ""}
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
