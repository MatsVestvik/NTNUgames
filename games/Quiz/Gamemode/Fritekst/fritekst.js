/**
 * Fritekst (KI-bedømt eksamensduell) Renderer & Controller
 * - Everyone connects on their own PC and answers the same open-ended question
 * - Live countdown timer (default 2:00), debounced auto-save so no text is ever lost
 * - AI agent (Gemini API, with local fallback) grades every answer from 0 to 1000
 */
(function () {
  "use strict";

  const DIFF_LABELS = {
    easy: "Lett",
    medium: "Middels",
    hard: "Vanskelig",
    mixed: "Blandet",
  };

  function esc(str) {
    return String(str || "").replace(/[&<>"']/g, (m) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
    }[m]));
  }

  function formatMMSS(sec) {
    const s = Math.max(0, Math.ceil(sec || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}:${rem < 10 ? "0" : ""}${rem}`;
  }

  function countWords(text) {
    const trimmed = (text || "").trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).length;
  }

  function scoreTierClass(score) {
    if (score >= 700) return "is-high";
    if (score >= 450) return "is-mid";
    if (score >= 200) return "is-low";
    return "is-very-low";
  }

  let lastRenderedKey = null;
  let draftText = "";
  let draftRound = null;
  let draftDirty = false;
  let saveTimer = null;
  let lastFlushedBeforeZero = null;

  function renderTimerHtml(timeRemaining, timerTotal, label) {
    if (!timerTotal || timerTotal <= 0 || timeRemaining === null || timeRemaining === undefined) {
      return "";
    }
    const pct = Math.max(0, Math.min(100, (timeRemaining / timerTotal) * 100));
    const low = timeRemaining <= 15 ? "is-low" : "";
    return `
      <div class="qz-timer-wrap" data-timer-wrap>
        <div class="qz-timer-row">
          <span>${esc(label || "")}</span>
          <span data-timer-text>${formatMMSS(timeRemaining)}</span>
        </div>
        <div class="qz-timer-track">
          <div class="qz-timer-fill ${low}" data-timer-fill style="width: ${pct}%"></div>
        </div>
      </div>
    `;
  }

  function updateLiveWritingState(container, state, sendAction) {
    const g = state.game;
    const players = state.players || [];
    const txt = container.querySelector("[data-timer-text]");
    const fill = container.querySelector("[data-timer-fill]");
    if (txt && fill && g.timerTotal && g.timeRemaining !== null && g.timeRemaining !== undefined) {
      const pct = Math.max(0, Math.min(100, (g.timeRemaining / g.timerTotal) * 100));
      txt.textContent = formatMMSS(g.timeRemaining);
      fill.style.width = `${pct}%`;
      fill.classList.toggle("is-low", g.timeRemaining <= 15);
    }

    const statusEl = container.querySelector("[data-ft-submit-status]");
    if (statusEl) {
      const locked = (g.lockedIds || []).length;
      statusEl.textContent = `${locked} / ${players.length} levert`;
    }

    // Flush latest draft right before timer expires so nothing is lost
    if (g.phase === "writing" && !g.myLocked && g.timeRemaining !== null && g.timeRemaining <= 2.5) {
      const flushKey = `${g.currentRound}`;
      if (lastFlushedBeforeZero !== flushKey && draftText.trim()) {
        lastFlushedBeforeZero = flushKey;
        draftDirty = false;
        sendAction("save_draft", { text: draftText });
      }
    }
  }

  function updateLiveRevealState(container, state) {
    const g = state.game;
    const players = state.players || [];
    const readySet = new Set(g.readyNextIds || []);
    const isLastRound = g.currentRound >= g.totalRounds;
    const myReady = Boolean(g.myReadyNext);

    container.querySelectorAll("[data-ft-ready-count]").forEach((el) => {
      el.textContent = `${readySet.size} / ${players.length} klar`;
    });

    container.querySelectorAll("[data-ft-player-ready]").forEach((el) => {
      const pid = el.dataset.ftPlayerReady;
      el.classList.toggle("hidden", !readySet.has(pid));
    });

    container.querySelectorAll("[data-ft-ready-btn]").forEach((btn) => {
      btn.classList.toggle("qz-primary-btn", !myReady);
      btn.classList.toggle("qz-ghost-btn", myReady);
      btn.classList.toggle("is-ready", myReady);
      btn.textContent = myReady
        ? "Klar (venter på andre)"
        : (isLastRound ? "Klar til sluttresultat" : "Klar til neste spørsmål");
    });
  }

  function render(container, ctx) {
    const { state, myPlayerId, sendAction } = ctx;
    const g = state.game;
    if (!g) return;

    const players = state.players || [];
    const isHost = Boolean(state.isHost);
    const q = g.question || {};

    if (draftRound !== g.currentRound) {
      draftRound = g.currentRound;
      draftText = g.mySubmission || "";
      draftDirty = false;
      lastFlushedBeforeZero = null;
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
    }

    // Never tear down textarea in writing or open <details> in reveal when others click ready!
    let renderKey;
    if (g.phase === "writing") {
      renderKey = `writing:${g.currentRound}:${g.myLocked}:${isHost}`;
    } else if (g.phase === "reveal") {
      renderKey = `reveal:${g.currentRound}:${isHost}`;
    } else {
      renderKey = `${g.phase}:${g.currentRound}:${state.version}:${isHost}`;
    }

    if (renderKey === lastRenderedKey) {
      if (g.phase === "writing") updateLiveWritingState(container, state, sendAction);
      else if (g.phase === "reveal") updateLiveRevealState(container, state);
      return;
    }
    lastRenderedKey = renderKey;

    // -----------------------------------------------------------------------
    // PHASE 1: WRITING
    // -----------------------------------------------------------------------
    if (g.phase === "writing") {
      const lockedCount = (g.lockedIds || []).length;
      const diffLabel = DIFF_LABELS[q.difficulty] || DIFF_LABELS[g.difficulty] || "Middels";
      const isLocked = Boolean(g.myLocked);

      container.innerHTML = `
        <div class="qz-stage-card ft-stage">
          <div class="ft-top-meta">
            <div class="ft-badges">
              <span class="qz-pill">Runde ${g.currentRound} / ${g.totalRounds}</span>
              <span class="qz-pill">${esc(q.categoryName || q.category || "")}</span>
              <span class="qz-pill ft-diff-pill is-${esc(q.difficulty || "medium")}">${esc(diffLabel)}</span>
            </div>
            <span class="qz-muted" data-ft-submit-status>${lockedCount} / ${players.length} levert</span>
          </div>

          ${renderTimerHtml(g.timeRemaining, g.timerTotal, "Skrivetid")}

          <div class="ft-prompt-box">
            <div class="ft-prompt-source">${esc(q.source || "")}</div>
            <h2 class="ft-prompt-text">${esc(q.prompt || "")}</h2>
          </div>

          <div class="ft-editor-wrap">
            <textarea
              id="ftAnswerInput"
              class="ft-textarea"
              placeholder="Skriv svaret ditt her... Bruk fagbegreper, forklar sammenhenger og gi gjerne et kort eksempel."
              maxlength="3000"
              ${isLocked ? "disabled" : ""}
            >${esc(draftText || g.mySubmission || "")}</textarea>

            <div class="ft-editor-bar">
              <span class="qz-muted" id="ftWordCount">${countWords(draftText || g.mySubmission || "")} ord</span>
              <div class="ft-editor-actions">
                ${isHost ? `<button type="button" class="qz-ghost-btn" id="btnFtForceGrade">Avslutt skriving</button>` : ""}
                ${!isLocked
                  ? `<button type="button" class="qz-primary-btn" id="btnFtSubmit">Send inn svar</button>`
                  : `<button type="button" class="qz-ghost-btn" id="btnFtUnlock">Rediger svar</button>`}
              </div>
            </div>
          </div>

          ${isLocked ? `<div class="ft-locked-note">Svaret ditt er levert. Venter på at tiden løper ut eller at alle leverer.</div>` : ""}
        </div>
      `;

      const textarea = container.querySelector("#ftAnswerInput");
      const wordCountEl = container.querySelector("#ftWordCount");

      if (textarea && !isLocked) {
        textarea.focus();
        textarea.addEventListener("input", () => {
          draftText = textarea.value;
          draftDirty = true;
          if (wordCountEl) wordCountEl.textContent = `${countWords(draftText)} ord`;
          if (saveTimer) clearTimeout(saveTimer);
          saveTimer = setTimeout(() => {
            if (draftDirty) {
              draftDirty = false;
              sendAction("save_draft", { text: draftText });
            }
          }, 2200);
        });

        textarea.addEventListener("keydown", (e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            if (saveTimer) clearTimeout(saveTimer);
            draftText = textarea.value;
            draftDirty = false;
            sendAction("submit_answer", { text: draftText });
          }
        });
      }

      container.querySelector("#btnFtSubmit")?.addEventListener("click", () => {
        if (saveTimer) clearTimeout(saveTimer);
        if (textarea) draftText = textarea.value;
        draftDirty = false;
        sendAction("submit_answer", { text: draftText });
      });

      container.querySelector("#btnFtUnlock")?.addEventListener("click", () => {
        sendAction("unlock_answer", {});
      });

      container.querySelector("#btnFtForceGrade")?.addEventListener("click", () => {
        if (saveTimer) clearTimeout(saveTimer);
        if (textarea && !isLocked) {
          draftText = textarea.value;
          sendAction("save_draft", { text: draftText });
        }
        sendAction("force_grade", {});
      });
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE 2: GRADING (AI Agent working)
    // -----------------------------------------------------------------------
    if (g.phase === "grading") {
      container.innerHTML = `
        <div class="qz-stage-card ft-grading-card">
          <div class="ft-spinner" aria-hidden="true"></div>
          <h2 style="margin: 0.9rem 0 0.35rem;">KI-agent vurderer svarene</h2>
          <p class="qz-muted" style="margin: 0;">Poeng fra 0 til 1000 beregnes for alle deltakere...</p>
        </div>
      `;
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE 3: REVEAL (0–1000 scores + AI feedback + model answer, all click Klar)
    // -----------------------------------------------------------------------
    if (g.phase === "reveal") {
      const results = g.roundResults || [];
      const isLastRound = g.currentRound >= g.totalRounds;
      const readySet = new Set(g.readyNextIds || []);
      const myReady = Boolean(g.myReadyNext);

      const cardsHtml = results.map((r, idx) => {
        const isMe = r.playerId === myPlayerId;
        const pct = Math.max(0, Math.min(100, Math.round((r.score / 1000) * 100)));
        const tierCls = scoreTierClass(r.score);
        const isReady = readySet.has(r.playerId);

        const strengthsHtml = (r.strengths && r.strengths.length)
          ? `<div class="ft-tags-row">${r.strengths.map((s) => `<span class="ft-tag is-pos">+ ${esc(s)}</span>`).join("")}</div>`
          : "";
        const missingHtml = (r.missing && r.missing.length)
          ? `<div class="ft-tags-row">${r.missing.map((m) => `<span class="ft-tag is-miss">- ${esc(m)}</span>`).join("")}</div>`
          : "";

        return `
          <div class="ft-result-card ${isMe ? "is-me" : ""}">
            <div class="ft-result-head">
              <div class="ft-result-player">
                <span class="ft-result-rank">${idx + 1}.</span>
                <span class="qz-score-dot" style="background:${esc(r.color || "#38bdf8")};"></span>
                <strong>${esc(r.name)}${isMe ? " (Deg)" : ""}</strong>
                <span class="ft-ready-badge ${isReady ? "" : "hidden"}" data-ft-player-ready="${esc(r.playerId)}">Klar</span>
              </div>
              <div class="ft-score-badge ${tierCls}">
                <span class="ft-score-num">${r.score}</span>
                <span class="ft-score-max">/ 1000</span>
              </div>
            </div>

            <div class="ft-score-bar-track">
              <div class="ft-score-bar-fill ${tierCls}" style="width: ${pct}%;"></div>
            </div>

            <p class="ft-feedback-text">${esc(r.feedback || "")}</p>
            ${strengthsHtml}
            ${missingHtml}

            <details class="ft-answer-details" ${isMe ? "open" : ""}>
              <summary>Vis besvarelse (${countWords(r.answer)} ord)</summary>
              <div class="ft-answer-body">${r.answer ? esc(r.answer) : "<span class='qz-muted'>Ingen besvarelse levert.</span>"}</div>
            </details>
          </div>
        `;
      }).join("");

      const kpHtml = (q.keyPoints && q.keyPoints.length)
        ? `<ul class="ft-kp-list">${q.keyPoints.map((kp) => `<li>${esc(kp)}</li>`).join("")}</ul>`
        : "";

      const readyBtnClass = myReady ? "qz-ghost-btn is-ready" : "qz-primary-btn";
      const readyBtnLabel = myReady
        ? "Klar (venter på andre)"
        : (isLastRound ? "Klar til sluttresultat" : "Klar til neste spørsmål");

      container.innerHTML = `
        <div class="qz-stage-card ft-stage">
          <div class="ft-top-meta">
            <div class="ft-badges">
              <span class="qz-pill">Runde ${g.currentRound} / ${g.totalRounds}</span>
              <span class="qz-pill">${esc(g.graderLabel || "KI-vurdering")}</span>
            </div>
            <div class="ft-ready-controls">
              <span class="qz-muted" data-ft-ready-count>${readySet.size} / ${players.length} klar</span>
              <button type="button" class="${readyBtnClass}" data-ft-ready-btn>${readyBtnLabel}</button>
            </div>
          </div>

          <div class="ft-results-list">${cardsHtml}</div>

          <div class="qz-fasit-box" style="margin-top: 0.4rem;">
            <div class="qz-fasit-title">Mønstersvar • ${esc(q.source || "")}</div>
            <p class="qz-fasit-text">${esc(q.modelAnswer || "")}</p>
            ${kpHtml}
          </div>

          <div class="ft-reveal-footer">
            <span class="qz-muted" data-ft-ready-count>${readySet.size} / ${players.length} klar</span>
            <div class="ft-ready-controls">
              ${isHost && players.length > 1 ? `<button type="button" class="qz-ghost-btn" id="btnFtForceNext">Hopp over venting</button>` : ""}
              <button type="button" class="${readyBtnClass}" data-ft-ready-btn>${readyBtnLabel}</button>
            </div>
          </div>
        </div>
      `;

      container.querySelectorAll("[data-ft-ready-btn]").forEach((btn) => {
        btn.addEventListener("click", () => sendAction("ready_next", {}));
      });
      container.querySelector("#btnFtForceNext")?.addEventListener("click", () => {
        sendAction("next_step", {});
      });
    }
  }

  function reset() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    lastRenderedKey = null;
    draftText = "";
    draftRound = null;
    draftDirty = false;
    lastFlushedBeforeZero = null;
  }

  window.FritekstMode = { render, reset };
})();

