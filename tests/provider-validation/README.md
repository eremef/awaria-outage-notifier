# Provider validation harness

This directory contains development-only checks for current public outage lists. Nothing here is
part of Awaria's shipped UI or release bundle.

## Prerequisites

- Node.js 24, the repository's Rust toolchain, and dependencies installed with `npm ci`.
- Windows WebView2 for the working copy and browser-rendered provider sources.
- Network access to the official public provider pages being validated.

```powershell
npm run test:provider-validation:fixtures
npm run test:provider-validation:live
```

The fixture command is offline. The live command is explicitly maintainer-started, checks the
complete provider roster, and launches a desktop working copy with a unique Tauri data directory.
It runs the Rust manifest-parity preflight before contacting any provider website. Use only the
public notice sample address selected by the source reader; the command must never read or modify
normal Awaria app data.

The live launcher enables the non-default Cargo feature `provider-validation` and supplies
`AWARIA_PROVIDER_VALIDATION_APP_DATA_DIR` for that run. The Tauri startup override is compiled only
with that feature; the CLI config overlay disables bundling.

The live command starts Node with `--use-system-ca`, so HTTPS source requests use the machine's
trusted certificate store as well as Node's bundled certificates. TLS certificate verification
remains enabled, and fetch errors retain the underlying code when the runtime provides one.

The preflight compares the test-only provider manifest with `providers/catalog.json` and the
registered Rust provider set. A mismatch stops the live command before source requests. Eligible
sources are read sequentially, with at most one retry for transient network/server failures and no
retry for rate-limited responses. Each provider gets one current notice sample; readers preserve
the original message and time strings and use the provider's declared time zone.

Reports, source snapshots, and temporary app data are retained locally under the ignored
`test-results/provider-validation/<run-id>/` directory for review. They are not uploaded or
included in releases or the Home Assistant add-on build context.

Result states are `PASS`, `FAIL`, `UNRECOGNIZED`, `SKIPPED`, and `EXCLUDED`. An unavailable official source is
`FAIL` at `source-fetch`; a source whose current notices or empty-list state its reader cannot
interpret is `UNRECOGNIZED`; an unresolved TERYT address for a qualifying sample is `FAIL` at
`address-resolution`. A current notice the reader cannot interpret or that lacks a testable street
or interval is `UNRECOGNIZED`, not an Awaria parser failure. `SKIPPED` is reserved for sources that
confirm there are no current notices or all notices have ended. An interrupted run records
`FAIL`/`orchestration` for eligible providers not reached and marks the run incomplete.
