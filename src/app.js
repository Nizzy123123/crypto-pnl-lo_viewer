/*
 * app.js — wiring. Owns screen state (current load, open animation), connects
 * the client, the core model and the views. Renders nothing itself beyond
 * placing view output; computes nothing about what numbers mean.
 *
 * Invariants
 *  - Every load carries a sequence number; a slow reply for an older request
 *    is dropped instead of overwriting the newer result.
 *  - Only one animation runs at a time.
 */
"use strict";

(function () {
  // ---- Screen state --------------------------------------------------------
  const client = new MeteoraClient({ config: LO_CONFIG, fetchImpl: (...a) => fetch(...a) });
  const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let loadSeq = 0;          // stale-response guard
  let models = new Map();   // order address -> model (current results)
  let activeSim = null;     // { address, view }
  let activeCard = null;    // open PnL card popup, if any
  // Pictures for the PnL card (embedded by build.py): decoded once, shared by every popup.
  /** Decode a data URL into an Image; resolves null if missing or broken. */
  const loadImage = url => new Promise(resolve => {
    if (typeof url !== "string" || !url) return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
  const assets = typeof LO_ASSETS === "object" && LO_ASSETS ? LO_ASSETS : {};
  const imagesPromise = Promise.all([loadImage(assets.logo), loadImage(assets.background)])
    .then(([logo, background]) => ({ logo, background }));

  const $ = sel => document.querySelector(sel);
  const form = $("#lookup"), walletIn = $("#wallet"), orderIn = $("#order");
  const statusEl = $("#status"), resultsEl = $("#results"), loadBtn = $("#load");

  // ---- Status line -----------------------------------------------------------

  /** Show a status message; kind = "info" | "error" | "ok". */
  function setStatus(html, kind = "info") {
    statusEl.className = "status " + kind;
    statusEl.innerHTML = html;
  }

  // ---- Loading -----------------------------------------------------------------

  /** Validate inputs, fetch all closed orders, render them. */
  async function load(ev) {
    if (ev) ev.preventDefault();
    const wallet = walletIn.value.trim();
    const orderAddr = orderIn.value.trim();
    if (!LoCore.isBase58(wallet)) { setStatus("That wallet address doesn't look like a Solana address.", "error"); walletIn.focus(); return; }
    if (orderAddr && !LoCore.isBase58(orderAddr)) { setStatus("That limit-order address doesn't look like a Solana address.", "error"); orderIn.focus(); return; }

    const seq = ++loadSeq;
    stopSim();
    resultsEl.innerHTML = "";
    loadBtn.disabled = true;
    setStatus("Loading closed limit orders from Meteora…");
    try { history.replaceState(null, "", "#" + wallet + (orderAddr ? "-" + orderAddr : "")); } catch (e) { /* optional nicety */ }

    const r = await client.getAllClosed(wallet);
    if (seq !== loadSeq) return; // a newer load started; drop this reply
    loadBtn.disabled = false;
    if (!r.ok) { setStatus(escapeHtml(r.error), "error"); return; }

    render(r.groups, orderAddr);
  }

  /** Build models and place the pool sections and cards. */
  function render(groups, orderAddr) {
    models = new Map();
    let total = 0, shown = 0;
    const sections = [];
    for (const g of groups) {
      const pair = LoCore.displayPair(g.pool, LO_CONFIG.stableMints);
      const orders = g.orders.map(o => LoCore.buildOrderModel(o, g.pool, LO_CONFIG));
      total += orders.length;
      const visible = orderAddr ? orders.filter(m => m.address === orderAddr) : orders;
      if (!visible.length) continue;
      visible.forEach(m => models.set(m.address, m));
      shown += visible.length;
      sections.push(`<section class="pool">${renderPoolHeader(g.pool, pair, orders.length)}${visible.map(m => renderOrderCard(m, Boolean(orderAddr))).join("")}</section>`);
    }
    resultsEl.innerHTML = sections.join("");

    if (total === 0) {
      setStatus("No closed limit orders for this wallet. Cancelled orders count as open until they are closed on Meteora.", "info");
    } else if (orderAddr && shown === 0) {
      setStatus(`That order isn't among this wallet's ${total} closed orders. If it was only cancelled, it still counts as open until closed.`, "error");
    } else {
      setStatus(orderAddr ? `Showing order ${escapeHtml(shortAddr(orderAddr))}. Clear the order field to see all ${total}.`
                          : `${total} closed order${total === 1 ? "" : "s"} in ${groups.length} pool${groups.length === 1 ? "" : "s"}. USD amounts are tagged with when they were priced.`, "ok");
      if (orderAddr && shown === 1) {
        const m = models.get(orderAddr);
        startSim(m.address);
      }
    }
  }

  // ---- Animation control ------------------------------------------------------

  /** Open the fill simulation inside the order's card (closing any other). */
  function startSim(address) {
    stopSim();
    const card = resultsEl.querySelector(`article[data-order="${CSS.escape(address)}"]`);
    const m = models.get(address);
    if (!card || !m) return;
    const view = new FillAnimationView(card.querySelector(".sim-slot"), m, { durationMs: LO_CONFIG.animationMs, reducedMotion });
    card.querySelector(".sim-toggle").textContent = "✕ Hide simulation";
    activeSim = { address, view };
  }

  /** Close the running simulation, if any. */
  function stopSim() {
    if (!activeSim) return;
    activeSim.view.destroy();
    const btn = resultsEl.querySelector(`.sim-toggle[data-order="${CSS.escape(activeSim.address)}"]`);
    if (btn) btn.textContent = "▶ Simulate fill";
    activeSim = null;
  }

  // ---- Events --------------------------------------------------------------------

  form.addEventListener("submit", load);
  resultsEl.addEventListener("click", ev => {
    // PnL card button: open the popup for that order (one popup at a time).
    const pnl = ev.target.closest(".pnl-open");
    if (pnl) {
      const m = models.get(pnl.dataset.order);
      if (!m) return;
      if (activeCard && activeCard.root.isConnected) activeCard.close();
      activeCard = new PnlCardDialog(m, { config: LO_CONFIG, imagesPromise });
      return;
    }
    const btn = ev.target.closest(".sim-toggle");
    if (!btn) return;
    const addr = btn.dataset.order;
    if (activeSim && activeSim.address === addr) stopSim(); else startSim(addr);
  });

  // Restore wallet/order from the address bar (#wallet or #wallet-order) and load.
  const h = decodeURIComponent(location.hash.slice(1));
  if (h) {
    const [w, o] = h.split("-");
    if (LoCore.isBase58(w)) { walletIn.value = w; if (o) orderIn.value = o; load(); }
  }
})();
