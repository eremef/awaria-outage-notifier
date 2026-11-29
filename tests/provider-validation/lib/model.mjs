const RESULT_STATUSES = new Set(['PASS', 'FAIL', 'UNRECOGNIZED', 'SKIPPED', 'EXCLUDED']);
const RESULT_STAGES = new Set([
    'provider-eligibility', 'source-fetch', 'source-extraction', 'sample-selection',
    'address-resolution', 'app-fetch', 'match', 'time-comparison', 'orchestration',
]);
const ISO8601_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

function requireString(value, field, { allowEmpty = false } = {}) {
    if (typeof value !== 'string' || (!allowEmpty && value.trim() === '')) {
        throw new TypeError(`${field} must be a${allowEmpty ? '' : ' non-empty'} string`);
    }
    return value;
}

function requireTimestamp(value, field) {
    requireString(value, field);
    if (!ISO8601_WITH_OFFSET.test(value) || !Number.isFinite(Date.parse(value))) {
        throw new TypeError(`${field} must be an ISO 8601 timestamp with an explicit offset`);
    }
    return value;
}

function requireHttpUrl(value, field) {
    requireString(value, field);
    let url;
    try {
        url = new URL(value);
    } catch {
        throw new TypeError(`${field} must be an absolute HTTP or HTTPS URL`);
    }
    if (!['http:', 'https:'].includes(url.protocol)) {
        throw new TypeError(`${field} must be an absolute HTTP or HTTPS URL`);
    }
    return value;
}

function requireNullableString(value, field, { allowEmpty = true } = {}) {
    if (value !== null && value !== undefined) requireString(value, field, { allowEmpty });
}

export function validateSourceSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
        throw new TypeError('SourceSnapshot must be an object');
    }
    requireString(snapshot.providerId, 'SourceSnapshot.providerId');
    requireHttpUrl(snapshot.requestedUrl, 'SourceSnapshot.requestedUrl');
    requireTimestamp(snapshot.retrievedAt, 'SourceSnapshot.retrievedAt');

    if (snapshot.httpStatus != null
        && (!Number.isInteger(snapshot.httpStatus) || snapshot.httpStatus < 100 || snapshot.httpStatus > 599)) {
        throw new TypeError('SourceSnapshot.httpStatus must be an HTTP status code or null');
    }
    requireNullableString(snapshot.contentType, 'SourceSnapshot.contentType');
    requireNullableString(snapshot.savedPath, 'SourceSnapshot.savedPath', { allowEmpty: false });
    requireNullableString(snapshot.sha256, 'SourceSnapshot.sha256', { allowEmpty: false });
    if (snapshot.savedPath && !/^[a-f\d]{64}$/i.test(snapshot.sha256 ?? '')) {
        throw new TypeError('SourceSnapshot.sha256 must be a 64-character hash when savedPath is present');
    }
    if (!snapshot.savedPath && snapshot.sha256) {
        throw new TypeError('SourceSnapshot.sha256 cannot be present without savedPath');
    }
    return snapshot;
}

export function validateOutageSample(sample) {
    if (!sample || typeof sample !== 'object' || Array.isArray(sample)) {
        throw new TypeError('OutageSample must be an object');
    }
    requireString(sample.noticeKey, 'OutageSample.noticeKey');
    requireString(sample.locality, 'OutageSample.locality');
    requireString(sample.street, 'OutageSample.street');
    requireString(sample.sourceMessage, 'OutageSample.sourceMessage', { allowEmpty: true });
    requireString(sample.sourceStartRaw, 'OutageSample.sourceStartRaw');
    requireString(sample.sourceEndRaw, 'OutageSample.sourceEndRaw');
    requireTimestamp(sample.sourceStart, 'OutageSample.sourceStart');
    requireTimestamp(sample.sourceEnd, 'OutageSample.sourceEnd');
    if (sample.localityIsProviderScoped != null && typeof sample.localityIsProviderScoped !== 'boolean') {
        throw new TypeError('OutageSample.localityIsProviderScoped must be a boolean when present');
    }
    if (sample.streetAliases != null) {
        if (!Array.isArray(sample.streetAliases)) {
            throw new TypeError('OutageSample.streetAliases must be an array when present');
        }
        sample.streetAliases.forEach((alias, index) => requireString(alias, `OutageSample.streetAliases[${index}]`));
    }

    const evidence = sample.sourceEvidence;
    if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) {
        throw new TypeError('OutageSample.sourceEvidence must be an object');
    }
    requireHttpUrl(evidence.url, 'OutageSample.sourceEvidence.url');
    const hasSnapshot = typeof evidence.snapshotPath === 'string' && evidence.snapshotPath.trim() !== '';
    const hasCopyReason = typeof evidence.missingCopyReason === 'string' && evidence.missingCopyReason.trim() !== '';
    if (!hasSnapshot && !hasCopyReason) {
        throw new TypeError('OutageSample.sourceEvidence must reference a snapshot or explain why no copy exists');
    }
    return sample;
}

