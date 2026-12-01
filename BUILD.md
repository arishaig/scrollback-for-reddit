# Build instructions

Scrollback for Reddit is plain JavaScript with **no transpiling, bundling or minification**.
The files in `src/` are the exact files that ship in the add-on. The build only copies them
into a zip next to a generated `manifest.json`.

## Requirements

- Linux or macOS (any OS with a POSIX shell)
- Python 3.8 or newer (the package script uses only the standard library)
- Node.js 20 or newer and npm: only to run the tests, or to regenerate
  `src/lib/tz-coords.js`. Not needed to build the add-on. Developed with Node 22 and Python 3.14.

## Build the Firefox add-on

```sh
npm run package        # same as: sh scripts/package.sh
```

This writes:

- `dist/scrollback-for-reddit-<version>-firefox.zip`: the package submitted to Mozilla
- `dist/scrollback-for-reddit-<version>-chrome.zip`: the Chromium package
- `dist/firefox/`: the unpacked Firefox build

`scripts/package.sh` does the following and nothing else:

1. Reads `manifest.json` (the Chromium manifest).
2. For Firefox it replaces `background.service_worker` with `background.scripts`
   (Firefox MV3 has no service worker). The Firefox manifest keeps `browser_specific_settings`
   (add-on ID, minimum versions, data-collection declaration). The Chromium one drops it.
3. Zips that `manifest.json` together with every `*.js` file under `src/`, unchanged.

The two zips differ from the repository only by that manifest, so the archive contents can be
compared directly with `src/`.

## Data files

`src/lib/tz-coords.js` is a plain, hand-readable data table (time zone name → latitude and
longitude, used to estimate sunrise and sunset) taken from the public-domain IANA time zone
database. It is not produced by any build step.

## Tests (optional)

```sh
npm install
npm test               # unit tests
npm run test:e2e       # needs Chromium; headless, against a synthetic fixture
```

## Lint (optional)

```sh
npx web-ext@8 lint --source-dir dist/firefox
```

## Third-party code

None is bundled. `fake-indexeddb` (a dev dependency in `package.json`) is used by the unit tests
only and is not included in the add-on.
