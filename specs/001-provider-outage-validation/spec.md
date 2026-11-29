# Feature Specification: Provider Outage Validation

**Feature Branch**: `main`

**Created**: 2026-11-25

**Status**: Draft

**Input**: User description: "Create a development-only mechanism to validate Awaria's implemented providers against current public outage notices, exercise a working copy with an isolated sample street setting, and report parsing results and evidence."

## Clarifications

### Session 2026-11-25

- Q: Should the first version validate a separate desktop working copy end to end, or test Awaria’s provider parser against saved outage notices without launching the app? → A: Launch a separate desktop working copy with isolated sample-street settings and compare its alert against the live notice.
- Q: Should each provider be checked against one qualifying current outage notice per run, or against every qualifying notice available? → A: Check one qualifying notice per provider per run.
- Q: Should the live provider check run only when a maintainer starts it, run automatically on a schedule without blocking builds, or block builds when a provider check fails? → A: A maintainer starts the check when needed.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Validate a Public-List Provider (Priority: P1)

A maintainer runs a validation against a separate desktop working copy of Awaria. For each provider that publishes a public outage list, the mechanism finds a current notice with an affected street and explicit start and end times, configures that street in isolated test settings, and checks the alert produced by Awaria.

**Why this priority**: This directly detects when a provider's current notice format stops producing a correctly parsed Awaria alert.

**Independent Test**: Run validation against the full provider roster when at least one eligible provider has a qualifying current notice; confirm the report contains one outcome per roster entry and the working copy's result for that eligible provider matches the notice's street and outage interval.

**Acceptance Scenarios**:

1. **Given** an eligible provider publishes a current notice with a street and explicit start and end times, **When** the maintainer runs validation, **Then** a separate desktop working copy is launched with an isolated setting for that sample street and the report compares the provider's times with Awaria's parsed times.
2. **Given** Awaria produces the corresponding alert and both parsed times match the notice at its stated precision, **When** the result is recorded, **Then** the provider is marked `PASS` and the source and app messages are shown together.

---

### User Story 2 - Identify Providers Without a Usable Public Sample (Priority: P2)

A maintainer sees which implemented providers were validated, excluded, or could not be tested during the run, without mistaking a provider with no current outage for a broken provider.

**Why this priority**: Public outage data changes over time, and an accurate coverage report must distinguish lack of a sample from an application regression.

**Independent Test**: Run validation when an eligible source is unavailable, has no current notices, or has an unrecognized notice; confirm source unavailability receives `FAIL`, a confirmed empty or ended source receives `SKIPPED`, an unrecognized notice receives `UNRECOGNIZED`, and other providers continue.

**Acceptance Scenarios**:

1. **Given** a provider requires a caller-supplied full address or otherwise has no public outage list, **When** the provider roster is reported, **Then** it is marked `EXCLUDED` with the reason and no personal address is sent to make it eligible.
2. **Given** the source confirms that no current notices remain, **When** validation runs, **Then** the provider is marked `SKIPPED`.
3. **Given** a current notice exists but the test reader cannot interpret its street or complete interval, **When** validation runs, **Then** the provider is marked `UNRECOGNIZED` with the reason and retained source evidence.
4. **Given** one provider's website cannot be reached, **When** the full run continues, **Then** the report records that provider as `FAIL` at `source-fetch` and results for other providers are still produced.
5. **Given** a qualifying source notice is available but its street cannot be resolved into a valid temporary Awaria address, **When** the sample is prepared, **Then** the provider is marked `FAIL` at `address-resolution` without substituting a different street or calling the app provider.
6. **Given** an official source contains a current notice that its test reader cannot interpret, **When** the run classifies the result, **Then** the provider is marked `UNRECOGNIZED`, separately from an Awaria parser failure.

---

### User Story 3 - Diagnose a Parsing Regression (Priority: P3)

A maintainer reviews a human-readable report that shows the public notice and the corresponding app alert, including the expected and parsed outage interval, so a failure can be investigated without manually repeating the sample search.

**Why this priority**: A clear comparison makes provider format changes and app parsing regressions actionable.

**Independent Test**: Use a qualifying notice whose app output is missing or has a mismatched time and confirm the report shows both values, both messages, evidence references, and a `FAIL` reason.

