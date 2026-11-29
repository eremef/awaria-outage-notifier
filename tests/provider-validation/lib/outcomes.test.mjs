import { describe, expect, it } from 'vitest';
import {
    classifyAddressResolution,
    classifyAlertSelection,
    classifyAppFreshness,
    classifySourceReaderResult,
    classifyTimeComparison,
    excludedProviderResult,
    interruptedProviderResult,
} from './outcomes.mjs';

const definition = { providerId: 'test_provider', eligibility: 'public-list', exclusionReason: 'address lookup only' };
const catalogById = new Map([['test_provider', { id: 'test_provider', labels: { frontend: { name: { en: 'Test Provider' } } } }]]);
const sample = {
    noticeKey: 'notice-1',
    locality: 'Warszawa',
    street: 'Marszałkowska',
    sourceMessage: 'Planned outage on Marszałkowska.',
    sourceStartRaw: '2026-11-25T09:00:00+01:00',
    sourceEndRaw: '2026-11-25T12:00:00+01:00',
    sourceStart: '2026-11-25T08:00:00.000Z',
    sourceEnd: '2026-11-25T11:00:00.000Z',
    sourceEvidence: { url: 'https://utility.example/outages', missingCopyReason: 'No fixture body.' },
};
const alert = {
    source: 'test_provider', startDate: null, endDate: null, message: '', location: '',
    addressIndex: null, isLocal: null, is_stale: false, is_offline: false,
};

function snapshot(httpStatus) {
    return {
        providerId: 'test_provider',
        requestedUrl: 'https://utility.example/outages',
        retrievedAt: '2026-11-25T09:00:00+01:00',
        httpStatus,
        contentType: httpStatus == null ? null : 'text/html',
        savedPath: null,
        sha256: null,
    };
}

