/**
 * NTNU Games – Studere Stage Renderer & Controller
 * Handles all 3 gamemodes inside the unified Studere room:
 *   1. fritekst  – Quiz (10s reading -> writing -> AI grading 0..1000 -> reveal)
 *   2. typeracer – Skriverace (10s reading -> TypeRace passage -> reveal)
 *   3. kombo     – Kombo (10s reading -> TypeRace question -> write answer -> AI grading with minus points -> reveal)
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

  function formatRoundLabel(g) {
    return g && g.totalRounds > 0
      ? `Runde ${g.currentRound} av ${g.totalRounds}`
      : `Runde ${g ? g.currentRound : 1} (∞)`;
  }

  function countWords(text) {
    const trimmed = (text || "").trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).length;
  }

  function scoreTierClass(score) {
    if (score < 0) return "is-neg";
    if (score >= 700) return "is-high";
    if (score >= 450) return "is-mid";
    if (score >= 200) return "is-low";
    return "is-very-low";
  }

  function renderScoreProgressHtml(curScore, prevBest, tierCls, hasProgressAccount) {
    const score = Math.max(0, Math.min(1000, Math.round(Number(curScore || 0))));
    const curPct = Math.max(0, Math.min(100, Math.round((score / 1000) * 100)));
    const hasPrev = prevBest !== null && prevBest !== undefined && !Number.isNaN(Number(prevBest));

    if (hasPrev) {
      const prev = Math.max(0, Math.min(1000, Math.round(Number(prevBest))));
      const prevPct = Math.max(0, Math.min(100, Math.round((prev / 1000) * 100)));
      const delta = score - prev;
      if (delta > 0) {
        const gainW = Math.max(1, curPct - prevPct);
        const pillHtml = `<div class="ft-improve-row"><span class="ft-improve-pill is-up">Ny rekord! +${delta} <span class="ft-improve-sub">(forrige beste: ${prev})</span></span></div>`;
        const barHtml = `
          <div class="ft-score-bar-track has-prev is-improved" title="Tidligere beste: ${prev} → Nå: ${score}">
            <div class="ft-score-bar-prev" style="width: ${prevPct}%;"></div>
            <div class="ft-score-bar-gain" style="left: ${prevPct}%; --gain-w: ${gainW}%;"></div>
            <span class="ft-score-prev-marker" style="left: ${prevPct}%;"></span>
          </div>
        `;
        return { pillHtml, barHtml };
      }
      if (delta === 0) {
        const pillHtml = `<div class="ft-improve-row"><span class="ft-improve-pill is-same">Tangerte beste (${prev})</span></div>`;
        const barHtml = `
          <div class="ft-score-bar-track has-prev" title="Tidligere beste: ${prev}">
            <div class="ft-score-bar-fill ${tierCls}" style="width: ${curPct}%;"></div>
            <span class="ft-score-prev-marker" style="left: ${prevPct}%;"></span>
          </div>
        `;
        return { pillHtml, barHtml };
      }
      const pillHtml = `<div class="ft-improve-row"><span class="ft-improve-pill is-below">Tidligere beste: ${prev}</span></div>`;
      const barHtml = `
        <div class="ft-score-bar-track has-prev" title="Tidligere beste: ${prev} → Nå: ${score}">
          <div class="ft-score-bar-fill ${tierCls}" style="width: ${curPct}%;"></div>
          <span class="ft-score-prev-marker" style="left: ${prevPct}%;"></span>
        </div>
      `;
      return { pillHtml, barHtml };
    }

    if (hasProgressAccount) {
      const pillHtml = `<div class="ft-improve-row"><span class="ft-improve-pill is-new">Første forsøk registrert</span></div>`;
      const barHtml = `<div class="ft-score-bar-track"><div class="ft-score-bar-fill ${tierCls} is-animate-in" style="--fill-w: ${curPct}%;"></div></div>`;
      return { pillHtml, barHtml };
    }

    return {
      pillHtml: "",
      barHtml: `<div class="ft-score-bar-track"><div class="ft-score-bar-fill ${tierCls}" style="width: ${curPct}%;"></div></div>`,
    };
  }

  function signedPoints(val) {
    const n = Number(val || 0);
    return n > 0 ? `+${n}` : String(n);
  }

  function renderCodeBlock(code) {
    if (!code) return "";
    return `<pre class="ft-code-block"><code>${esc(code)}</code></pre>`;
  }

  let graphUidCounter = 0;

  function renderGraphDiagram(graph, opts) {
    if (!graph || !Array.isArray(graph.nodes) || !graph.nodes.length) return "";
    const options = opts || {};
    const showSolution = Boolean(options.showSolution);
    const compact = Boolean(options.compact);
    const sol = showSolution && graph.solution && typeof graph.solution === "object"
      ? graph.solution
      : null;

    const uid = `g${++graphUidCounter}`;
    const directed = Boolean(graph.directed);
    const weighted = graph.weighted !== false;
    const nodes = graph.nodes;
    const edges = Array.isArray(graph.edges) ? graph.edges : [];
    const nodeById = {};
    nodes.forEach((n) => {
      if (n && n.id != null) nodeById[String(n.id)] = n;
    });

    const W = Number(graph.width) || 620;
    const H = Number(graph.height) || 320;
    const R = 21;

    const matchEdgeKey = (u, v, collection, isDict) => {
      if (!collection) return isDict ? undefined : false;
      const kDir = `${u}->${v}`;
      const kUndir = `${u}--${v}`;
      const kRevUndir = `${v}--${u}`;
      if (isDict) {
        if (Object.prototype.hasOwnProperty.call(collection, kDir)) return collection[kDir];
        if (Object.prototype.hasOwnProperty.call(collection, kUndir)) return collection[kUndir];
        if (!directed && Object.prototype.hasOwnProperty.call(collection, kRevUndir)) return collection[kRevUndir];
        return undefined;
      }
      if (collection.has(kDir) || collection.has(kUndir)) return true;
      if (!directed && collection.has(kRevUndir)) return true;
      return false;
    };

    const hiSet = new Set(Array.isArray(sol?.highlightEdges) ? sol.highlightEdges : []);
    const cycSet = new Set(Array.isArray(sol?.cycleEdges) ? sol.cycleEdges : []);
    const edgeLabelsMap = sol?.edgeLabels || null;
    const nodeGroupsMap = sol?.nodeGroups || null;
    const nodeBadgesMap = sol?.nodeBadges || null;

    const edgeSet = new Set(edges.map((e) => `${e.from}->${e.to}`));
    const GROUP_PALETTE = [
      { stroke: "#38bdf8", fill: "#0c2d48", text: "#bae6fd" },
      { stroke: "#34d399", fill: "#0b3328", text: "#a7f3d0" },
      { stroke: "#fbbf24", fill: "#38250a", text: "#fde68a" },
      { stroke: "#a78bfa", fill: "#281b47", text: "#ddd6fe" },
      { stroke: "#f472b6", fill: "#3d1630", text: "#fbcfe8" },
    ];

    const edgesSvg = edges.map((e) => {
      const a = nodeById[String(e.from)];
      const b = nodeById[String(e.to)];
      if (!a || !b) return "";
      const ax = Number(a.x);
      const ay = Number(a.y);
      const bx = Number(b.x);
      const by = Number(b.y);
      const dx = bx - ax;
      const dy = by - ay;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = -dy / dist;
      const ny = dx / dist;

      let curve = 0;
      if (e.curve !== undefined && e.curve !== null) {
        curve = Number(e.curve) || 0;
      } else if (directed && edgeSet.has(`${e.to}->${e.from}`)) {
        curve = 24;
      }

      const cx = (ax + bx) / 2 + nx * curve;
      const cy = (ay + by) / 2 + ny * curve;

      const sDx = curve ? (cx - ax) : dx;
      const sDy = curve ? (cy - ay) : dy;
      const sLen = Math.hypot(sDx, sDy) || 1;
      const eDx = curve ? (bx - cx) : dx;
      const eDy = curve ? (by - cy) : dy;
      const eLen = Math.hypot(eDx, eDy) || 1;

      const sx = ax + (sDx / sLen) * (R + 2);
      const sy = ay + (sDy / sLen) * (R + 2);
      const endPad = directed ? (R + 7) : (R + 2);
      const ex = bx - (eDx / eLen) * endPad;
      const ey = by - (eDy / eLen) * endPad;

      const isCyc = Boolean(sol && matchEdgeKey(e.from, e.to, cycSet, false));
      const isHi = !isCyc && Boolean(sol && matchEdgeKey(e.from, e.to, hiSet, false));
      const solLbl = sol ? matchEdgeKey(e.from, e.to, edgeLabelsMap, true) : undefined;
      const rawLbl = solLbl !== undefined
        ? String(solLbl)
        : (e.label !== undefined && e.label !== null
          ? String(e.label)
          : (weighted && e.weight !== undefined && e.weight !== null ? String(e.weight) : ""));

      let stroke = "#64748b";
      let strokeW = 2.2;
      let markerAttr = directed ? ` marker-end="url(#arrow-${uid})"` : "";
      let dashAttr = "";
      let pillClass = "qz-graph-pill";
      if (isCyc) {
        stroke = "#f59e0b";
        strokeW = 3.2;
        if (directed) markerAttr = ` marker-end="url(#arrow-cyc-${uid})"`;
        dashAttr = ` stroke-dasharray="6 4"`;
        pillClass += " is-cyc";
      } else if (isHi) {
        stroke = "#34d399";
        strokeW = 3.4;
        if (directed) markerAttr = ` marker-end="url(#arrow-hi-${uid})"`;
        pillClass += " is-hi";
      }

      const dAttr = curve
        ? `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`
        : `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${ex.toFixed(1)} ${ey.toFixed(1)}`;

      let labelSvg = "";
      if (rawLbl) {
        const mx = curve ? (0.25 * sx + 0.5 * cx + 0.25 * ex) : ((sx + ex) / 2);
        const my = curve ? (0.25 * sy + 0.5 * cy + 0.25 * ey) : ((sy + ey) / 2);
        const pw = Math.max(22, rawLbl.length * 7.8 + 10);
        const ph = 18;
        labelSvg = `
          <g class="${pillClass}" transform="translate(${mx.toFixed(1)}, ${my.toFixed(1)})">
            <rect x="${(-pw / 2).toFixed(1)}" y="${(-ph / 2).toFixed(1)}" width="${pw.toFixed(1)}" height="${ph}" rx="6"></rect>
            <text text-anchor="middle" dominant-baseline="central">${esc(rawLbl)}</text>
          </g>
        `;
      }

      return `<path d="${dAttr}" fill="none" stroke="${stroke}" stroke-width="${strokeW}" stroke-linecap="round"${dashAttr}${markerAttr}></path>${labelSvg}`;
    }).join("");

    let hasStartRole = false;
    let hasEndRole = false;
    const nodesSvg = nodes.map((n) => {
      const id = String(n.id);
      const label = String(n.label || n.id);
      const x = Number(n.x);
      const y = Number(n.y);
      const role = String(n.role || "").toLowerCase();
      if (role === "start") hasStartRole = true;
      if (role === "end") hasEndRole = true;

      let fill = "#0f172a";
      let stroke = "#38bdf8";
      let textColor = "#f1f5f9";
      if (sol && nodeGroupsMap && Object.prototype.hasOwnProperty.call(nodeGroupsMap, id)) {
        const grpRaw = nodeGroupsMap[id];
        const grpIdx = typeof grpRaw === "number"
          ? grpRaw
          : Math.abs(String(grpRaw).split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0));
        const pal = GROUP_PALETTE[grpIdx % GROUP_PALETTE.length];
        fill = pal.fill;
        stroke = pal.stroke;
        textColor = pal.text;
      } else if (role === "start") {
        stroke = "#34d399";
      } else if (role === "end") {
        stroke = "#f472b6";
      }

      const roleHalo = (role === "start" || role === "end")
        ? `<circle cx="${x}" cy="${y}" r="${R + 4.5}" fill="none" stroke="${role === "start" ? "#34d399" : "#f472b6"}" stroke-width="1.5" stroke-dasharray="3.5 3" opacity="0.85"></circle>`
        : "";

      const hVal = n.heuristic !== undefined && n.heuristic !== null ? `h=${n.heuristic}` : "";
      const hY = y > H - 48 ? (y - R - 13) : (y + R + 14);
      const hSvg = hVal
        ? `<text x="${x}" y="${hY}" class="qz-graph-heur" text-anchor="middle" dominant-baseline="central">${esc(hVal)}</text>`
        : "";

      const solBadge = sol && nodeBadgesMap && Object.prototype.hasOwnProperty.call(nodeBadgesMap, id)
        ? String(nodeBadgesMap[id])
        : "";
      const bY = y > H - 48 ? (y + R + 14) : (y - R - 13);
      const bSvg = solBadge
        ? `<text x="${x}" y="${bY}" class="qz-graph-sol-badge" text-anchor="middle" dominant-baseline="central">${esc(solBadge)}</text>`
        : "";

      const fontSize = label.length > 2 ? 12 : 14;
      return `
        <g class="qz-graph-node">
          ${roleHalo}
          <circle cx="${x}" cy="${y}" r="${R}" fill="${fill}" stroke="${stroke}" stroke-width="2.4"></circle>
          <text x="${x}" y="${y}" fill="${textColor}" font-size="${fontSize}" font-weight="700" text-anchor="middle" dominant-baseline="central">${esc(label)}</text>
          ${hSvg}
          ${bSvg}
        </g>
      `;
    }).join("");

    const roleLegend = (hasStartRole || hasEndRole)
      ? `<span class="qz-graph-legend">${hasStartRole ? `<span class="is-start">Start</span>` : ""}${hasEndRole ? `<span class="is-end">Slutt</span>` : ""}</span>`
      : "";
    const metaLabel = `${directed ? "Rettet" : "Urettet"} graf &bull; ${weighted ? "Vektet" : "Uvektet"}`;

    return `
      <div class="qz-graph-wrap${compact ? " is-compact" : ""}">
        <div class="qz-graph-head">
          <span class="qz-graph-meta">${metaLabel}</span>
          <div style="display:flex;align-items:center;gap:0.55rem;">
            ${roleLegend}
            ${sol ? `<span class="qz-graph-sol-tag">Fasit markert</span>` : ""}
          </div>
        </div>
        <svg class="qz-graph-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafdiagram">
          <defs>
            <marker id="arrow-${uid}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
              <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="#64748b"></path>
            </marker>
            <marker id="arrow-hi-${uid}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
              <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="#34d399"></path>
            </marker>
            <marker id="arrow-cyc-${uid}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
              <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="#f59e0b"></path>
            </marker>
          </defs>
          ${edgesSvg}
          ${nodesSvg}
        </svg>
        ${sol?.caption ? `<div class="qz-graph-caption">${esc(sol.caption)}</div>` : ""}
      </div>
    `;
  }

  const MC_LETTERS = ["A", "B", "C", "D"];

  // Subtle Web Audio feedback
  let audioCtx = null;
  function beep(freq, dur = 0.1, gainVal = 0.08, type = "triangle") {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === "suspended") audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      g.gain.setValueAtTime(0.001, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(gainVal, audioCtx.currentTime + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
      osc.connect(g);
      g.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + dur + 0.02);
    } catch (_) {}
  }

  function playRaceFinishSound() {
    beep(523.25, 0.12, 0.08);
    setTimeout(() => beep(659.25, 0.12, 0.08), 70);
    setTimeout(() => beep(1046.5, 0.2, 0.09), 140);
  }

  // Persistent stage state across polls
  let lastRenderedKey = null;
  let draftText = "";
  let draftRound = null;
  let draftDirty = false;
  let saveTimer = null;
  let lastFlushedBeforeZero = null;

  // TypeRacer local typing state
  let trKey = null;
  let trWords = [];
  let trWordStarts = [];
  let trTotalChars = 0;
  let trWordIndex = 0;
  let trPrevInput = "";
  let trTotalKeys = 0;
  let trMistakeKeys = 0;
  let trStartedAtMs = 0;
  let trFinished = false;
  let trLastSyncMs = 0;
  let trLastSentChar = -1;
  let activeMcCtx = null;

  document.addEventListener("keydown", (e) => {
    if (!activeMcCtx) return;
    if (document.body.classList.contains("mindmap-fullscreen-open")) return;
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    let idx = -1;
    if (k === "1" || k === "a") idx = 0;
    else if (k === "2" || k === "b") idx = 1;
    else if (k === "3" || k === "c") idx = 2;
    else if (k === "4" || k === "d") idx = 3;
    if (idx >= 0 && idx < activeMcCtx.optCount && !activeMcCtx.locked) {
      e.preventDefault();
      activeMcCtx.sendAction("submit_choice", { choiceIndex: idx });
    }
  });

  function initTypeRaceState(key, raceText) {
    trKey = key;
    trWords = (raceText || "").split(" ").filter(Boolean);
    trWordStarts = [];
    let pos = 0;
    for (let i = 0; i < trWords.length; i++) {
      trWordStarts.push(pos);
      pos += trWords[i].length + (i < trWords.length - 1 ? 1 : 0);
    }
    trTotalChars = pos;
    trWordIndex = 0;
    trPrevInput = "";
    trTotalKeys = 0;
    trMistakeKeys = 0;
    trStartedAtMs = performance.now();
    trFinished = false;
    trLastSyncMs = 0;
    trLastSentChar = -1;
  }

  function computeLocalRaceMetrics(inputVal) {
    const target = trWords[trWordIndex] || "";
    let prefixOk = 0;
    while (prefixOk < inputVal.length && prefixOk < target.length && inputVal[prefixOk] === target[prefixOk]) {
      prefixOk++;
    }
    const base = trWordIndex < trWords.length ? trWordStarts[trWordIndex] : trTotalChars;
    const correctChars = trFinished ? trTotalChars : Math.min(trTotalChars, base + prefixOk);
    const pct = trTotalChars > 0 ? Math.min(100, (correctChars / trTotalChars) * 100) : 0;
    const elapsedSec = trStartedAtMs ? Math.max(0, (performance.now() - trStartedAtMs) / 1000) : 0;
    const wpm = elapsedSec >= 0.45 ? Math.min(260, Math.round((correctChars / 5) / (elapsedSec / 60))) : 0;
    const acc = trTotalKeys > 0
      ? Math.max(0, Math.min(100, Math.round(((trTotalKeys - trMistakeKeys) / trTotalKeys) * 100)))
      : 100;
    return { correctChars, pct, wpm, acc, hasErr: inputVal.length > prefixOk };
  }

  function renderTypePassageHtml(inputVal) {
    if (!trWords.length) return "";
    const parts = [];
    if (trWordIndex > 0) {
      parts.push(`<span class="tr-w-done">${esc(trWords.slice(0, trWordIndex).join(" "))}</span>`);
      if (trWordIndex < trWords.length) parts.push(" ");
    }
    if (trWordIndex < trWords.length) {
      const target = trWords[trWordIndex];
      let prefixOk = 0;
      while (prefixOk < inputVal.length && prefixOk < target.length && inputVal[prefixOk] === target[prefixOk]) {
        prefixOk++;
      }
      const hasErr = inputVal.length > prefixOk;
      const errEnd = hasErr ? Math.min(target.length, Math.max(prefixOk + 1, inputVal.length)) : prefixOk;
      const okPart = target.slice(0, prefixOk);
      const errPart = hasErr ? target.slice(prefixOk, errEnd) : "";
      const remPart = target.slice(errEnd);

      let curHtml = "";
      if (okPart) curHtml += `<span class="tr-ch-ok">${esc(okPart)}</span>`;
      if (errPart) curHtml += `<span class="tr-ch-err">${esc(errPart)}</span>`;
      if (remPart) curHtml += `<span class="tr-ch-rem">${esc(remPart)}</span>`;

      parts.push(`<span class="tr-w-cur${hasErr ? " has-err" : ""}">${curHtml}</span>`);
      if (trWordIndex + 1 < trWords.length) {
        parts.push(" ");
        parts.push(esc(trWords.slice(trWordIndex + 1).join(" ")));
      }
    }
    return parts.join("");
  }

  function updateRaceLanesDom(container, g, myPlayerId) {
    const lanesWrap = container.querySelector("[data-tr-lanes]");
    if (!lanesWrap) return;
    const serverLanes = g.raceLanes || [];
    const inputEl = container.querySelector("#trInput");
    const localM = inputEl ? computeLocalRaceMetrics(inputEl.value) : null;

    const existingIds = Array.from(lanesWrap.children).map((n) => n.dataset.lanePid);
    const nextIds = serverLanes.map((l) => l.playerId);
    const sameOrder = existingIds.length === nextIds.length && existingIds.every((id, i) => id === nextIds[i]);

    if (!sameOrder) {
      lanesWrap.innerHTML = serverLanes.map((l) => {
        const isMe = l.playerId === myPlayerId;
        return `
          <div class="tr-lane ${isMe ? "is-me" : ""}" data-lane-pid="${esc(l.playerId)}">
            <div class="tr-lane-player">
              <span class="qz-score-dot" style="background:${esc(l.color || "#38bdf8")};"></span>
              <span class="tr-lane-name">${esc(l.name)}${isMe && serverLanes.length > 1 ? " (Deg)" : ""}</span>
            </div>
            <div class="tr-lane-track">
              <div class="tr-lane-rail">
                <div class="tr-lane-fill" data-fill style="width:0%; background:${esc(l.color || "#38bdf8")};"></div>
              </div>
              <div class="tr-lane-racer" data-racer style="left:3%; background:${esc(l.color || "#38bdf8")};">🏎</div>
              <span class="tr-lane-finish" aria-hidden="true">🏁</span>
            </div>
            <div class="tr-lane-wpm" data-wpm>0 WPM</div>
          </div>
        `;
      }).join("");
    }

    serverLanes.forEach((l, idx) => {
      const row = lanesWrap.children[idx];
      if (!row) return;
      const isMe = l.playerId === myPlayerId;
      const pct = isMe && localM ? Math.max(l.progressPct || 0, localM.pct) : (l.progressPct || 0);
      const wpm = isMe && localM && !l.finished ? localM.wpm : (l.wpm || 0);
      const done = isMe ? (trFinished || l.finished) : Boolean(l.finished);
      const clamped = Math.max(0, Math.min(100, pct));
      const leftPct = 3 + clamped * 0.93;

      const fillEl = row.querySelector("[data-fill]");
      const racerEl = row.querySelector("[data-racer]");
      const wpmEl = row.querySelector("[data-wpm]");
      if (fillEl) fillEl.style.width = `${clamped.toFixed(1)}%`;
      if (racerEl) {
        racerEl.style.left = `${leftPct.toFixed(1)}%`;
        racerEl.textContent = done && l.finishRank === 1 ? "🏆" : "🏎";
      }
      if (wpmEl) {
        wpmEl.classList.toggle("is-done", done);
        if (done && l.finishRank) {
          const medal = l.finishRank === 1 ? "🥇" : (l.finishRank === 2 ? "🥈" : (l.finishRank === 3 ? "🥉" : `${l.finishRank}.`));
          wpmEl.textContent = `${medal} ${wpm} WPM`;
        } else {
          wpmEl.textContent = `${wpm} WPM`;
        }
      }
    });
  }

  function renderTimerHtml(timeRemaining, timerTotal, label = "Tid igjen") {
    if (!timerTotal || timerTotal <= 0 || timeRemaining === null || timeRemaining === undefined) {
      return "";
    }
    const pct = Math.max(0, Math.min(100, (timeRemaining / timerTotal) * 100));
    const low = timeRemaining <= 15 ? "is-low" : "";
    return `
      <div class="qz-timer-wrap" data-timer-wrap>
        <div class="qz-timer-row">
          <span class="qz-muted">${esc(label)}</span>
          <span class="qz-timer-clock ${low}" data-timer-text>${formatMMSS(timeRemaining)}</span>
        </div>
        <div class="qz-timer-track">
          <div class="qz-timer-fill ${low}" data-timer-fill style="width: ${pct}%"></div>
        </div>
      </div>
    `;
  }

  function updateLiveTimerDom(container, g) {
    const txt = container.querySelector("[data-timer-text]");
    const fill = container.querySelector("[data-timer-fill]");
    if (txt && fill && g.timerTotal && g.timeRemaining !== null && g.timeRemaining !== undefined) {
      const pct = Math.max(0, Math.min(100, (g.timeRemaining / g.timerTotal) * 100));
      const low = g.timeRemaining <= 15;
      txt.textContent = g.phase === "reading"
        ? `${Math.max(0, Math.ceil(g.timeRemaining))}s`
        : formatMMSS(g.timeRemaining);
      txt.classList.toggle("is-low", low && g.phase !== "reading");
      fill.style.width = `${pct}%`;
      fill.classList.toggle("is-low", low && g.phase !== "reading");
    }
  }

  function updateLiveReadingState(container, state) {
    const g = state.game;
    const players = state.players || [];
    const remSec = Math.max(0, Math.ceil(g.timeRemaining ?? 0));
    container.querySelectorAll("[data-read-clock]").forEach((el) => {
      el.textContent = el.dataset.readClock === "plain" ? String(remSec) : `${remSec}s`;
    });
    const waitInput = container.querySelector("[data-tr-wait-input]");
    if (waitInput) {
      waitInput.placeholder = remSec > 0 ? `Starter om ${remSec}s...` : "Gjør deg klar...";
    }
    updateLiveTimerDom(container, g);

    const readySet = new Set(g.readyReadIds || []);
    const myReady = Boolean(g.myReadyRead);
    const cntEl = container.querySelector("[data-read-ready-count]");
    if (cntEl) cntEl.textContent = `${readySet.size} / ${players.length} klar`;

    const btn = container.querySelector("[data-read-ready-btn]");
    if (btn) {
      const isMc = g.question && g.question.type === "flervalg";
      btn.classList.toggle("qz-primary-btn", !myReady);
      btn.classList.toggle("qz-ghost-btn", myReady);
      btn.classList.toggle("is-ready", myReady);
      btn.textContent = myReady
        ? "Klar (venter på andre)"
        : (players.length > 1 ? "Jeg har lest (klar)" : (isMc ? "Vis alternativer nå" : "Start nå"));
    }
  }

  function updateLiveWritingState(container, state, sendAction) {
    const g = state.game;
    const players = state.players || [];
    updateLiveTimerDom(container, g);

    const statusEl = container.querySelector("[data-ft-submit-status]");
    if (statusEl) {
      const locked = (g.lockedIds || []).length;
      const isMc = g.question && g.question.type === "flervalg";
      statusEl.textContent = `${locked} / ${players.length} ${isMc ? "svart" : "levert"}`;
    }

    if (g.question && g.question.type === "flervalg") {
      return;
    }

    if ((g.phase === "writing" || (g.phase === "racing" && g.gamemode === "kombo" && g.myRaceFinished)) &&
        !g.myLocked && g.timeRemaining !== null && g.timeRemaining <= 2.5) {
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
    const isLastRound = g.totalRounds > 0 && g.currentRound >= g.totalRounds;
    const myReady = Boolean(g.myReadyNext);

    container.querySelectorAll("[data-ft-ready-count]").forEach((el) => {
      el.textContent = `${readySet.size} / ${players.length} klar`;
    });

    container.querySelectorAll("[data-ft-player-ready]").forEach((el) => {
      el.classList.toggle("hidden", !readySet.has(el.dataset.ftPlayerReady));
    });

    container.querySelectorAll("[data-ft-ready-btn]").forEach((btn) => {
      btn.classList.toggle("qz-primary-btn", !myReady);
      btn.classList.toggle("qz-ghost-btn", myReady);
      btn.classList.toggle("is-ready", myReady);
      btn.textContent = myReady
        ? "Klar (venter på andre)"
        : (isLastRound ? "Klar til sluttresultat" : "Klar til neste runde");
    });
  }

  function bindAnswerEditor(container, sendAction, isLocked) {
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
        }, 2000);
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
  }

  function countLines(text) {
    if (!text) return 0;
    return String(text).split("\n").length;
  }

  function updateLineGutter(gutterEl, value) {
    if (!gutterEl) return;
    const total = Math.max(1, countLines(value));
    const lines = [];
    for (let i = 1; i <= total; i++) lines.push(i);
    gutterEl.textContent = lines.join("\n");
  }

  function bindCProgEditor(container, q, sendAction, isLocked) {
    const textarea = container.querySelector("#ftAnswerInput");
    const gutter = container.querySelector("#ftCLineNums");
    const wordCountEl = container.querySelector("#ftWordCount");
    const resetBtn = container.querySelector("#btnCReset");

    const updateCounts = () => {
      const val = textarea ? textarea.value : draftText;
      if (wordCountEl) wordCountEl.textContent = `${countLines(val)} linjer • ${val.length} tegn`;
      updateLineGutter(gutter, val);
    };
    updateCounts();

    if (textarea && !isLocked) {
      textarea.focus();
      textarea.addEventListener("scroll", () => {
        if (gutter) gutter.scrollTop = textarea.scrollTop;
      });
      textarea.addEventListener("input", () => {
        draftText = textarea.value;
        draftDirty = true;
        updateCounts();
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
          if (draftDirty) {
            draftDirty = false;
            sendAction("save_draft", { text: draftText });
          }
        }, 2000);
      });

      textarea.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          if (saveTimer) clearTimeout(saveTimer);
          draftText = textarea.value;
          draftDirty = false;
          sendAction("submit_answer", { text: draftText });
          return;
        }
        if (e.key === "Tab") {
          e.preventDefault();
          const start = textarea.selectionStart;
          const end = textarea.selectionEnd;
          const val = textarea.value;
          if (!e.shiftKey && start === end) {
            textarea.value = val.slice(0, start) + "    " + val.slice(end);
            textarea.selectionStart = textarea.selectionEnd = start + 4;
          } else {
            const lineStart = val.lastIndexOf("\n", start - 1) + 1;
            const lineEndIdx = val.indexOf("\n", end);
            const blockEnd = lineEndIdx === -1 ? val.length : lineEndIdx;
            const block = val.slice(lineStart, blockEnd);
            const lines = block.split("\n");
            let deltaFirst = 0;
            let deltaTotal = 0;
            const nextLines = lines.map((line, i) => {
              if (e.shiftKey) {
                const m = line.match(/^ {1,4}/);
                const rem = m ? m[0].length : 0;
                if (i === 0) deltaFirst = -rem;
                deltaTotal -= rem;
                return line.slice(rem);
              }
              if (i === 0) deltaFirst = 4;
              deltaTotal += 4;
              return "    " + line;
            });
            textarea.value = val.slice(0, lineStart) + nextLines.join("\n") + val.slice(blockEnd);
            textarea.selectionStart = Math.max(lineStart, start + deltaFirst);
            textarea.selectionEnd = Math.max(textarea.selectionStart, end + deltaTotal);
          }
          draftText = textarea.value;
          draftDirty = true;
          updateCounts();
          return;
        }
        if (e.key === "Enter") {
          const start = textarea.selectionStart;
          const end = textarea.selectionEnd;
          if (start === end) {
            const val = textarea.value;
            const lineStart = val.lastIndexOf("\n", start - 1) + 1;
            const curLineBefore = val.slice(lineStart, start);
            const baseIndent = (curLineBefore.match(/^[ \t]*/) || [""])[0];
            const extra = curLineBefore.trimEnd().endsWith("{") ? "    " : "";
            e.preventDefault();
            const insert = "\n" + baseIndent + extra;
            textarea.value = val.slice(0, start) + insert + val.slice(end);
            textarea.selectionStart = textarea.selectionEnd = start + insert.length;
            draftText = textarea.value;
            draftDirty = true;
            updateCounts();
          }
        }
      });
    }

    resetBtn?.addEventListener("click", () => {
      if (isLocked || !textarea) return;
      draftText = q.starterCode || "";
      textarea.value = draftText;
      draftDirty = false;
      updateCounts();
      sendAction("save_draft", { text: draftText });
    });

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
  }

  function bindTypeRacerInput(container, g, myPlayerId, sendAction) {
    const trInput = container.querySelector("#trInput");
    const trPassage = container.querySelector("#trPassage");
    const trHudWpm = container.querySelector("#trHudWpm");
    const trHudAcc = container.querySelector("#trHudAcc");
    const trHint = container.querySelector("#trHint");
    if (!trInput || !trPassage) return;

    trPassage.innerHTML = renderTypePassageHtml("");
    trPassage.addEventListener("click", () => trInput.focus());
    trInput.focus();

    trInput.addEventListener("input", () => {
      if (trFinished || !trWords.length) return;
      const raw = trInput.value;
      const target = trWords[trWordIndex] || "";
      const isLastWord = trWordIndex === trWords.length - 1;

      if (raw.length > trPrevInput.length) {
        const added = raw.length - trPrevInput.length;
        trTotalKeys += added;
        const cmp = raw.endsWith(" ") && !isLastWord ? raw.slice(0, -1) : raw;
        if (!target.startsWith(cmp)) {
          trMistakeKeys += added;
        }
      }

      if (!isLastWord && raw.endsWith(" ")) {
        const cand = raw.slice(0, -1);
        if (cand === target) {
          trWordIndex++;
          trInput.value = "";
          trPrevInput = "";
          trInput.classList.remove("has-error");
          if (trHint) trHint.textContent = "Trykk mellomrom etter hvert ord";
          trPassage.innerHTML = renderTypePassageHtml("");
          const m = computeLocalRaceMetrics("");
          if (trHudWpm) trHudWpm.textContent = `${m.wpm} WPM`;
          if (trHudAcc) trHudAcc.textContent = `${m.acc}%`;
          updateRaceLanesDom(container, g, myPlayerId);
          const now = performance.now();
          if (now - trLastSyncMs >= 260 && m.correctChars !== trLastSentChar) {
            trLastSyncMs = now;
            trLastSentChar = m.correctChars;
            sendAction("race_progress", {
              charIndex: m.correctChars,
              accuracy: m.acc,
              mistakes: trMistakeKeys,
              finished: false,
            });
          }
          return;
        }
      } else if (isLastWord && raw === target) {
        trWordIndex++;
        trFinished = true;
        trInput.value = "";
        trPrevInput = "";
        trInput.disabled = true;
        trInput.classList.remove("has-error");
        trPassage.innerHTML = renderTypePassageHtml("");
        playRaceFinishSound();
        const m = computeLocalRaceMetrics("");
        if (trHudWpm) trHudWpm.textContent = `${m.wpm} WPM`;
        if (trHudAcc) trHudAcc.textContent = `${m.acc}%`;
        updateRaceLanesDom(container, g, myPlayerId);
        sendAction("race_progress", {
          charIndex: trTotalChars,
          accuracy: m.acc,
          mistakes: trMistakeKeys,
          finished: true,
        });
        return;
      }

      trPrevInput = raw;
      const hasErr = !target.startsWith(raw);
      trInput.classList.toggle("has-error", hasErr);
      if (trHint) {
        trHint.textContent = hasErr ? "Rett opp skrivefeilen før du går videre" : "Trykk mellomrom etter hvert ord";
      }
      trPassage.innerHTML = renderTypePassageHtml(raw);
      const m = computeLocalRaceMetrics(raw);
      if (trHudWpm) trHudWpm.textContent = `${m.wpm} WPM`;
      if (trHudAcc) trHudAcc.textContent = `${m.acc}%`;
      updateRaceLanesDom(container, g, myPlayerId);

      const now = performance.now();
      if (now - trLastSyncMs >= 320 && m.correctChars !== trLastSentChar) {
        trLastSyncMs = now;
        trLastSentChar = m.correctChars;
        sendAction("race_progress", {
          charIndex: m.correctChars,
          accuracy: m.acc,
          mistakes: trMistakeKeys,
          finished: false,
        });
      }
    });
  }

  function renderTypeBadgeHtml(q) {
    const qt = q?.type;
    if (qt === "drofting") return `<span class="ft-drofting-badge">Drøftingsoppgave</span>`;
    if (qt === "begrep") return `<span class="ft-begrep-badge">Begrepsoppgave</span>`;
    if (qt === "kode") return `<span class="ft-kode-badge">Kode &amp; Systemkall</span>`;
    if (qt === "c_prog") return `<span class="ft-cprog-badge">C-programmering</span>`;
    if (qt === "beregning") return `<span class="ft-beregning-badge">Beregning &amp; Sporing</span>`;
    if (qt === "flervalg") {
      const lbl = q.graph
        ? "Flervalg &bull; Graf"
        : (q.code ? (q.category === "kompleksitet" ? "Flervalg &bull; Kompleksitet" : "Flervalg &bull; Kode/Tabell") : "Flervalg");
      return `<span class="ft-flervalg-badge">${lbl}</span>`;
    }
    if (qt === "eksempel_kortsvar") return `<span class="ft-eksempel-badge">Eksempel &bull; Kortsvar</span>`;
    if (q?.graph) return `<span class="ft-graf-badge">Redegjørelse &bull; Graf</span>`;
    return "";
  }

  function render(container, ctx) {
    const { state, myPlayerId, sendAction } = ctx;
    const g = state.game;
    if (!g) return;

    const players = state.players || [];
    const isHost = Boolean(state.isHost);
    const gm = g.gamemode || "fritekst";
    const q = g.question || {};
    const diffLabel = DIFF_LABELS[q.difficulty] || DIFF_LABELS[g.difficulty] || "Middels";
    const ORIGIN_BADGES = {
      eksamen: { cls: "is-eksamen", label: "Tidligere eksamen" },
      pensum: { cls: "is-pensum", label: "Pensumressurs" },
      ai: { cls: "is-ai", label: "KI-generert" },
    };
    const originInfo = q.origin && ORIGIN_BADGES[q.origin];
    const originBadgeHtml = originInfo
      ? `<span class="ft-origin-badge ${originInfo.cls}">${originInfo.label}</span>`
      : "";
    const typeBadgeHtml = renderTypeBadgeHtml(q);
    const droftingBadgeHtml = `${typeBadgeHtml}${originBadgeHtml}`;

    if (g.phase === "writing" && q.type === "flervalg") {
      activeMcCtx = {
        optCount: (q.options || []).length,
        locked: Boolean(g.myLocked),
        sendAction,
      };
    } else {
      activeMcCtx = null;
    }

    if (draftRound !== g.currentRound) {
      draftRound = g.currentRound;
      draftText = q.type === "c_prog" ? (g.mySubmission || q.starterCode || "") : (g.mySubmission || "");
      draftDirty = false;
      lastFlushedBeforeZero = null;
      trKey = null;
      trFinished = false;
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
    }

    const myRaceDone = Boolean(g.myRaceFinished || trFinished);
    let renderKey;
    if (g.phase === "reading") {
      renderKey = `reading:${gm}:${q.type || "kort"}:${g.currentRound}:${players.length > 1}`;
    } else if (g.phase === "writing") {
      renderKey = `writing:${q.type || "kort"}:${g.currentRound}:${g.myLocked}:${g.myChoice ?? "none"}:${isHost}:${players.length > 1}`;
    } else if (g.phase === "racing") {
      renderKey = `racing:${gm}:${g.currentRound}:${myRaceDone}:${g.myLocked}:${isHost}:${players.length > 1}`;
    } else if (g.phase === "reveal") {
      renderKey = `reveal:${gm}:${g.currentRound}:${isHost}:${players.length > 1}:${g.graderLabel || ""}:${Boolean(g.canRetryAi)}`;
    } else {
      renderKey = `${g.phase}:${gm}:${g.currentRound}:${state.version}`;
    }

    if (renderKey === lastRenderedKey) {
      if (g.phase === "reading") updateLiveReadingState(container, state);
      else if (g.phase === "writing") updateLiveWritingState(container, state, sendAction);
      else if (g.phase === "racing") {
        updateRaceLanesDom(container, g, myPlayerId);
        updateLiveWritingState(container, state, sendAction);
      } else if (g.phase === "reveal") updateLiveRevealState(container, state);
      return;
    }
    lastRenderedKey = renderKey;

    // -----------------------------------------------------------------------
    // PHASE 0: 10-SECOND READING PHASE (ALL 3 GAMEMODES)
    // -----------------------------------------------------------------------
    if (g.phase === "reading") {
      const remSec = Math.max(0, Math.ceil(g.timeRemaining ?? 10));
      const readySet = new Set(g.readyReadIds || []);
      const myReady = Boolean(g.myReadyRead);
      const pct = Math.max(0, Math.min(100, ((g.timeRemaining ?? 10) / (g.readingTotal || 10)) * 100));

      if (gm === "typeracer" || gm === "kombo") {
        const subHint = gm === "kombo"
          ? "Les fasiten – så snart du er ferdig å skrive den skjules den, og du testes på hva du husker!"
          : "Les teksten godt før skriveracet starter!";

        container.innerHTML = `
          <div class="qz-stage-card ft-stage">
            <div class="ft-top-meta">
              <div class="ft-meta-line">
                <span class="ft-round-label">${formatRoundLabel(g)}</span>
                <span class="ft-sep">&bull;</span>
                <span>${esc(q.categoryName || q.category || "")}</span>
                <span class="ft-sep">&bull;</span>
                <span class="ft-diff-text is-${esc(q.difficulty || "medium")}">${esc(diffLabel)}</span>
                ${droftingBadgeHtml}
              </div>
              ${gm === "kombo" ? `<span class="kombo-warn-pill">Dårlig svar = minuspoeng</span>` : `<span class="qz-muted">${q.raceWordCount || 0} ord</span>`}
            </div>

            <div class="tr-lanes" data-tr-lanes></div>

            <div class="ft-prompt-box" style="padding:0.9rem 1.15rem;">
              <div class="ft-prompt-source">${esc(q.source || "")}</div>
              <div style="font-weight:700;color:#e2e8f0;">${esc(q.prompt || "")}</div>
              ${renderCodeBlock(q.code)}
              ${renderGraphDiagram(q.graph)}
            </div>

            <div class="tr-countdown-stage">
              <div class="tr-countdown-bar">
                <div class="tr-countdown-bar-top">
                  <span class="tr-countdown-label">${esc(subHint)}</span>
                  <span class="tr-countdown-pill">Starter om <strong data-read-clock="plain">${remSec}</strong>s</span>
                </div>
                <div class="qz-timer-track">
                  <div class="qz-timer-fill" data-timer-fill style="width: ${pct}%"></div>
                </div>
              </div>
              <div class="tr-passage-box tr-passage-preview">${esc(q.raceText || "")}</div>
            </div>

            <input
              type="text"
              class="tr-input"
              data-tr-wait-input
              placeholder="Starter om ${remSec}s..."
              disabled
            />

            <div class="ft-reveal-footer">
              ${players.length > 1 ? `<span class="qz-muted" data-read-ready-count>${readySet.size} / ${players.length} klar</span>` : `<span></span>`}
              <button type="button" class="${myReady ? "qz-ghost-btn is-ready" : "qz-primary-btn"}" data-read-ready-btn>
                ${myReady ? "Klar (venter på andre)" : (players.length > 1 ? "Jeg har lest (klar)" : "Start nå")}
              </button>
            </div>
          </div>
        `;

        updateRaceLanesDom(container, g, myPlayerId);
        container.querySelector("[data-read-ready-btn]")?.addEventListener("click", () => {
          sendAction("ready_read", {});
        });
        return;
      }

      const isMc = q.type === "flervalg";
      const isCProg = q.type === "c_prog";
      const readTitle = isMc
        ? "Les spørsmålet før svaralternativene vises"
        : (isCProg
          ? "Les C-oppgaven før editoren åpner"
          : "Les spørsmålet før skrivetiden starter");
      const readSubtitle = isMc
        ? (g.timerPreset === "ingen"
          ? "Alternativene åpner automatisk når nedtellingen er ferdig."
          : "Alternativene åpner når nedtellingen er ferdig – jo raskere du svarer, desto flere poeng!")
        : (isCProg
          ? "C-kodeeditoren åpner automatisk når nedtellingen er ferdig (uten kompilator, som på eksamen)."
          : "Svarfeltet åpner automatisk når nedtellingen er ferdig.");
      const soloReadBtnLabel = isMc ? "Vis alternativer nå" : (isCProg ? "Åpne C-editor nå" : "Start nå");

      container.innerHTML = `
        <div class="qz-stage-card ft-stage">
          <div class="ft-top-meta">
            <div class="ft-meta-line">
              <span class="ft-round-label">${formatRoundLabel(g)}</span>
              <span class="ft-sep">&bull;</span>
              <span>${esc(q.categoryName || q.category || "")}</span>
              <span class="ft-sep">&bull;</span>
              <span class="ft-diff-text is-${esc(q.difficulty || "medium")}">${esc(diffLabel)}</span>
              ${droftingBadgeHtml}
            </div>
            <span class="qz-muted">Lesetid</span>
          </div>

          <div class="ft-reading-banner">
            <div>
              <div class="ft-reading-title">${readTitle}</div>
              <div class="qz-muted" style="font-size:0.84rem;">${readSubtitle}</div>
            </div>
            <span class="ft-reading-clock" data-read-clock>${remSec}s</span>
          </div>

          ${renderTimerHtml(g.timeRemaining, g.readingTotal || 10, "Starter om")}

          <div class="ft-prompt-box">
            <div class="ft-prompt-source">${esc(q.source || "")}</div>
            <h2 class="ft-prompt-text">${esc(q.prompt || "")}</h2>
            ${renderCodeBlock(q.code)}
            ${renderGraphDiagram(q.graph)}
          </div>

          <div class="ft-reveal-footer">
            ${players.length > 1 ? `<span class="qz-muted" data-read-ready-count>${readySet.size} / ${players.length} klar</span>` : `<span></span>`}
            <button type="button" class="${myReady ? "qz-ghost-btn is-ready" : "qz-primary-btn"}" data-read-ready-btn>
              ${myReady ? "Klar (venter på andre)" : (players.length > 1 ? "Jeg har lest (klar)" : soloReadBtnLabel)}
            </button>
          </div>
        </div>
      `;

      container.querySelector("[data-read-ready-btn]")?.addEventListener("click", () => {
        sendAction("ready_read", {});
      });
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE 1A: WRITING / MULTIPLE CHOICE (PURE QUIZ)
    // -----------------------------------------------------------------------
    if (g.phase === "writing") {
      const lockedCount = (g.lockedIds || []).length;
      const isLocked = Boolean(g.myLocked);

      if (q.type === "flervalg") {
        const opts = q.options || [];
        const myChoice = (g.myChoice !== null && g.myChoice !== undefined) ? Number(g.myChoice) : -1;
        const isLongMc = opts.some((o) => String(o || "").length > 48);
        const isCodeMc = Boolean(q.code);
        const gridCls = `${isLongMc ? " is-stacked" : ""}${isCodeMc ? " is-code-mc" : ""}`;

        container.innerHTML = `
          <div class="qz-stage-card ft-stage">
            <div class="ft-top-meta">
              <div class="ft-meta-line">
                <span class="ft-round-label">${formatRoundLabel(g)}</span>
                <span class="ft-sep">&bull;</span>
                <span>${esc(q.categoryName || q.category || "")}</span>
                <span class="ft-sep">&bull;</span>
                <span class="ft-diff-text is-${esc(q.difficulty || "medium")}">${esc(diffLabel)}</span>
                ${droftingBadgeHtml}
              </div>
              ${players.length > 1 ? `<span class="qz-muted" data-ft-submit-status>${lockedCount} / ${players.length} svart</span>` : ""}
            </div>

            ${g.timerPreset === "ingen" ? `<div class="qz-no-timer-note">Ingen tidsgrense</div>` : renderTimerHtml(g.timeRemaining, g.timerTotal)}

            <div class="ft-prompt-box">
              <div class="ft-prompt-source">${esc(q.source || "")}</div>
              <h2 class="ft-prompt-text">${esc(q.prompt || "")}</h2>
              ${renderCodeBlock(q.code)}
              ${renderGraphDiagram(q.graph)}
            </div>

            <div class="mc-options-grid${gridCls}">
              ${opts.map((opt, idx) => {
                const isSel = idx === myChoice;
                const key = MC_LETTERS[idx] || String(idx + 1);
                return `
                  <button
                    type="button"
                    class="mc-option-btn ${isSel ? "is-selected" : ""}"
                    data-mc-idx="${idx}"
                    ${isLocked ? "disabled" : ""}
                  >
                    <span class="mc-opt-key">${key}</span>
                    <span class="mc-opt-label">${esc(opt)}</span>
                    ${isSel ? `<span class="mc-opt-tag">Valgt</span>` : ""}
                  </button>
                `;
              }).join("")}
            </div>

            <div class="ft-editor-bar">
              <span class="qz-muted">${isLocked ? "Svar registrert." : "Klikk på et alternativ (eller trykk A–D / 1–4)"}</span>
              <div class="ft-editor-actions">
                ${isLocked ? `<button type="button" class="qz-ghost-btn" id="btnFtUnlock">Endre svar</button>` : ""}
                ${(isHost && players.length > 1) ? `<button type="button" class="qz-ghost-btn" id="btnFtForceGrade">Avslutt runde</button>` : ""}
              </div>
            </div>

            ${isLocked && players.length > 1 ? `<div class="ft-locked-note">Ditt valg er registrert. Venter på resten av rommet...</div>` : ""}
          </div>
        `;

        container.querySelectorAll("[data-mc-idx]").forEach((btn) => {
          btn.addEventListener("click", () => {
            if (isLocked) return;
            const idx = parseInt(btn.dataset.mcIdx, 10);
            if (!Number.isNaN(idx)) {
              sendAction("submit_choice", { choiceIndex: idx });
            }
          });
        });
        container.querySelector("#btnFtUnlock")?.addEventListener("click", () => {
          sendAction("unlock_answer", {});
        });
        container.querySelector("#btnFtForceGrade")?.addEventListener("click", () => {
          sendAction("force_finish_writing", {});
        });
        return;
      }

      if (q.type === "c_prog") {
        const curCode = draftText || g.mySubmission || q.starterCode || "";
        draftText = curCode;

        container.innerHTML = `
          <div class="qz-stage-card ft-stage">
            <div class="ft-top-meta">
              <div class="ft-meta-line">
                <span class="ft-round-label">${formatRoundLabel(g)}</span>
                <span class="ft-sep">&bull;</span>
                <span>${esc(q.categoryName || q.category || "")}</span>
                <span class="ft-sep">&bull;</span>
                <span class="ft-diff-text is-${esc(q.difficulty || "medium")}">${esc(diffLabel)}</span>
                ${droftingBadgeHtml}
              </div>
              ${players.length > 1 ? `<span class="qz-muted" data-ft-submit-status>${lockedCount} / ${players.length} levert</span>` : ""}
            </div>

            ${g.timerPreset === "ingen" ? `<div class="qz-no-timer-note">Ingen tidsgrense</div>` : renderTimerHtml(g.timeRemaining, g.timerTotal)}

            <div class="ft-prompt-box">
              <div class="ft-prompt-source">${esc(q.source || "")}</div>
              <h2 class="ft-prompt-text">${esc(q.prompt || "")}</h2>
              ${renderCodeBlock(q.code)}
            </div>

            <div class="cide-shell" id="ftCProgEditor">
              <div class="cide-toolbar">
                <span class="cide-file-pill">main.c &bull; C (uten kompilator)</span>
                <div class="cide-toolbar-actions">
                  ${!isLocked ? `<button type="button" class="cide-btn" id="btnCReset">Tilbakestill startkode</button>` : ""}
                </div>
              </div>
              <div class="cide-body">
                <div class="cide-gutter" id="ftCLineNums" aria-hidden="true">1</div>
                <textarea
                  id="ftAnswerInput"
                  class="cide-textarea"
                  placeholder="Skriv C-kode her..."
                  maxlength="8000"
                  spellcheck="false"
                  autocomplete="off"
                  autocorrect="off"
                  autocapitalize="off"
                  ${isLocked ? "disabled" : ""}
                >${esc(curCode)}</textarea>
              </div>
            </div>

            <div class="ft-editor-bar" style="margin-top:0.65rem;">
              <span class="qz-muted" id="ftWordCount">${countLines(curCode)} linjer &bull; ${curCode.length} tegn</span>
              <div class="ft-editor-actions">
                ${(isHost && players.length > 1) ? `<button type="button" class="qz-ghost-btn" id="btnFtForceGrade">Avslutt skriving</button>` : ""}
                ${!isLocked
                  ? `<button type="button" class="qz-primary-btn" id="btnFtSubmit">Lever C-kode</button>`
                  : `<button type="button" class="qz-ghost-btn" id="btnFtUnlock">Rediger C-kode</button>`}
              </div>
            </div>

            ${isLocked ? `<div class="ft-locked-note">C-koden din er levert. Venter på resten av rommet.</div>` : ""}
          </div>
        `;

        bindCProgEditor(container, q, sendAction, isLocked);
        return;
      }

      container.innerHTML = `
        <div class="qz-stage-card ft-stage">
          <div class="ft-top-meta">
            <div class="ft-meta-line">
              <span class="ft-round-label">${formatRoundLabel(g)}</span>
              <span class="ft-sep">&bull;</span>
              <span>${esc(q.categoryName || q.category || "")}</span>
              <span class="ft-sep">&bull;</span>
              <span class="ft-diff-text is-${esc(q.difficulty || "medium")}">${esc(diffLabel)}</span>
              ${droftingBadgeHtml}
            </div>
            ${players.length > 1 ? `<span class="qz-muted" data-ft-submit-status>${lockedCount} / ${players.length} levert</span>` : ""}
          </div>

          ${g.timerPreset === "ingen" ? `<div class="qz-no-timer-note">Ingen tidsgrense</div>` : renderTimerHtml(g.timeRemaining, g.timerTotal)}

          <div class="ft-prompt-box">
            <div class="ft-prompt-source">${esc(q.source || "")}</div>
            <h2 class="ft-prompt-text">${esc(q.prompt || "")}</h2>
            ${renderCodeBlock(q.code)}
            ${renderGraphDiagram(q.graph)}
          </div>

          <div class="ft-editor-wrap">
            <textarea
              id="ftAnswerInput"
              class="ft-textarea"
              placeholder="Skriv svaret ditt her..."
              maxlength="3000"
              ${isLocked ? "disabled" : ""}
            >${esc(draftText || g.mySubmission || "")}</textarea>

            <div class="ft-editor-bar">
              <span class="qz-muted" id="ftWordCount">${countWords(draftText || g.mySubmission || "")} ord</span>
              <div class="ft-editor-actions">
                ${(isHost && players.length > 1) ? `<button type="button" class="qz-ghost-btn" id="btnFtForceGrade">Avslutt skriving</button>` : ""}
                ${!isLocked
                  ? `<button type="button" class="qz-primary-btn" id="btnFtSubmit">Send inn svar</button>`
                  : `<button type="button" class="qz-ghost-btn" id="btnFtUnlock">Rediger svar</button>`}
              </div>
            </div>
          </div>

          ${isLocked ? `<div class="ft-locked-note">Svaret ditt er levert. Venter på resten av rommet.</div>` : ""}
        </div>
      `;

      bindAnswerEditor(container, sendAction, isLocked);
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE 1B: RACING (TYPERACER & KOMBO)
    // -----------------------------------------------------------------------
    if (g.phase === "racing") {
      const nextTrKey = `${gm}:${g.currentRound}:${q.id || ""}`;
      if (trKey !== nextTrKey) {
        initTypeRaceState(nextTrKey, q.raceText || "");
      }
      if (g.myRaceFinished) trFinished = true;

      const lockedCount = (g.lockedIds || []).length;
      const isLocked = Boolean(g.myLocked);

      const typingBlockHtml = !myRaceDone
        ? `
          <div class="tr-hud">
            <span class="qz-label" style="margin:0;">${gm === "kombo" ? "Steg 1: TypeRace fasiten – følg med på innholdet!" : "Skriv teksten nedenfor"}</span>
            <div class="tr-hud-stats">
              <span class="tr-stat-pill" id="trHudWpm">0 WPM</span>
              <span class="tr-stat-pill" id="trHudAcc">100%</span>
            </div>
          </div>
          <div class="tr-passage-box" id="trPassage"></div>
          <input
            type="text"
            id="trInput"
            class="tr-input"
            placeholder="Skriv det markerte ordet..."
            autocomplete="off"
            autocorrect="off"
            autocapitalize="off"
            spellcheck="false"
          />
          <div class="ft-editor-bar">
            <span class="qz-muted" id="trHint">Trykk mellomrom etter hvert ord</span>
            ${(isHost && players.length > 1) ? `<button type="button" class="qz-ghost-btn" id="btnFtForceGrade">Avslutt runde</button>` : ""}
          </div>
        `
        : `
          <div class="tr-done-banner">
            <span>✓ ${gm === "kombo" ? "Fasit fullført og skjult! Nå testes det hva du fikk med deg." : "Du er i mål! Venter på resten av rommet..."}</span>
            <span>${g.myRaceWpm || 0} WPM • ${g.myRaceAccuracy ?? 100}% • +${g.myRacePoints || 0} p</span>
          </div>
          ${(gm === "typeracer" && isHost && players.length > 1)
            ? `<div class="ft-editor-bar"><span></span><button type="button" class="qz-ghost-btn" id="btnFtForceGrade">Avslutt løp nå</button></div>`
            : ""}
        `;

      const komboAnswerBlockHtml = gm === "kombo"
        ? (myRaceDone
          ? `
            <div class="ft-prompt-box">
              <div class="ft-prompt-source">Steg 2: Svar fra hukommelsen &bull; ${esc(q.source || "")}</div>
              <h2 class="ft-prompt-text">${esc(q.prompt || "")}</h2>
              ${renderCodeBlock(q.code)}
              ${renderGraphDiagram(q.graph)}
            </div>
            <div class="ft-editor-wrap">
              <textarea
                id="ftAnswerInput"
                class="ft-textarea"
                placeholder="Svar med egne ord ut fra det du husker fra fasiten (under 400/1000 gir minuspoeng!)..."
                maxlength="3000"
                ${isLocked ? "disabled" : ""}
              >${esc(draftText || g.mySubmission || "")}</textarea>
              <div class="ft-editor-bar">
                <span class="qz-muted" id="ftWordCount">${countWords(draftText || g.mySubmission || "")} ord</span>
                <div class="ft-editor-actions">
                  ${(isHost && players.length > 1) ? `<button type="button" class="qz-ghost-btn" id="btnFtForceGrade">Avslutt skriving</button>` : ""}
                  ${!isLocked
                    ? `<button type="button" class="qz-primary-btn" id="btnFtSubmit">Send inn svar</button>`
                    : `<button type="button" class="qz-ghost-btn" id="btnFtUnlock">Rediger svar</button>`}
                </div>
              </div>
            </div>
            ${isLocked ? `<div class="ft-locked-note">Svaret ditt er levert. Venter på resten av rommet.</div>` : ""}
          `
          : `<div class="ft-locked-note" style="background:rgba(56,189,248,0.1);border-color:rgba(56,189,248,0.3);color:#bae6fd;">Fullfør typerace av fasiten over – deretter skjules den og du skal svare på spørsmålet selv. Dårlig svar gir minuspoeng!</div>`)
        : "";

      container.innerHTML = `
        <div class="qz-stage-card ft-stage">
          <div class="ft-top-meta">
            <div class="ft-meta-line">
              <span class="ft-round-label">${formatRoundLabel(g)}</span>
              <span class="ft-sep">&bull;</span>
              <span>${esc(q.categoryName || q.category || "")}</span>
              <span class="ft-sep">&bull;</span>
              <span class="ft-diff-text is-${esc(q.difficulty || "medium")}">${esc(diffLabel)}</span>
              ${droftingBadgeHtml}
            </div>
            <div style="display:flex;align-items:center;gap:0.6rem;">
              ${gm === "kombo" ? `<span class="kombo-warn-pill">Dårlig svar = minuspoeng</span>` : ""}
              ${(gm === "kombo" && players.length > 1) ? `<span class="qz-muted" data-ft-submit-status>${lockedCount} / ${players.length} levert</span>` : ""}
            </div>
          </div>

          ${gm === "kombo" ? (g.timerPreset === "ingen" ? `<div class="qz-no-timer-note">Ingen tidsgrense</div>` : renderTimerHtml(g.timeRemaining, g.timerTotal, "Tid igjen")) : ""}

          <div class="tr-lanes" data-tr-lanes></div>

          ${(gm === "typeracer" || (gm === "kombo" && !myRaceDone))
            ? `<div class="ft-prompt-box" style="padding:0.9rem 1.15rem;"><div class="ft-prompt-source">${esc(q.source || "")}</div><div style="font-weight:700;color:#e2e8f0;">${esc(q.prompt || "")}</div>${renderCodeBlock(q.code)}${renderGraphDiagram(q.graph)}</div>`
            : ""}

          ${typingBlockHtml}
          ${komboAnswerBlockHtml}
        </div>
      `;

      updateRaceLanesDom(container, g, myPlayerId);
      if (!myRaceDone) {
        bindTypeRacerInput(container, g, myPlayerId, sendAction);
        container.querySelector("#btnFtForceGrade")?.addEventListener("click", () => {
          sendAction("force_grade", {});
        });
      } else if (gm === "kombo") {
        bindAnswerEditor(container, sendAction, isLocked);
      } else {
        container.querySelector("#btnFtForceGrade")?.addEventListener("click", () => {
          sendAction("force_grade", {});
        });
      }
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE 2: GRADING
    // -----------------------------------------------------------------------
    if (g.phase === "grading") {
      container.innerHTML = `
        <div class="qz-stage-card ft-grading-card">
          <div class="ft-spinner" aria-hidden="true"></div>
          <h2 style="margin: 1rem 0 0.3rem;">Vurderer svarene...</h2>
          <p class="qz-muted" style="margin: 0;">KI-agenten beregner poeng${gm === "kombo" ? " (og eventuelle minuspoeng)" : " (0–1000)"} og tilbakemelding.</p>
        </div>
      `;
      return;
    }

    // -----------------------------------------------------------------------
    // PHASE 3: REVEAL (Unlimited reading time until everyone clicks Klar)
    // -----------------------------------------------------------------------
    if (g.phase === "reveal") {
      const results = g.roundResults || [];
      const isLastRound = g.totalRounds > 0 && g.currentRound >= g.totalRounds;
      const readySet = new Set(g.readyNextIds || []);
      const myReady = Boolean(g.myReadyNext);

      const cardsHtml = results.map((r, idx) => {
        const isMe = r.playerId === myPlayerId;
        const tierCls = scoreTierClass(r.score);
        const isReady = readySet.has(r.playerId);

        let scoreBadgeHtml = "";
        let breakdownHtml = "";
        let improvePillHtml = "";
        let barHtml = "";

        if (gm === "typeracer") {
          scoreBadgeHtml = `
            <div class="ft-score-badge is-high">
              <span class="ft-score-num">+${r.score}</span>
              <span class="ft-score-max">p</span>
            </div>
          `;
          breakdownHtml = `
            <div class="kombo-breakdown">
              <span class="kombo-chip">🏎 ${r.raceWpm || 0} WPM</span>
              <span class="kombo-chip is-pos">🎯 ${r.raceAccuracy ?? 100}% presisjon</span>
              ${r.finishTime != null ? `<span class="kombo-chip">⏱ ${Number(r.finishTime).toFixed(1)}s</span>` : ""}
            </div>
          `;
        } else if (q.type === "flervalg") {
          const okCls = r.isCorrect ? "is-high" : "is-very-low";
          scoreBadgeHtml = `
            <div class="ft-score-badge ${okCls}">
              <span class="ft-score-num">${r.score}</span>
              <span class="ft-score-max">/ 1000</span>
            </div>
          `;
          if (r.responseTime != null) {
            breakdownHtml = `
              <div class="kombo-breakdown">
                <span class="kombo-chip ${r.isCorrect ? "is-pos" : "is-minus"}">${r.isCorrect ? "✓ Riktig" : "✕ Feil"}</span>
                <span class="kombo-chip">⏱ ${Number(r.responseTime).toFixed(1)}s</span>
              </div>
            `;
          }
          const progUi = renderScoreProgressHtml(r.score, r.prevBestScore, okCls, Boolean(r.hasProgressAccount));
          improvePillHtml = progUi.pillHtml;
          barHtml = progUi.barHtml;
        } else if (gm === "kombo") {
          const qp = Number(r.quizPoints || 0);
          const rp = Number(r.racePoints || 0);
          const qpCls = qp < 0 ? "is-minus" : "is-pos";
          scoreBadgeHtml = `
            <div class="ft-score-badge ${r.score < 0 ? "is-neg" : tierCls}">
              <span class="ft-score-num">${signedPoints(r.score)}</span>
              <span class="ft-score-max">p</span>
            </div>
          `;
          breakdownHtml = `
            <div class="kombo-breakdown">
              <span class="kombo-chip">🏎 Skriverace: +${rp} p (${r.raceWpm || 0} WPM • ${r.raceAccuracy ?? 100}%)</span>
              <span class="kombo-chip ${qpCls}">🧠 Svar (KI ${r.aiScore ?? 0}/1000): ${signedPoints(qp)} p</span>
            </div>
          `;
          const progUi = renderScoreProgressHtml(r.aiScore || 0, r.prevBestScore, scoreTierClass(r.aiScore || 0), Boolean(r.hasProgressAccount));
          improvePillHtml = progUi.pillHtml;
          barHtml = progUi.barHtml;
        } else {
          scoreBadgeHtml = `
            <div class="ft-score-badge ${tierCls}">
              <span class="ft-score-num">${r.score}</span>
              <span class="ft-score-max">/ 1000</span>
            </div>
          `;
          const progUi = renderScoreProgressHtml(r.score, r.prevBestScore, tierCls, Boolean(r.hasProgressAccount));
          improvePillHtml = progUi.pillHtml;
          barHtml = progUi.barHtml;
        }

        const strengthsHtml = (r.strengths && r.strengths.length)
          ? `<div class="ft-tags-row">${r.strengths.map((s) => `<span class="ft-tag is-pos">+ ${esc(s)}</span>`).join("")}</div>`
          : "";
        const errorsHtml = (r.errors && r.errors.length)
          ? `<div class="ft-tags-row">${r.errors.map((err) => `<span class="ft-tag is-err">✕ ${esc(err)}</span>`).join("")}</div>`
          : "";
        const missingHtml = (r.missing && r.missing.length)
          ? `<div class="ft-tags-row">${r.missing.map((m) => `<span class="ft-tag is-miss">- ${esc(m)}</span>`).join("")}</div>`
          : "";

        const answerDetailsHtml = gm === "typeracer"
          ? ""
          : (q.type === "flervalg"
            ? `<div class="mc-player-choice-line">${r.choiceText ? `Valgte: <strong>${esc(r.choiceText)}</strong>` : "<span class='qz-muted'>Ingen svar valgt</span>"}</div>`
            : (q.type === "c_prog"
              ? `
                <details class="ft-answer-details" ${isMe ? "open" : ""}>
                  <summary>Besvarelse (${countLines(r.answer)} linjer)</summary>
                  ${r.answer ? `<pre class="ft-code-block is-compact"><code>${esc(r.answer)}</code></pre>` : "<div class='ft-answer-body'><span class='qz-muted'>Ingen besvarelse levert.</span></div>"}
                </details>
              `
              : `
                <details class="ft-answer-details" ${isMe ? "open" : ""}>
                  <summary>Besvarelse (${countWords(r.answer)} ord)</summary>
                  <div class="ft-answer-body">${r.answer ? esc(r.answer) : "<span class='qz-muted'>Ingen besvarelse levert.</span>"}</div>
                </details>
              `));

        return `
          <div class="ft-result-card ${isMe ? "is-me" : ""}">
            <div class="ft-result-head">
              <div class="ft-result-player">
                ${results.length > 1 ? `<span class="ft-result-rank">${idx + 1}.</span>` : ""}
                <span class="qz-score-dot" style="background:${esc(r.color || "#38bdf8")};"></span>
                <strong>${esc(r.name)}${isMe && results.length > 1 ? " (Deg)" : ""}</strong>
                <span class="ft-ready-badge ${isReady ? "" : "hidden"}" data-ft-player-ready="${esc(r.playerId)}">Klar</span>
              </div>
              ${scoreBadgeHtml}
            </div>

            ${breakdownHtml}
            ${improvePillHtml}
            ${barHtml}
            ${r.feedback ? `<p class="ft-feedback-text">${esc(r.feedback)}</p>` : ""}
            ${strengthsHtml}
            ${errorsHtml}
            ${missingHtml}
            ${answerDetailsHtml}
          </div>
        `;
      }).join("");

      const kpHtml = (q.keyPoints && q.keyPoints.length)
        ? `<ul class="ft-kp-list">${q.keyPoints.map((kp) => `<li>${esc(kp)}</li>`).join("")}</ul>`
        : "";

      const isLongMc = (q.options || []).some((o) => String(o || "").length > 48);
      const isCodeMc = Boolean(q.code);
      const revealGridCls = `${isLongMc ? " is-stacked" : ""}${isCodeMc ? " is-code-mc" : ""}`;

      const mcRevealGridHtml = (q.type === "flervalg" && Array.isArray(q.options) && q.options.length)
        ? `
          <div class="mc-options-grid is-reveal${revealGridCls}">
            ${q.options.map((opt, idx) => {
              const isCorrectOpt = idx === q.correctIndex;
              const isMyPick = idx === g.myChoice;
              let cls = "is-dimmed";
              let tag = "";
              if (isCorrectOpt) {
                cls = "is-correct";
                tag = isMyPick ? "✓ Riktig (Ditt valg)" : "✓ Riktig svar";
              } else if (isMyPick) {
                cls = "is-wrong";
                tag = "✕ Ditt valg";
              }
              const key = MC_LETTERS[idx] || String(idx + 1);
              return `
                <div class="mc-option-btn ${cls}">
                  <span class="mc-opt-key">${key}</span>
                  <span class="mc-opt-label">${esc(opt)}</span>
                  ${tag ? `<span class="mc-opt-tag">${esc(tag)}</span>` : ""}
                </div>
              `;
            }).join("")}
          </div>
        `
        : "";

      const revealPromptHtml = (q.prompt || q.code || q.graph)
        ? `
          <div class="ft-prompt-box">
            <div class="ft-prompt-source">${esc(q.source || "")}</div>
            <h2 class="ft-prompt-text">${esc(q.prompt || "")}</h2>
            ${renderCodeBlock(q.code)}
            ${renderGraphDiagram(q.graph, { showSolution: true })}
          </div>
        `
        : "";

      const hasFasit = Boolean(q.modelAnswer || (q.keyPoints && q.keyPoints.length));
      const fasitHtml = hasFasit
        ? `
          <div class="qz-fasit-box is-solution">
            <div class="qz-fasit-title">${gm === "typeracer" ? "Husk dette fra pensum" : "Løsningsforslag"}${q.source ? ` &bull; ${esc(q.source)}` : ""}</div>
            ${q.modelAnswer
              ? (q.type === "c_prog"
                ? `<pre class="ft-code-block"><code>${esc(q.modelAnswer)}</code></pre>`
                : `<p class="qz-fasit-text">${esc(q.modelAnswer)}</p>`)
              : ""}
            ${kpHtml}
          </div>
        `
        : "";

      const readyBtnClass = myReady ? "qz-ghost-btn is-ready" : "qz-primary-btn";
      const readyBtnLabel = myReady
        ? "Klar (venter på andre)"
        : (isLastRound ? "Klar til sluttresultat" : "Klar til neste runde");

      const showRetryAiBanner = Boolean(g.canRetryAi && (isHost || players.length <= 1));
      const fallbackBannerHtml = showRetryAiBanner
        ? `
          <div class="ft-fallback-banner">
            <span>KI-tjenesten var midlertidig opptatt – lokal vurdering ble brukt.</span>
            <button type="button" class="qz-ghost-btn ft-retry-ai-btn" id="btnFtRetryAi">Prøv KI-vurdering på nytt</button>
          </div>
        `
        : "";

      container.innerHTML = `
        <div class="qz-stage-card ft-stage">
          <div class="ft-top-meta">
            <div class="ft-meta-line">
              <span class="ft-round-label">${formatRoundLabel(g)}</span>
              <span class="ft-sep">&bull;</span>
              <span>${esc(q.categoryName || q.category || "")}</span>
              ${droftingBadgeHtml}
            </div>
            <span class="qz-muted">${esc(g.graderLabel || "Vurdering")}</span>
          </div>

          ${fallbackBannerHtml}
          ${revealPromptHtml}
          ${mcRevealGridHtml}

          <div class="ft-results-list">${cardsHtml}</div>

          ${fasitHtml}

          <div class="ft-reveal-footer">
            ${players.length > 1 ? `<span class="qz-muted" data-ft-ready-count>${readySet.size} / ${players.length} klar</span>` : `<span></span>`}
            <div class="ft-ready-controls">
              ${isHost && g.totalRounds === 0 ? `<button type="button" class="qz-ghost-btn" id="btnFtFinishInfinite">Avslutt og se resultat</button>` : ""}
              ${isHost && players.length > 1 ? `<button type="button" class="qz-ghost-btn" id="btnFtForceNext">Hopp over venting</button>` : ""}
              <button type="button" class="${readyBtnClass}" data-ft-ready-btn>${readyBtnLabel}</button>
            </div>
          </div>
        </div>
      `;

      container.querySelector("#btnFtRetryAi")?.addEventListener("click", (e) => {
        const btn = e.currentTarget;
        if (btn) {
          btn.disabled = true;
          btn.textContent = "Prøver KI...";
        }
        sendAction("retry_grading", {});
      });
      container.querySelectorAll("[data-ft-ready-btn]").forEach((btn) => {
        btn.addEventListener("click", () => sendAction("ready_next", {}));
      });
      container.querySelector("#btnFtFinishInfinite")?.addEventListener("click", () => {
        sendAction("finish_game", {});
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
    trKey = null;
    trWords = [];
    trWordStarts = [];
    trTotalChars = 0;
    trWordIndex = 0;
    trPrevInput = "";
    trTotalKeys = 0;
    trMistakeKeys = 0;
    trFinished = false;
    activeMcCtx = null;
  }

  window.renderStudereGraph = renderGraphDiagram;
  window.FritekstMode = { render, reset };
})();
