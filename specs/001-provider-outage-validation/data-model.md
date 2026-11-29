# Data Model: Provider Outage Validation

## Provider Validation Definition

One test-only manifest entry per implemented Awaria provider.

| Field | Meaning | Validation |
|---|---|---|
| `providerId` | Stable serialized Awaria provider ID | Unique; must exist in both catalog and runtime provider IDs |
| `eligibility` | `public-list` or `excluded` | Required for every current provider |
| `sourceUrl` | Official outage-list page/feed | Required for `public-list`; omitted for excluded providers |
| `sourceReader` | Test-only extraction adapter | Required for `public-list` |
| `timeZone` | Zone used for source-local notice times | Explicit per source when the page omits an offset |
| `exclusionReason` | Why live public-list validation is unavailable | Required for `excluded` |

The manifest is test-only. Provider display names and labels are read from
`providers/catalog.json`; eligibility is never inferred from utility, add-on, or WebView metadata.

## Validation Run

Represents one maintainer-started execution.

| Field | Meaning | Validation |
|---|---|---|
| `runId` | Unique run identifier | Unique and used to scope local artifacts and app data |
| `startedAt` / `finishedAt` | Run bounds | ISO 8601 timestamps with offset |
| `completed` | Whether all roster entries were reached | False when interrupted or preflight fails |
| `appVersion` / `buildId` | Working-copy identity | Record when available |
| `results` | One `Provider Result` per provider ID | No missing or duplicate provider IDs |
| `summary` | Counts by result state | Counts reconcile with result rows |

## Source Snapshot

Evidence retrieved from an official provider source.

| Field | Meaning | Validation |
|---|---|---|
| `providerId` | Provider owning the source | Must match the run result |
| `requestedUrl` | Official source URL | Required even when retrieval fails |
| `retrievedAt` | Retrieval time | ISO 8601 timestamp with offset |
| `httpStatus` / `contentType` | Response metadata | Present when a response is received |
| `savedPath` | Local body copy reference | Optional; present only when a copy is available and permitted |
| `sha256` | Hash of saved source bytes | Required when `savedPath` is present |

## Outage Sample

One current notice selected from a public list.

| Field | Meaning | Validation |
|---|---|---|
| `noticeKey` | Stable source identity, or a derived fingerprint | Must tie source evidence to the app result |
| `locality` / `street` | Actual affected locality and street | Must be visible in the source notice |
| `localityIsProviderScoped` | Whether the source reader resolved the locality from a configured provider scope or declared service-locality list | Optional boolean; only a `true` value allows resolving duplicate TERYT city names to a unique locality of type `miasto` |
| `streetAliases` | Source street forms that can appear in the Awaria message | Optional array of non-empty strings; the canonical `street` remains the TERYT address used for test settings |
| `sourceMessage` | Provider's original notice text | Preserve for report review; do not require app text equality |
| `sourceStartRaw` / `sourceEndRaw` | Original displayed interval | Preserve raw values and precision |
| `sourceStart` / `sourceEnd` | Normalized comparison instants | Require explicit source times and source time zone/offset |
| `sourceEvidence` | URL and snapshot reference | Must point to the source response or explain why no copy exists |

At most one qualifying sample is used per eligible provider per run: the first qualifying notice
in the provider's displayed order. Do not synthesize missing street or time values.

## App Alert Observation

The structured result returned by the running Awaria working copy for the selected provider.

| Field | Meaning |
|---|---|
| `source` | Provider ID from `UnifiedAlert` |
| `startDate` / `endDate` | Awaria-parsed interval |
| `message` | Awaria's alert message |
| `location` | Parsed alert locality/street context |
| `addressIndex` / `isLocal` | Match to the temporary test address (`addressIndex` is the serialized Rust field name) |
| `is_stale` / `is_offline` | Whether the app returned cached or offline data |

`addressIndex` and `isLocal` come from the selected `UnifiedAlert`. `is_stale` and `is_offline`
are copied from its enclosing `AlertsResponse` so each observation retains fetch freshness state.

The comparison must use the actual Tauri command response, not a second call to the same provider
parser in a standalone test process.

## Provider Result

One provider's outcome within a run.

| Field | Meaning |
|---|---|
| `providerId` / `providerName` | Stable identity and report label |
| `status` | `PASS`, `FAIL`, `UNRECOGNIZED`, `SKIPPED`, or `EXCLUDED` |
| `stage` | `provider-eligibility`, `source-fetch`, `source-extraction`, `sample-selection`, `address-resolution`, `app-fetch`, `match`, `time-comparison`, or `orchestration` |
| `reason` | Human-readable explanation for non-pass results |
| `sample` | Zero or one `Outage Sample` |
| `appAlert` | Zero or one matched `App Alert Observation` |
| `evidence` | Source URL, saved copy/hash, app version, and timing details |

### State and Validation Rules

- Every provider ID in the live catalog/runtime roster receives exactly one result row.
- An excluded provider has an explicit reason and does not trigger a provider request.
- `SKIPPED` is reserved for a source that confirms there are no current notices, or where every notice has ended.
- A current notice that the test reader cannot interpret, or that lacks a required street or interval field, is `UNRECOGNIZED`; the app parser has not been evaluated for that notice.
- A source with date/time candidates that cannot be turned into an explicit interval is `UNRECOGNIZED` at `source-extraction`; do not infer omitted values.
- A qualifying sample locality/street that cannot be resolved to a valid temporary Awaria address yields `FAIL` at `address-resolution`; no alternate address is substituted.
- `PASS` requires a uniquely matched current app alert tied to the sample locality/street, a non-stale/non-offline response, and start/end values matching the source interval at its stated precision. Record `address_index` and `isLocal` when present; missing optional match metadata alone is not a failure.
- A source change that identifies a different qualifying notice or prevents confident matching yields `FAIL` at `match`; a recheck yields `SKIPPED` only when the source confirms an empty current list or that all notices have ended. An unrecognized current notice remains `UNRECOGNIZED`.
- A source sample that Awaria cannot produce or match, an app time parse failure, or a time mismatch yields `FAIL` with a stage and evidence.
- Every provider has exactly one result row. If a run is interrupted, preserve completed rows, add `FAIL`/`orchestration` rows for eligible providers not reached, retain `EXCLUDED` for excluded providers, and set `ValidationRun.completed` to false. `SKIPPED` is reserved for sources that confirm no current notices or only ended notices.
- One provider result must not depend on another provider's result; partial results survive interruption.