describe('provider result classification', () => {
    it('reports explicit exclusions without contacting a provider source', () => {
        expect(excludedProviderResult(definition, catalogById)).toMatchObject({
            status: 'EXCLUDED', stage: 'provider-eligibility', reason: 'address lookup only',
        });
    });

    it('skips only confirmed empty or ended lists, marks other current notices unrecognized, and fails unavailable sources', () => {
        expect(classifySourceReaderResult(definition, catalogById, {
            kind: 'no-sample', reason: 'Official list currently reports no outages', snapshots: [snapshot(200)],
        })).toMatchObject({ status: 'SKIPPED', stage: 'sample-selection' });
        expect(classifySourceReaderResult(definition, catalogById, {
            kind: 'no-sample', reason: 'Current notice has no explicit end time.', snapshots: [snapshot(200)],
        })).toMatchObject({ status: 'UNRECOGNIZED', stage: 'sample-selection' });
        expect(classifySourceReaderResult(definition, catalogById, {
            kind: 'no-sample', reason: 'No qualifying current notice was found: 2 notice(s) did not provide an explicit start/end interval.', snapshots: [snapshot(200)],
        })).toMatchObject({ status: 'UNRECOGNIZED', stage: 'sample-selection' });
        expect(classifySourceReaderResult(definition, catalogById, {
            kind: 'no-sample', reason: 'No qualifying current notice was found: 1 notice(s) had an interval that had already ended.', snapshots: [snapshot(200)],
        })).toMatchObject({ status: 'SKIPPED', stage: 'sample-selection' });
        expect(classifySourceReaderResult(definition, catalogById, {
            kind: 'no-sample', reason: 'No current qualifying outage notice was found.', snapshots: [snapshot(200)],
        })).toMatchObject({ status: 'UNRECOGNIZED', stage: 'sample-selection' });
        expect(classifySourceReaderResult(definition, catalogById, {
            kind: 'no-sample', reason: 'Current notice has no affected street.', snapshots: [snapshot(200)],
        })).toMatchObject({ status: 'UNRECOGNIZED', stage: 'sample-selection' });
        expect(classifySourceReaderResult(definition, catalogById, {
            kind: 'unreadable', reason: 'HTTP 503', snapshots: [snapshot(503)],
        })).toMatchObject({ status: 'FAIL', stage: 'source-fetch' });
        expect(classifySourceReaderResult(definition, catalogById, {
            kind: 'no-sample', reason: 'No notice was parsed.', snapshots: [snapshot(200), snapshot(503)],
        })).toMatchObject({ status: 'FAIL', stage: 'source-fetch' });
        expect(classifySourceReaderResult(definition, catalogById, {
            kind: 'no-sample', reason: 'No notice was parsed.', snapshots: [snapshot(400)],
        })).toMatchObject({ status: 'FAIL', stage: 'source-fetch' });
        expect(classifySourceReaderResult(definition, catalogById, {
            kind: 'no-sample', reason: 'No notice was parsed.', snapshots: [snapshot(null)],
        })).toMatchObject({ status: 'FAIL', stage: 'source-fetch' });
        expect(classifySourceReaderResult(definition, catalogById, {
            kind: 'no-sample', reason: 'No qualifying current notice was found.', snapshots: [snapshot(null), snapshot(200)],
        })).toMatchObject({ status: 'UNRECOGNIZED', stage: 'sample-selection' });
    });

    it('marks non-empty unrecognized source data without calling it an app parser failure', () => {
        expect(classifySourceReaderResult(definition, catalogById, {
            kind: 'unreadable', reason: 'Unknown layout.', snapshots: [snapshot(200)],
        })).toMatchObject({ status: 'UNRECOGNIZED', stage: 'source-extraction', reason: 'Unknown layout.' });
    });

    it('fails an unresolved TERYT address without substituting another street', () => {
        expect(classifyAddressResolution(definition, catalogById, sample, {
            ok: false, reason: 'No unique TERYT street match.',
        })).toMatchObject({ status: 'FAIL', stage: 'address-resolution', sample });
    });

    it('fails stale or offline app responses after a current source sample was read', () => {
        expect(classifyAppFreshness(definition, catalogById, sample, { is_stale: true, is_offline: false }, alert, [snapshot(200)]))
            .toMatchObject({ status: 'FAIL', stage: 'app-fetch' });
        expect(classifyAppFreshness(definition, catalogById, sample, { is_stale: false, is_offline: true }, alert, [snapshot(200)]))
            .toMatchObject({ status: 'FAIL', stage: 'app-fetch' });
    });

    it('skips only when a recheck finds no qualifying notice and fails uncertain or missing matches', () => {
        expect(classifyAlertSelection(definition, catalogById, sample, { kind: 'ambiguous' }, null, [snapshot(200)]))
            .toMatchObject({ status: 'FAIL', stage: 'match' });
        expect(classifyAlertSelection(definition, catalogById, sample, { kind: 'missing' }, { changed: true, reason: 'Source changed.' }, [snapshot(200)]))
            .toMatchObject({ status: 'FAIL', stage: 'match' });
        expect(classifyAlertSelection(definition, catalogById, sample, { kind: 'missing' }, { noCurrentSample: true, reason: 'Official list currently reports no outages' }, [snapshot(200)]))
            .toMatchObject({ status: 'SKIPPED', stage: 'sample-selection' });
        expect(classifyAlertSelection(definition, catalogById, sample, { kind: 'missing' }, { noCurrentSample: true, reason: 'No current qualifying outage notice was found.' }, [snapshot(200)]))
            .toMatchObject({ status: 'UNRECOGNIZED', stage: 'sample-selection' });
        expect(classifyAlertSelection(definition, catalogById, sample, { kind: 'missing' }, { changed: false }, [snapshot(200)]))
            .toMatchObject({ status: 'FAIL', stage: 'match' });
    });

    it('fails a parsed interval mismatch and missing app time values', () => {
        expect(classifyTimeComparison(definition, catalogById, sample, alert, {
            start: { matches: false, expected: { instant: 'a' }, actual: { instant: 'b' } },
            end: { matches: true, expected: { instant: 'c' }, actual: { instant: 'c' } },
        }, [snapshot(200)])).toMatchObject({ status: 'FAIL', stage: 'time-comparison' });
        expect(classifyTimeComparison(definition, catalogById, sample, alert, null, [snapshot(200)], 'endDate is missing'))
            .toMatchObject({ status: 'FAIL', stage: 'time-comparison', reason: 'Awaria did not provide comparable start/end times: endDate is missing' });
    });

    it('fails interrupted providers so SKIPPED remains reserved for confirmed empty or ended lists', () => {
        expect(interruptedProviderResult(definition, catalogById)).toMatchObject({
            status: 'FAIL', stage: 'orchestration', reason: 'Run interrupted before this provider could be validated.',
        });
    });
});
