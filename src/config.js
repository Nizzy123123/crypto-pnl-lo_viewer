/*
 * config.js — every fixed value for the viewer, in ONE place.
 *
 * Why: the conventions keep chain-specific literals (API host, explorer links,
 * stablecoin mint addresses) out of the logic, so adding another chain or
 * another Meteora endpoint is an edit here, not a hunt through the code.
 * Invariant: no other file contains a host name or a mint address.
 */
"use strict";

// ---- Solana / Meteora DLMM -------------------------------------------------
const LO_CONFIG = Object.freeze({
  chain: "solana",

  // Meteora DLMM data API (no key; CORS open; ~300 requests per window).
  apiBase: "https://dlmm.datapi.meteora.ag",

  // Links shown on the page.
  explorerTx: "https://solscan.io/tx/",
  explorerAccount: "https://solscan.io/account/",
  poolPage: "https://app.meteora.ag/dlmm/",

  // Stablecoins are identified by MINT ADDRESS, never by ticker.
  // Used only to decide display order (stablecoin last).
  stableMints: Object.freeze({
    "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v": "USDC",
    "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB": "USDT",
  }),

  // Networking behaviour.
  pageSize: 100,          // results per API page (API max is 1000)
  maxRetries: 3,          // retries after HTTP 429 (too many requests)
  retryBaseMs: 1000,      // first back-off wait; doubles each retry

  // Animation length: the order's whole lifetime is squeezed into this.
  animationMs: 6000,

  // ---- Sharing --------------------------------------------------------------
  xIntentUrl: "https://x.com/intent/post",   // X's "compose a post" link
  postLink: "https://app.meteora.ag",        // link appended to the post text

  // ---- PnL card look (ALL card styling lives here) ---------------------------
  // Change anything in this block freely: the drawing code reads these values
  // and the spacing maths (LoCore.balancedRow) is tested separately.
  pnlCard: Object.freeze({
    width: 1200, height: 675,              // X's 16:9 image size, in pixels
    padX: 60, padTop: 52, padBottom: 40,   // outer margins
    fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',

    background: "#12131c",
    text: "#e9ebf5", muted: "#9499b3", faint: "#6b7086",
    boxFill: "#1b1d2a", track: "#3a3e57",

    gradient: ["#1e40af", "#f5b301"],      // top strip + fill bar (dark blue -> gold)
    headlineGradient: ["#2f5fd0", "#f5b301"], // profit headline (start a shade lighter so "+" stays readable)
    profitSub: "#fde68a",                  // line under a profit headline
    lossHeadline: "#fb7185", lossSub: "#fda4af", // rose red for a loss

    sidePill: { fill: "rgba(30,64,175,0.40)", text: "#93c5fd" },
    statusPill: { fill: "rgba(245,179,1,0.16)", text: "#fcd34d" },
    poweredBy: { label: "POWERED BY", name: "Meteora", border: "rgba(245,179,1,0.60)", fill: "rgba(255,255,255,0.05)", labelColor: "#d4d7e6", nameColor: "#ffffff" },

    // Background picture (assets/background.jpg, embedded by build.py). No file -> plain colour.
    //  mode "slot": whole picture, uncropped, shrunk into the logo slot right of the big % (replaces the logo).
    //  mode "cover": fills the card, cropped; focusY 0 = top of picture, 1 = bottom.
    //  mode "panel": whole picture at full card height on the right, fading into the card colour.
    //  overlay darkens the picture (cover/panel only) so text stays readable (alpha 0 = none, 1 = hidden).
    backgroundImage: Object.freeze({ mode: "slot", slotRadius: 16, focusY: 0.37, overlay: "rgba(18,19,28,0.55)", panelFadePx: 260 }),
    headlineSize: 128, subSize: 36, subMutedSize: 28,
    logoSize: 200,                         // logo box, square, in pixels

    // Optical nudge: the "+" looks lighter than the solid logo, so equal gaps can
    // still LOOK uneven. A positive value moves the number this many pixels to
    // the LEFT (shrinking the left gap); the logo stays put. 0 = equal gaps.
    opticalNudgePx: 0,
  }),
});

if (typeof module !== "undefined") module.exports = { LO_CONFIG };
