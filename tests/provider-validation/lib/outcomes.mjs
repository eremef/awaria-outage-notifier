import { validateProviderResult } from './model.mjs';

function displayName(definition, catalogById) {
    const catalog = catalogById?.get?.(definition.providerId);
    return catalog?.labels?.frontend?.name?.en
        ?? catalog?.labels?.frontend?.name?.pl
        ?? catalog?.labels?.rust?.name?.pl
        ?? definition.providerId;
}

export function createProviderResult(definition, catalogById, {
    status,
    stage,
    reason,
    sample = null,
    appAlert = null,
    evidence = [],
}) {
    return validateProviderResult({
        providerId: definition.providerId,
        providerName: displayName(definition, catalogById),
        status,
        stage,
        reason,
        sample,
        appAlert,
        evidence,
    });
}

function hasUnavailableSource(snapshots) {
    const finalStatusByUrl = new Map(snapshots.map((snapshot) => [snapshot.requestedUrl, snapshot.httpStatus]));
    return [...finalStatusByUrl.values()].some((httpStatus) => httpStatus == null || httpStatus >= 400);
}

export function excludedProviderResult(definition, catalogById) {
    return createProviderResult(definition, catalogById, {
        status: 'EXCLUDED',
        stage: 'provider-eligibility',
        reason: definition.exclusionReason,
    });
}

export function skippedProviderResult(definition, catalogById, stage, reason, { sample = null, evidence = [] } = {}) {
    return createProviderResult(definition, catalogById, { status: 'SKIPPED', stage, reason, sample, evidence });
}

export function unrecognizedProviderResult(definition, catalogById, stage, reason, { sample = null, evidence = [] } = {}) {
    return createProviderResult(definition, catalogById, { status: 'UNRECOGNIZED', stage, reason, sample, evidence });
}

export function failedProviderResult(definition, catalogById, stage, reason, { sample = null, appAlert = null, evidence = [] } = {}) {
    return createProviderResult(definition, catalogById, { status: 'FAIL', stage, reason, sample, appAlert, evidence });
}

export function passedProviderResult(definition, catalogById, sample, appAlert, evidence = []) {
    return createProviderResult(definition, catalogById, {
        status: 'PASS',
        stage: 'time-comparison',
        reason: 'Awaria returned the matching current notice and both times match at source precision.',
        sample,
        appAlert,
        evidence,
    });
}

function confirmsNoCurrentNotice(reason) {
    const text = String(reason ?? '').trim().toLocaleLowerCase('pl-PL').replace(/[.!]+$/u, '');
    return text === 'official list currently reports no outages'
        || text === 'energa has no current planned outages in its public list'
        || text === 'pge has no outages in the current 30-day public-list window'
        || text === 'stoen has no current planned notices in its public list'
        || text === 'conflicting date variants refer only to intervals that have already ended; no qualifying current notice remains'
        || /notice dates are all before today/u.test(text)
        || /notice outage interval has already ended/u.test(text)
        || /selected notice has already ended/u.test(text)
        || /^no qualifying current notice was found: \d+ notice\(s\) had an interval that had already ended$/u.test(text);
}

function classifyNoSample(definition, catalogById, stage, reason, { sample = null, evidence = [] } = {}) {
    if (confirmsNoCurrentNotice(reason)) {
        return skippedProviderResult(definition, catalogById, stage, reason, { sample, evidence });
    }
    return unrecognizedProviderResult(definition, catalogById, stage, reason, { sample, evidence });
}

export function interruptedProviderResult(definition, catalogById) {
    if (definition.eligibility === 'excluded') return excludedProviderResult(definition, catalogById);
    return failedProviderResult(definition, catalogById, 'orchestration', 'Run interrupted before this provider could be validated.');
}

