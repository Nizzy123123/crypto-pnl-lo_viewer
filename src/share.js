/*
 * share.js — getting a finished card image out of the page: clipboard, file
 * download, and opening X's compose window. No drawing, no data logic.
 *
 * Invariants
 *  - Never throws; every action returns { ok, error?, note? } for the dialog to show.
 *  - Nothing is posted automatically. "Post on X" copies the image and opens
 *    X's compose window with text prefilled; the user attaches (Ctrl+V) and posts.
 *  - The page itself never contacts X; only the browser window the user opens does.
 */
"use strict";

const ShareActions = {
  /** Canvas -> PNG Blob (Promise). */
  canvasToBlob(canvas) {
    return new Promise((resolve, reject) =>
      canvas.toBlob(b => (b ? resolve(b) : reject(new Error("could not encode PNG"))), "image/png"));
  },

  /** Copy the card as a PNG image to the clipboard. */
  async copyImage(canvas) {
    if (!navigator.clipboard || !window.ClipboardItem) {
      return { ok: false, error: "This browser can't copy images. Use Download PNG instead." };
    }
    try {
      // Passing the Promise (not the Blob) keeps the click's permission alive in Chromium browsers.
      await navigator.clipboard.write([new ClipboardItem({ "image/png": this.canvasToBlob(canvas) })]);
      return { ok: true, note: "Image copied." };
    } catch (e) {
      return { ok: false, error: `Couldn't copy the image (${e && e.message || e}). Use Download PNG instead.` };
    }
  },

  /** Save the card as a PNG file. */
  async download(canvas, filename) {
    try {
      const url = URL.createObjectURL(await this.canvasToBlob(canvas));
      const a = document.createElement("a");
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      return { ok: true, note: `Saved ${filename}.` };
    } catch (e) {
      return { ok: false, error: `Couldn't save the image (${e && e.message || e}).` };
    }
  },

  /** Copy the image, then open X's compose window with the text prefilled. */
  async postOnX(canvas, intentUrl) {
    const copied = await this.copyImage(canvas);
    const w = window.open(intentUrl, "_blank");
    if (w) { try { w.opener = null; } catch (e) { /* cross-origin: fine */ } }
    if (!w) return { ok: false, error: "The browser blocked the X window. Allow pop-ups for this page and try again.", link: intentUrl };
    return copied.ok
      ? { ok: true, note: "Image copied and X opened: press Ctrl+V in the post box to attach it, then post." }
      : { ok: true, note: "X opened, but the image couldn't be copied. Use Download PNG and attach the file in X." };
  },

  /** Safe file name like pnl-BTC-SOL-6P8f.png. */
  fileName(pairLabel, address) {
    const clean = s => String(s || "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "x";
    return `pnl-${clean(pairLabel)}-${clean(address).slice(0, 4)}.png`;
  },
};

if (typeof module !== "undefined") module.exports = { ShareActions };
