# assets/

Put your PnL-card logo here as **logo.png** (square works best, transparent background, ~400×400 px),
then run `python3 build.py`. The build embeds it into the single HTML file.
No logo.png → the logo slot on the card stays empty (the layout does not shift).

**background.jpg** (or .png): the card picture. Where it goes is set in `config.js` → `pnlCard.backgroundImage`
(`slot` = whole picture right of the big %; `cover`; `panel`). Delete it for a plain card.