**Acceptance Scenarios**:

1. **Given** Awaria fails to produce the corresponding alert or parses either outage time incorrectly, **When** validation records the result, **Then** the provider is marked `FAIL` and the report shows the source values, app values, messages, and reason.
2. **Given** a provider page is captured before the app is checked but the notice changes to another qualifying notice or cannot be matched confidently, **When** the result is classified, **Then** the provider is marked `FAIL` at `match`; if a recheck confirms an empty current list or that all listed notices have ended, it is `SKIPPED`, while an unrecognized current notice is `UNRECOGNIZED`.

### Edge Cases

- A source confirms that it has no current notices, or all notices have ended: report `SKIPPED` with a specific reason. If a current notice exists but lacks a street or explicit interval, report `UNRECOGNIZED`. Do not synthesize a missing endpoint.
- An official provider source is unreachable, rate-limited, returns an error status, or a required source endpoint is unavailable: report `FAIL` at `source-fetch` and continue the roster.
- The source provides local times, a date without a time, or a precision that differs from Awaria's display: compare only according to the notice's stated time zone and precision; explain any unsupported or ambiguous comparison.
- A page can be read but cannot be saved as a local copy: continue when possible and report the source link, retrieval time, and why a copy is unavailable.
- The provider notice changes between source capture and the app check: mark `FAIL` at `match` unless a recheck confirms an empty current list or that all listed notices have ended, in which case mark it `SKIPPED`. If a current notice is present but cannot be interpreted, mark it `UNRECOGNIZED`.
- A failure for one provider must not prevent the remaining providers from being checked.
- The desktop working copy exits or cannot load its isolated test settings: fail the run/startup and retain available evidence. Providers not reached by an interrupted run receive orchestration `FAIL` rows.
- A qualifying sample locality or street cannot be resolved into a valid test setting: mark it `FAIL` at `address-resolution` and do not substitute another address.
- An official source's current notices or empty-list state cannot be interpreted by its test reader: mark it `UNRECOGNIZED` at `source-extraction`; state that Awaria's parser was not evaluated for that provider.
- The test run is interrupted: preserve completed provider results, mark each provider not reached as `FAIL` at `orchestration`, and report the run as incomplete. `SKIPPED` is reserved for sources that confirm no current notices or only ended notices.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The mechanism MUST remain outside Awaria's released application experience and MUST NOT be included in production release packages.
- **FR-002**: Each run MUST account for every currently implemented provider in Awaria's provider inventory with a result or explicit exclusion.
- **FR-003**: A provider MUST be eligible for live validation only when it publishes an outage list that can be read without a user-specific full address or private account. Providers such as Tauron that require a full address to retrieve outages MUST be explicitly excluded with a reason.
- **FR-004**: For each eligible provider, the mechanism MUST read its official current outage source and record the source location and retrieval time.
- **FR-005**: The mechanism SHOULD save a local copy of the source material when technically possible and permitted. If it cannot, it MUST report the source link and the reason no copy was saved.
- **FR-006**: For each eligible provider with at least one qualifying current notice, the mechanism MUST test exactly one notice per run. The sample MUST come from a real notice and include its affected locality and street plus explicit outage start and end values; when several qualify, choose the first in the provider's displayed order. The mechanism MUST NOT invent missing source values.
- **FR-007**: The mechanism MUST launch and exercise a separate desktop working copy of Awaria with temporary test settings for the sample locality and street. It MUST isolate those settings from normal user settings and leave the user's regular app data unchanged after the run.
- **FR-008**: The mechanism MUST verify that the working copy produces an alert corresponding to the selected provider notice and compare Awaria's parsed start and end values with the source values using the source's stated time zone and precision.
- **FR-009**: The mechanism MUST produce a human-readable report showing the provider identity, sample locality and street, source and app start/end values, provider notice message, Awaria alert message, result, and a clear result reason.
- **FR-010**: The report MUST include the run time, source location and retrieval time, working-copy version or build identifier when available, and a reference to any saved source copy.
- **FR-011**: Results MUST distinguish `PASS`, `FAIL`, `UNRECOGNIZED`, `SKIPPED`, and `EXCLUDED`. `SKIPPED` MUST be reserved for sources that confirm there are no current notices or whose notices have all ended. A current notice that the reader cannot interpret MUST be `UNRECOGNIZED`. Unavailable source data MUST be `FAIL` at `source-fetch`.
- **FR-012**: A provider MUST be marked `FAIL` when a corresponding current notice is available but Awaria does not produce its alert, cannot parse either required time, or produces a start or end value that differs beyond the source's stated precision.
- **FR-013**: The report MUST summarize how many providers passed, failed, were unrecognized, were skipped, and were excluded, and MUST state whether the run completed.
- **FR-014**: A failure, unrecognized notice, or skip for one provider MUST NOT stop checks for other providers.
- **FR-015**: Provider and app messages MUST be presented for human comparison; exact text equality MUST NOT be required when Awaria legitimately normalizes or formats the notice.
- **FR-016**: The first version MUST be started on demand by a maintainer. Scheduled runs and build-blocking execution are outside the feature scope.
- **FR-017**: If a qualifying sample locality and street cannot be resolved into a valid temporary Awaria address before the provider fetch, the provider MUST be marked `FAIL` at `address-resolution`; the mechanism MUST NOT substitute another address.
- **FR-018**: If an official source has a current notice that its test reader cannot interpret, the provider MUST be marked `UNRECOGNIZED` at `source-extraction` or `sample-selection`, with a reason that distinguishes this from an Awaria parser failure. This includes notices with a date and multiple time candidates that cannot be normalized. A notice that genuinely omits a street or endpoint MUST NOT be `SKIPPED` while it remains current.
- **FR-019**: If a run is interrupted, it MUST preserve completed provider results, record every not-reached eligible provider as `FAIL` at `orchestration`, record excluded providers as `EXCLUDED`, and mark the run incomplete. `SKIPPED` MUST be reserved for sources that confirm no current notices or only ended notices.

