# Meteora closed limit-order viewer

A single self-contained web page that shows a Solana wallet's **closed**
[Meteora](https://app.meteora.ag) DLMM limit orders, with an **illustrative**
animation of how each order filled. It is read-only, needs no key, downloads
nothing and has no dependencies.

## Run it

Brave is a Flatpak and can't open `file://` pages, so serve the folder locally
with Python's built-in web server. In a terminal, in the unzipped folder:

```
python3 -m http.server 8765 --bind 127.0.0.1 --directory dist
```

Open `http://127.0.0.1:8765/meteora-lo-viewer.html` and press Ctrl+C in the
terminal to stop. `--bind 127.0.0.1` keeps the page reachable from this
computer only.

A wallet (and optionally an order) can go in the address bar:
`…/meteora-lo-viewer.html#<wallet>` or `#<wallet>-<limitOrderAddress>`.

## What it shows (per closed order)

- **Side:** sell (ask) or buy (bid). **Fill %**, and **duration in hours**
  from open to close.
- **Price range** in the display convention (stablecoin last, quote per base),
  plus the number of bins the order spanned.
- **Amounts:** deposited, filled input, returned unfilled, received (includes the
  bonus), bonus, and the output expected at a 100% fill. Each amount has its USD
  value underneath in smaller type, tagged with when it was priced ("at
  placement" or "at close"). USD that can't be worked out shows "n/a", never $0.
- **Result:** in USD and in SOL, calculated as withdrawal − deposit.
- **Links:** Solscan for the order account and the open/close transactions, and
  Meteora for the pool.
- **Simulate fill:** an animation of the bins filling. It is **illustrative,
  not a replay** (see below).

## Facts it relies on (evidence)

| Fact | Tier | Evidence |
|---|---|---|
| Endpoints `/wallets/{w}/limit_orders/closed/pools` and `…/closed/pools/{pool}` | proven | live calls 2026-12-08 |
| Amounts are decimal strings in display units; prices are numbers | proven | live capture |
| `lower/upper_pool_price` are token Y per token X | proven | BTC-SOL pool reports ~1.7e-5 SOL per BTC |
| Withdrawals already include the bonus | proven for order `E3v1sTMe…` | the close tx paid 68982.701008 BTC in one transfer = `total_withdrawal_x`; expected 68425.679061 + bonus 557.021946 = that amount |
| Meteora's `realized_pnl_*` adds the bonus a second time | inferred from the row above | its value equals withdrawal + bonus − deposit on both orders checked |
| An order counts as "closed" only after `CloseLimitOrderIfEmpty`; a cancelled-only order stays "open" | unverified (Meteora docs) | |
| Bin count = round(ln(upper/lower) / ln(1+binStep/10000)) + 1 | inferred | gives exactly 50 (the documented maximum) for the 50-bin real order |

## PnL card (share to X)

Each order card has a **PnL card** button. It opens a popup with a 1200×675 image of the result:
- **USD % / SOL %** picks the big headline number (the other one goes on the line under it).
- **Hide amounts** removes every token and dollar amount (the percentages stay).
- **Post text** is filled in for you. Once you edit it, toggles stop overwriting it.
- **Copy image** puts the PNG on the clipboard. **Download PNG** saves `pnl-<pair>-<order>.png`.
- **Post on X** copies the image, then opens X with the text ready. Press **Ctrl+V** in the post
  box to attach the image. X's post link can't carry an image, so the clipboard does it.
- A losing order turns the headline rose red. The card shows no wallet or order address.

Percentages: USD % = (withdrawal − deposit) in USD ÷ deposit USD. SOL % uses the same sum
in SOL. Both include the bonus once.

**Changing the look:** every colour, size and margin is in `LO_CONFIG.pnlCard` (`src/config.js`).
Changing a value there changes only the card, never the viewer. To nudge the big number by eye,
set `opticalNudgePx` (positive = left; 0 = exactly equal gaps). The row spacing comes from
`LoCore.balancedRow`, which is tested. It measures the drawn pixels of the text, not its box,
so the three gaps (edge→number, number→logo, logo→edge) come out equal.

**Logo:** put a PNG at `assets/logo.png` (square, transparent, ~400 px) and run
`python3 build.py`. With no logo the slot stays empty and the layout doesn't move.

**Picture:** `assets/background.jpg` (or .png) is embedded by the build. `pnlCard.backgroundImage.mode`
sets where it goes:
- `"slot"` (current): the whole picture, uncropped, shrunk into the space right of the big %.
  It replaces the logo.
- `"cover"`: fills the card, cropped around `focusY`.
- `"panel"`: full height on the right, fading left.

`overlay` darkens it in cover and panel modes. Delete the file to go back to the plain colour.

**Post on X can't paste for you:** a page isn't allowed to type into another site's tab (x.com).
The image is copied automatically when you click; you press Ctrl+V.
An image already attached to the post would need a public host (link preview) or X's API.
We put that off for the prototype.

## The fill animation is illustrative

The API returns only final totals per order, with no record of when each bin
filled. The animation therefore **assumes**:

- the deposit was spread evenly over the bins;
- fills started on the side the price approached from: a sell fills from the
  lowest bin upward (price rising), a buy from the highest bin downward (price
  falling);
- the pace was steady across the order's real open→close lifetime, squeezed into
  6 seconds (`animationMs` in `src/config.js`);
- it ends at the real final fill %.

With reduced motion turned on, the animation does not autoplay and opens on the
final state.

## Layout (one job per file)

| File | What it does |
|---|---|
| `src/config.js` | Every fixed value: API host, explorer/pool links, stablecoin mint addresses, page size, retries, animation length. The only place with hosts or mints. |
| `src/core.js` | Pure logic (no DOM, no network). Parses numbers, works out per-token USD prices with their time tags, bin count, the simulated per-bin fill at time t, duration, stablecoin-last pair order and price inversion, and builds the order model the views draw. |
| `src/meteora-client.js` | `MeteoraClient` makes GET requests to the Meteora API, follows pagination and retries HTTP 429 with back-off (honouring `Retry-After`). It never throws: it returns `{ok:false, error}`, and treats an unexpected reply shape as an error, not as "empty". |
| `src/views.js` | Turns models into HTML (pool header, order card) with every outside string escaped. `FillAnimationView` draws the bins and runs play/pause/scrub. |
| `src/share.js` | `ShareActions`: copy the card image, download it, or copy and open X's post page. Never throws; returns `{ok, note|error}`. Safe file names. |
| `src/pnl-card-view.js` | `PnlCardRenderer.draw` paints the card on a canvas from `LO_CONFIG.pnlCard`. `PnlCardDialog` is the popup (toggles, post text, buttons, Esc/backdrop to close). |
| `assets/logo.png`, `assets/background.jpg` | Optional card logo and picture, embedded by the build (see `assets/README.md`). |
| `src/app.js` | Wiring: form, input checks, loading with a stale-reply guard, rendering results, one animation at a time, one PnL popup at a time, address-bar restore. |
| `src/styles.css` | Theme (light/dark, reduced motion). |
| `src/index.template.html` | Page skeleton with `/*INLINE:file*/` markers. |
| `build.py` | Inlines `src/` into `dist/meteora-lo-viewer.html`. Run `python3 build.py` after editing `src/`. |
| `tests/viewer.test.js` | `node:test` suite (core, client and card HTML). |
| `tests/pnl-card.test.js` | `node:test` suite for the PnL card's numbers, headline switch, hide-amounts, row spacing, post text, X link, file names. |
| `tests/fixtures/*.json` | Real API replies captured 2026-12-08 from a public wallet (`kBDDVHnN…VVnwZ`, BTC-SOL pool `2tFYCTqY…VDmL`), found via its open limit orders on chain. |

**Adding features:** open orders use the same `pool` header shape
(`/wallets/{w}/limit_orders/open/pools[/{pool}]`). Add a client method, reuse
`buildOrderModel` where the fields match, and add a section in `app.js`.
Another chain or API host means editing `config.js`.

## Tests

```
node --test tests/*.test.js
```

31 tests. Four deliberate bugs were each caught: reversed fill direction, bonus
counted twice, wrong row-gap divisor, and loss colour never switching.

**Not covered by tests:**
- The PnL card's drawing and the popup. A headless browser run checked that the
  card draws, the toggles change it, the post text follows, and Esc closes it,
  with no script errors. How it looks is yours to judge.
- Copy image, Post on X and Download on a real desktop: the clipboard, pop-up
  blocking and X's composer. Headless can't test these.
- A loss card on real data (no losing order in the fixtures; a synthetic loss is tested).
- Layout, colours and the animation's look. No visual check was done; that is
  yours to do.
- Wallets with many pools or pages against the live API (pagination is tested
  with fakes only).
- Pools with a stablecoin as token X (inverted display) on real data. This is
  tested with synthetic data only; the captured pools were BTC-SOL and STONK-SOL.
- The bonus-inclusion fact on any order other than the one checked on chain.
- Live rate limiting.
