# Quickstart: Provider Outage Validation

This guide describes the intended workflow after implementation. The live command is deliberately
manual: it reads official provider websites and starts a separate desktop working copy.

## Prerequisites

- A Windows desktop development environment with the repository's Node, Rust, and WebView2
  toolchains installed.
- Dependencies installed with `npm ci`.
- Network access to the official provider websites being checked.
- A complete, reviewed provider-validation manifest. The preflight check must stop before network
  access if any current provider is missing an eligibility decision.

The live run uses no personal address. It creates temporary app data and a sample address from a
public outage notice under a unique ignored run directory.

## Run Offline Checks

```powershell
npm run test:provider-validation:fixtures
```

Expected result: manifest coverage and source-reader/comparison fixtures pass without accessing
provider websites or starting Awaria.

## Run Live Desktop Validation

```powershell
npm run test:provider-validation:live
```

Before contacting a provider, the runner checks that the manifest, catalog, and Rust runtime
provider IDs match; it stops without network requests if they do not. It then checks every current
provider entry, records exclusions, reads eligible public lists sequentially, selects one
qualifying notice per provider, and starts a Tauri desktop working copy with isolated app data.
The launcher enables the non-default `provider-validation` Cargo feature and supplies
`AWARIA_PROVIDER_VALIDATION_APP_DATA_DIR` for the run. For each sample it sets the temporary
locality/street and enabled provider, then reads the fresh `fetch_all_alerts` response.

Expected outputs under `test-results/provider-validation/<run-id>/`:

- `report.md` — readable provider-by-provider comparison and summary.
- `results.json` — structured results for later inspection.
- `sources/` — best-effort copies of provider responses, with URL, retrieval time, and hashes.
- `app-data/` — isolated settings, cache, log, and WebView data for the working copy.
- `tauri-validation-config.json` — temporary dev overlay that disables bundling; the feature-
  gated runtime uses `AWARIA_PROVIDER_VALIDATION_APP_DATA_DIR` for the isolated app data.

Each provider is reported as `PASS`, `FAIL`, `UNRECOGNIZED`, `SKIPPED`, or `EXCLUDED`. The report distinguishes
source retrieval/extraction problems from Awaria fetch, address-match, and date-parse problems.
If the source changes to another qualifying notice or the app result cannot be tied confidently
to the captured notice, the result is `FAIL` at `match`. A recheck is `SKIPPED` only when it
confirms an empty current list or that all listed notices have ended; an unrecognized current
notice remains `UNRECOGNIZED`.

If the official source cannot be reached or a required source endpoint is unavailable, that
provider is `FAIL` at `source-fetch`. If a qualifying sample street cannot be resolved into a
temporary Awaria address, it is `FAIL` at `address-resolution`; the harness does not substitute an
address. If a source's current notices or empty-list state cannot be interpreted by its reader,
it is `UNRECOGNIZED` at `source-extraction`, separately from an Awaria parser failure. A current notice containing a date
and multiple time values that the reader cannot turn into an explicit interval is `UNRECOGNIZED`.
A provider is `SKIPPED` only when the source confirms there are no current notices or all notices
have ended. Current notices missing a street or explicit endpoint are `UNRECOGNIZED`.
If the run is interrupted, eligible providers not reached receive `FAIL` at `orchestration`,
excluded providers remain `EXCLUDED`, and the report marks the run incomplete. `SKIPPED` is reserved
for providers whose source confirms there are no current notices or all notices have ended.

## Review and Cleanup

Open `report.md`, then follow its source-copy references for failures or inconclusive results.
Evidence remains local under the ignored `test-results/` directory so a maintainer can inspect it
after the app exits. Remove old run directories manually when they are no longer useful. The
runner must terminate only the Tauri process tree it started and must not alter the installed
Awaria settings or database.