### Key Entities *(include if feature involves data)*

- **Provider validation target**: An implemented Awaria provider, its public-source eligibility, official outage-list location, and any exclusion reason.
- **Outage sample**: A current provider notice with its locality, street, source message, start and end values, and source evidence.
- **Validation run**: A time-bounded attempt to exercise the working copy for the provider targets and the working-copy identifier used.
- **Provider result**: The source and app values, displayed messages, evidence references, outcome status, and explanation for one provider in a run.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The final report contains exactly one outcome for each provider in the current inventory, including `FAIL`/`orchestration` entries for eligible providers not reached after an interruption (FR-002, FR-019).
- **SC-002**: For every provider with a qualifying current notice that is attempted, the report includes both source and Awaria start/end values and the source and app messages.
- **SC-003**: A reviewer can identify the cause of every `FAIL`, `UNRECOGNIZED`, `SKIPPED`, or `EXCLUDED` result from its recorded reason without repeating the source lookup.
- **SC-004**: A completed run leaves the user's normal Awaria settings and data unchanged.
- **SC-005**: A release-package inspection finds zero validation runner, manifest, config-overlay, or report assets in the packaged app (FR-001).
- **SC-006**: In a run where one provider fails before later providers are checked, every later provider still receives a result (FR-014).

## Assumptions

- The first supported target is a separately launched desktop working copy of Awaria; the released desktop and Android user experiences are outside the feature scope.
- A maintainer starts each validation run on demand; scheduled checks and build gates are not required for the first version.
- Awaria's existing provider inventory is the roster for coverage. Public-list eligibility and official source locations may be documented alongside that inventory or in a separate reviewed test list.
- One qualifying current notice per eligible provider is sufficient for a run. When multiple notices qualify, the provider's displayed order determines the sample. This gives a live compatibility check, not proof of every historical notice format or edge case.
- When a source confirms there are no current notices or that all notices have ended, the result is `SKIPPED`. A current notice without a parseable street or explicit start/end values is `UNRECOGNIZED`; fixtures may supplement but cannot replace the requested live-source check.
- Source copies and reports are local test evidence and are not uploaded by the mechanism. A source copy is retained only when technically possible and permitted.
- The provider's displayed time zone and precision define the expected comparison. Messages are shown side by side for human review, while the automated pass/fail decision focuses on the corresponding alert and outage times.
