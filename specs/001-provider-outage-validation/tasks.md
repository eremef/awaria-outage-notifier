# Tasks: Provider Outage Validation

**Input**: Design documents from `/specs/001-provider-outage-validation/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [quickstart.md](quickstart.md)

**Tests**: Offline manifest, source-reader, comparison, and report tests are included because the feature explicitly requires validation. The live provider run remains opt-in and maintainer-started.

**Organization**: Tasks are grouped by the three prioritized user stories. The complete manifest and shared desktop/test infrastructure are foundational prerequisites.

## Format

Every task uses `- [ ] Tnnn [P?] [USn?] Description with file path`.

- **[P]** means the task can run in parallel with tasks touching different files and having no unfinished dependency.
- **[USn]** maps a task in a user-story phase to the corresponding story in `spec.md`.
- Tests are written before their corresponding implementation tasks.

## Phase 1: Setup

**Purpose**: Establish the explicitly invoked, test-only workspace.

- [X] T001 [P] Add `test:provider-validation:fixtures` and `test:provider-validation:live` scripts in `package.json`; make the live entrypoint call `tests/provider-validation/run.mjs --live`, and keep both scripts out of default `test`, `build`, and release workflows.
- [X] T002 [P] Create `tests/provider-validation/README.md` documenting the development-only boundary, local `test-results/provider-validation/` output, and the rule that the live runner never uses normal Awaria app data.

---

## Phase 2: Foundational

**Purpose**: Build the complete provider roster, shared result model, comparison helpers, and isolated desktop control needed by every story.

- [X] T003 [P] Add manifest validation tests in `tests/provider-validation/manifest.test.mjs` for unique IDs, valid eligibility values, required public-source fields, and exclusion reasons.
- [X] T004 Implement `tests/provider-validation/providers.json` and `tests/provider-validation/lib/manifest.mjs` with one definition for every catalog provider, an official source and reader for each public-list provider, and a reason for each excluded provider; enforce `ProviderValidationDefinition.providerId`, `ProviderValidationDefinition.eligibility`, `ProviderValidationDefinition.sourceUrl`, `ProviderValidationDefinition.sourceReader`, `ProviderValidationDefinition.timeZone`, and `ProviderValidationDefinition.exclusionReason` as defined in [data-model.md#provider-validation-definition](data-model.md#provider-validation-definition).
- [X] T005 Add `src-tauri/tests/provider_validation_manifest.rs` to compare manifest provider IDs with both `providers/catalog.json` and `app_lib::get_providers()` so a missing or unknown provider fails before any live source is contacted.
- [X] T006 [P] Add model validation tests in `tests/provider-validation/lib/model.test.mjs` for required fields, optional captures, valid statuses, per-provider uniqueness, and completed/partial run summaries.
- [X] T007 Implement entity validation and normalization in `tests/provider-validation/lib/model.mjs`; enforce `ValidationRun.runId`, `ValidationRun.startedAt`, `ValidationRun.finishedAt`, `ValidationRun.completed`, `ValidationRun.appVersion`, `ValidationRun.buildId`, `ValidationRun.results`, `ValidationRun.summary`; `SourceSnapshot.providerId`, `SourceSnapshot.requestedUrl`, `SourceSnapshot.retrievedAt`, `SourceSnapshot.httpStatus`, `SourceSnapshot.contentType`, `SourceSnapshot.savedPath`, `SourceSnapshot.sha256`; `OutageSample.noticeKey`, `OutageSample.locality`, `OutageSample.street`, `OutageSample.sourceMessage`, `OutageSample.sourceStartRaw`, `OutageSample.sourceEndRaw`, `OutageSample.sourceStart`, `OutageSample.sourceEnd`, `OutageSample.sourceEvidence`; `AppAlertObservation.source`, `AppAlertObservation.startDate`, `AppAlertObservation.endDate`, `AppAlertObservation.message`, `AppAlertObservation.location`, `AppAlertObservation.addressIndex`, `AppAlertObservation.isLocal`, `AppAlertObservation.is_stale`, `AppAlertObservation.is_offline`; and `ProviderResult.providerId`, `ProviderResult.providerName`, `ProviderResult.status`, `ProviderResult.stage`, `ProviderResult.reason`, `ProviderResult.sample`, `ProviderResult.appAlert`, `ProviderResult.evidence` using the canonical constraints in [data-model.md](data-model.md).
- [X] T008 [P] Add time normalization tests in `tests/provider-validation/lib/time.test.mjs` for source timezone, displayed precision, explicit offsets, missing values, and ambiguous daylight-saving times.
- [X] T009 Implement source/app time normalization and precision-aware comparison in `tests/provider-validation/lib/time.mjs`; use `OutageSample.sourceStartRaw`, `OutageSample.sourceEndRaw`, `OutageSample.sourceStart`, and `OutageSample.sourceEnd` as defined in [data-model.md#outage-sample](data-model.md#outage-sample), and never guess an omitted or ambiguous time.
- [X] T010 [P] Add isolation tests in `tests/provider-validation/lib/desktop-app.test.mjs` proving the dev overlay disables bundling and the per-run app-data override is supplied only through the validation feature/environment.
- [X] T011 Implement the temporary Tauri config overlay, unique debugging port, process startup, readiness wait, and child-process cleanup in `tests/provider-validation/lib/desktop-app.mjs`; pass `--features provider-validation` and set `AWARIA_PROVIDER_VALIDATION_APP_DATA_DIR` to `test-results/provider-validation/<run-id>/app-data/`.
- [X] T012 [P] Add bridge tests in `tests/provider-validation/lib/tauri-bridge.test.mjs` verifying the resolved `appDataDir` is under the run root before saving one sample address/provider and requesting a fresh source-specific alert response.
- [X] T013 Implement the WebView Tauri bridge in `tests/provider-validation/lib/tauri-bridge.mjs`; read `window.__TAURI__.path.appDataDir()`, assert it matches the run root, resolve sample locality/street through existing TERYT commands where needed, invoke `save_settings` to clear caches, then invoke `fetch_all_alerts` for one provider and return its structured response.
- [X] T014 [P] Add shared reader-interface tests in `tests/provider-validation/lib/source-reader.test.mjs` for sample/empty/unavailable/unreadable outcomes and serialized requests; add `tests/provider-validation/lib/browser-renderer.test.mjs` to verify rendered source-state switching in the isolated WebView context.
- [X] T015 Implement the common source-reader interface and bounded sequential retrieval in `tests/provider-validation/lib/source-reader.mjs`, including timeout, one retry for transient network/5xx failures, no retries for rate limits/other 4xx, source URL, retrieval time, response metadata, and best-effort body capture hooks.

**Checkpoint**: The manifest covers every runtime provider; offline model/time/desktop/bridge/reader tests pass before implementing provider-specific live readers.

---

## Phase 3: User Story 1 - Validate a Public-List Provider (Priority: P1) 🎯 MVP

**Goal**: Select a real current outage notice and exercise its corresponding alert through a separate desktop working copy with isolated sample-street settings.

**Independent Test**: Use a one-provider fixture manifest and mocked source/app responses to verify the runner configures the sample address, retrieves the corresponding app alert, compares both times, and reports `PASS` with the provider and app messages.

### Tests for User Story 1

- [X] T016 [P] [US1] Add source-reader fixture tests for every eligible `power` provider in `tests/provider-validation/source-readers/<provider-id>.test.mjs` and permitted samples under `tests/provider-validation/fixtures/<provider-id>/`.
- [X] T017 [P] [US1] Add source-reader fixture tests for every eligible `gas` provider in `tests/provider-validation/source-readers/<provider-id>.test.mjs` and permitted samples under `tests/provider-validation/fixtures/<provider-id>/`.
- [X] T018 [P] [US1] Add source-reader fixture tests for every eligible `heating` provider in `tests/provider-validation/source-readers/<provider-id>.test.mjs` and permitted samples under `tests/provider-validation/fixtures/<provider-id>/`, including PDF text extraction coverage for MPEC Kielce.
- [X] T019 [P] [US1] Add source-reader fixture tests for every eligible `water` provider in `tests/provider-validation/source-readers/<provider-id>.test.mjs` and permitted samples under `tests/provider-validation/fixtures/<provider-id>/`.
- [X] T020 [P] [US1] Add orchestration tests in `tests/provider-validation/run.test.mjs` using a full-roster fixture manifest with one qualifying eligible sample and explicit outcomes for the other fixture providers; verify one result per roster entry, that a failed roster-parity preflight makes zero provider requests, and that the sample's isolated app alert matches its source interval and messages.

### Implementation for User Story 1

- [X] T021 [P] [US1] Implement source readers for every eligible `power` entry in `tests/provider-validation/source-readers/<provider-id>.mjs`, using its official manifest source and preserving actual locality, street, message, and interval.
- [X] T022 [P] [US1] Implement source readers for every eligible `gas` entry in `tests/provider-validation/source-readers/<provider-id>.mjs`, using its official manifest source and preserving actual locality, street, message, and interval.
- [X] T023 [P] [US1] Implement source readers for every eligible `heating` entry in `tests/provider-validation/source-readers/<provider-id>.mjs`, using its official manifest source and preserving actual locality, street, message, and interval; add the test-only PDF extractor in `tests/provider-validation/lib/pdf-text.mjs`, `src-tauri/tests/provider_validation_pdf_text.rs`, and `src-tauri/Cargo.toml` for PDF-only notices.
- [X] T024 [P] [US1] Implement source readers for every eligible `water` entry in `tests/provider-validation/source-readers/<provider-id>.mjs`, using its official manifest source and preserving actual locality, street, message, and interval.
- [X] T025 [P] [US1] Implement best-effort response capture in `tests/provider-validation/lib/source-capture.mjs`, recording `SourceSnapshot.requestedUrl`, `SourceSnapshot.retrievedAt`, `SourceSnapshot.httpStatus`, `SourceSnapshot.contentType`, `SourceSnapshot.savedPath`, and `SourceSnapshot.sha256` as defined in [data-model.md#source-snapshot](data-model.md#source-snapshot).
- [X] T026 [US1] Implement the live roster runner in `tests/provider-validation/run.mjs`; before any provider URL request, run `cargo test --test provider_validation_manifest` from `src-tauri/` and abort on failure, then read the official source, select one first-qualifying notice, set its temporary address/provider, launch Tauri with the non-default `provider-validation` feature and isolated data environment, fetch through the app, compare the matching alert, write an interim structured result, and print a readable provider line with source/app times and messages. Record `ValidationRun.runId`, `ValidationRun.startedAt`, `ValidationRun.appVersion`, `ValidationRun.buildId`, `ValidationRun.results` and `OutageSample.noticeKey`, `OutageSample.locality`, `OutageSample.street`, `OutageSample.sourceMessage`, `OutageSample.sourceStartRaw`, `OutageSample.sourceEndRaw`, `OutageSample.sourceEvidence` per [data-model.md](data-model.md).

**Checkpoint**: One eligible provider can be followed from a current public notice through the desktop working copy, and a matching alert with correct start/end values produces `PASS`.

---

## Phase 4: User Story 2 - Identify Providers Without a Usable Public Sample (Priority: P2)

**Goal**: Account for excluded providers, sources with no qualifying notice, unreachable websites, and source-reader failures without stopping the rest of the roster.

**Independent Test**: Feed the outcome classifier fixture cases for address-required, empty, unavailable, changed, and malformed sources; assert the expected status/reason and one result for every manifest provider.

### Tests for User Story 2

- [X] T027 [P] [US2] Add outcome tests in `tests/provider-validation/lib/outcomes.test.mjs` for `EXCLUDED`; source-confirmed empty/all-ended `SKIPPED`; current but unrecognized notices as `UNRECOGNIZED`; unavailable-source `FAIL` at `source-fetch`; unresolved address `FAIL` at `address-resolution`; a changed or ambiguous notice `FAIL` unless a recheck confirms an empty list or only ended notices, which is `SKIPPED`; missing alert, start/end mismatch, stale/offline response, and parse `FAIL`; interrupted-provider `FAIL` at `orchestration`; and continuation after one provider error.

### Implementation for User Story 2

- [X] T028 [US2] Implement outcome classification in `tests/provider-validation/lib/outcomes.mjs`, enforcing `ProviderResult.status`, `ProviderResult.stage`, and `ProviderResult.reason` from [data-model.md#provider-result](data-model.md#provider-result); distinguish unavailable sources, unrecognized current notices, confirmed no-notice skips, and Awaria parser failures.
- [X] T029 [US2] Integrate per-provider continuation and interruption handling in `tests/provider-validation/run.mjs`; ensure excluded entries never make a source request, one provider failure cannot stop later providers, and every not-reached eligible provider receives `FAIL`/`orchestration` while the run is marked incomplete.

**Checkpoint**: A run reports exactly one `PASS`, `FAIL`, `UNRECOGNIZED`, `SKIPPED`, or `EXCLUDED` outcome for every current provider and retains results if interrupted.

---

## Phase 5: User Story 3 - Diagnose a Parsing Regression (Priority: P3)

**Goal**: Produce a human-readable report that makes a source notice and the corresponding Awaria output easy to compare and review.

**Independent Test**: Render a fixture run containing a pass, a date mismatch, a skipped source, and an exclusion; verify all required fields, evidence references, summary counts, and reasons appear in `report.md`.

### Tests for User Story 3

- [X] T030 [P] [US3] Add report tests in `tests/provider-validation/lib/report.test.mjs` for run start/finish times, source URL/retrieval time, provider identity, sample street, source/app times, both messages, status/reason, capture reference, build ID, counts, and completion state.

### Implementation for User Story 3

- [X] T031 [US3] Implement Markdown report rendering in `tests/provider-validation/lib/report.mjs`; display `ValidationRun.startedAt`, `ValidationRun.finishedAt`, `ValidationRun.appVersion`, `ValidationRun.buildId`, `SourceSnapshot.requestedUrl`, `SourceSnapshot.retrievedAt`, and `ProviderResult.providerId`, `ProviderResult.providerName`, `ProviderResult.status`, `ProviderResult.stage`, `ProviderResult.reason`, `ProviderResult.sample`, `ProviderResult.appAlert`, `ProviderResult.evidence` from [data-model.md](data-model.md), including side-by-side messages without exact message-equality requirements.
- [X] T032 [US3] Integrate `report.md` and final `results.json` generation into `tests/provider-validation/run.mjs`; calculate `ValidationRun.completed` and `ValidationRun.summary` from every `ProviderResult` and link local captures from each row.

**Checkpoint**: A reviewer can diagnose a mismatch from the local report and linked source capture without repeating the website lookup.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Document the exact commands, prove the tool stays test-only, and complete focused validation.

- [X] T033 Update `tests/provider-validation/README.md` and `specs/001-provider-outage-validation/quickstart.md` with actual prerequisites, fixture/live command behavior, report fields, evidence paths, and cleanup instructions.
- [X] T034 [P] Add `test-results/` to `.dockerignore` and add a release-boundary test in `tests/provider-validation/release-boundary.test.mjs` asserting the validation runner, manifest, config overlay, and reports are absent from `src-tauri/tauri.conf.json` bundle resources and default `npm test`/`npm run build` commands, and that the app-data override is guarded by the non-default Cargo feature in `src-tauri/src/lib.rs`.
- [X] T035 Run `npm run test:provider-validation:fixtures`, `npm run catalog:validate`, and `npm run catalog:check`; then manually run `npm run test:provider-validation:live` and review `test-results/provider-validation/<run-id>/report.md` for one result per provider, matching times/messages, and source evidence; verify `completed=false` and interrupted-provider failures with `run-live.test.mjs`, and verify the runtime `appDataDir` under the run root before settings are saved.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies; create the test-only entry points and documentation location.
- **Foundational (Phase 2)**: Depends on Setup and blocks all user stories. Manifest, model, time, Tauri isolation, bridge, and reader-interface contracts must be stable first.
- **User Stories (Phases 3–5)**: Start after Foundational. User story tests use fixtures/mocks and can be developed independently; live integration needs the manifest and desktop bridge.
- **Polish (Phase 6)**: Depends on the desired stories and all run/report integration being complete.

### User Story Dependencies

- **US1 (P1)**: Depends on Foundational; no dependency on another user story. It provides the provider-to-app check and basic readable result line.
- **US2 (P2)**: Classifier tests and `outcomes.mjs` can proceed after Foundational. Its `run.mjs` integration depends on the US1 runner.
- **US3 (P3)**: Report tests and `report.mjs` can proceed after the result model exists. Its integration depends on the US1 runner and US2 outcome model.

### Within Each User Story

- Write fixture/mocked tests before their implementation tasks.
- Provider source-reader tasks can run independently by catalog utility after the manifest and reader interface are stable.
- Implement the shared source-to-app runner after provider readers, capture support, and Tauri bridge are available.
- Integrate skip/fail/excluded handling after the runner; integrate the human report after structured outcomes exist.

### Parallel Opportunities

- T001 and T002 modify different files and can run in parallel.
- Foundation test tasks T003, T006, T008, T010, T012, and T014 use separate test files and can be drafted in parallel after setup; pair each with its implementation task only after its tests are ready.
- US1 source-reader tests T016–T019 can be written in parallel. Reader implementations T021–T024 can also be split by utility after T004 and T015.
- T020 orchestration tests and T025 source-capture work touch separate files and can proceed alongside source-reader work.
- US2 classifier tests/implementation (T027–T028) and US3 report tests/renderer (T030–T031) can proceed in parallel after their shared model is stable; integrations T029 and T032 wait for the runner.

---

## Parallel Example: User Story 1

After T004 and T015 are complete, assign different utilities to separate workers:

```text
Task: T016/T021 — add fixture tests and source readers for eligible power providers under tests/provider-validation/source-readers/.
Task: T017/T022 — add fixture tests and source readers for eligible gas providers under tests/provider-validation/source-readers/.
Task: T018/T023 — add fixture tests and source readers for eligible heating providers under tests/provider-validation/source-readers/.
Task: T019/T024 — add fixture tests and source readers for eligible water providers under tests/provider-validation/source-readers/.
```

Each worker uses only provider IDs and official source locations assigned by the reviewed manifest;
the shared `providers.json` is not edited during reader implementation.

---

## Implementation Strategy

### MVP First

1. Complete Setup and Foundational phases, especially exact manifest/runtime/catalog parity and
   isolated desktop data paths.
2. Complete US1 with a fixture-driven single-provider proof and readers for every eligible public
   list provider.
3. Complete US2 before claiming whole-roster coverage; every excluded, empty, unavailable, or
   malformed source needs an explicit result.
4. Complete US3 before treating the mechanism as review-ready; source/app values and messages must
   be visible in the human-readable report.
5. Run the offline suite, catalog checks, then the explicitly manual live command.

### Incremental Delivery

1. Setup + Foundation produce the manifest, data model, source-reader interface, and isolated app
   launcher.
2. US1 validates current notices through Awaria and emits basic provider results.
3. US2 adds trustworthy exclusion/skip/failure classification and complete partial-run accounting.
4. US3 adds the full diagnostic report and evidence links.
5. Polish verifies release separation and documents the maintainer workflow.

## Notes

- `[P]` marks tasks that can proceed in parallel without editing shared files.
- `[US1]`, `[US2]`, and `[US3]` map directly to the three stories in `spec.md`.
- Do not add provider IDs to generated production catalog output for test eligibility; the test
  manifest is complete but test-only.
- The live validation is manual and sequential. Do not add it to default CI, `npm test`, or release
  workflows.
- Do not stage or commit tasks as part of implementation; repository instructions require an
  explicit user request for those actions.
