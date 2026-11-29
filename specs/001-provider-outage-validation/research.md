# Research: Provider Outage Validation

## Decisions

### 1. Use a test-only provider validation manifest

**Decision**: Keep a manifest under `tests/provider-validation/` with one entry for every
implemented provider. Eligible entries name the official public outage-list source and a
source-reader; excluded entries carry a reason. Check its IDs against both `providers/catalog.json`
and `get_providers()` before making network requests.

**Rationale**: The catalog currently contains 68 providers and provides stable IDs and labels, but
it does not describe public-list eligibility or official live source URLs. Its `webviewOnly` and
add-on capability metadata answer different questions. A separate test-only manifest avoids
propagating validation URLs or test behavior into generated production registries.

**Alternatives considered**:

- Add live-test fields to `providers/catalog.json`: rejected for the first version because the
  catalog generator feeds several shipped consumers; test-only source details should not be
  copied into production output.
- Infer eligibility from provider utility or WebView/add-on flags: rejected because those fields
  do not say whether a provider publishes a public outage list.
- Keep a partial list of only known eligible providers: rejected because newly added providers
  could silently escape validation.

### 2. Exercise the desktop working copy through its existing Tauri command

**Decision**: A Node runner starts a separate Tauri dev process, connects to its WebView through
Playwright CDP, saves a temporary sample address and provider selection, and invokes the existing
`fetch_all_alerts` command to read structured `AlertsResponse` data.

**Rationale**: The existing app command reads `settings.json`, applies provider applicability and
address matching, calls the registered provider, and returns `UnifiedAlert` values plus stale and
offline indicators. Reading the command response exposes exact parsed dates and messages without
depending on localized UI text. `save_settings` clears caches between samples.

**Alternatives considered**:

- Call every provider's `AlertProvider::fetch` directly in a Rust integration test: rejected as
  the only validation path because it bypasses the running app's settings, cache, and Tauri command
  flow. Keep ordinary provider unit tests for fast parser coverage.
- Compare only rendered card text: rejected because it is localized/formatted and loses precise
  timestamp and status fields.
- Add a new runtime/debug command to Awaria: rejected because the current command already returns
  the needed data and no application code is required.

### 3. Isolate all Tauri-owned data with a per-run config overlay

**Decision**: Generate a temporary Tauri config overlay for each run that sets
`bundle.active=false`. Start the dev app with `tauri dev --features provider-validation --config
<overlay>`, passing an absolute per-run `AWARIA_PROVIDER_VALIDATION_APP_DATA_DIR`. A
`provider-validation`-feature-gated startup block in `src-tauri/src/lib.rs` applies
`appDirectoriesOverride` through `Context::config_mut()` and refuses to run without that
per-run directory.

**Rationale**: Awaria stores `settings.json` and `state.db` under `app.path().app_data_dir()`.
Tauri 2.12 added `appDirectoriesOverride`, which redirects app data, cache, logs, and other
Tauri-owned app directories. The repository's Tauri runtime is 2.12.5 but its CLI is 2.11.4; the
first live attempt confirmed that the older CLI rejects `appDirectoriesOverride` in a CLI overlay
as an unknown config property. Setting the override at runtime through `Context::config_mut()`
uses the version-matched runtime API without upgrading the CLI, and the non-default feature keeps
the override out of ordinary/release builds. The bundle-disabled overlay, unique data root, and
unchanged identifier prevent writes to the installed app's settings, database, or WebView profile.

**Alternatives considered**:

- Launch ordinary `tauri dev` with its default configuration: rejected because it resolves to
  Awaria's normal application data directory.
- Put `appDirectoriesOverride` directly in a CLI config overlay: rejected because the installed
  Tauri CLI 2.11.4 rejects this Tauri 2.12 field before launching.
- Copy and restore the user's settings: rejected because restoration can fail and cache/database
  state would still be shared.
- Change the committed application identifier: rejected because release identity must not change
  for a test-only feature.

