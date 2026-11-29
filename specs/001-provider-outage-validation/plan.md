# Implementation Plan: Provider Outage Validation

**Branch**: `main` | **Date**: 2026-11-25 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/001-provider-outage-validation/spec.md`

## Summary

Build an on-demand, test-only Node.js runner that checks the complete Awaria provider roster,
reads one current qualifying notice from each eligible public outage list, and exercises that
notice through a separately launched Tauri desktop working copy. The runner will use a reviewed
test manifest for public-list eligibility and source locations, isolate all Tauri app data per
run with a compile-feature-gated runtime path override, configure the sample locality and street,
and call the existing alert-fetch command. It will compare the source interval with the resulting
`UnifiedAlert` and write a Markdown report, JSON results, and best-effort local source captures.
The override is absent from default/release builds and the dev config overlay disables bundling.

## Technical Context

**Language/Version**: Node.js 24 for the runner and provider source readers; Rust 1.89 (edition
2024) for the existing Tauri app and a manifest-to-runtime roster check.

**Primary Dependencies**: Tauri 2.12.5 and Tauri CLI 2.11.4; existing `@playwright/test` 1.63.0
for attaching to the desktop WebView; existing `jsdom` 30.0.1 for source-reader fixtures and
HTML extraction. Reuse the current provider catalog, Tauri commands, and existing Node
dependencies. The app's existing `chrono`/`chrono-tz` parsing remains the behavior under test. Add
no application runtime dependency.

**Storage**: Per-run evidence under the already ignored `test-results/provider-validation/`
directory. Each run gets a dedicated Tauri app-data root for `settings.json`, SQLite state, cache,
logs, and WebView data; source captures, report, JSON results, and generated Tauri config overlay
stay under that run directory.

**Testing**: A deterministic manifest/source-reader suite runs without network access. The
explicit live command starts the desktop working copy and checks current official provider pages
one at a time. Existing Rust provider unit tests remain the fast parser regression layer; the
existing `live_provider_smoke_tests.rs` is not treated as proof of a parsed current notice.

**Target Platform**: Tauri desktop, first exercised on the repository's Windows/WebView2
development environment. Android and release builds are out of scope.

**Project Type**: Developer-only, on-demand end-to-end compatibility harness for a desktop app.

**Performance Goals**: No fixed wall-clock SLA. Test one notice per eligible provider, process
provider websites sequentially with bounded timeouts and restrained retries, and emit progress and
partial results so slow or unavailable sources do not hide completed checks.

**Constraints**: Every runtime provider must have an explicit eligible/excluded manifest entry.
Only official public outage lists are eligible; do not send a user's address to obtain a sample.
Network failures, no-current-outage cases, and application regressions must remain distinguishable.
Use a dedicated runtime app-data override and local ignored evidence directory. Do not modify the
default Tauri identifier, production settings, release bundle, or runtime UI. The override is
compiled only with the non-default `provider-validation` Cargo feature, requires an absolute
per-run directory environment variable, and the live dev config disables bundling. Runs are
maintainer-started and never gate builds.

**Scale/Scope**: The current inventory contains 68 providers in both `providers/catalog.json` and
`get_providers()`. Derive the roster dynamically and enforce exact ID coverage rather than
hard-coding 68. Test one first-qualifying notice per eligible provider per run.

## Constitution Check

**Pre-research gate: PASS.**

- **Accurate Source Fidelity**: Select a real notice, preserve its original message and raw time
  text, and never fabricate a missing street or outage time. Store the source URL, retrieval time,
  and capture hash where a copy is available.
- **Shared Address and Locality Semantics**: Configure the working copy with the notice's actual
  locality and street, resolve them through Awaria's existing TERYT commands where possible, and
  retain the resulting alert's address-match metadata alongside the time comparison.
- **Privacy and User Control**: Use a unique test app-data directory, one public sample address,
  and only the selected provider. Keep captures and reports local and ignored. Never read, copy, or
  overwrite normal user settings.
- **Cross-Surface Consistency**: This is a desktop-only validation tool and does not change
  provider behavior, generated catalog outputs, translations, or shipped Android/desktop UI.
- **Small, Reliable Changes**: Reuse existing Node, Playwright, Tauri commands, provider IDs, and
  parser output. Keep provider eligibility and source-reader code in test-only paths; the only app
  startup change is a `provider-validation`-feature-gated directory override, with no new runtime
  dependency or default/release behavior.
- **Development and Quality Workflow**: Provide deterministic checks for manifest coverage and
  source readers, then the explicitly requested on-demand live check. Report offline, live-source,
  parser, and app-process outcomes separately; do not put live checks in default CI or release
  workflows.

No constitution violations require an exception.

## Project Structure

### Documentation (this feature)

```text
specs/001-provider-outage-validation/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── tasks.md                 # Created by $speckit-tasks, not by this plan
```

There is no `contracts/` directory: the runner introduces no public Awaria API. Its maintainer
command and local report are documented in `quickstart.md` and described by the data model.

### Source Code (repository root)

```text
tests/
└── provider-validation/
    ├── providers.json               # Complete test-only eligibility/source manifest
    ├── run.mjs                      # On-demand runner and report orchestration
    ├── source-readers/              # Official-source notice extractors by provider
    ├── lib/                         # Time comparison, matching, and report helpers
    ├── fixtures/                    # Curated source-reader fixtures where permitted
    └── *.test.mjs                   # Offline manifest, reader, and comparison tests

