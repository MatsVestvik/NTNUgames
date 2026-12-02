/**
 * Bezzerwizzer Gamemode Renderer & Controller
 * - Visual serpentine board (START -> MÅL) with step-by-step animated player pawns
 * - Game ends when a player reaches the end of the board (targetScore)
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

  function initials(name) {
    const clean = String(name || "?").trim();
    if (!clean) return "?";
    const parts = clean.split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return clean.slice(0, 2).toUpperCase();
  }

  let zwapMySlotIdx = null;
  let challengeMode = false;
  let lastStageKey = null;
  let isDragging = false;

  // Persistent visual board state (so pawns animate smoothly across renders)
  let boardBuiltTarget = null;
  let boardCoords = [];
  let displayedPos = {};      // pid -> currently rendered board tile index (0..target)
  let stepTimers = {};        // pid -> setInterval handle for tile-by-tile movement
  let movingPids = new Set(); // pids currently mid-hop

  function clearAllStepTimers() {
    Object.values(stepTimers).forEach((t) => clearInterval(t));
    stepTimers = {};
    movingPids.clear();
  }

  function computeTrackCoords(targetScore) {
    const total = targetScore + 1; // 0..targetScore
    const rows = targetScore <= 16 ? 2 : 3;
    const cols = Math.ceil(total / rows);
    const padX = 5.5;
    const padY = rows === 2 ? 27 : 20;
    const colStep = cols > 1 ? (100 - padX * 2) / (cols - 1) : 0;
    const rowStep = rows > 1 ? (100 - padY * 2) / (rows - 1) : 0;

    const coords = [];
    for (let i = 0; i < total; i++) {
      const row = Math.floor(i / cols);
      const colInRow = i % cols;
      const col = (row % 2 === 0) ? colInRow : (cols - 1 - colInRow);
      coords.push({
        index: i,
        x: padX + col * colStep,
        y: padY + row * rowStep,
      });
    }
    return coords;
  }

  function ensureShell(container) {
    let boardHost = container.querySelector("#bwBoardHost");
    let stageHost = container.querySelector("#bwStageHost");
    if (!boardHost || !stageHost) {
      container.innerHTML = `
        <div id="bwBoardHost" class="bw-board-host"></div>
        <div id="bwStageHost" class="bw-stage-host"></div>
      `;
      boardHost = container.querySelector("#bwBoardHost");
      stageHost = container.querySelector("#bwStageHost");
      boardBuiltTarget = null;
      lastStageKey = null;
    }
    return { boardHost, stageHost };
  }

  function buildBoardDOM(boardHost, targetScore) {
    boardBuiltTarget = targetScore;
    boardCoords = computeTrackCoords(targetScore);

    const pointsAttr = boardCoords.map((c) => `${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(" ");

    const tilesHtml = boardCoords.map((c) => {
      const isStart = c.index === 0;
      const isFinish = c.index === targetScore;
      const isMilestone = !isStart && !isFinish && (c.index % 5 === 0);
      const cls = [
        "bw-track-tile",
        isStart ? "is-start" : "",
        isFinish ? "is-finish" : "",
        isMilestone ? "is-milestone" : "",
      ].filter(Boolean).join(" ");
      const label = isStart ? "START" : (isFinish ? "MÅL" : String(c.index));
      return `
        <div class="${cls}" data-tile-idx="${c.index}" style="left:${c.x.toFixed(2)}%; top:${c.y.toFixed(2)}%;">
          <span>${label}</span>
        </div>
      `;
    }).join("");

    boardHost.innerHTML = `
      <div class="bw-board-card" id="bwBoardCard">
        <div class="bw-board-top">
          <div class="bw-board-title" id="bwBoardMeta"></div>
          <div class="bw-board-legend" id="bwBoardLegend"></div>
        </div>
        <div class="bw-track-canvas" id="bwTrackCanvas">
          <svg class="bw-track-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <polyline class="bw-track-line-bg" points="${pointsAttr}" vector-effect="non-scaling-stroke" />
            <polyline class="bw-track-line-progress" id="bwTrackProgressLine" points="" vector-effect="non-scaling-stroke" />
          </svg>
          <div class="bw-track-tiles">${tilesHtml}</div>
          <div class="bw-track-pawns" id="bwTrackPawns"></div>
        </div>
      </div>
    `;
  }

  function positionAllPawns(boardHost, players, activePlayerId, targetScore) {
    const pawnsLayer = boardHost.querySelector("#bwTrackPawns");
    if (!pawnsLayer) return;

    // Group players by their currently displayed board space to fan out overlapping pawns
    const groups = {};
    players.forEach((p) => {
      const pos = displayedPos[p.id] ?? 0;
      if (!groups[pos]) groups[pos] = [];
      groups[pos].push(p.id);
    });

    // Update tile highlights + leader progress line
    let maxPos = 0;
    players.forEach((p) => {
      const pos = displayedPos[p.id] ?? 0;
      if (pos > maxPos) maxPos = pos;
    });

    const progLine = boardHost.querySelector("#bwTrackProgressLine");
    if (progLine && boardCoords.length) {
      const pts = boardCoords
        .slice(0, Math.min(maxPos + 1, boardCoords.length))
        .map((c) => `${c.x.toFixed(2)},${c.y.toFixed(2)}`)
        .join(" ");
      progLine.setAttribute("points", pts);
    }

    boardHost.querySelectorAll(".bw-track-tile").forEach((tile) => {
      const idx = parseInt(tile.dataset.tileIdx, 10);
      tile.classList.toggle("is-passed", idx > 0 && idx <= maxPos);
    });

    // Create / update pawn elements
    const activeIds = new Set(players.map((p) => p.id));
    pawnsLayer.querySelectorAll(".bw-pawn").forEach((el) => {
      if (!activeIds.has(el.dataset.pawnPid)) el.remove();
    });

    players.forEach((p) => {
      const pos = Math.max(0, Math.min(targetScore, displayedPos[p.id] ?? 0));
      const coord = boardCoords[pos] || { x: 6, y: 20 };
      const mates = groups[pos] || [p.id];
      const idxInGroup = mates.indexOf(p.id);
      const count = mates.length;

      let ox = 0;
      let oy = 0;
      if (count === 2) {
        ox = idxInGroup === 0 ? -12 : 12;
        oy = idxInGroup === 0 ? -6 : 6;
      } else if (count >= 3) {
        const angle = (idxInGroup / count) * Math.PI * 2 - Math.PI / 2;
        const radius = count <= 4 ? 14 : 17;
        ox = Math.round(Math.cos(angle) * radius);
        oy = Math.round(Math.sin(angle) * radius);
      }

      let pawnEl = pawnsLayer.querySelector(`[data-pawn-pid="${CSS.escape(p.id)}"]`);
      if (!pawnEl) {
        pawnEl = document.createElement("div");
        pawnEl.className = "bw-pawn";
        pawnEl.dataset.pawnPid = p.id;
        pawnEl.innerHTML = `<span class="bw-pawn-label"></span>`;
        pawnsLayer.appendChild(pawnEl);
      }

      pawnEl.style.left = `${coord.x.toFixed(2)}%`;
      pawnEl.style.top = `${coord.y.toFixed(2)}%`;
      pawnEl.style.setProperty("--ox", `${ox}px`);
      pawnEl.style.setProperty("--oy", `${oy}px`);
      pawnEl.style.setProperty("--pawn-color", p.color || "#38bdf8");
      pawnEl.title = `${p.name}: ${p.score}/${targetScore}`;
      pawnEl.querySelector(".bw-pawn-label").textContent = initials(p.name);
      pawnEl.classList.toggle("is-active-turn", p.id === activePlayerId);
      pawnEl.classList.toggle("is-moving", movingPids.has(p.id));
      pawnEl.classList.toggle("is-winner", pos >= targetScore);
    });
  }

  function updateVisualBoard(boardHost, state) {
    const g = state.game;
    const players = state.players || [];
    const targetScore = g.targetScore || 20;

    if (boardBuiltTarget !== targetScore || !boardHost.querySelector("#bwBoardCard")) {
      clearAllStepTimers();
      buildBoardDOM(boardHost, targetScore);
      displayedPos = {};
      players.forEach((p) => {
        displayedPos[p.id] = Math.max(0, Math.min(targetScore, p.score || 0));
      });
    }

    const card = boardHost.querySelector("#bwBoardCard");
    if (card) {
      const isFeatured = (g.phase === "planning" || g.phase === "round_summary");
      card.classList.toggle("is-featured", isFeatured);
      card.classList.toggle("is-compact", !isFeatured);
    }

    // Header meta & compact player legend
    const metaEl = boardHost.querySelector("#bwBoardMeta");
    if (metaEl) {
      metaEl.textContent = `Runde ${g.currentRound} • Først til ${targetScore}`;
    }

    const legendEl = boardHost.querySelector("#bwBoardLegend");
    if (legendEl) {
      const activePid = (g.phase === "question" || g.phase === "steal_window" || g.phase === "reveal")
        ? g.activePlayerId
        : null;
      legendEl.innerHTML = players.map((p) => {
        const isTurn = p.id === activePid;
        const move = g.lastMoves && g.lastMoves[p.id];
        const deltaHtml = (g.phase === "reveal" && move && move.delta !== 0)
          ? `<span class="bw-leg-delta ${move.delta > 0 ? "is-pos" : "is-neg"}">${move.delta > 0 ? `+${move.delta}` : move.delta}</span>`
          : "";
        return `
          <div class="bw-legend-chip ${isTurn ? "is-turn" : ""}">
            <span class="bw-legend-dot" style="background:${esc(p.color || "#38bdf8")};"></span>
            <span class="bw-legend-name">${esc(p.name)}</span>
            <span class="bw-legend-score">${p.score}/${targetScore}</span>
            ${deltaHtml}
          </div>
        `;
      }).join("");
    }

    const activePid = (g.phase === "question" || g.phase === "steal_window") ? g.activePlayerId : null;

    // Trigger smooth tile-by-tile movement for any player whose score changed
    players.forEach((p) => {
      const targetPos = Math.max(0, Math.min(targetScore, p.score || 0));
      if (displayedPos[p.id] === undefined) {
        displayedPos[p.id] = targetPos;
        return;
      }
      if (displayedPos[p.id] !== targetPos) {
        if (stepTimers[p.id]) clearInterval(stepTimers[p.id]);
        movingPids.add(p.id);
        const stepOnce = () => {
          const cur = displayedPos[p.id] ?? 0;
          if (cur === targetPos) {
            clearInterval(stepTimers[p.id]);
            delete stepTimers[p.id];
            movingPids.delete(p.id);
            positionAllPawns(boardHost, players, activePid, targetScore);
            return;
          }
          displayedPos[p.id] = cur + (targetPos > cur ? 1 : -1);
          positionAllPawns(boardHost, players, activePid, targetScore);
        };
        // First step immediately after a tiny delay so CSS transition triggers cleanly
        setTimeout(stepOnce, 40);
        stepTimers[p.id] = setInterval(stepOnce, 240);
      }
    });

    positionAllPawns(boardHost, players, activePid, targetScore);
  }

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

    if (isDragging) return;

    const role = state.role || "solo";
    const isHostDisplay = role === "host";
    const isPhone = role === "player";
    const isSolo = role === "solo";

    const players = state.players || [];
    const targetScore = g.targetScore || 20;
    const catMap = {};
    (g.categories || []).forEach((c) => { catMap[c.id] = c; });

    // Host & Solo get the persistent visual board above the stage; Phone stays clean
    let stageTarget = container;
    if (!isPhone) {
      const { boardHost, stageHost } = ensureShell(container);
      updateVisualBoard(boardHost, state);
      stageTarget = stageHost;
    }

    const activeTimerTotal = (g.phase === "reveal" || g.phase === "round_summary")
      ? 6
      : (g.phase === "steal_window" ? 10 : g.timerTotal);

    const stageKey = `${state.version}:${role}:${g.phase}:${zwapMySlotIdx}:${challengeMode}`;
    if (stageKey === lastStageKey) {
      updateTimerOnly(stageTarget, g.timeRemaining, activeTimerTotal);
      return;
    }
    lastStageKey = stageKey;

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

        stageTarget.innerHTML = `
          <div class="qz-stage-card">
            <div class="qz-q-meta" style="margin-bottom:0.9rem;">
              <span style="color:#f8fafc; font-weight:800;">Ranger kategorier</span>
              <span class="qz-muted">${lockedCount}/${players.length} klar</span>
            </div>
            <div class="bw-host-status-grid">${cardsHtml}</div>
            ${logHtml}
            <div class="qz-stage-footer">
              <span></span>
              <button type="button" class="qz-ghost-btn" id="btnForceBwStart">Start nå</button>
            </div>
          </div>
        `;
        stageTarget.querySelector("#btnForceBwStart")?.addEventListener("click", () => sendAction("force_start_round", {}));
        return;
      }

      // PHONE & SOLO DRAG-AND-DROP RANKING
      const mySlots = (g.playerSlots && g.playerSlots[myPlayerId]) || [];
      const isLocked = Boolean(g.playerLocked && g.playerLocked[myPlayerId]);
      const myZwaps = (g.zwapChips && g.zwapChips[myPlayerId]) || 0;
      const me = players.find((p) => p.id === myPlayerId);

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

      stageTarget.innerHTML = `
        <div class="qz-stage-card ${isPhone ? "is-phone" : ""}">
          <div class="qz-q-meta" style="margin-bottom: 0.9rem;">
            <span style="color:#f8fafc; font-size:1rem; font-weight:800;">${isPhone && me ? `${me.score}/${targetScore}` : `Runde ${g.currentRound}`}</span>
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
        attachDragAndDrop(stageTarget.querySelector("#bwDragList"), mySlots, (nextSlots) => {
          zwapMySlotIdx = null;
          sendAction("set_order", { slots: nextSlots });
        });
      }

      stageTarget.querySelectorAll("[data-solo-double]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const idx = parseInt(btn.dataset.soloDouble, 10);
          sendAction("set_solo_double", { slotIndex: g.soloDoubleSlot === idx ? null : idx });
        });
      });

      stageTarget.querySelectorAll("[data-zwap-pick]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const idx = parseInt(btn.dataset.zwapPick, 10);
          zwapMySlotIdx = (zwapMySlotIdx === idx) ? null : idx;
          lastStageKey = null;
          render(container, ctx);
        });
      });

      stageTarget.querySelector("#btnCancelZwap")?.addEventListener("click", () => {
        zwapMySlotIdx = null;
        lastStageKey = null;
        render(container, ctx);
      });

      stageTarget.querySelectorAll("[data-zwap-target-pid]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const targetPid = btn.dataset.zwapTargetPid;
          const targetIdx = parseInt(btn.dataset.zwapTargetIdx, 10);
          const myIdx = zwapMySlotIdx;
          zwapMySlotIdx = null;
          sendAction("zwap", { mySlotIndex: myIdx, targetPlayerId: targetPid, targetSlotIndex: targetIdx });
        });
      });

      stageTarget.querySelector("#btnLockBwPlan")?.addEventListener("click", () => {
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
            fbTitle = g.activeAnswer.correct ? `Riktig  +${g.activePoints}` : "Feil";
          } else if (myChallenge) {
            const sign = myChallenge.delta > 0 ? "+" : "";
            fbCls = myChallenge.delta > 0 ? "is-right" : (myChallenge.delta < 0 ? "is-wrong" : "is-neutral");
            fbTitle = `B-brikke  ${sign}${myChallenge.delta}`;
          }
          const correctText = (q.options && q.correctIndex !== undefined) ? q.options[q.correctIndex] : "";

          stageTarget.innerHTML = `
            <div class="qz-stage-card is-phone">
              ${renderTimerHtml(g.timeRemaining, 6, g.winnerReached ? "Mål nådd" : "Neste")}
              <div class="qz-phone-feedback ${fbCls}">
                <div class="qz-phone-fb-title">${esc(fbTitle)}</div>
                <p class="qz-muted">${me ? `${me.score} / ${targetScore}` : ""}</p>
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
                    <span style="font-size:0.88rem; font-weight:700;">Stjel (+2 / -1)</span>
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

        stageTarget.innerHTML = `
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

        stageTarget.querySelectorAll("[data-bw-opt]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const optIdx = parseInt(btn.dataset.bwOpt, 10);
            if (clickMode === "active") sendAction("submit_answer", { optionIndex: optIdx });
            else if (clickMode === "bw_chip") { challengeMode = false; sendAction("use_bw_chip", { optionIndex: optIdx }); }
          });
        });
        stageTarget.querySelector("#btnToggleBwChallenge")?.addEventListener("click", () => {
          challengeMode = !challengeMode;
          lastStageKey = null;
          render(container, ctx);
        });
        stageTarget.querySelector("#btnBwPassSteal")?.addEventListener("click", () => sendAction("pass_steal", {}));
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
              <span class="qz-host-counter">${isStealWindow ? "Stjel-vindu" : `${esc(activeName)} svarer (${g.activePoints}p)`}</span>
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
            ${renderTimerHtml(g.timeRemaining, 6, g.winnerReached ? "Mål nådd – viser resultater" : "Går videre")}
          </div>
        `;
      }

      stageTarget.innerHTML = `
        <div class="qz-stage-card">
          <div class="qz-q-meta">
            <span class="qz-q-cat">${esc(catObj.name || g.activeCatId)} • ${g.activePoints} felt</span>
            <span>${esc(activeName)}</span>
          </div>
          ${!isReveal ? renderTimerHtml(g.timeRemaining, isStealWindow ? 10 : g.timerTotal) : ""}
          <h2 class="qz-q-text">${esc(q.question)}</h2>
          <div class="qz-options-grid">${optionsHtml}</div>
          ${hostStatusHtml}
          ${revealHtml}
          ${isReveal ? `
            <div class="qz-stage-footer">
              <span></span>
              <button type="button" class="qz-ghost-btn" id="btnBwNext">${g.winnerReached ? "Vis resultat" : "Hopp over"}</button>
            </div>
          ` : ""}
        </div>
      `;

      stageTarget.querySelectorAll("[data-bw-opt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          sendAction("submit_answer", { optionIndex: parseInt(btn.dataset.bwOpt, 10) });
        });
      });
      stageTarget.querySelector("#btnBwForceReveal")?.addEventListener("click", () => sendAction("reveal_now", {}));
      stageTarget.querySelector("#btnBwNext")?.addEventListener("click", () => sendAction("next_step", {}));
      return;
    }

    // ROUND SUMMARY (auto-advances in 6s to next round)
    if (g.phase === "round_summary") {
      const lb = state.leaderboard || players;
      const rowsHtml = lb.map((p, i) => `
        <div class="qz-podium-row ${i === 0 ? "rank-1" : ""}">
          <div class="qz-podium-left">
            <span class="qz-podium-rank">${i + 1}.</span>
            <span class="qz-score-dot" style="background: ${esc(p.color || "#38bdf8")};"></span>
            <strong>${esc(p.name)}</strong>
          </div>
          <span class="qz-podium-score">${p.score} / ${targetScore}</span>
        </div>
      `).join("");

      stageTarget.innerHTML = `
        <div class="qz-stage-card ${isPhone ? "is-phone" : ""}" style="text-align: center;">
          <h2 style="margin: 0 0 1rem;">Runde ${g.currentRound} ferdig</h2>
          ${isPhone ? `<div class="qz-podium">${rowsHtml}</div>` : ""}
          ${renderTimerHtml(g.timeRemaining, 6, `Neste runde (${g.currentRound + 1})`)}
          ${(isHostDisplay || isSolo)
            ? `<button type="button" class="qz-ghost-btn" id="btnBwNextRound" style="margin-top:0.5rem;">Start nå</button>`
            : ""}
        </div>
      `;
      stageTarget.querySelector("#btnBwNextRound")?.addEventListener("click", () => sendAction("next_step", {}));
    }
  }

  function reset() {
    clearAllStepTimers();
    zwapMySlotIdx = null;
    challengeMode = false;
    lastStageKey = null;
    isDragging = false;
    boardBuiltTarget = null;
    boardCoords = [];
    displayedPos = {};
  }

  window.BezzerwizzerMode = { render, reset };
})();
