/*
 * pnl-card-view.js — draws the shareable PnL card on a <canvas> and runs the
 * popup around it (toggles, post text, copy / download / post buttons).
 *
 * Why canvas: the card must become a PNG with no libraries. Drawing directly
 * also lets us measure the real drawn pixels of the text (side bearing
 * included) so the headline/logo row is balanced exactly.
 *
 * Invariants
 *  - Every colour, size and margin comes from LO_CONFIG.pnlCard; nothing is
 *    hard-coded here, so restyling never touches this file.
 *  - Spacing of the headline/logo row comes from LoCore.balancedRow (tested).
 *  - Card numbers come from LoCore.buildPnlCardModel; this file only formats and draws.
 *  - Text on a canvas can't inject markup; text in the popup is set via textContent.
 */
"use strict";

// ---- Drawing helpers ---------------------------------------------------------

/** Build a CSS font string from the card config. */
function cardFont(S, size, weight = 400) {
  return `${weight} ${size}px ${S.fontFamily}`;
}

/** Rounded rectangle path (uses ctx.roundRect when available). */
function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/** Shorten text with "…" until it fits maxWidth at the current font. */
function fitText(ctx, text, maxWidth) {
  let t = String(text);
  if (ctx.measureText(t).width <= maxWidth) return t;
  while (t.length > 1 && ctx.measureText(t + "…").width > maxWidth) t = t.slice(0, -1);
  return t + "…";
}

/** Set the largest font size (max..min) at which text fits maxWidth; returns the text, truncated only at min size. */
function shrinkToFit(ctx, S, text, maxWidth, max, min, weight) {
  for (let size = max; size >= min; size -= 1) {
    ctx.font = cardFont(S, size, weight);
    if (ctx.measureText(text).width <= maxWidth) return text;
  }
  return fitText(ctx, text, maxWidth);
}

/** Horizontal two-stop gradient between x0 and x1. */
function hGradient(ctx, x0, x1, stops) {
  const g = ctx.createLinearGradient(x0, 0, x1, 0);
  g.addColorStop(0, stops[0]); g.addColorStop(1, stops[1]);
  return g;
}

/** Draw a pill (rounded label) with its left edge at x, vertically centred on cy. Returns its width. */
function drawPill(ctx, S, x, cy, text, style, size = 22) {
  ctx.font = cardFont(S, size, 500);
  const w = ctx.measureText(text).width + 32, h = size + 18;
  roundRectPath(ctx, x, cy - h / 2, w, h, h / 2);
  ctx.fillStyle = style.fill; ctx.fill();
  ctx.fillStyle = style.text; ctx.textBaseline = "middle"; ctx.textAlign = "left";
  ctx.fillText(text, x + 16, cy + 1);
  return w;
}

/**
 * Paint the background picture per S.backgroundImage (see config.js), then the darkening overlay.
 * cover: scale to fill, crop vertically around focusY. panel: full height on the right, fading left.
 */
function drawBackground(ctx, img, W, H, S) {
  const B = S.backgroundImage, iw = img.naturalWidth, ih = img.naturalHeight;
  if (B.mode === "panel") {
    const k = H / ih, dw = iw * k, dx = W - dw;
    ctx.drawImage(img, dx, 0, dw, H);
    const g = ctx.createLinearGradient(dx, 0, dx + B.panelFadePx, 0);
    g.addColorStop(0, S.background); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.fillRect(dx, 0, B.panelFadePx, H);
  } else {
    const k = Math.max(W / iw, H / ih), sw = W / k, sh = H / k;
    const sx = (iw - sw) / 2, sy = Math.min(Math.max(0, B.focusY * ih - sh / 2), ih - sh);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
  }
  ctx.fillStyle = B.overlay; ctx.fillRect(0, 0, W, H);
}

// ---- The card renderer -----------------------------------------------------------