**Official references**: [Tauri configuration: app directory overrides](https://v2.tauri.app/reference/config/),
[Tauri configuration overlays](https://v2.tauri.app/develop/configuration-files/),
[Tauri CLI `--config` and feature options](https://v2.tauri.app/reference/cli/), and the
[Tauri `Context::config_mut` API](https://docs.rs/tauri/2.12.5/tauri/struct.Context.html#method.config_mut).
The override was added in [Tauri 2.12.0](https://v2.tauri.app/release/tauri/v2.12.0/), so it is
available in the repository's Tauri 2.12.5 runtime.

### 4. Keep source expectations independent from Awaria's parser

**Decision**: Each eligible provider gets a test-only reader that fetches its official page and
extracts one current notice's visible message, locality, street, and source interval independently
of the Rust provider parser. Store the raw response best-effort with URL, retrieval time, status,
and hash so a mismatch can be reviewed.

**Rationale**: Comparing Awaria's parsed value to a second execution of the same parser would only
prove the parser agrees with itself. A separate source reader provides an independent expected
value while the running app exercises the production parser. Provider-specific formats require
explicit adapters; a single generic HTML selector would silently miss structural differences.
Readers normalize both intervals using the source's declared time zone and displayed precision,
not the host locale; ambiguous or absent values are not guessed.

**Alternatives considered**:

- Treat the source list as successfully parsed whenever Awaria returns an alert: rejected because
  this has no independent expected start/end values.
- Depend only on saved fixtures: rejected as the primary check because the requested assurance is
  against current public provider data. Fixtures remain useful for offline reader regression tests.
- Require every provider to save a raw page: rejected because some sources may block or not permit
  a useful disk copy; the report can still preserve source URL, timestamp, and extraction result.

### 5. Make live validation opt-in, sequential, and local

**Decision**: Expose explicit `fixtures` and `live` npm scripts. The live script is maintainer-run,
checks one first-qualifying notice per eligible provider sequentially, never runs in default test,
build, scheduled CI, or release workflows, and keeps artifacts in ignored `test-results/`.

**Rationale**: Provider websites are external and may be empty, unavailable, or block automated
requests. A manual run follows the feature clarification, avoids flaky release gates, and limits
load on provider services. Sequential reads and a bounded retry policy keep requests controlled.

**Alternatives considered**:

- Run on every pull request and block builds on network failures: rejected by the chosen on-demand
  scope and the nondeterministic availability of external sources.
- Run all providers concurrently: rejected because it creates unnecessary request bursts and makes
  provider-side throttling more likely.

**Official reference**: [Playwright `connectOverCDP`](https://playwright.dev/docs/api/class-browsertype)
supports Chromium-based targets and notes lower fidelity than Playwright's native protocol. The
existing `tests/a11y.spec.js` already uses this local WebView attachment pattern; keep usage narrow
to invoking commands and collecting results.

## Repository Evidence

- `src-tauri/tests/live_provider_smoke_tests.rs` is already ignored and feature-gated, but it uses
  two hard-coded addresses, filters many network errors, and accepts empty alerts. It does not
  compare a current source notice with parsed times.
- `src-tauri/src/api_logic.rs` defines `AlertProvider`, `Settings`, `AddressEntry`, and
  `UnifiedAlert`; the latter carries source, start/end date, message, location, address index, and
  local-match state.
- `src-tauri/src/lib.rs::settings_path()` and `fetch_all_alerts_internal()` show the settings and
  refresh path. `save_settings` clears app caches, while `fetch_all_alerts` exposes structured
  response data to the frontend.
- `src-tauri/src/state_db.rs::get_state_db_path()` keeps persistent cache state under Tauri's app
  data directory too, so settings-only isolation is insufficient; the full app directory must be
  isolated.
- `tests/a11y.spec.js` already launches Tauri dev with WebView2 remote debugging and connects
  Playwright over CDP. It currently uses fixed port 9222 and does not isolate application data.
- `providers/README.md` defines `providers/catalog.json` as the provider metadata source of truth;
  source URLs and public-list eligibility are not part of its current schema.

## Risks to Resolve During Implementation

- Some public lists may require browser rendering, PDF extraction, pagination, cookies, or source-
  specific date interpretation. The manifest must identify these cases rather than silently
  downgrading them to excluded.
- A notice may disappear between source capture and app fetch. Recheck the source once when needed;
  if the exact notice cannot be matched, report `FAIL` at `match`; only a recheck confirming no
  qualifying current notice remains is `SKIPPED`.
- A current notice street might not resolve through bundled TERYT. Record it as `FAIL` at
  `address-resolution`, do not substitute another street, and do not count it as a parser pass.
- Awaria may return cached or offline data. Use unique per-run app directories, save settings
  between providers to clear caches, and reject stale/offline results as passing evidence.
- Date-only notices, daylight-saving transitions, and differing displayed precision require
  source-specific normalization and a clear comparison tolerance; never infer omitted times.
