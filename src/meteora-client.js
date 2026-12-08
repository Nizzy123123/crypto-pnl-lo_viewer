/*
 * meteora-client.js — talks to the Meteora DLMM data API. Networking only.
 *
 * Why a class: it holds collaborators (fetch, sleep, config) that tests replace.
 * Invariants
 *  - Never throws. Every method returns { ok:true, ... } or { ok:false, error }.
 *  - HTTP 429 means "slow down", not "nothing found": retry with back-off,
 *    honouring Retry-After when sent.
 *  - An unrecognised reply shape is an error, never silently "empty".
 *  - Read-only GETs; no key; nothing is sent except the wallet address in the URL.
 */
"use strict";

class MeteoraClient {
  /**
   * @param {object} opts
   * @param {object} opts.config   LO_CONFIG
   * @param {Function} opts.fetchImpl  fetch-compatible function
   * @param {Function} [opts.sleep]    ms => Promise (injected so tests don't wait)
   */
  constructor({ config, fetchImpl, sleep }) {
    this.config = config;
    this.fetchImpl = fetchImpl;
    this.sleep = sleep || (ms => new Promise(r => setTimeout(r, ms)));
  }

  // ---- Low-level request -----------------------------------------------------

  /** GET a JSON path with 429 back-off. Returns {ok, json} or {ok:false, error}. */
  async getJson(path) {
    const url = this.config.apiBase + path;
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await this.fetchImpl(url, { headers: { accept: "application/json" } });
      } catch (e) {
        return { ok: false, error: `Network error reaching Meteora API (${e && e.message || e})` };
      }
      if (res.status === 429 && attempt < this.config.maxRetries) {
        const ra = Number(res.headers && res.headers.get && res.headers.get("retry-after"));
        const wait = Number.isFinite(ra) && ra > 0 ? ra * 1000 : this.config.retryBaseMs * 2 ** attempt;
        await this.sleep(wait);
        continue;
      }
      if (res.status === 429) return { ok: false, error: "Meteora API is rate-limiting us (HTTP 429). Wait a minute and retry." };
      if (!res.ok) return { ok: false, error: `Meteora API answered HTTP ${res.status}` };
      try {
        return { ok: true, json: await res.json() };
      } catch (e) {
        return { ok: false, error: "Meteora API reply was not valid JSON" };
      }
    }
  }

  /** Fetch every page of a paginated endpoint; returns {ok, items, extra} where extra = first page minus data. */
  async getAllPages(pathNoQuery) {
    const items = [];
    let extra = null;
    for (let page = 1; ; page++) {
      const r = await this.getJson(`${pathNoQuery}?page=${page}&page_size=${this.config.pageSize}`);
      if (!r.ok) return r;
      const j = r.json;
      if (!j || !Array.isArray(j.data) || typeof j.pages !== "number") {
        return { ok: false, error: "Unexpected reply shape from Meteora API (no data/pages)" };
      }
      if (!extra) { extra = Object.assign({}, j); delete extra.data; }
      items.push(...j.data);
      if (page >= j.pages || j.data.length === 0) break;
    }
    return { ok: true, items, extra };
  }

  // ---- Endpoints -------------------------------------------------------------

  /** Pools in which the wallet has closed limit orders (each item: {pool, total_orders, ...}). */
  async getClosedPools(wallet) {
    const r = await this.getAllPages(`/wallets/${encodeURIComponent(wallet)}/limit_orders/closed/pools`);
    if (!r.ok) return r;
    if (r.items.some(it => !it || !it.pool || !it.pool.pool_address)) {
      return { ok: false, error: "Unexpected pool row shape from Meteora API" };
    }
    return { ok: true, pools: r.items };
  }

  /** Closed orders for one pool: {ok, pool, orders}. */
  async getClosedOrdersForPool(wallet, poolAddress) {
    const r = await this.getAllPages(
      `/wallets/${encodeURIComponent(wallet)}/limit_orders/closed/pools/${encodeURIComponent(poolAddress)}`);
    if (!r.ok) return r;
    if (!r.extra.pool) return { ok: false, error: "Unexpected reply: closed orders without pool header" };
    return { ok: true, pool: r.extra.pool, orders: r.items };
  }

  /**
   * Everything closed for a wallet: [{pool, orders}], newest pool first.
   * Stops at the first failing pool request and reports which one.
   */
  async getAllClosed(wallet) {
    const p = await this.getClosedPools(wallet);
    if (!p.ok) return p;
    const groups = [];
    for (const row of p.pools) {
      const o = await this.getClosedOrdersForPool(wallet, row.pool.pool_address);
      if (!o.ok) return { ok: false, error: `${o.error} (pool ${row.pool.pool_address})` };
      groups.push({ pool: o.pool, orders: o.orders });
    }
    return { ok: true, groups };
  }
}

if (typeof module !== "undefined") module.exports = { MeteoraClient };