const PnlCardRenderer = {
  /**
   * Draw the whole card.
   * @param {HTMLCanvasElement} canvas  sized S.width × S.height
   * @param {object} card   from LoCore.buildPnlCardModel
   * @param {{logo:HTMLImageElement|null, background:HTMLImageElement|null}} images
   *        decoded pictures; a missing logo leaves the slot empty, a missing background leaves the plain colour
   * @param {object} S      LO_CONFIG.pnlCard
   */
  draw(canvas, card, images, S) {
    const logo = images && images.logo, bg = images && images.background;
    const ctx = canvas.getContext("2d");
    const W = S.width, H = S.height;
    ctx.clearRect(0, 0, W, H);

    // -- Background and top strip
    ctx.fillStyle = S.background; ctx.fillRect(0, 0, W, H);
    const bgInSlot = Boolean(bg) && S.backgroundImage.mode === "slot";
    if (bg && !bgInSlot) drawBackground(ctx, bg, W, H, S);
    ctx.fillStyle = hGradient(ctx, 0, W, S.gradient); ctx.fillRect(0, 0, W, 10);

    // -- Header: pair, side pill, status pill, "POWERED BY Meteora"
    const headCy = S.padTop + 22;
    const pb = S.poweredBy;
    ctx.font = cardFont(S, 16, 500); const pbLabelW = ctx.measureText(pb.label).width + pb.label.length * 1.6;
    ctx.font = cardFont(S, 24, 600); const pbNameW = ctx.measureText(pb.name).width;
    const pbW = 28 + pbLabelW + 10 + pbNameW, pbH = 46, pbX = W - S.padX - pbW;
    roundRectPath(ctx, pbX, headCy - pbH / 2, pbW, pbH, pbH / 2);
    ctx.fillStyle = pb.fill; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = pb.border; ctx.stroke();
    ctx.textBaseline = "middle"; ctx.textAlign = "left";
    ctx.font = cardFont(S, 16, 500); ctx.fillStyle = pb.labelColor;
    if ("letterSpacing" in ctx) ctx.letterSpacing = "1.6px";
    ctx.fillText(pb.label, pbX + 14, headCy + 1);
    if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
    ctx.font = cardFont(S, 24, 600); ctx.fillStyle = pb.nameColor;
    ctx.fillText(pb.name, pbX + 14 + pbLabelW + 10, headCy + 1);

    ctx.font = cardFont(S, 44, 600); ctx.fillStyle = S.text;
    const pair = fitText(ctx, card.pairLabel, 300);
    ctx.fillText(pair, S.padX, headCy);
    let x = S.padX + ctx.measureText(pair).width + 20;
    const pillRoom = pbX - 20 - x;
    ctx.font = cardFont(S, 22, 500);
    const side = fitText(ctx, card.sideLabel, Math.max(80, pillRoom - 260));
    x += drawPill(ctx, S, x, headCy, side, S.sidePill) + 12;
    drawPill(ctx, S, x, headCy, "Limit order · closed", S.statusPill);

    // -- Bottom area, laid out from the bottom up
    const footY = H - S.padBottom;
    const infoCy = footY - 42;
    const boxH = 118, boxBottom = infoCy - 34, boxTop = boxBottom - boxH;

    ctx.font = cardFont(S, 18); ctx.fillStyle = S.faint; ctx.textBaseline = "alphabetic";
    ctx.fillText("USD: deposit at placement prices, withdrawal at close prices · bonus included in received", S.padX, footY);

    // Info line: fill bar, duration, range, close date
    ctx.textBaseline = "middle"; ctx.font = cardFont(S, 22); ctx.fillStyle = S.muted;
    const filledTxt = `${card.filledPct.toFixed(card.filledPct % 1 ? 1 : 0)}% filled`;
    ctx.fillText(filledTxt, S.padX, infoCy);
    let ix = S.padX + ctx.measureText(filledTxt).width + 16;
    const barW = 160;
    roundRectPath(ctx, ix, infoCy - 5, barW, 10, 5); ctx.fillStyle = S.track; ctx.fill();
    if (card.filledPct > 0) {
      roundRectPath(ctx, ix, infoCy - 5, Math.max(10, barW * card.filledPct / 100), 10, 5);
      ctx.fillStyle = hGradient(ctx, ix, ix + barW, S.gradient); ctx.fill();
    }
    ix += barW + 16;
    const rangeTxt = card.range ? `${plainPrice(card.range.low)} – ${plainPrice(card.range.high)} ${card.quote}/${card.base}` : "range n/a";
    const closedTxt = `Closed ${plainDate(card.closedAt)}`;
    const closedW = ctx.measureText(closedTxt).width;
    ctx.font = cardFont(S, 22); ctx.fillStyle = S.muted;
    const infoTxt = shrinkToFit(ctx, S, `${plainHours(card.hours)} · ${rangeTxt}`, W - S.padX - closedW - 24 - ix, 22, 17, 400);
    ctx.fillText(infoTxt, ix, infoCy);
    ctx.font = cardFont(S, 22); ctx.textAlign = "right"; ctx.fillText(closedTxt, W - S.padX, infoCy); ctx.textAlign = "left";

    // Amount boxes (skipped when amounts are hidden)
    if (card.amounts) {
      const a = card.amounts, gapX = 16, boxW = (W - 2 * S.padX - 3 * gapX) / 4;
      const bonusAmt = a.bonus.length ? a.bonus.map(b => `${plainAmount(b.amount)} ${b.token}`).join(" + ") : "0";
      const boxes = [
        ["Deposited", `${plainAmount(a.deposit.amount)} ${a.deposit.token}`, plainUsd(a.deposit.usd)],
        ["Received", `${plainAmount(a.received.amount)} ${a.received.token}`, plainUsd(a.received.usd)],
        ["Returned unfilled", `${plainAmount(a.returnedInput.amount)} ${a.returnedInput.token}`, plainUsd(a.returnedInput.usd)],
        ["Bonus fees", bonusAmt, a.bonus.length ? plainUsd(a.bonusUsd) : "none"],
      ];
      boxes.forEach(([label, amt, usd], i) => {
        const bx = S.padX + i * (boxW + gapX);
        roundRectPath(ctx, bx, boxTop, boxW, boxH, 16); ctx.fillStyle = S.boxFill; ctx.fill();
        ctx.textBaseline = "alphabetic";
        ctx.font = cardFont(S, 20); ctx.fillStyle = S.muted; ctx.fillText(label, bx + 18, boxTop + 34);
        ctx.fillStyle = S.text; ctx.fillText(shrinkToFit(ctx, S, amt, boxW - 36, 30, 20, 600), bx + 18, boxTop + 74);
        ctx.font = cardFont(S, 20); ctx.fillStyle = S.muted; ctx.fillText(usd, bx + 18, boxTop + 102);
      });
    }

    // -- Hero row: big % + line under it, and the logo, centred in the free height
    const heroTop = headCy + 40, heroBottom = card.amounts ? boxTop - 10 : infoCy - 30;
    const heroCy = (heroTop + heroBottom) / 2;

    const headTxt = LoCore.fmtPct(card.main.pct);
    const subMain = card.hideAmounts ? "" : (LoCore.fmtAbs(card.main.abs, card.main.unit) || "n/a");
    const otherAbs = card.hideAmounts ? null : LoCore.fmtAbs(card.other.abs, card.other.unit);
    const subRest = (subMain ? "· " : "") + `${LoCore.fmtPct(card.other.pct)} in ${card.other.unit}` + (otherAbs ? ` (${otherAbs})` : "");

    // Measure the real drawn pixels of both lines.
    ctx.font = cardFont(S, S.headlineSize, 600);
    const hm = ctx.measureText(headTxt);
    ctx.font = cardFont(S, S.subSize, 500);
    const m1 = subMain ? ctx.measureText(subMain) : null;
    const spaceW = subMain ? ctx.measureText(" ").width : 0;
    ctx.font = cardFont(S, S.subMutedSize);
    const m2 = ctx.measureText(subRest);
    const runX = m1 ? m1.width + spaceW : 0;               // where the muted run starts
    const hStart = -hm.actualBoundingBoxLeft, hEnd = hm.actualBoundingBoxRight;
    const sStart = m1 ? -m1.actualBoundingBoxLeft : runX - m2.actualBoundingBoxLeft;
    const sEnd = runX + m2.actualBoundingBoxRight;
    const inkLeft = Math.min(hStart, sStart), inkRight = Math.max(hEnd, sEnd);

    const row = LoCore.balancedRow({
      cardWidth: W, inkLeft, inkWidth: inkRight - inkLeft, logoWidth: S.logoSize, nudge: S.opticalNudgePx,
    });

    // Vertical: centre the ink block (headline ascent .. sub descent).
    const hAsc = hm.actualBoundingBoxAscent, hDesc = hm.actualBoundingBoxDescent, lineGap = 22;
    const subAsc = Math.max(m1 ? m1.actualBoundingBoxAscent : 0, m2.actualBoundingBoxAscent);
    const subDesc = Math.max(m1 ? m1.actualBoundingBoxDescent : 0, m2.actualBoundingBoxDescent);
    const blockH = hAsc + hDesc + lineGap + subAsc + subDesc;
    const headBase = heroCy - blockH / 2 + hAsc;
    const subBase = headBase + hDesc + lineGap + subAsc;

    ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
    ctx.font = cardFont(S, S.headlineSize, 600);
    ctx.fillStyle = card.isLoss ? S.lossHeadline
      : hGradient(ctx, row.textX + hStart, row.textX + hEnd, S.headlineGradient);
    ctx.fillText(headTxt, row.textX, headBase);
    if (m1) {
      ctx.font = cardFont(S, S.subSize, 500); ctx.fillStyle = card.isLoss ? S.lossSub : S.profitSub;
      ctx.fillText(subMain, row.textX, subBase);
    }
    ctx.font = cardFont(S, S.subMutedSize); ctx.fillStyle = S.muted;
    ctx.fillText(subRest, row.textX + runX, subBase);

    // Slot picture: the background in "slot" mode (whole, uncropped, rounded corners), else the logo.
    // Fitted inside the slot (logoSize wide × free hero height); slot left empty when there is neither.
    const slotImg = bgInSlot ? bg : logo;
    if (slotImg) {
      const sw = S.logoSize, sh = bgInSlot ? heroBottom - heroTop : S.logoSize;
      const k = Math.min(sw / slotImg.naturalWidth, sh / slotImg.naturalHeight);
      const lw = slotImg.naturalWidth * k, lh = slotImg.naturalHeight * k;
      const lx = row.logoX + (sw - lw) / 2, ly = heroCy - lh / 2;
      ctx.save();
      if (bgInSlot) { roundRectPath(ctx, lx, ly, lw, lh, S.backgroundImage.slotRadius); ctx.clip(); }
      ctx.drawImage(slotImg, lx, ly, lw, lh);
      ctx.restore();
    }
    return row; // returned for diagnostics/tests
  },
};