export function classifySourceException(definition, catalogById, error, snapshots = []) {
    const unavailable = error?.name === 'ProviderSourceFetchError' || hasUnavailableSource(snapshots);
    return unavailable
        ? failedProviderResult(definition, catalogById, 'source-fetch', error.message, { evidence: snapshots })
        : unrecognizedProviderResult(definition, catalogById, 'source-extraction', error.message, { evidence: snapshots });
}

export function classifySourceReaderResult(definition, catalogById, sourceResult) {
    const snapshots = sourceResult?.snapshots ?? [];
    if (sourceResult?.kind === 'sample') return null;
    if (sourceResult?.kind === 'no-sample') {
        if (hasUnavailableSource(snapshots)) {
            return failedProviderResult(
                definition, catalogById, 'source-fetch',
                `One or more official source requests were unavailable. ${sourceResult.reason}`,
                { evidence: snapshots },
            );
        }
        return classifyNoSample(definition, catalogById, 'sample-selection', sourceResult.reason, { evidence: snapshots });
    }
    if (sourceResult?.kind === 'unreadable') {
        return hasUnavailableSource(snapshots)
            ? failedProviderResult(definition, catalogById, 'source-fetch', sourceResult.reason, { evidence: snapshots })
            : unrecognizedProviderResult(definition, catalogById, 'source-extraction', sourceResult.reason, { evidence: snapshots });
    }
    return unrecognizedProviderResult(definition, catalogById, 'source-extraction', 'Source reader returned an unsupported outcome.', { evidence: snapshots });
}

export function classifyAddressResolution(definition, catalogById, sample, resolution, evidence = []) {
    if (resolution?.ok) return null;
    return failedProviderResult(
        definition,
        catalogById,
        'address-resolution',
        resolution?.reason ?? 'The sample locality/street could not be resolved to a valid test address.',
        { sample, evidence },
    );
}

export function classifyAppFreshness(definition, catalogById, sample, response, appAlert, evidence = []) {
    if (!response?.is_stale && !response?.is_offline) return null;
    return failedProviderResult(
        definition,
        catalogById,
        'app-fetch',
        `Awaria returned stale=${Boolean(response?.is_stale)} offline=${Boolean(response?.is_offline)}.`,
        { sample, appAlert, evidence },
    );
}

export function classifyAlertSelection(definition, catalogById, sample, matching, recheck, evidence = []) {
    if (matching?.kind === 'matched') return null;
    if (matching?.kind === 'ambiguous') {
        return failedProviderResult(
            definition, catalogById, 'match',
            'More than one app alert matched the sample street and message; the source notice could not be identified confidently.',
            { sample, evidence },
        );
    }
    if (recheck?.noCurrentSample) {
        return classifyNoSample(definition, catalogById, 'sample-selection', recheck.reason ?? 'No qualifying current notice remains.', { sample, evidence });
    }
    return failedProviderResult(
        definition, catalogById, 'match',
        recheck?.reason ?? 'Awaria did not return an alert corresponding to the current source notice.',
        { sample, evidence },
    );
}

export function classifyTimeComparison(definition, catalogById, sample, appAlert, comparison, evidence = [], comparisonError = null) {
    if (comparisonError) {
        return failedProviderResult(definition, catalogById, 'time-comparison', `Awaria did not provide comparable start/end times: ${comparisonError}`, { sample, appAlert, evidence });
    }
    const mismatches = [];
    if (!comparison?.start?.matches) {
        mismatches.push(`start expected ${comparison?.start?.expected?.instant ?? 'a source time'}, got ${comparison?.start?.actual?.instant ?? 'no parsed time'}`);
    }
    if (!comparison?.end?.matches) {
        mismatches.push(`end expected ${comparison?.end?.expected?.instant ?? 'a source time'}, got ${comparison?.end?.actual?.instant ?? 'no parsed time'}`);
    }
    if (mismatches.length) {
        return failedProviderResult(definition, catalogById, 'time-comparison', mismatches.join('; '), { sample, appAlert, evidence });
    }
    return passedProviderResult(definition, catalogById, sample, appAlert, evidence);
}
