/*
 * pnl-card.test.js — node:test suite for the PnL card's pure parts:
 * card numbers, headline switch, hide-amounts, row spacing maths, post text, X link, file name.
 * Run:  node --test tests/*.test.js
 * Drawing on the canvas and the popup are NOT tested here (need a browser).
 */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const { LO_CONFIG } = require("../src/config.js");
const LoCore = require("../src/core.js");
const { ShareActions } = require("../src/share.js");

const fixture = require(path.join(__dirname, "fixtures/closed_orders_pool_2026-12-08.json"));
const byAddr = p => fixture.data.find(o => o.limit_order_address.startsWith(p));
const model = p => LoCore.buildOrderModel(byAddr(p), fixture.pool, LO_CONFIG);
const close = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);

// ---- percentages -----------------------------------------------------------------

test("pctChange: delta over base, unknown or non-positive base is null", () => {
  assert.equal(LoCore.pctChange(50, 200), 25);
  assert.equal(LoCore.pctChange(-50, 200), -25);
  assert.equal(LoCore.pctChange(1, 0), null);
  assert.equal(LoCore.pctChange(null, 10), null);
});

// ---- card model on a real order --------------------------------------------------

test("buildPnlCardModel: 6P8f USD % = pnlUsd / deposit USD, SOL % = pnlSol / deposit SOL", () => {
  const m = model("6P8f");
  const raw = byAddr("6P8f");
  const card = LoCore.buildPnlCardModel(m, { headline: "usd" });
  // Independent expectations from the raw row and model figures
  close(card.main.pct, (m.pnlUsd / m.deposit.usd) * 100, 1e-9);
  close(card.other.pct, (m.pnlSol / Number(raw.total_deposit_sol)) * 100, 1e-9);
  close(card.main.pct, 70.9, 0.05);   // hand check recorded at design time
  close(card.other.pct, 98.0, 0.05);
  assert.equal(card.main.unit, "USD");
  assert.equal(card.isLoss, false);
  assert.ok(card.amounts && card.amounts.deposit.token);
});

test("buildPnlCardModel: SOL headline swaps main and other", () => {
  const m = model("6P8f");
  const u = LoCore.buildPnlCardModel(m, { headline: "usd" });
  const s = LoCore.buildPnlCardModel(m, { headline: "sol" });
  assert.equal(s.main.unit, "SOL");
  assert.equal(s.main.pct, u.other.pct);
  assert.equal(s.other.pct, u.main.pct);
});

test("buildPnlCardModel: hideAmounts drops every amount", () => {
  const card = LoCore.buildPnlCardModel(model("6P8f"), { headline: "usd", hideAmounts: true });
  assert.equal(card.amounts, null);
  assert.equal(card.hideAmounts, true);
});

test("buildPnlCardModel: negative headline % marks a loss (rose-red switch)", () => {
  const m = { ...model("6P8f"), pnlUsd: -100 };
  assert.equal(LoCore.buildPnlCardModel(m, { headline: "usd" }).isLoss, true);
});

// ---- row spacing maths -----------------------------------------------------------

test("balancedRow: three equal gaps measured on ink", () => {
  // card 1200, ink 400 wide starting 10px right of the pen, logo 200 -> gap (1200-400-200)/3 = 200
  const r = LoCore.balancedRow({ cardWidth: 1200, inkLeft: 10, inkWidth: 400, logoWidth: 200 });
  assert.equal(r.gap, 200);
  assert.equal(r.textX + 10, 200);                 // edge -> ink start
  assert.equal(r.logoX - (r.textX + 10 + 400), 200); // ink end -> logo
  assert.equal(1200 - (r.logoX + 200), 200);       // logo -> edge
});

test("balancedRow: nudge moves only the number left; logo stays", () => {
  const a = LoCore.balancedRow({ cardWidth: 1200, inkLeft: 0, inkWidth: 400, logoWidth: 200 });
  const b = LoCore.balancedRow({ cardWidth: 1200, inkLeft: 0, inkWidth: 400, logoWidth: 200, nudge: 6 });
  assert.equal(b.textX, a.textX - 6);
  assert.equal(b.logoX, a.logoX);
});

test("balancedRow: no logo -> text centred with two equal gaps", () => {
  const r = LoCore.balancedRow({ cardWidth: 1000, inkLeft: 0, inkWidth: 400, logoWidth: 0 });
  assert.equal(r.gap, 300);
  assert.equal(r.textX, 300);
});

// ---- formatting, post text, X link, file name ---------------------------------------

test("fmtPct / fmtAbs: signs and units", () => {
  assert.equal(LoCore.fmtPct(70.906), "+70.9%");
  assert.equal(LoCore.fmtPct(-3.25), "−3.3%");  // toFixed rounding of 3.25 in binary floats
  assert.equal(LoCore.fmtPct(0), "0.0%");
  assert.equal(LoCore.fmtPct(null), "n/a");
  assert.equal(LoCore.fmtAbs(453.237, "USD"), "+$453.24");
  assert.equal(LoCore.fmtAbs(-0.12345, "SOL"), "−0.1235 SOL");
  assert.equal(LoCore.fmtAbs(8.834, "SOL"), "+8.83 SOL");
  assert.equal(LoCore.fmtAbs(null, "USD"), null);
});

test("buildPostText: includes amount only when amounts are shown", () => {
  const m = model("6P8f");
  const shown = LoCore.buildPostText(LoCore.buildPnlCardModel(m, { headline: "usd" }));
  const hidden = LoCore.buildPostText(LoCore.buildPnlCardModel(m, { headline: "usd", hideAmounts: true }));
  assert.match(shown, /^Closed a limit order on Meteora: .+, \+70\.9% \(\+\$\d+\.\d\d\)/);
  assert.doesNotMatch(hidden, /\$/);
  assert.match(hidden, /\+70\.9%/);
});

test("xIntentUrl: text and link are URL-encoded", () => {
  const u = LoCore.xIntentUrl("a & b #1 +5%", "https://app.meteora.ag", LO_CONFIG);
  assert.equal(u, "https://x.com/intent/post?text=a%20%26%20b%20%231%20%2B5%25&url=https%3A%2F%2Fapp.meteora.ag");
});

test("ShareActions.fileName: only safe characters", () => {
  assert.equal(ShareActions.fileName("BTC/SOL", "6P8fAbc"), "pnl-BTC-SOL-6P8f.png");
  assert.equal(ShareActions.fileName('<img src=x>/"..', "../.."), "pnl-img-src-x-x.png");
});
