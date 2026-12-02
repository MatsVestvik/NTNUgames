/**
 * Bezzerwizzer Gamemode Frontend Renderer & Controller
 * Handles:
 * - Planning phase: prioritize 4 categories into 1, 2, 3, 4-point slots
 * - ZWAP chip: swap one of your categories with an opponent's
 * - Solo 2x Bonus chip: double one slot's points
 * - Question phase: active player answers, opponents drop Bezzerwizzer (B) chips to steal (+3p / +2p / -1p)
 * - Reveal + EXPHIL Fasit + Round Summary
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
  let localChallengePid = null;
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

    const players = state.players || [];
    const isLocal = Boolean(state.isLocal);
    const isLocalMulti = isLocal && players.length > 1;
    const isSolo = players.length === 1;
    const isHost = Boolean(state.isHost);
    const catMap = {};
    (g.categories || []).forEach((c) => { catMap[c.id] = c; });

    const renderKey = `${state.version}:${g.phase}:${zwapMySlotIdx}:${challengeMode}:${localChallengePid || ""}`;
    if (renderKey === lastRenderedKey) {
      updateTimerOnly(container, g.timeRemaining, g.phase === "steal_window" ? 10 : g.timerTotal);
      return;
    }
    lastRenderedKey = renderKey;

    // -----------------------------------------------------------------------
    // PHASE: PLANNING (Prioritize 1..4 points + ZWAP / Solo 2x)
    // -----------------------------------------------------------------------
    if (g.phase === "planning") {
      challengeMode = false;
      localChallengePid = null;

      let actingPid = myPlayerId;
      if (isLocal) {
        const unlocked = players.find((p) => !g.playerLocked[p.id]);
        actingPid = unlocked ? unlocked.id : players[0]?.id;
      }

      const actingPlayer = players.find((p) => p.id === actingPid) || players[0];
      const mySlots = (g.playerSlots && g.playerSlots[actingPid]) || [];
      const isLocked = Boolean(g.playerLocked && g.playerLocked[actingPid]);
      const myZwaps = (g.zwapChips && g.zwapChips[actingPid]) || 0;
      const myBws = (g.bwChips && g.bwChips[actingPid]) || 0;
      const lockedCount = players.filter((p) => g.playerLocked && g.playerLocked[p.id]).length;

      const slotsHtml = mySlots.map((catId, idx) => {
        const c = catMap[catId] || { name: catId, shortName: catId, icon: "📘", color: "#38bdf8", module: "" };
        const pts = idx + 1;
        const isDoubled = isSolo && g.useChips && g.soloDoubleSlot === idx;
        const isZwapSelected = zwapMySlotIdx === idx;

        return `
          <div class="bw-slot-card ${isDoubled ? "is-doubled" : ""}" style="--cat-color: ${esc(c.color || "#38bdf8")}">
            <div>
              <div class="bw-slot-points">
                <span>${isDoubled ? `${pts * 2} POENG (2×!)` : `${pts} ${pts === 1 ? "POENG" : "POENG"}`}</span>
                <span>#${idx + 1}</span>
              </div>
              <div class="bw-slot-cat" style="margin-top: 0.35rem;">
                <span>${esc(c.icon || "📘")}</span>
                <span>${esc(c.shortName || c.name)}</span>
              </div>
              <div class="bw-slot-mod">${esc(c.module || "")}</div>
            </div>

            ${!isLocked ? `
              <div>
                <div class="bw-slot-actions">
                  <button type="button" class="bw-move-btn" data-move-from="${idx}" data-move-to="${idx - 1}" ${idx === 0 ? "disabled" : ""}>← Lavere</button>
                  <button type="button" class="bw-move-btn" data-move-from="${idx}" data-move-to="${idx + 1}" ${idx === 3 ? "disabled" : ""}>Høyere →</button>
                </div>
                ${isSolo && g.useChips ? `
                  <button type="button" class="bw-double-btn ${isDoubled ? "active" : ""}" data-solo-double="${idx}">
                    ${isDoubled ? "★ 2× Bonus aktiv!" : "☆ Sett 2× Bonus"}
                  </button>
                ` : ""}
                ${!isSolo && myZwaps > 0 ? `
                  <button type="button" class="bw-double-btn ${isZwapSelected ? "active" : ""}" data-zwap-pick="${idx}">
                    ${isZwapSelected ? "🔄 Velg motspillers brikke ↓" : "🔄 ZWAP denne"}
                  </button>
                ` : ""}
              </div>
            ` : `<span style="font-size: 0.78rem; color: #6ee7b7; font-weight: 700;">✓ Låst inn</span>`}
          </div>
        `;
      }).join("");

      // Opponents ZWAP panel (when 2+ players & user clicked ZWAP)
      let zwapPanelHtml = "";
      if (!isSolo && !isLocked && zwapMySlotIdx !== null && myZwaps > 0) {
        const myCat = catMap[mySlots[zwapMySlotIdx]];
        const oppCards = players
          .filter((p) => p.id !== actingPid)
          .map((opp) => {
            const oSlots = (g.playerSlots && g.playerSlots[opp.id]) || [];
            return `
              <div class="bw-opp-card">
                <div style="font-weight: 800; font-size: 0.88rem; color: #f8fafc;">${esc(opp.name)}</div>
                <div class="bw-opp-slots">
                  ${oSlots.map((ocid, oidx) => {
                    const oc = catMap[ocid] || { shortName: ocid, icon: "📘" };
                    return `
                      <button type="button" class="bw-opp-tile-btn" data-zwap-target-pid="${esc(opp.id)}" data-zwap-target-idx="${oidx}">
                        ${esc(oc.icon)} ${esc(oc.shortName || oc.name)} (${oidx + 1}p)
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
              <strong style="color: #7dd3fc;">🔄 ZWAP: Bytt bort «${esc(myCat?.shortName || myCat?.name || "")}» med en motspiller!</strong>
              <button type="button" class="qz-link-btn" id="btnCancelZwap">Avbryt</button>
            </div>
            <div class="bw-opponents-grid">${oppCards}</div>
          </div>
        `;
      }

      const logHtml = (g.eventLog && g.eventLog.length)
        ? `<div style="margin-top: 0.8rem; font-size: 0.82rem; color: #7dd3fc;">${g.eventLog.map((e) => `<div>${esc(e)}</div>`).join("")}</div>`
        : "";

      container.innerHTML = `
        <div class="bw-header-bar">
          <div>
            <div class="bw-round-title">⚡ Bezzerwizzer – Runde ${g.currentRound} av ${g.totalRounds} (Planlegging)</div>
            <div style="font-size: 0.82rem; color: #94a3b8;">
              ${isLocalMulti ? `Planlegger nå: <strong style="color:#fde68a;">${esc(actingPlayer?.name || "")}</strong>` : "Sett svakeste kategori på 1 poeng og sterkeste på 4 poeng!"}
            </div>
          </div>
          <div class="bw-chips-tray">
            ${!isSolo && g.useChips ? `
              <span class="bw-chip-badge bw-chip-zwap">🔄 ZWAP: ${myZwaps}</span>
              <span class="bw-chip-badge bw-chip-bw">⚡ B-brikker: ${myBws}</span>
            ` : (isSolo && g.useChips ? `<span class="bw-chip-badge bw-chip-bw">★ 1× Dobbelbrikke (2×)</span>` : "")}
          </div>
        </div>

        <div class="qz-stage-card">
          <div class="bw-plan-grid">${slotsHtml}</div>
          ${zwapPanelHtml}
          ${logHtml}

          <div class="qz-stage-footer">
            <span style="font-size: 0.85rem; color: #94a3b8; font-weight: 600;">
              ${isLocked ? `Klar! Venter på de andre (${lockedCount}/${players.length})…` : `Klar: ${lockedCount}/${players.length} spillere`}
            </span>
            <div style="display: flex; gap: 0.5rem;">
              ${!isLocked ? `<button type="button" class="qz-start-btn" id="btnLockBwPlan">Lås inn rekkefølge ✓</button>` : ""}
              ${isHost && !isLocal && lockedCount < players.length ? `<button type="button" class="qz-outline-btn" id="btnForceBwStart">Start runden nå</button>` : ""}
            </div>
          </div>
        </div>
      `;

      // Move / reorder slot handlers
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
          sendAction("set_order", {
            slots: next,
            asPlayerId: isLocal ? actingPid : undefined,
          });
        });
      });

      container.querySelectorAll("[data-solo-double]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = parseInt(btn.dataset.soloDouble, 10);
          sendAction("set_solo_double", {
            slotIndex: g.soloDoubleSlot === idx ? null : idx,
          });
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
          sendAction("zwap", {
            mySlotIndex: myIdx,
            targetPlayerId: targetPid,
            targetSlotIndex: targetIdx,
            asPlayerId: isLocal ? actingPid : undefined,
          });
        });
      });

      container.querySelector("#btnLockBwPlan")?.addEventListener("click", () => {
        zwapMySlotIdx = null;
        sendAction("lock_plan", {
          slots: mySlots,
          doubleSlot: g.soloDoubleSlot,
          asPlayerId: isLocal ? actingPid : undefined,
        });
      });

      container.querySelector("#btnForceBwStart")?.addEventListener("click", () => {
        sendAction("force_start_round", {});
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
      const catObj = catMap[g.activeCatId] || { name: g.activeCatId, icon: "📘" };
      const isReveal = g.phase === "reveal";
      const isStealWindow = g.phase === "steal_window";

      const isMyTurn = isLocal ? !localChallengePid : (myPlayerId === g.activePlayerId);
      const myBws = (g.bwChips && g.bwChips[myPlayerId]) || 0;
      const myChallenge = g.bwChallenges && g.bwChallenges[myPlayerId];

      // Determine whether clicking an option submits active answer or a B-chip challenge!
      let canClickOption = false;
      let clickMode = "none"; // "active" | "bw_chip"
      let actingChallengerPid = myPlayerId;

      if (g.phase === "question") {
        if (isLocal) {
          if (localChallengePid) {
            canClickOption = true;
            clickMode = "bw_chip";
            actingChallengerPid = localChallengePid;
          } else {
            canClickOption = true;
            clickMode = "active";
          }
        } else {
          if (myPlayerId === g.activePlayerId) {
            canClickOption = true;
            clickMode = "active";
          } else if (challengeMode && myBws > 0 && !myChallenge) {
            canClickOption = true;
            clickMode = "bw_chip";
          }
        }
      } else if (isStealWindow) {
        if (isLocal) {
          const stealers = players.filter((p) => p.id !== g.activePlayerId && (g.bwChips[p.id] || 0) > 0 && !g.bwChallenges[p.id] && !(g.stealPasses || []).includes(p.id));
          if (!localChallengePid || !stealers.some((p) => p.id === localChallengePid)) {
            localChallengePid = stealers[0] ? stealers[0].id : null;
          }
          if (localChallengePid) {
            canClickOption = true;
            clickMode = "bw_chip";
            actingChallengerPid = localChallengePid;
          }
        } else if (myPlayerId !== g.activePlayerId && myBws > 0 && !myChallenge && !(g.stealPasses || []).includes(myPlayerId)) {
          canClickOption = true;
          clickMode = "bw_chip";
        }
      }

      // Build options
      const activeWrongIdx = (isStealWindow && g.activeAnswer && !g.activeAnswer.correct) ? g.activeAnswer.optionIndex : -1;
      const optionsHtml = (q.options || []).map((opt, idx) => {
        let cls = "qz-option-btn";
        let disabled = !canClickOption;

        if (isReveal) {
          if (idx === q.correctIndex) cls += " is-correct";
          else if (g.activeAnswer && g.activeAnswer.optionIndex === idx) cls += " is-wrong";
        } else if (isStealWindow && idx === activeWrongIdx) {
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

      // Bezzerwizzer Challenge Box (for multiplayer / local multi)
      let challengeBoxHtml = "";
      if (!isReveal && g.useChips && players.length > 1) {
        if (isLocalMulti) {
          const opponents = players.filter((p) => p.id !== g.activePlayerId);
          const oppWithChips = opponents.filter((p) => (g.bwChips[p.id] || 0) > 0 && !g.bwChallenges[p.id]);
          if (isStealWindow) {
            challengeBoxHtml = `
              <div class="bw-challenge-box">
                <div class="bw-challenge-title">⚡ ${esc(activeName)} bommet! Vil noen stjele med B-brikke (+2p / −1p)?</div>
                <div class="bw-local-steal-row">
                  ${oppWithChips.map((p) => `
                    <button type="button" class="bw-challenger-pill ${p.id === localChallengePid ? "active" : ""}" data-local-bw="${esc(p.id)}">
                      ⚡ ${esc(p.name)} (${g.bwChips[p.id]} igjen)
                    </button>
                  `).join("")}
                  <button type="button" class="qz-outline-btn" id="btnBwSkipSteal" style="padding: 0.4rem 0.8rem; font-size: 0.8rem;">Ingen vil stjele → Vis fasit</button>
                </div>
              </div>
            `;
          } else if (oppWithChips.length > 0) {
            challengeBoxHtml = `
              <div class="bw-challenge-box">
                <div class="bw-challenge-title">⚡ Taktisk B-brikke før svar (+3p ved stjel / −1p ved feil)</div>
                <p class="bw-challenge-sub">Tror du ${esc(activeName)} svarer feil? Velg en motspiller for å legge ned B-brikke, eller la ${esc(activeName)} svare direkte.</p>
                <div class="bw-local-steal-row">
                  <button type="button" class="bw-challenger-pill ${!localChallengePid ? "active" : ""}" data-local-bw="">
                    🎯 ${esc(activeName)} svarer
                  </button>
                  ${oppWithChips.map((p) => `
                    <button type="button" class="bw-challenger-pill ${p.id === localChallengePid ? "active" : ""}" data-local-bw="${esc(p.id)}">
                      ⚡ ${esc(p.name)} bruker B-brikke (${g.bwChips[p.id]})
                    </button>
                  `).join("")}
                </div>
              </div>
            `;
          }
        } else if (myPlayerId !== g.activePlayerId) {
          // Party Lounge remote opponent!
          if (myChallenge) {
            challengeBoxHtml = `
              <div class="bw-challenge-box">
                <div class="bw-challenge-title">⚡ Du har lagt ned din Bezzerwizzer-brikke!</div>
                <p class="bw-challenge-sub" style="margin:0;">Venter på resultatet…</p>
              </div>
            `;
          } else if (myBws > 0) {
            if (isStealWindow) {
              const hasPassed = (g.stealPasses || []).includes(myPlayerId);
              challengeBoxHtml = hasPassed ? `
                <div class="bw-challenge-box">
                  <div class="bw-challenge-title">Du stod over stjel-muligheten.</div>
                </div>
              ` : `
                <div class="bw-challenge-box">
                  <div class="bw-challenge-title">⚡ ${esc(activeName)} svarte feil! Stjel med B-brikke (+2p / −1p)?</div>
                  <p class="bw-challenge-sub">Klikk på riktig svaralternativ over for å bruke en B-brikke (${myBws} igjen), eller stå over:</p>
                  <button type="button" class="qz-outline-btn" id="btnBwPassSteal" style="padding: 0.45rem 0.9rem; font-size: 0.82rem;">Stå over (spar brikken)</button>
                </div>
              `;
            } else {
              challengeBoxHtml = `
                <div class="bw-challenge-box">
                  <div class="bw-challenge-title">⚡ Bezzerwizzer-brikker igjen: ${myBws}</div>
                  <p class="bw-challenge-sub">
                    ${challengeMode
                      ? "B-brikke AKTIV! Klikk på svaret du tror er riktig (+3p hvis du stjeler, −1p ved feil)."
                      : `Tror du ${esc(activeName)} bommer? Aktiver B-brikke før svaret låses for +3 bonuspoeng!`}
                  </p>
                  <button type="button" class="${challengeMode ? "qz-outline-btn" : "qz-start-btn"}" id="btnToggleBwChallenge" style="padding: 0.48rem 1rem; font-size: 0.86rem;">
                    ${challengeMode ? "Avbryt B-brikke" : "⚡ Spill B-brikke (+3p)"}
                  </button>
                </div>
              `;
            }
          }
        }
      }

      // Reveal box
      let revealHtml = "";
      if (isReveal) {
        const aRight = Boolean(g.activeAnswer && g.activeAnswer.correct);
        const pills = [
          `<span class="qz-delta-pill ${aRight ? "is-pos" : "is-neg"}">${esc(activeName)}: ${aRight ? `✓ +${g.activePoints}p` : "✕ 0p"}</span>`,
        ];
        Object.entries(g.bwChallenges || {}).forEach(([cpid, ch]) => {
          const cp = players.find((p) => p.id === cpid);
          const sign = ch.delta > 0 ? "+" : "";
          const cls = ch.delta > 0 ? "is-pos" : (ch.delta < 0 ? "is-neg" : "");
          pills.push(`<span class="qz-delta-pill ${cls}">⚡ ${esc(cp?.name || "Spiller")} (B-brikke): ${sign}${ch.delta}p</span>`);
        });

        revealHtml = `
          <div class="qz-fasit-box">
            <div class="qz-fasit-title">📚 Fasit (${esc(q.source || "EXPH0600")})</div>
            <p class="qz-fasit-text">${esc(q.explanation || "")}</p>
          </div>
          <div class="qz-results-strip">${pills.join("")}</div>
        `;
      }

      const showNext = isReveal && (isLocal || isHost || myPlayerId === g.activePlayerId);

      container.innerHTML = `
        <div class="bw-header-bar">
          <div class="bw-round-title">
            ⚡ Runde ${g.currentRound}/${g.totalRounds} • Spørsmål ${g.turnSlotIndex + 1}/4 (${g.activePoints} poeng)
          </div>
          <div style="font-size: 0.86rem; font-weight: 800; color: #fde68a;">
            Tur: ${esc(activeName)}
          </div>
        </div>

        <div class="qz-stage-card">
          <div class="qz-q-meta">
            <div class="qz-q-badges">
              <span class="qz-q-cat">${esc(catObj.icon || "📘")} ${esc(catObj.name || g.activeCatId)}</span>
              <span class="qz-q-value">${g.activePoints} poeng</span>
            </div>
            <span class="qz-q-source">${esc(q.source || "")}</span>
          </div>

          ${!isReveal ? renderTimerHtml(g.timeRemaining, isStealWindow ? 10 : g.timerTotal) : ""}

          <h2 class="qz-q-text">${esc(q.question)}</h2>

          <div class="qz-options-grid">${optionsHtml}</div>

          ${challengeBoxHtml}
          ${revealHtml}

          <div class="qz-stage-footer">
            <span style="font-size: 0.85rem; color: #94a3b8; font-weight: 600;">
              ${isReveal
                ? "Klar for neste spørsmål!"
                : (isStealWindow
                  ? "Stjel-vindu åpent!"
                  : (isMyTurn ? "Velg riktig svaralternativ!" : `Venter på ${esc(activeName)}…`))}
            </span>
            <div style="display: flex; gap: 0.5rem;">
              ${!isReveal && isHost && players.length > 1 ? `<button type="button" class="qz-outline-btn" id="btnBwForceReveal">Vis fasit</button>` : ""}
              ${showNext ? `<button type="button" class="qz-start-btn" id="btnBwNext">Neste →</button>` : ""}
            </div>
          </div>
        </div>
      `;

      container.querySelectorAll("[data-bw-opt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const optIdx = parseInt(btn.dataset.bwOpt, 10);
          if (clickMode === "active") {
            sendAction("submit_answer", {
              optionIndex: optIdx,
              asPlayerId: isLocal ? g.activePlayerId : undefined,
            });
          } else if (clickMode === "bw_chip") {
            challengeMode = false;
            const cPid = actingChallengerPid;
            localChallengePid = null;
            sendAction("use_bw_chip", {
              optionIndex: optIdx,
              asPlayerId: isLocal ? cPid : undefined,
            });
          }
        });
      });

      container.querySelectorAll("[data-local-bw]").forEach((btn) => {
        btn.addEventListener("click", () => {
          localChallengePid = btn.dataset.localBw || null;
          lastRenderedKey = null;
          render(container, ctx);
        });
      });

      container.querySelector("#btnToggleBwChallenge")?.addEventListener("click", () => {
        challengeMode = !challengeMode;
        lastRenderedKey = null;
        render(container, ctx);
      });

      container.querySelector("#btnBwPassSteal")?.addEventListener("click", () => {
        sendAction("pass_steal", {});
      });

      container.querySelector("#btnBwSkipSteal")?.addEventListener("click", () => {
        sendAction("reveal_now", {});
      });

      container.querySelector("#btnBwForceReveal")?.addEventListener("click", () => {
        sendAction("reveal_now", {});
      });

      container.querySelector("#btnBwNext")?.addEventListener("click", () => {
        challengeMode = false;
        localChallengePid = null;
        sendAction("next_step", {});
      });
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
            <span class="qz-podium-rank">${i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `#${i + 1}`}</span>
            <strong>${esc(p.name)}</strong>
          </div>
          <span class="qz-podium-score">${p.score} p</span>
        </div>
      `).join("");

      container.innerHTML = `
        <div class="qz-stage-card" style="text-align: center;">
          <span class="qz-badge qz-badge-gold">Runde ${g.currentRound} ferdig!</span>
          <h2 style="margin: 0.45rem 0 1rem;">Stillingen etter runde ${g.currentRound} av ${g.totalRounds}</h2>
          <div class="qz-podium">${rowsHtml}</div>
          ${(isLocal || isHost)
            ? `<button type="button" class="qz-start-btn" id="btnBwNextRound">Start runde ${g.currentRound + 1} (Nye kategorier &amp; brikker) →</button>`
            : `<p style="color: #fde68a; font-weight: 700;">Venter på at verten starter neste runde…</p>`}
        </div>
      `;

      container.querySelector("#btnBwNextRound")?.addEventListener("click", () => {
        sendAction("next_step", {});
      });
    }
  }

  function reset() {
    zwapMySlotIdx = null;
    challengeMode = false;
    localChallengePid = null;
    lastRenderedKey = null;
  }

  window.BezzerwizzerMode = { render, reset };
})();
