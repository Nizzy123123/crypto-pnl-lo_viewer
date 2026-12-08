#!/usr/bin/env python3
"""
build.py — inlines src/*.js and src/styles.css into ONE self-contained HTML file.

Why: the page must run with nothing to download, yet the source stays split by
job (config / core / client / views / share / pnl card / app) for maintainers and for Node tests.
Usage:  python3 build.py        -> writes dist/meteora-lo-viewer.html
Pictures: assets/logo.png and assets/background.jpg, if present, are embedded as data URLs.
Invariant: every /*INLINE:name*/ marker must match exactly one file, or the build fails.
"""
import base64, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent
SRC = ROOT / "src"
OUT = ROOT / "dist" / "meteora-lo-viewer.html"
ASSETS = ROOT / "assets"
# Optional pictures for the PnL card: name in LO_ASSETS -> file names tried in order.
ASSET_FILES = {
    "logo": ["logo.png"],
    "background": ["background.jpg", "background.jpeg", "background.png"],
}
MIME = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg"}


def assets_js():
    """Return the JS line defining LO_ASSETS: each picture as a data URL, or null if absent."""
    parts = []
    for name, files in ASSET_FILES.items():
        found = next((ASSETS / f for f in files if (ASSETS / f).is_file()), None)
        if found is None:
            parts.append(f'"{name}": null')
            continue
        data = base64.b64encode(found.read_bytes()).decode("ascii")
        parts.append(f'"{name}": "data:{MIME[found.suffix.lower()]};base64,{data}"')
    return "const LO_ASSETS = { " + ", ".join(parts) + " };"



def main():
    """Replace each marker with the named file's contents and write the result."""
    html = (SRC / "index.template.html").read_text(encoding="utf-8")
    markers = re.findall(r"/\*INLINE:([\w.\-]+)\*/", html)
    if not markers:
        sys.exit("build: no INLINE markers found")
    for name in markers:
        path = SRC / name
        if not path.is_file():
            sys.exit(f"build: missing source file {name}")
        body = path.read_text(encoding="utf-8")
        if "</script" in body.lower() and name.endswith(".js"):
            sys.exit(f"build: {name} contains '</script', which would break the page")
        html = html.replace(f"/*INLINE:{name}*/", body, 1)
    if "/*INLINE_ASSETS*/" not in html:
        sys.exit("build: missing /*INLINE_ASSETS*/ marker")
    html = html.replace("/*INLINE_ASSETS*/", assets_js(), 1)
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(html, encoding="utf-8")
    print(f"build: wrote {OUT.relative_to(ROOT)} ({len(html):,} bytes)")


if __name__ == "__main__":
    main()