// ---- The popup ----------------------------------------------------------------------

/**
 * PnlCardDialog — modal popup for one order: preview, toggles, post text, actions.
 * A class because it has a lifecycle (open -> interact -> close) and state.
 */
class PnlCardDialog {
  /**
   * @param {object} model   order model (LoCore.buildOrderModel)
   * @param {object} deps    { config, imagesPromise }  resolves to {logo, background} (each Image|null)
   */
  constructor(model, deps) {
    this.m = model;
    this.config = deps.config;
    this.images = { logo: null, background: null };
    this.opts = { headline: "usd", hideAmounts: false };
    this.textEdited = false;
    this.onKey = e => { if (e.key === "Escape") this.close(); };
    this.build();
    deps.imagesPromise.then(imgs => { this.images = imgs; this.render(); });
  }

  /** Create the popup DOM and wire its controls. */
  build() {
    const S = this.config.pnlCard;
    this.root = document.createElement("div");
    this.root.className = "dlg-backdrop";
    this.root.innerHTML = `<div class="dlg" role="dialog" aria-modal="true" aria-label="PnL card">
      <canvas class="dlg-canvas" width="${S.width}" height="${S.height}"></canvas>
      <div class="dlg-row">
        <span class="muted">Headline</span>
        <button type="button" class="btn dlg-usd" aria-pressed="true">USD %</button>
        <button type="button" class="btn dlg-sol" aria-pressed="false">SOL %</button>
        <label class="dlg-check"><input type="checkbox" class="dlg-hide"> Hide amounts</label>
      </div>
      <label class="dlg-text">Post text <span class="muted">(you can edit it)</span>
        <textarea rows="2" class="dlg-post"></textarea>
      </label>
      <div class="dlg-row">
        <button type="button" class="btn dlg-copy">Copy image</button>
        <button type="button" class="btn dlg-dl">Download PNG</button>
        <button type="button" class="btn primary dlg-x">Post on X</button>
        <span class="spacer"></span>
        <button type="button" class="btn dlg-close">Close</button>
      </div>
      <div class="dlg-msg" role="status"></div>
    </div>`;
    const q = s => this.root.querySelector(s);
    this.canvas = q(".dlg-canvas");
    this.post = q(".dlg-post");
    this.msg = q(".dlg-msg");
    q(".dlg-usd").addEventListener("click", () => this.set({ headline: "usd" }));
    q(".dlg-sol").addEventListener("click", () => this.set({ headline: "sol" }));
    q(".dlg-hide").addEventListener("change", e => this.set({ hideAmounts: e.target.checked }));
    this.post.addEventListener("input", () => { this.textEdited = true; });
    q(".dlg-copy").addEventListener("click", () => this.act(() => ShareActions.copyImage(this.canvas)));
    q(".dlg-dl").addEventListener("click", () => this.act(() => ShareActions.download(this.canvas, ShareActions.fileName(this.card.pairLabel, this.m.address))));
    q(".dlg-x").addEventListener("click", () => this.act(() =>
      ShareActions.postOnX(this.canvas, LoCore.xIntentUrl(this.post.value, this.config.postLink, this.config))));
    q(".dlg-close").addEventListener("click", () => this.close());
    this.root.addEventListener("click", e => { if (e.target === this.root) this.close(); });
    document.addEventListener("keydown", this.onKey);
    document.body.appendChild(this.root);
    this.render();
    q(".dlg-x").focus();
  }

