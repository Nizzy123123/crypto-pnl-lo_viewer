# Changelog

## 1.2.0 — 2026-12-08
- Card picture: `assets/background.jpg` is embedded by the build. The default "slot" mode shows the
  whole picture, uncropped, right of the big % (it replaces the logo). "cover" and "panel" modes
  are there in config.
- The build embeds any card picture through one `LO_ASSETS` table (logo, background).
- Verified: 31 tests pass; a headless run drew the card with the picture (amounts shown and
  hidden) with no script errors. No new tests (drawing only).

## 1.1.0 — 2026-12-08
- PnL card per order: a 1200×675 image with headline % (USD or SOL), profit, the
  four amounts with USD, fill bar, hours, range and close date, and
  "POWERED BY Meteora". Blue→gold gradient; rose red on a loss. Optional logo.
- Share: Copy image, Download PNG, Post on X (copies the image and opens X's
  post page with editable text; you press Ctrl+V). Hide amounts toggle.
- The whole card look is in `LO_CONFIG.pnlCard`. Row spacing is a tested pure
  function (`balancedRow`) that measures ink, with an `opticalNudgePx` knob.
- Long amounts and range text shrink to fit instead of being cut.
- Verified: 31 tests (12 new); 2 new deliberate bugs caught; a headless run
  against the live API (card draws, toggles, post text, closing; no errors).

## 1.0.0 — 2026-12-08
- First version: closed Meteora DLMM limit orders by wallet (optional jump to
  one order address), an order card with fill %, duration in hours, price range,
  amounts with USD in smaller type, result in USD and SOL, Solscan and Meteora
  links, and an illustrative fill animation (play, pause, scrub).
- Profit is calculated as withdrawal − deposit. Meteora's `realized_pnl` counts
  the bonus twice (checked on chain for one order) and is shown only as a
  labelled comparison.
- Verified: 19 `node:test` tests on real captured data; a mutation check (2
  deliberate bugs, both caught); a headless run against the live API (19 closed
  orders, matching the API summary, with no script errors).
