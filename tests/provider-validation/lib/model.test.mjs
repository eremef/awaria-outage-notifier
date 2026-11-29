import { describe, expect, it } from 'vitest';
import {
    validateAppAlertObservation,
    validateOutageSample,
    validateProviderResult,
    validateSourceSnapshot,
    validateValidationRun,
} from './model.mjs';

const timestamp = '2026-11-25T09:00:00+01:00';

const sample = (overrides = {}) => ({
    noticeKey: 'notice-1',
    locality: 'Warszawa',
    street: 'Marszałkowska',
    sourceMessage: 'Planned interruption on Marszałkowska.',
    sourceStartRaw: '25.11.2026 09:00',
    sourceEndRaw: '25.11.2026 12:00',
    sourceStart: timestamp,
    sourceEnd: '2026-11-25T12:00:00+01:00',
    sourceEvidence: { url: 'https://utility.example/outages', snapshotPath: 'sources/test.html' },
    ...overrides,
});

const alert = (overrides = {}) => ({
    source: 'sample_provider',
    startDate: timestamp,
    endDate: '2026-11-25T12:00:00+01:00',
    message: 'Planned interruption on Marszałkowska.',
    location: 'Warszawa, Marszałkowska',
    addressIndex: 0,
    isLocal: true,
    is_stale: false,
    is_offline: false,
    ...overrides,
});

const result = (overrides = {}) => ({
    providerId: 'sample_provider',
    providerName: 'Sample Provider',
    status: 'PASS',
    stage: 'time-comparison',
    reason: 'Source and app intervals match.',
    sample: sample(),
    appAlert: alert(),
    evidence: [],
    ...overrides,
});

describe('provider validation data model', () => {
    it('accepts source snapshots with a URL and optional body evidence', () => {
        expect(validateSourceSnapshot({
            providerId: 'sample_provider',
            requestedUrl: 'https://utility.example/outages',
            retrievedAt: timestamp,
            httpStatus: null,
            contentType: null,
            savedPath: null,
            sha256: null,
        })).toMatchObject({ providerId: 'sample_provider', savedPath: null });
    });

    it('requires the complete public source sample and offset-aware normalized times', () => {
        expect(validateOutageSample(sample()).street).toBe('Marszałkowska');
        expect(() => validateOutageSample(sample({ sourceEnd: '2026-11-25T12:00:00' })))
            .toThrow(/offset/i);
        expect(validateOutageSample(sample({ localityIsProviderScoped: true })))
            .toMatchObject({ localityIsProviderScoped: true });
        expect(validateOutageSample(sample({ streetAliases: ['Kon. 3 Maja'] })))
            .toMatchObject({ streetAliases: ['Kon. 3 Maja'] });
        expect(() => validateOutageSample(sample({ streetAliases: 'Kon. 3 Maja' })))
            .toThrow(/streetAliases/i);
        expect(() => validateOutageSample(sample({ localityIsProviderScoped: 'yes' })))
            .toThrow(/localityIsProviderScoped/i);
    });

    it('allows a parsed app alert to report missing date values for a failed result', () => {
        expect(validateAppAlertObservation(alert({ startDate: null }))).toMatchObject({ startDate: null });
    });

    it('requires a reason for non-pass provider results', () => {
        expect(validateProviderResult(result())).toMatchObject({ status: 'PASS' });
        expect(() => validateProviderResult(result({ status: 'FAIL', reason: '' })))
            .toThrow(/reason/i);
        expect(() => validateProviderResult(result({ status: 'UNKNOWN' })))
            .toThrow(/status/i);
    });

    it('requires exactly one result per roster ID and reconciling status counts', () => {
        const run = {
            runId: 'run-1',
            startedAt: timestamp,
            finishedAt: timestamp,
            completed: true,
            appVersion: '1.0.77',
            buildId: 'test-build',
            results: [result()],
            summary: { PASS: 1, FAIL: 0, UNRECOGNIZED: 0, SKIPPED: 0, EXCLUDED: 0 },
        };

        expect(validateValidationRun(run, ['sample_provider'])).toBe(run);
        expect(() => validateValidationRun(run, ['sample_provider', 'other_provider']))
            .toThrow(/one result per provider/i);
        expect(() => validateValidationRun({
            ...run,
            summary: { ...run.summary, PASS: 0 },
        }, ['sample_provider'])).toThrow(/summary/i);
    });
});