export function validateAppAlertObservation(alert) {
    if (!alert || typeof alert !== 'object' || Array.isArray(alert)) {
        throw new TypeError('AppAlertObservation must be an object');
    }
    requireString(alert.source, 'AppAlertObservation.source');
    requireNullableString(alert.startDate, 'AppAlertObservation.startDate');
    requireNullableString(alert.endDate, 'AppAlertObservation.endDate');
    requireNullableString(alert.message, 'AppAlertObservation.message');
    requireNullableString(alert.location, 'AppAlertObservation.location');
    if (alert.addressIndex != null && (!Number.isInteger(alert.addressIndex) || alert.addressIndex < 0)) {
        throw new TypeError('AppAlertObservation.addressIndex must be a non-negative integer or null');
    }
    if (alert.isLocal != null && typeof alert.isLocal !== 'boolean') {
        throw new TypeError('AppAlertObservation.isLocal must be a boolean or null');
    }
    if (typeof alert.is_stale !== 'boolean' || typeof alert.is_offline !== 'boolean') {
        throw new TypeError('AppAlertObservation.is_stale and is_offline must be booleans');
    }
    return alert;
}

export function validateProviderResult(result) {
    if (!result || typeof result !== 'object' || Array.isArray(result)) {
        throw new TypeError('ProviderResult must be an object');
    }
    requireString(result.providerId, 'ProviderResult.providerId');
    requireString(result.providerName, 'ProviderResult.providerName');
    if (!RESULT_STATUSES.has(result.status)) {
        throw new TypeError(`ProviderResult.status must be one of ${[...RESULT_STATUSES].join(', ')}`);
    }
    requireString(result.stage, 'ProviderResult.stage');
    if (!RESULT_STAGES.has(result.stage)) {
        throw new TypeError(`ProviderResult.stage must be one of ${[...RESULT_STAGES].join(', ')}`);
    }
    if (result.status !== 'PASS') requireString(result.reason, 'ProviderResult.reason');
    else requireString(result.reason, 'ProviderResult.reason', { allowEmpty: true });

    if (result.sample != null) validateOutageSample(result.sample);
    if (result.appAlert != null) validateAppAlertObservation(result.appAlert);
    if (!Array.isArray(result.evidence)) throw new TypeError('ProviderResult.evidence must be an array');
    result.evidence.forEach(validateSourceSnapshot);
    return result;
}

export function validateValidationRun(run, providerIds) {
    if (!run || typeof run !== 'object' || Array.isArray(run)) {
        throw new TypeError('ValidationRun must be an object');
    }
    requireString(run.runId, 'ValidationRun.runId');
    requireTimestamp(run.startedAt, 'ValidationRun.startedAt');
    requireTimestamp(run.finishedAt, 'ValidationRun.finishedAt');
    if (typeof run.completed !== 'boolean') throw new TypeError('ValidationRun.completed must be a boolean');
    requireNullableString(run.appVersion, 'ValidationRun.appVersion', { allowEmpty: false });
    requireNullableString(run.buildId, 'ValidationRun.buildId', { allowEmpty: false });
    if (!Array.isArray(providerIds) || !Array.isArray(run.results)) {
        throw new TypeError('ValidationRun providerIds and results must be arrays');
    }

    run.results.forEach(validateProviderResult);
    const expected = new Set(providerIds);
    const observed = new Set();
    for (const result of run.results) {
        if (!expected.has(result.providerId)) throw new Error(`ValidationRun contains unknown provider ${result.providerId}`);
        if (observed.has(result.providerId)) throw new Error(`ValidationRun contains duplicate provider ${result.providerId}`);
        observed.add(result.providerId);
    }
    const missing = [...expected].filter((providerId) => !observed.has(providerId));
    if (missing.length) throw new Error(`ValidationRun requires one result per provider: ${missing.join(', ')}`);

    if (!run.summary || typeof run.summary !== 'object' || Array.isArray(run.summary)) {
        throw new TypeError('ValidationRun.summary must be an object');
    }
    const counts = Object.fromEntries([...RESULT_STATUSES].map((status) => [status, 0]));
    for (const result of run.results) counts[result.status] += 1;
    for (const status of RESULT_STATUSES) {
        if (run.summary[status] !== counts[status]) {
            throw new Error(`ValidationRun.summary.${status} must equal the number of ${status} results`);
        }
    }
    return run;
}
