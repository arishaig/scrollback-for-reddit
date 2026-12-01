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

## The one generated file

`src/lib/tz-coords.js` (a time zone name → latitude/longitude table, used to estimate
sunrise and sunset) is generated, and the generated file is committed. Regenerate it with:

```sh
node scripts/gen-tz-coords.mjs
```

It reads a pinned, public-domain copy of the IANA time zone database
(`scripts/tzdata/zone1970.tab`, `zone.tab`, `tzdata.zi`, release 2026f) and writes
`src/lib/tz-coords.js`. The output is byte-identical to the committed file. This step is not part
of `npm run package`.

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
