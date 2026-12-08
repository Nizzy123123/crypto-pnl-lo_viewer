/*
 * core.js — pure data logic for closed Meteora limit orders. No DOM, no network.
 *
 * Why: everything that decides what a number MEANS lives here, so it can be
 * tested in Node against real captured API replies.
 *
 * Invariants
 *  - Unknown is null, never 0. A USD price that cannot be derived is null.
 *  - Amounts from the API are decimal STRINGS in display units (verified live
 *    2026-12-08). They are only turned into floats for display and charts;
 *    nothing here reconciles balances, so float precision is acceptable.
 *  - Pool prices (lower/upper_pool_price) are "token Y per token X" (verified:
 *    BTC-SOL pool reports ~1.7e-5 SOL per BTC).
 *  - Withdrawals ALREADY INCLUDE the bonus. Proven on-chain for order
 *    E3v1sTMe…: the close tx paid 68982.701008 in one transfer = total_withdrawal_x,
 *    and expected output 68425.679061 + bonus 557.021946 = that amount.
 *    So profit = withdrawal − deposit. The API's own realized_pnl adds the
 *    bonus again; we show it only as a labelled comparison.
 */
"use strict";

(function (root) {

  // ---- Small number helpers ------------------------------------------------

  /** Parse an API number/string into a finite float, or null if missing/garbled. */
  function num(value) {
    if (value === null || value === undefined || value === "") return null;
    const n = typeof value === "number" ? value : Number(value);
    return Number.isFinite(n) ? n : null;
  }

  /** USD (or SOL) per token = value / amount; null when either side can't support it. */
  function unitPrice(valueTotal, amount) {
    const v = num(valueTotal), a = num(amount);
    if (v === null || a === null || a <= 0 || v <= 0) return null; // "0 USD" for a real amount = unknown
    return v / a;
  }

  /** amount × unit price, or null if either is unknown. */
  function valueOf(amount, price) {
    const a = num(amount);
    if (a === null || price === null || price === undefined) return null;
    return a * price;
  }

  // ---- Bins and fill simulation ---------------------------------------------

  /**
   * Number of bins an order spans, from its price range and the pool bin step.
   * DLMM bin prices grow by (1 + binStep/10000) per bin; both ends are included.
   * Returns null when the inputs can't describe a range.
   */
  function binCount(lowerPrice, upperPrice, binStepBps) {
    const lo = num(lowerPrice), hi = num(upperPrice), step = num(binStepBps);
    if (lo === null || hi === null || step === null || lo <= 0 || hi < lo || step <= 0) return null;
    const steps = Math.log(hi / lo) / Math.log(1 + step / 10000);
    return Math.max(1, Math.round(steps) + 1);
  }

  /**
   * Per-bin fill fraction (0..1) at simulation progress t (0..1), in POOL price
   * order (index 0 = lowest price).
   * ILLUSTRATIVE MODEL (the API gives only final totals):
   *  - the deposit is assumed spread evenly over the bins;
   *  - a sell (ask) fills from the lowest bin upward (price rising into it),
   *    a buy (bid) fills from the highest bin downward (price falling into it);
   *  - progress is linear in time and stops at the real final filled %.
   */
  function binFillsAt(nBins, filledPct, isAsk, t) {
    const n = Math.max(0, Math.floor(nBins || 0));
    const pct = Math.min(100, Math.max(0, num(filledPct) || 0));
    const progress = Math.min(1, Math.max(0, t));
    let remaining = (pct / 100) * progress * n; // bins' worth filled so far
    const fills = new Array(n).fill(0);
    for (let k = 0; k < n && remaining > 0; k++) {
      const idx = isAsk ? k : n - 1 - k;
      const f = Math.min(1, remaining);
      fills[idx] = f;
      remaining -= f;
    }
    return fills;
  }

  /** Price of bin i (pool order), geometric between lower and upper. */
  function binPrice(lowerPrice, upperPrice, nBins, i) {
    if (nBins <= 1) return num(lowerPrice);
    return num(lowerPrice) * Math.pow(num(upperPrice) / num(lowerPrice), i / (nBins - 1));
  }

  // ---- Time -----------------------------------------------------------------

  /** Hours between two unix-second timestamps, or null if either is missing/inverted. */
  function durationHours(openedAt, closedAt) {
    const a = num(openedAt), b = num(closedAt);
    if (a === null || b === null || b < a) return null;
    return (b - a) / 3600;
  }

  // ---- Pair display (stablecoin last) ----------------------------------------

  /**
   * Decide how a pool is shown. Rule: stablecoin last; a pool with no
   * stablecoin (or two) is shown in raw pool order X/Y. Stablecoins are
   * matched by mint address. invert=true means display prices are 1/pool price.
   */
  function displayPair(pool, stableMints) {
    const xStable = Boolean(stableMints[pool.token_x_mint]);
    const yStable = Boolean(stableMints[pool.token_y_mint]);
    const invert = xStable && !yStable;
    return invert
      ? { base: pool.token_y, quote: pool.token_x, invert: true }
      : { base: pool.token_x, quote: pool.token_y, invert: false };
  }

  /** Convert a pool price (Y per X) to the display convention (quote per base). */
  function toDisplayPrice(poolPrice, invert) {
    const p = num(poolPrice);
    if (p === null || p <= 0) return null;
    return invert ? 1 / p : p;
  }

  // ---- The order model --------------------------------------------------------

  /**
   * Turn one raw closed-order row (plus its pool header) into everything the
   * views need. Pure: same input, same output. Fields that can't be known are null.
   */
  function buildOrderModel(order, pool, config) {
    const isAsk = Boolean(order.is_ask_side);
    const pair = displayPair(pool, config.stableMints);

    // Which pool side is the input/output token.
    const inSide = isAsk ? "x" : "y";
    const outSide = isAsk ? "y" : "x";

    // USD per token, each tagged with WHEN it was priced.
    const inputUsdAtPlacement = unitPrice(order.total_deposit_usd, order["total_deposit_" + inSide]);
    const usdAtClose = {
      x: unitPrice(order.total_withdrawal_x_usd, order.total_withdrawal_x),
      y: unitPrice(order.total_withdrawal_y_usd, order.total_withdrawal_y),
    };
    // Bonus may arrive when nothing else of that token is withdrawn; its own USD then prices it.
    if (usdAtClose.x === null) usdAtClose.x = unitPrice(order.total_bonus_x_usd, order.total_bonus_x);
    if (usdAtClose.y === null) usdAtClose.y = unitPrice(order.total_bonus_y_usd, order.total_bonus_y);

    const inputUsdAtClose = usdAtClose[inSide];
    const outputUsdAtClose = usdAtClose[outSide];

    // Display range: low→high in the display convention.
    const pLo = toDisplayPrice(order.lower_pool_price, pair.invert);
    const pHi = toDisplayPrice(order.upper_pool_price, pair.invert);
    const range = (pLo === null || pHi === null) ? null : { low: Math.min(pLo, pHi), high: Math.max(pLo, pHi) };

    const nBins = binCount(order.lower_pool_price, order.upper_pool_price, pool.bin_step);

    // Profit: withdrawal already contains the bonus (see header).
    const depUsd = num(order.total_deposit_usd), wdUsd = num(order.total_withdrawal_usd);
    const depSol = num(order.total_deposit_sol), wdSol = num(order.total_withdrawal_sol);
    const pnlUsd = (depUsd === null || wdUsd === null || depUsd <= 0) ? null : wdUsd - depUsd;
    const pnlSol = (depSol === null || wdSol === null || depSol <= 0) ? null : wdSol - depSol;
    const apiPnlUsd = num(order.realized_pnl_usd);
    const apiDiffers = apiPnlUsd !== null && pnlUsd !== null && Math.abs(apiPnlUsd - pnlUsd) > 0.005;

    // Which bonus token(s) were paid.
    const bonus = [];
    if ((num(order.total_bonus_x) || 0) > 0) bonus.push({ token: pool.token_x, amount: num(order.total_bonus_x), usd: num(order.total_bonus_x_usd) || null });
    if ((num(order.total_bonus_y) || 0) > 0) bonus.push({ token: pool.token_y, amount: num(order.total_bonus_y), usd: num(order.total_bonus_y_usd) || null });

    return {
      address: order.limit_order_address,
      isAsk,
      sideLabel: isAsk ? `Sell ${order.input_token} for ${order.output_token}` : `Buy ${order.output_token} with ${order.input_token}`,
      inputToken: order.input_token,
      outputToken: order.output_token,
      pair,
      range,
      nBins,
      filledPct: Math.min(100, Math.max(0, num(order.filled_pct) ?? 0)),
      filledPctKnown: num(order.filled_pct) !== null,

      // Amounts; each carries its own USD (null = unknown) and price-time tag.
      deposit:   { token: order.input_token,  amount: num(order["total_deposit_" + inSide]), usd: depUsd, when: "at placement" },
      filled:    { token: order.input_token,  amount: num(order.filled_input_amount), usd: valueOf(order.filled_input_amount, inputUsdAtPlacement), when: "at placement" },
      returnedInput: { token: order.input_token, amount: num(order["total_withdrawal_" + inSide]), usd: num(order["total_withdrawal_" + inSide + "_usd"]) || valueOf(order["total_withdrawal_" + inSide], inputUsdAtClose), when: "at close" },
      received:  { token: order.output_token, amount: num(order.received_output_amount), usd: valueOf(order.received_output_amount, outputUsdAtClose), when: "at close" },
      expected:  { token: order.output_token, amount: num(order.output_amount_expected), usd: valueOf(order.output_amount_expected, outputUsdAtClose), when: "at close prices" },
      bonus,
      bonusUsd: num(order.total_bonus_usd),

      pnlUsd, pnlSol, apiPnlUsd, apiDiffers,

      openedAt: num(order.opened_at),
      closedAt: num(order.last_closed_at),
      hours: durationHours(order.opened_at, order.last_closed_at),
      openSig: order.opened_at_signature || null,
      closeSig: order.terminal_signature || null,
      raw: order,
    };
  }

  // ---- PnL card --------------------------------------------------------------------

  /** Percentage change, or null when the base is unknown or zero. */
  function pctChange(delta, base) {
    const d = num(delta), b = num(base);
    if (d === null || b === null || b <= 0) return null;
    return (d / b) * 100;
  }

  /**
   * Everything the PnL card shows, as numbers and flags (formatting is the view's job).
   * opts.headline: "usd" | "sol" — which figure is the big number.
   * opts.hideAmounts: true -> only percentages and the pair are shown.
   */
  function buildPnlCardModel(m, opts) {
    const usdPct = pctChange(m.pnlUsd, m.deposit.usd);
    const solPct = pctChange(m.pnlSol, num(m.raw.total_deposit_sol));
    const useSol = opts.headline === "sol";
    const main = useSol ? { pct: solPct, abs: m.pnlSol, unit: "SOL" } : { pct: usdPct, abs: m.pnlUsd, unit: "USD" };
    const other = useSol ? { pct: usdPct, abs: m.pnlUsd, unit: "USD" } : { pct: solPct, abs: m.pnlSol, unit: "SOL" };
    return {
      pairLabel: `${m.pair.base}/${m.pair.quote}`,
      sideLabel: m.sideLabel,
      main, other,
      isLoss: main.pct !== null && main.pct < 0,
      hideAmounts: Boolean(opts.hideAmounts),
      amounts: opts.hideAmounts ? null : {
        deposit: m.deposit, received: m.received, returnedInput: m.returnedInput,
        bonus: m.bonus, bonusUsd: m.bonusUsd,
      },
      filledPct: m.filledPct,
      hours: m.hours,
      range: m.range,
      quote: m.pair.quote, base: m.pair.base,
      closedAt: m.closedAt,
    };
  }

  /**
   * Horizontal layout of the headline/logo row so the three gaps are equal,
   * measured on the drawn pixels (ink), not on text boxes.
   *  cardWidth     full card width
   *  inkLeft       distance from the text's draw x to its first drawn pixel (side bearing)
   *  inkWidth      width of the drawn text block (first to last pixel)
   *  logoWidth     logo box width (0 if no logo: the number is then centred)
   *  nudge         optical nudge (px): moves the number left; logo stays
   * Returns { textX, logoX, gap } where textX is where to start drawing text.
   */
  function balancedRow({ cardWidth, inkLeft, inkWidth, logoWidth, nudge = 0 }) {
    const gap = (cardWidth - inkWidth - logoWidth) / (logoWidth > 0 ? 3 : 2);
    const textX = gap - inkLeft - nudge;
    const logoX = gap + inkWidth + gap;
    return { textX, logoX, gap };
  }

  /** Short signed % text, e.g. "+70.9%"; null -> "n/a". */
  function fmtPct(p) {
    if (p === null || p === undefined) return "n/a";
    return (p > 0 ? "+" : p < 0 ? "−" : "") + Math.abs(p).toFixed(1) + "%";
  }

  /** Signed absolute amount text for the post ("+$453.24" / "−0.82 SOL"); null if unknown. */
  function fmtAbs(v, unit) {
    if (v === null || v === undefined) return null;
    const sign = v > 0 ? "+" : v < 0 ? "−" : "";
    return unit === "USD" ? `${sign}$${Math.abs(v).toFixed(2)}` : `${sign}${Math.abs(v).toFixed(Math.abs(v) < 1 ? 4 : 2)} SOL`;
  }

  /** Default text for the X post; the user can edit it before posting. */
  function buildPostText(card) {
    const abs = card.hideAmounts ? null : fmtAbs(card.main.abs, card.main.unit);
    const hrs = card.hours === null ? "" : ` in ${card.hours < 10 ? card.hours.toFixed(2) : card.hours.toFixed(1)} h`;
    return `Closed a limit order on Meteora: ${card.sideLabel}, ${fmtPct(card.main.pct)}${abs ? ` (${abs})` : ""}${hrs}`;
  }

  /** X "compose post" link with the text and a link prefilled (both URL-encoded). */
  function xIntentUrl(text, link, config) {
    return `${config.xIntentUrl}?text=${encodeURIComponent(text)}&url=${encodeURIComponent(link)}`;
  }

  // ---- Input validation --------------------------------------------------------

  /** True if s looks like a base58 Solana address/signature of the given length range. */
  function isBase58(s, min = 32, max = 44) {
    return typeof s === "string" && new RegExp(`^[1-9A-HJ-NP-Za-km-z]{${min},${max}}$`).test(s);
  }

  const LoCore = {
    num, unitPrice, valueOf, binCount, binFillsAt, binPrice, durationHours,
    displayPair, toDisplayPrice, buildOrderModel, isBase58,
    pctChange, buildPnlCardModel, balancedRow, fmtPct, fmtAbs, buildPostText, xIntentUrl,
  };
  if (typeof module !== "undefined") module.exports = LoCore;
  else root.LoCore = LoCore;
})(this);
