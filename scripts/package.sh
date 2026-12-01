#!/bin/sh
# Builds browser-specific outputs from manifest.json (which is the Chrome/Chromium manifest):
#   dist/scrollback-for-reddit-<version>-chrome.zip    store-ready
#   dist/scrollback-for-reddit-<version>-firefox.zip   store-ready (background scripts, no service worker)
#   dist/firefox/                                   unpacked Firefox build, for about:debugging
# Chromium loads the project folder unpacked as-is.
set -eu
cd "$(dirname "$0")/.."
mkdir -p dist
python3 - <<'PY'
import json, pathlib, shutil, zipfile
m = json.loads(pathlib.Path("manifest.json").read_text())
files = sorted(str(p) for p in pathlib.Path("src").rglob("*.js"))
firefox = json.loads(json.dumps(m))
firefox["background"] = {"scripts": [m["background"]["service_worker"]]}
chrome = json.loads(json.dumps(m))
chrome.pop("browser_specific_settings", None)
for target, manifest in (("chrome", chrome), ("firefox", firefox)):
    out = pathlib.Path(f"dist/scrollback-for-reddit-{m['version']}-{target}.zip")
    out.unlink(missing_ok=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", json.dumps(manifest, indent=2) + "\n")
        for f in files:
            z.write(f)
    print(out)
unpacked = pathlib.Path("dist/firefox")
shutil.rmtree(unpacked, ignore_errors=True)
for f in files:
    (unpacked / f).parent.mkdir(parents=True, exist_ok=True)
    shutil.copy(f, unpacked / f)
(unpacked / "manifest.json").write_text(json.dumps(firefox, indent=2) + "\n")
print(unpacked)
PY