  /** Change an option and redraw. */
  set(patch) {
    Object.assign(this.opts, patch);
    this.root.querySelector(".dlg-usd").setAttribute("aria-pressed", String(this.opts.headline === "usd"));
    this.root.querySelector(".dlg-sol").setAttribute("aria-pressed", String(this.opts.headline === "sol"));
    this.render();
  }

  /** Rebuild the card model, redraw the canvas, refresh the post text (unless edited). */
  render() {
    this.card = LoCore.buildPnlCardModel(this.m, this.opts);
    PnlCardRenderer.draw(this.canvas, this.card, this.images, this.config.pnlCard);
    if (!this.textEdited) this.post.value = LoCore.buildPostText(this.card);
  }

  /** Run a share action and show its outcome in plain language. */
  async act(fn) {
    this.msg.className = "dlg-msg";
    this.msg.textContent = "Working…";
    const r = await fn();
    this.msg.className = "dlg-msg " + (r.ok ? "ok" : "error");
    this.msg.textContent = r.ok ? r.note : r.error;
    if (r.link) {
      const a = document.createElement("a");
      a.href = r.link; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = " Open X manually";
      this.msg.appendChild(a);
    }
  }

  /** Remove the popup. */
  close() {
    document.removeEventListener("keydown", this.onKey);
    this.root.remove();
  }
}

if (typeof module !== "undefined") module.exports = { PnlCardRenderer, PnlCardDialog };
