/*
 * views.js — renders state handed to it. No arithmetic about what numbers mean,
 * no networking.
 *
 * Invariants
 *  - Every string from outside (token symbols, pair names, addresses) goes
 *    through escapeHtml before entering the page — an airdropped token can
 *    name itself anything, including markup.
 *  - Unknown values render as muted "n/a", never as 0 or blank.
 *  - Links are only built from strings that pass the base58 check.
 */
"use strict";

// ---- Formatting helpers (presentation only) ---------------------------------

/** Escape text for safe insertion into HTML. */
function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/** Muted "n/a" marker for unknown values. */
const NA = '<span class="na">n/a</span>';

// Plain-text formatters (used by the HTML views AND the canvas PnL card).
// Unknown values come back as "n/a"; the HTML wrappers below style it muted.

/** Token amount as plain text: big numbers get 2 decimals, small ones 6 significant digits. */
function plainAmount(n) {
  if (n === null || n === undefined) return "n/a";
  const opts = Math.abs(n) >= 1000 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 6 };
  return n.toLocaleString("en-US", opts);
}

/** Price as plain text: 5 significant digits, works for tiny meme-coin prices. */
function plainPrice(n) {
  if (n === null || n === undefined) return "n/a";
  return n.toLocaleString("en-US", { maximumSignificantDigits: 5 });
}

/** USD as plain text with cents; tiny non-zero values shown as <$0.01. */
function plainUsd(n, signed = false) {
  if (n === null || n === undefined) return "n/a";
  if (n !== 0 && Math.abs(n) < 0.01) return (n < 0 ? "−" : "") + "<$0.01";
  const s = "$" + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n < 0) return "−" + s;
  return signed && n > 0 ? "+" + s : s;
}

/** Hours as plain text. */
function plainHours(h) {
  if (h === null || h === undefined) return "n/a";
  return h.toLocaleString("en-US", { maximumFractionDigits: h < 10 ? 2 : 1 }) + " h";
}

/** Local date (no time) from unix seconds, plain text. */
function plainDate(sec) {
  if (sec === null || sec === undefined) return "n/a";
  return new Date(sec * 1000).toLocaleDateString(undefined, { dateStyle: "medium" });
}

/** HTML wrappers: same text, but unknown renders as muted "n/a". */
function fmtAmount(n) { return n === null || n === undefined ? NA : plainAmount(n); }
function fmtPrice(n) { return n === null || n === undefined ? NA : plainPrice(n); }
function fmtUsd(n, signed = false) { return n === null || n === undefined ? NA : plainUsd(n, signed); }
function fmtHours(h) { return h === null || h === undefined ? NA : plainHours(h); }

