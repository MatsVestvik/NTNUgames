/**
 * Bezzerwizzer Gamemode Renderer & Controller
 * - Touch + mouse Drag-and-Drop 1p-4p category ranking (Pointer Events)
 * - Auto-advance countdown on reveal & round summary
 * - Ultra-clean minimal phone controller UI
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
  let isDragging = false;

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

  function attachDragAndDrop(listEl, slots, onReorder) {
    if (!listEl) return;
    const rows = Array.from(listEl.querySelectorAll(".bw-drag-row"));
    let dragIdx = null;
    let overIdx = null;
    let startY = 0;
    let activeEl = null;

    rows.forEach((row) => {
      row.addEventListener("pointerdown", (e) => {
        // Ignore clicks on buttons inside the row (ZWAP / 2x)
        if (e.target.closest("button")) return;
        e.preventDefault();
        isDragging = true;
        dragIdx = parseInt(row.dataset.slotIdx, 10);
        overIdx = dragIdx;
        startY = e.clientY;
        activeEl = row;
        row.classList.add("is-dragging");
        if (row.setPointerCapture) {
          try { row.setPointerCapture(e.pointerId); } catch (_) {}
        }
      });

      row.addEventListener("pointermove", (e) => {
        if (!activeEl || activeEl !== row) return;
        const dy = e.clientY - startY;
        row.style.transform = `translateY(${dy}px) scale(1.02)`;

        // Find target row under pointer Y
        const allRows = Array.from(listEl.querySelectorAll(".bw-drag-row"));
        let target = dragIdx;
        for (let i = 0; i < allRows.length; i++) {
          const rect = allRows[i].getBoundingClientRect();
          const mid = rect.top + rect.height / 2;
          if (e.clientY >= rect.top && e.clientY <= rect.bottom) {
            target = i;
            break;
          }
          if (i === 0 && e.clientY < mid) target = 0;
          if (i === allRows.length - 1 && e.clientY > mid) target = allRows.length - 1;
        }
        overIdx = target;
        allRows.forEach((r, i) => {
          r.classList.toggle("is-drop-target", i === overIdx && i !== dragIdx);
        });
      });

      const finishDrag = () => {
        if (!activeEl || activeEl !== row) return;
        row.classList.remove("is-dragging");
        row.style.transform = "";
        listEl.querySelectorAll(".bw-drag-row").forEach((r) => r.classList.remove("is-drop-target"));
        const from = dragIdx;
        const to = overIdx;
        activeEl = null;
        dragIdx = null;
        overIdx = null;
        isDragging = false;

        if (from !== null && to !== null && from !== to) {
          const next = slots.slice();
          const [moved] = next.splice(from, 1);
          next.splice(to, 0, moved);
          onReorder(next);
        }
      };

      row.addEventListener("pointerup", finishDrag);
      row.addEventListener("pointercancel", finishDrag);
    });
  }

  function render(container, ctx) {
    const { state, myPlayerId, sendAction } = ctx;
    const g = state.game;
    if (!g) return;

    // Never tear down DOM mid-drag!
    if (isDragging) return;

    const role = state.role || "solo";
    const isHostDisplay = role === "host";
    const isPhone = role === "player";
    const isSolo = role === "solo";

    const players = state.players || [];
    const catMap = {};
    (g.categories || []).forEach((c) => { catMap[c.id] = c; });

    const activeTimerTotal = (g.phase === "reveal" || g.phase === "round_summary")
      ? 6
      : (g.phase === "steal_window" ? 10 : g.timerTotal);

    const renderKey = `${state.version}:${role}:${g.phase}:${zwapMySlotIdx}:${challengeMode}`;
    if (renderKey === lastRenderedKey) {
      updateTimerOnly(container, g.timeRemaining, activeTimerTotal);
      return;
    }
    lastRenderedKey = renderKey;

    // -----------------------------------------------------------------------
    // PLANNING (Drag-and-Drop 1p-4p)
    // -----------------------------------------------------------------------
    if (g.phase === "planning") {
      challengeMode = false;
      const lockedCount = players.filter((p) => g.playerLocked && g.playerLocked[p.id]).length;

      if (isHostDisplay) {
        const cardsHtml = players.map((p) => {
          const isReady = Boolean(g.playerLocked && g.playerLocked[p.id]);
          const slots = (g.playerSlots && g.playerSlots[p.id]) || [];
          const catList = slots.map((cid, i) => {
            const c = catMap[cid];
            return `<div style="font-size:0.86rem; color:#94a3b8;">${i + 1}p: ${esc(c ? (c.shortName || c.name) : cid)}</div>`;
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
          ? `<div class="bw-zwap-panel">${g.eventLog.map((e) => `<div style="font-size:0.88rem; color:#cbd5e1;">${esc(e)}</div>`).join("")}</div>`
          : "";

        container.innerHTML = `
          <div class="bw-header-bar">
            <div class="bw-round-title">Runde ${g.currentRound}/${g.totalRounds}</div>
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

      // PHONE & SOLO DRAG-AND-DROP RANKING
      const mySlots = (g.playerSlots && g.playerSlots[myPlayerId]) || [];
      const isLocked = Boolean(g.playerLocked && g.playerLocked[myPlayerId]);
      const myZwaps = (g.zwapChips && g.zwapChips[myPlayerId]) || 0;

      const rowsHtml = mySlots.map((catId, idx) => {
        const c = catMap[catId] || { name: catId, shortName: catId };
        const pts = idx + 1;
        const isDoubled = isSolo && g.useChips && g.soloDoubleSlot === idx;
        const isZwapSelected = zwapMySlotIdx === idx;

        return `
          <div class="bw-drag-row ${isDoubled ? "is-doubled" : ""} ${isLocked ? "is-locked" : ""}" data-slot-idx="${idx}">
            <div class="bw-drag-left">
              ${!isLocked ? `<span class="bw-drag-grip" aria-hidden="true"><span></span><span></span><span></span></span>` : ""}
              <span class="bw-drag-pts">${isDoubled ? `${pts * 2}p` : `${pts}p`}</span>
              <span class="bw-drag-name">${esc(c.shortName || c.name)}</span>
            </div>
            <div class="bw-drag-right">
              ${!isLocked && isSolo && g.useChips ? `
                <button type="button" class="bw-chip-mini ${isDoubled ? "active" : ""}" data-solo-double="${idx}">2x</button>
              ` : ""}
              ${!isLocked && isPhone && players.length > 1 && myZwaps > 0 ? `
                <button type="button" class="bw-chip-mini ${isZwapSelected ? "active" : ""}" data-zwap-pick="${idx}">ZWAP</button>
              ` : ""}
            </div>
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
                <div style="font-weight: 700; font-size: 0.85rem;">${esc(opp.name)}</div>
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
              <span style="font-size:0.84rem; font-weight:700;">Bytt med</span>
              <button type="button" class="qz-link-btn" id="btnCancelZwap">Avbryt</button>
            </div>
            <div class="bw-opponents-grid">${oppCards}</div>
          </div>
        `;
      }

      container.innerHTML = `
        <div class="qz-stage-card ${isPhone ? "is-phone" : ""}">
          <div class="qz-q-meta" style="margin-bottom: 0.9rem;">
            <span style="color:#f8fafc; font-size:1rem; font-weight:800;">Runde ${g.currentRound}/${g.totalRounds}</span>
            <span class="qz-muted">${isLocked ? `${lockedCount}/${players.length} klar` : "Dra til 1p–4p"}</span>
          </div>

          <div class="bw-drag-list" id="bwDragList">${rowsHtml}</div>
          ${zwapPanelHtml}

          <div class="qz-stage-footer" style="margin-top: 1.1rem;">
            <span></span>
            ${!isLocked
              ? `<button type="button" class="qz-primary-btn" id="btnLockBwPlan" style="${isPhone ? "width:100%;" : ""}">Klar</button>`
              : `<span class="qz-muted">Venter...</span>`}
          </div>
        </div>
      `;

      if (!isLocked) {
        attachDragAndDrop(container.querySelector("#bwDragList"), mySlots, (nextSlots) => {
          zwapMySlotIdx = null;
          sendAction("set_order", { slots: nextSlots });
        });
      }

      container.querySelectorAll("[data-solo-double]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const idx = parseInt(btn.dataset.soloDouble, 10);
          sendAction("set_solo_double", { slotIndex: g.soloDoubleSlot === idx ? null : idx });
        });
      });

      container.querySelectorAll("[data-zwap-pick]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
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
    // QUESTION / STEAL / REVEAL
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

      // CLEAN PHONE VIEW
      if (isPhone) {
        const isMyTurn = myPlayerId === g.activePlayerId;
        const myBws = (g.bwChips && g.bwChips[myPlayerId]) || 0;
        const myChallenge = g.bwChallenges && g.bwChallenges[myPlayerId];
        const me = players.find((p) => p.id === myPlayerId);

        if (isReveal) {
          let fbCls = "is-neutral";
          let fbTitle = activeName;
          if (isMyTurn && g.activeAnswer) {
            fbCls = g.activeAnswer.correct ? "is-right" : "is-wrong";
            fbTitle = g.activeAnswer.correct ? `Riktig  +${g.activePoints} p` : "Feil";
          } else if (myChallenge) {
            const sign = myChallenge.delta > 0 ? "+" : "";
            fbCls = myChallenge.delta > 0 ? "is-right" : (myChallenge.delta < 0 ? "is-wrong" : "is-neutral");
            fbTitle = `B-brikke  ${sign}${myChallenge.delta} p`;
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
            challengeBoxHtml = `<div class="bw-challenge-box"><span>B-brikke (${LETTERS[myChallenge.optionIndex]})</span></div>`;
          } else if (myBws > 0) {
            if (isStealWindow) {
              const passed = (g.stealPasses || []).includes(myPlayerId);
              challengeBoxHtml = passed
                ? `<div class="bw-challenge-box"><span class="qz-muted">Stod over</span></div>`
                : `<div class="bw-challenge-box">
                    <span style="font-size:0.88rem; font-weight:700;">Stjel (+2p / -1p)</span>
                    <button type="button" class="qz-ghost-btn" id="btnBwPassSteal" style="padding:0.45rem 0.9rem;">Stå over</button>
                  </div>`;
            } else {
              challengeBoxHtml = `
                <div class="bw-challenge-box">
                  <span style="font-size:0.88rem; font-weight:700;">B-brikker: ${myBws}</span>
                  <button type="button" class="${challengeMode ? "qz-ghost-btn" : "qz-primary-btn"}" id="btnToggleBwChallenge" style="padding:0.48rem 0.95rem; font-size:0.88rem;">
                    ${challengeMode ? "Avbryt" : "B-brikke"}
                  </button>
                </div>
              `;
            }
          }
        }

        container.innerHTML = `
          <div class="qz-stage-card is-phone">
            <div class="qz-q-meta">
              <span class="qz-q-cat">${esc(catObj.shortName || catObj.name)} • ${g.activePoints}p</span>
              <span>${isMyTurn ? "Din tur" : esc(activeName)}</span>
            </div>
            ${renderTimerHtml(g.timeRemaining, isStealWindow ? 10 : g.timerTotal)}
            ${canClickOption ? `<div class="qz-options-grid">${optionsHtml}</div>` : `<p class="qz-muted" style="text-align:center; padding: 1.2rem 0;">${esc(activeName)} svarer</p>`}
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
              ${challengers ? `<div class="qz-results-strip" style="margin-top:0.4rem;">${challengers}</div>` : ""}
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
          <div style="margin-top: 1rem;">
            ${renderTimerHtml(g.timeRemaining, 6, "Går videre")}
          </div>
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
              <button type="button" class="qz-ghost-btn" id="btnBwNext">Hopp over</button>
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

    // ROUND SUMMARY (auto-advances in 6s)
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
          ${renderTimerHtml(g.timeRemaining, 6, `Runde ${g.currentRound + 1}`)}
          ${(isHostDisplay || isSolo)
            ? `<button type="button" class="qz-ghost-btn" id="btnBwNextRound">Start nå</button>`
            : ""}
        </div>
      `;
      container.querySelector("#btnBwNextRound")?.addEventListener("click", () => sendAction("next_step", {}));
    }
  }

  function reset() {
    zwapMySlotIdx = null;
    challengeMode = false;
    lastRenderedKey = null;
    isDragging = false;
  }

  window.BezzerwizzerMode = { render, reset };
})();