src-tauri/tests/
└── provider_validation_manifest.rs  # Ensures manifest IDs equal runtime provider IDs

test-results/provider-validation/
└── <run-id>/                        # Ignored raw captures, config, reports, and app data

src-tauri/src/lib.rs                 # Runtime app-data override behind provider-validation feature
src-tauri/Cargo.toml                 # Non-default provider-validation feature and test-only PDF helper target
```

**Structure Decision**: Keep orchestration and source-specific evidence readers under the
existing `tests/` tree, alongside the current Playwright tests. Add Rust integration tests for
runtime manifest parity and PDF text extraction. A small `src-tauri/src/lib.rs` hook applies the
app-data override only when the non-default `provider-validation` feature is enabled and a
per-run absolute environment path is supplied. The temporary CLI config overlay only sets
`bundle.active=false`; this avoids passing the Tauri 2.12-only `appDirectoriesOverride` property
through the repository's older 2.11.4 CLI schema. No validation code is added to `public/`,
generated catalogs, or release resources, and default builds do not enable the feature.

## Design

1. **Preflight roster check**: Before any provider URL request, run the Rust manifest parity test
   from the live entrypoint. It compares IDs in the test manifest with `providers/catalog.json`
   and `get_providers()` and aborts the run on a mismatch. Eligibility is explicit: a public-list
   entry has an official source and reader; an excluded entry has a reason. Do not infer
   eligibility from utility, add-on, or WebView flags.
2. **Collect and select a source sample**: Visit official public sources sequentially. Each
   provider reader identifies the first current notice in displayed order with locality, street,
   and explicit start/end values, preserving its visible message and source time zone/precision.
   Save the response body when permitted and possible; always record URL, retrieval time, response
   status, and a content hash when a body is available. Confirmed empty lists or lists with only
   ended notices are `SKIPPED`; current notices that lack a parseable street or explicit interval,
   or use an unrecognized format, are `UNRECOGNIZED`. Unavailable required sources are `FAIL` at
   `source-fetch`. Do not report source failures as app parser failures.
3. **Prepare an isolated desktop process**: Generate a temporary Tauri config overlay that sets
   `bundle.active=false`. Start the working copy with `tauri dev --features provider-validation
   --config <overlay>`, setting `AWARIA_PROVIDER_VALIDATION_APP_DATA_DIR` to the run's dedicated
   absolute app-data root and using a unique WebView2 debugging port. In `src-tauri/src/lib.rs`,
   apply `appDirectoriesOverride` through `Context::config_mut()` only under the non-default
   `provider-validation` Cargo feature; fail startup if its path is absent or relative. Attach
   Playwright over CDP, following the existing desktop accessibility-test pattern. Never start
   the ordinary app against its normal data directory.
4. **Exercise Awaria's actual command path**: For each eligible sample, use the running WebView's
   Tauri bridge to save one temporary address and enable only that provider. Resolve the locality
   and street with the existing TERYT commands when needed. If TERYT cannot produce a valid test
   address, record `FAIL` at `address-resolution` and do not call the provider or substitute a
   street. Then invoke `fetch_all_alerts` for the single provider with a non-cache-only request.
   Saving settings clears the app's caches; the unique app-data root also starts with an empty
   SQLite cache. Read the structured response, including `UnifiedAlert` dates/message/location/
   address match and `is_stale`/`is_offline` flags.
5. **Match and compare**: Identify the app alert using provider ID, sample locality/street, and
   source-message identity signals; do not use timestamp equality to select the alert being checked
   and do not require exact message equality. Report optional address-index/local-match metadata.
   Normalize source and app values into precision-aware date/time components in the source's
   declared time zone rather than relying on the host machine's locale. If a local time is
   ambiguous or missing, do not guess. If the source changes between capture and app fetch and the
   same qualifying notice cannot be identified, mark the result `FAIL` at `match`; if a recheck
   confirms the current list is empty or every notice has ended, mark it `SKIPPED`; a current
   notice that cannot be interpreted remains `UNRECOGNIZED`. A missing app alert,
   stale/offline app response after a source sample was retrieved, or time mismatch is `FAIL`.
6. **Report and clean up**: Emit one result for every current provider, summary counts, run and
   app build identifiers, source and app messages, expected and parsed times, source evidence
   reference, status, and reason. If interrupted, emit a `FAIL`/`orchestration` row for every
   eligible provider not reached, retain `EXCLUDED` rows, and set `completed=false`. Reserve
   `SKIPPED` only when sources confirm no current notices or only ended notices. Save Markdown and JSON locally. On shutdown,
   terminate only the process tree started by this run; retain the ignored evidence directory for
   review.

The on-demand command should be `npm run test:provider-validation:live`. A separate
`npm run test:provider-validation:fixtures` command runs the offline checks. Neither is part of
`npm test`, `npm run build`, the release workflow, or scheduled CI.

## Complexity Tracking

No constitution violations identified.

## Post-design Constitution Check

**PASS.** The design preserves provider-source truth, uses the catalog only for provider identity
and labels, applies real source streets through existing settings, isolates all settings and
caches, and keeps the runner, feature-gated override, config overlay, captures, and report out of
default/released Awaria builds.
The live network check is explicit and sequential; no scheduled or build-blocking execution is
introduced.
