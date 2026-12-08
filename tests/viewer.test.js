/*
 * viewer.test.js — node:test suite for the pure layers (core, client, card HTML).
 * Run:  node --test tests/*.test.js
 * Fixtures are REAL Meteora API replies captured 2026-12-08 (see README).
 * Expected numbers are derived by hand in the comments, not copied from the code.
 */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const { LO_CONFIG } = require("../src/config.js");
const LoCore = require("../src/core.js");
const { MeteoraClient } = require("../src/meteora-client.js");
// views.js expects browser globals; provide them before loading.
globalThis.LO_CONFIG = LO_CONFIG;
globalThis.LoCore = LoCore;
const views = require("../src/views.js");

const fixture = require(path.join(__dirname, "fixtures/closed_orders_pool_2026-12-08.json"));
const byAddr = p => fixture.data.find(o => o.limit_order_address.startsWith(p));
const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} ≉ ${b}`);

// ---- core: bins -------------------------------------------------------------

test("binCount: real order spans 50 bins (ln(1.7882/1.2102)/ln(1.008) ≈ 49 steps)", () => {
  const o = byAddr("E3v1");
  assert.equal(LoCore.binCount(o.lower_pool_price, o.upper_pool_price, fixture.pool.bin_step), 50);
});

test("binCount: bad inputs are null (unknown), not 0", () => {
  assert.equal(LoCore.binCount(0, 1, 80), null);
  assert.equal(LoCore.binCount(2, 1, 80), null);
  assert.equal(LoCore.binCount(1, 2, null), null);
  assert.equal(LoCore.binCount(1, 1, 80), 1);
});

test("binFillsAt: ask fills from the lowest bin, bid from the highest", () => {
  // 4 bins, 50% filled, full progress -> 2 bins' worth
  assert.deepEqual(LoCore.binFillsAt(4, 50, true, 1), [1, 1, 0, 0]);
  assert.deepEqual(LoCore.binFillsAt(4, 50, false, 1), [0, 0, 1, 1]);
});

test("binFillsAt: partial bin and progress scaling", () => {
  // 4 bins, 100% filled, t=0.375 -> 1.5 bins
  assert.deepEqual(LoCore.binFillsAt(4, 100, true, 0.375), [1, 0.5, 0, 0]);
  assert.deepEqual(LoCore.binFillsAt(4, 0, true, 1), [0, 0, 0, 0]);
  assert.deepEqual(LoCore.binFillsAt(3, 100, true, 7), [1, 1, 1]); // t clamped
});

// ---- core: time & pair ---------------------------------------------------------

test("durationHours: real order 1794955895 -> 1795098888 = 142993 s = 39.7203 h", () => {
  const o = byAddr("E3v1");
  close(LoCore.durationHours(o.opened_at, o.last_closed_at), 142993 / 3600);
  assert.equal(LoCore.durationHours(10, 5), null);
  assert.equal(LoCore.durationHours(null, 5), null);
});

test("displayPair: stablecoin last; inverted when X is the stablecoin; raw when none", () => {
  const S = LO_CONFIG.stableMints;
  const usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  assert.deepEqual(LoCore.displayPair({ token_x: "USDC", token_x_mint: usdc, token_y: "SOL", token_y_mint: "So1" }, S),
    { base: "SOL", quote: "USDC", invert: true });
  assert.deepEqual(LoCore.displayPair({ token_x: "SOL", token_x_mint: "So1", token_y: "USDC", token_y_mint: usdc }, S),
    { base: "SOL", quote: "USDC", invert: false });
  assert.deepEqual(LoCore.displayPair(fixture.pool, S), { base: "BTC", quote: "SOL", invert: false });
  // A fake "USDC" with the wrong mint is NOT a stablecoin (identity by address).
  assert.equal(LoCore.displayPair({ token_x: "USDC", token_x_mint: "fake", token_y: "SOL", token_y_mint: "So1" }, S).invert, false);
});

test("toDisplayPrice: inversion and unknowns", () => {
  assert.equal(LoCore.toDisplayPrice(4, true), 0.25);
  assert.equal(LoCore.toDisplayPrice(4, false), 4);
  assert.equal(LoCore.toDisplayPrice(0, true), null);
});

// ---- core: order model on real data ----------------------------------------------

test("buildOrderModel: fully filled bid — profit = withdrawal − deposit (bonus already inside)", () => {
  const m = LoCore.buildOrderModel(byAddr("E3v1"), fixture.pool, LO_CONFIG);
  assert.equal(m.sideLabel, "Buy BTC with SOL");
  assert.equal(m.filledPct, 100);
  // 73.42028143914435 − 73.82457237170784 = −0.40429093256349
  close(m.pnlUsd, 73.42028143914435 - 73.82457237170784);
  // API says +0.18856 (adds bonus 0.59285 again) -> flagged
  assert.equal(m.apiDiffers, true);
  // received 68982.701008 BTC = expected 68425.679061 + bonus 557.021946 (±1e-6)
  close(m.received.amount, m.expected.amount + m.bonus[0].amount, 1e-9);
  // USD of received at close price = withdrawal_x_usd
  close(m.received.usd, 73.42028143914435);
  assert.equal(m.deposit.amount, 1);
  close(m.deposit.usd, 73.82457237170784);
});

test("buildOrderModel: partly filled ask — amounts add up, USD priced per side", () => {
  const o = byAddr("6P8f");
  const m = LoCore.buildOrderModel(o, fixture.pool, LO_CONFIG);
  assert.equal(m.sideLabel, "Sell BTC for SOL");
  close(m.filledPct, 47.807894721383995);
  // filled 173593.880777 + returned 189513.262486 = deposit 363107.143263
  close(m.filled.amount + m.returnedInput.amount, m.deposit.amount, 1e-9);
  // filled USD at placement price = 173593.880777 × (639.2093410020352 / 363107.143263)
  close(m.filled.usd, 173593.880777 * 639.2093410020352 / 363107.143263);
  close(m.returnedInput.usd, 299.2931515409556);
  close(m.pnlUsd, 1092.4538709769954 - 639.2093410020352);
  close(m.pnlSol, 17.839916840328065 - 9.008581114296554);
  assert.equal(m.nBins, 50);
});

test("buildOrderModel: never-filled order — no output price, USD stays unknown not 0", () => {
  const m = LoCore.buildOrderModel(byAddr("85F7"), fixture.pool, LO_CONFIG);
  assert.equal(m.filledPct, 0);
  assert.equal(m.received.amount, 0);
  assert.equal(m.expected.usd, null); // no BTC was withdrawn -> BTC close price unknown
  assert.equal(m.bonus.length, 0);
});

test("buildOrderModel: inverted pool shows range in quote-per-base, low < high", () => {
  const usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const pool = { ...fixture.pool, token_x: "USDC", token_x_mint: usdc, token_y: "SOL", token_y_mint: "So1" };
  const m = LoCore.buildOrderModel({ ...byAddr("E3v1"), lower_pool_price: 0.005, upper_pool_price: 0.008 }, pool, LO_CONFIG);
  assert.equal(m.range.low, 125);  // 1/0.008
  assert.equal(m.range.high, 200); // 1/0.005
});

test("isBase58 rejects junk and markup", () => {
  assert.equal(LoCore.isBase58("kBDDVHnNF3rnm6GFKE3t6bRgXkuW7sBC4E74VFVVnwZ"), true);
  assert.equal(LoCore.isBase58("0OIl" + "a".repeat(40)), false);
  assert.equal(LoCore.isBase58("<script>"), false);
});

// ---- client --------------------------------------------------------------------------

/** Fake fetch answering from a map of path -> list of {status, body, headers}. */
function fakeFetch(routes, calls) {
  return async url => {
    const p = url.replace(LO_CONFIG.apiBase, "");
    calls && calls.push(p);
    const q = routes[p];
    if (!q || !q.length) throw new Error("no route " + p);
    const r = q.length > 1 ? q.shift() : q[0];
    if (r.throw) throw new Error(r.throw);
    return { status: r.status || 200, ok: (r.status || 200) < 400, headers: { get: k => (r.headers || {})[k] }, json: async () => r.body };
  };
}
const cfg = { ...LO_CONFIG, pageSize: 2 };
const W = "kBDDVHnNF3rnm6GFKE3t6bRgXkuW7sBC4E74VFVVnwZ";

test("client: follows pagination across pages", async () => {
  const base = `/wallets/${W}/limit_orders/closed/pools`;
  const pool = { pool_address: "P1" };
  const routes = {
    [`${base}?page=1&page_size=2`]: [{ body: { data: [{ pool }, { pool }], pages: 2 } }],
    [`${base}?page=2&page_size=2`]: [{ body: { data: [{ pool }], pages: 2 } }],
  };
  const c = new MeteoraClient({ config: cfg, fetchImpl: fakeFetch(routes) });
  const r = await c.getClosedPools(W);
  assert.equal(r.ok, true);
  assert.equal(r.pools.length, 3);
});

test("client: 429 is retried with Retry-After, then succeeds", async () => {
  const p = `/wallets/${W}/limit_orders/closed/pools?page=1&page_size=2`;
  const waits = [];
  const routes = { [p]: [{ status: 429, headers: { "retry-after": "2" } }, { body: { data: [], pages: 0 } }] };
  const c = new MeteoraClient({ config: cfg, fetchImpl: fakeFetch(routes), sleep: async ms => waits.push(ms) });
  const r = await c.getClosedPools(W);
  assert.equal(r.ok, true);
  assert.deepEqual(waits, [2000]);
});

test("client: persistent 429 reports rate limiting, never 'no orders'", async () => {
  const p = `/wallets/${W}/limit_orders/closed/pools?page=1&page_size=2`;
  const c = new MeteoraClient({ config: cfg, fetchImpl: fakeFetch({ [p]: [{ status: 429 }] }), sleep: async () => {} });
  const r = await c.getClosedPools(W);
  assert.equal(r.ok, false);
  assert.match(r.error, /429/);
});

test("client: network error and odd reply shape fail soft with a message", async () => {
  const p = `/wallets/${W}/limit_orders/closed/pools?page=1&page_size=2`;
  let c = new MeteoraClient({ config: cfg, fetchImpl: fakeFetch({ [p]: [{ throw: "offline" }] }) });
  let r = await c.getClosedPools(W);
  assert.equal(r.ok, false); assert.match(r.error, /offline/);
  c = new MeteoraClient({ config: cfg, fetchImpl: fakeFetch({ [p]: [{ body: { items: [] } }] }) });
  r = await c.getClosedPools(W);
  assert.equal(r.ok, false); assert.match(r.error, /Unexpected/);
});

test("client: getAllClosed groups orders with their pool header (real fixture)", async () => {
  const P = fixture.pool.pool_address;
  const routes = {
    [`/wallets/${W}/limit_orders/closed/pools?page=1&page_size=100`]: [{ body: { data: [{ pool: fixture.pool }], pages: 1 } }],
    [`/wallets/${W}/limit_orders/closed/pools/${P}?page=1&page_size=100`]: [{ body: fixture }],
  };
  const c = new MeteoraClient({ config: LO_CONFIG, fetchImpl: fakeFetch(routes) });
  const r = await c.getAllClosed(W);
  assert.equal(r.ok, true);
  assert.equal(r.groups[0].orders.length, 6);
  assert.equal(r.groups[0].pool.pair_name, "BTC-SOL");
});

// ---- views: escaping -------------------------------------------------------------------

test("card HTML escapes a hostile token symbol everywhere it appears", () => {
  const evil = '<img src=x onerror=alert(1)>';
  const pool = { ...fixture.pool, token_x: evil };
  const o = { ...byAddr("6P8f"), input_token: evil };
  const html = views.renderOrderCard(LoCore.buildOrderModel(o, pool, LO_CONFIG), false)
    + views.renderPoolHeader(pool, LoCore.displayPair(pool, LO_CONFIG.stableMints), 1);
  assert.equal(html.includes("<img"), false);
  assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"));
});

test("card HTML shows unknown USD as n/a, not $0.00", () => {
  const html = views.renderOrderCard(LoCore.buildOrderModel(byAddr("85F7"), fixture.pool, LO_CONFIG), false);
  assert.match(html, /Expected if 100% filled[\s\S]*?USD <span class="na">n\/a<\/span>/);
});