/** Local date-time from unix seconds. */
function fmtTime(sec) {
  if (sec === null || sec === undefined) return NA;
  return new Date(sec * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** Shorten an address for display: abcd…wxyz. */
function shortAddr(a) {
  return a && a.length > 10 ? a.slice(0, 4) + "…" + a.slice(-4) : (a || "");
}

/** A link to an explorer page, or plain text if the id isn't a valid base58 string. */
function explorerLink(base, id, label, sigLength = false) {
  if (!LoCore.isBase58(id, 32, sigLength ? 90 : 44)) return NA;
  return `<a href="${escapeHtml(base + id)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`;
}

/** One amount cell: asset amount large, USD small beneath with its price-time tag. */
function amountCell(label, a, note = "") {
  const usd = a.usd === null || a.usd === undefined ? `USD ${NA}` : `${fmtUsd(a.usd)} <span class="when">${escapeHtml(a.when)}</span>`;
  return `<div class="amt">
    <div class="amt-label">${escapeHtml(label)}${note ? ` <span class="when">${escapeHtml(note)}</span>` : ""}</div>
    <div class="amt-main">${fmtAmount(a.amount)} <span class="tok">${escapeHtml(a.token)}</span></div>
    <div class="amt-usd">${usd}</div>
  </div>`;
}

// ---- Pool section -------------------------------------------------------------

/** Header for one pool: pair (stablecoin last), bin step, fee, link to Meteora. */
function renderPoolHeader(pool, pair, orderCount) {
  const poolLink = explorerLink(LO_CONFIG.poolPage, pool.pool_address, "open pool on Meteora ↗");
  return `<div class="pool-head">
    <h2>${escapeHtml(pair.base)}/${escapeHtml(pair.quote)}</h2>
    <span class="pill">bin step ${escapeHtml(pool.bin_step)}</span>
    <span class="pill">fee ${escapeHtml(pool.base_fee)}%</span>
    <span class="muted">${orderCount} closed order${orderCount === 1 ? "" : "s"}</span>
    <span class="spacer"></span>${poolLink}
  </div>`;
}

// ---- Order card ----------------------------------------------------------------

/** Full card for one closed order model (from LoCore.buildOrderModel). */
function renderOrderCard(m, highlight) {
  const pnlClass = m.pnlUsd === null ? "" : (m.pnlUsd >= 0 ? "pos" : "neg");
  const rangeTxt = m.range
    ? `${fmtPrice(m.range.low)} – ${fmtPrice(m.range.high)} <span class="muted">${escapeHtml(m.pair.quote)} per ${escapeHtml(m.pair.base)}</span>`
    : NA;
  const bonusTxt = m.bonus.length
    ? m.bonus.map(b => `${fmtAmount(b.amount)} <span class="tok">${escapeHtml(b.token)}</span>`).join(" + ")
      + `<div class="amt-usd">${fmtUsd(m.bonusUsd)} <span class="when">at close · already inside “received”</span></div>`
    : `0<div class="amt-usd"><span class="when">no bonus paid</span></div>`;
  const apiNote = m.apiDiffers
    ? `<div class="note">Meteora's own figure says ${fmtUsd(m.apiPnlUsd, true)}. It adds the bonus on top of the withdrawal, which already contains it (checked on-chain), so this page uses withdrawal − deposit.</div>`
    : "";

  return `<article class="card ${m.isAsk ? "ask" : "bid"}${highlight ? " highlight" : ""}" data-order="${escapeHtml(m.address)}">
    <header class="card-head">
      <span class="side">${escapeHtml(m.sideLabel)}</span>
      <span class="pill fill">${m.filledPctKnown ? m.filledPct.toFixed(m.filledPct % 1 ? 1 : 0) + "% filled" : "fill n/a"}</span>
      <span class="pill">${fmtHours(m.hours)} <span class="when">open → closed</span></span>
      <span class="spacer"></span>
      <span class="muted mono">${explorerLink(LO_CONFIG.explorerAccount, m.address, shortAddr(m.address))}</span>
    </header>

    <div class="range">Range: ${rangeTxt} · ${m.nBins ?? NA} bins</div>
    <div class="fillbar" role="img" aria-label="${m.filledPct}% filled"><span style="width:${m.filledPct}%"></span></div>

    <div class="amts">
      ${amountCell("Deposited", m.deposit)}
      ${amountCell("Filled (input)", m.filled)}
      ${amountCell("Returned unfilled", m.returnedInput)}
      ${amountCell("Received", m.received, "incl. bonus")}
      <div class="amt"><div class="amt-label">Bonus fees</div><div class="amt-main">${bonusTxt}</div></div>
      ${amountCell("Expected if 100% filled", m.expected)}
    </div>

    <div class="pnl ${pnlClass}">Result: <b>${fmtUsd(m.pnlUsd, true)}</b>
      <span class="muted">· ${m.pnlSol === null ? NA : (m.pnlSol >= 0 ? "+" : "−") + fmtAmount(Math.abs(m.pnlSol)) + " SOL"}</span>
      <span class="when">withdrawal (at close prices) − deposit (at placement prices)</span>
    </div>
    ${apiNote}

    <footer class="card-foot">
      <span>Opened ${fmtTime(m.openedAt)} · ${explorerLink(LO_CONFIG.explorerTx, m.openSig, "tx ↗", true)}</span>
      <span>Closed ${fmtTime(m.closedAt)} · ${explorerLink(LO_CONFIG.explorerTx, m.closeSig, "tx ↗", true)}</span>
      <span class="spacer"></span>
      <button type="button" class="btn pnl-open" data-order="${escapeHtml(m.address)}">PnL card</button>
      <button type="button" class="btn sim-toggle" data-order="${escapeHtml(m.address)}">▶ Simulate fill</button>
    </footer>
    <div class="sim-slot"></div>
  </article>`;
}

// ---- Fill animation --------------------------------------------------------------

/**
 * FillAnimationView — draws the order's bins and plays the ILLUSTRATIVE fill.
 * Owns its own animation state (playing, progress, frame id): a class because
 * it has a lifecycle (mount → play/pause/seek → destroy).
 */
class FillAnimationView {
  /**
   * @param {HTMLElement} slot  where to draw
   * @param {object} m          order model
   * @param {object} opts       { durationMs, reducedMotion }
   */
  constructor(slot, m, opts) {
    this.slot = slot;
    this.m = m;
    this.durationMs = opts.durationMs;
    this.reducedMotion = opts.reducedMotion;
    this.t = 0;
    this.playing = false;
    this.frame = null;
    this.lastTs = null;
    this.n = Math.min(Math.max(m.nBins || 1, 1), 200);
    this.mount();
  }

  /** Build the DOM once; later frames only change bar heights and labels. */
  mount() {
    const m = this.m;
    const bins = Array.from({ length: this.n }, () => '<div class="bin"><span class="bin-out"></span></div>').join("");
    this.slot.innerHTML = `<div class="sim">
      <div class="sim-legend">
        <span><i class="sw sw-in"></i>${escapeHtml(m.inputToken)} waiting</span>
        <span><i class="sw sw-out"></i>swapped to ${escapeHtml(m.outputToken)}</span>
        <span class="spacer"></span>
        <span class="sim-badge">Illustrative — not a replay</span>
      </div>
      <div class="sim-bins">${bins}<div class="sim-marker"></div></div>
      <div class="sim-axis"><span>${fmtPrice(m.range && m.range.low)}</span><span class="muted">${escapeHtml(m.pair.quote)} per ${escapeHtml(m.pair.base)}</span><span>${fmtPrice(m.range && m.range.high)}</span></div>
      <div class="sim-controls">
        <button type="button" class="btn sim-play">▶ Play</button>
        <input type="range" class="sim-scrub" min="0" max="1000" value="0" aria-label="Simulation progress">
        <span class="sim-clock mono"></span>
      </div>
      <p class="sim-help">Meteora's API reports only final totals, not when each bin filled. This assumes the deposit was spread evenly across the ${this.n} bins, fills from the side the price approached from (${m.isAsk ? "lowest bin up — price rising" : "highest bin down — price falling"}), at a steady pace across the order's real lifetime, ending at the real ${m.filledPct.toFixed(1)}% filled.</p>
    </div>`;
    this.binEls = Array.from(this.slot.querySelectorAll(".bin-out"));
    this.markerEl = this.slot.querySelector(".sim-marker");
    this.playBtn = this.slot.querySelector(".sim-play");
    this.scrub = this.slot.querySelector(".sim-scrub");
    this.clock = this.slot.querySelector(".sim-clock");
    this.playBtn.addEventListener("click", () => this.playing ? this.pause() : this.play());
    this.scrub.addEventListener("input", () => { this.pause(); this.seek(this.scrub.value / 1000); });
    // Reduced motion: no autoplay; show the final state straight away.
    this.seek(this.reducedMotion ? 1 : 0);
    if (!this.reducedMotion) this.play();
  }

  /** Draw the state at progress t (0..1). */
  seek(t) {
    this.t = Math.min(1, Math.max(0, t));
    const m = this.m;
    let fills = LoCore.binFillsAt(this.n, m.filledPct, m.isAsk, this.t);
    if (m.pair.invert) fills = fills.slice().reverse(); // display order: low display price on the left
    fills.forEach((f, i) => { this.binEls[i].style.height = (f * 100).toFixed(1) + "%"; });

    // Marker sits on the bin currently filling (or the last filled one).
    let active = -1;
    fills.forEach((f, i) => { if (f > 0 && f < 1) active = i; });
    if (active < 0) {
      const filled = fills.map((f, i) => f >= 1 ? i : -1).filter(i => i >= 0);
      if (filled.length) active = (m.isAsk !== m.pair.invert) ? filled[filled.length - 1] : filled[0];
    }
    this.markerEl.style.display = active < 0 ? "none" : "block";
    if (active >= 0) this.markerEl.style.left = ((active + 0.5) / this.n * 100) + "%";

    this.scrub.value = Math.round(this.t * 1000);
    const elapsedH = m.hours === null ? null : m.hours * this.t;
    const simTime = m.openedAt === null || m.closedAt === null ? null : m.openedAt + (m.closedAt - m.openedAt) * this.t;
    this.clock.innerHTML = `${fmtTime(simTime)} · +${fmtHours(elapsedH)} · ${(m.filledPct * this.t).toFixed(1)}% filled`;
  }

  /** Start or resume playback from the current position (restart if at the end). */
  play() {
    if (this.t >= 1) this.seek(0);
    this.playing = true;
    this.playBtn.textContent = "❚❚ Pause";
    this.lastTs = null;
    const step = ts => {
      if (!this.playing) return;
      if (this.lastTs !== null) this.seek(this.t + (ts - this.lastTs) / this.durationMs);
      this.lastTs = ts;
      if (this.t >= 1) { this.pause(); return; }
      this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  /** Stop playback, keeping the current position. */
  pause() {
    this.playing = false;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.playBtn.textContent = this.t >= 1 ? "↺ Replay" : "▶ Play";
  }

  /** Stop and remove from the page. */
  destroy() {
    this.pause();
    this.slot.innerHTML = "";
  }
}

if (typeof module !== "undefined") module.exports = { escapeHtml, fmtAmount, fmtUsd, fmtPrice, fmtHours, plainAmount, plainUsd, plainPrice, plainHours, plainDate, renderOrderCard, renderPoolHeader };
