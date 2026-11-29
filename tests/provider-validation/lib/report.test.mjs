import { describe, expect, it } from 'vitest';
import { renderMarkdownReport } from './report.mjs';

const sourceSnapshot = {
    providerId: 'water_provider',
    requestedUrl: 'https://utility.example/outages',
    retrievedAt: '2026-11-25T09:00:00+01:00',
    httpStatus: 200,
    contentType: 'text/html',
    savedPath: 'sources/water_provider/001-source.html',
    sha256: 'a'.repeat(64),
};

const run = {
    runId: 'run-001',
    startedAt: '2026-11-25T09:00:00+01:00',
    finishedAt: '2026-11-25T09:04:00+01:00',
    completed: false,
    appVersion: '1.0.77',
    buildId: 'abc1234',
    summary: { PASS: 1, FAIL: 1, UNRECOGNIZED: 1, SKIPPED: 1, EXCLUDED: 1 },
    results: [{
        providerId: 'water_provider',
        providerName: 'Water Provider',
        status: 'PASS',
        stage: 'time-comparison',
        reason: 'Source and app intervals match.',
        sample: {
            noticeKey: 'notice-1',
            locality: 'Warszawa',
            localityIsProviderScoped: true,
            street: 'Marszałkowska',
            sourceMessage: 'Planned work\nnear Marszałkowska | phase 1',
            sourceStartRaw: '25.11.2026 09:00',
            sourceEndRaw: '25.11.2026 12:00',
            sourceStart: '2026-11-25T08:00:00.000Z',
            sourceEnd: '2026-11-25T11:00:00.000Z',
            sourceEvidence: { url: sourceSnapshot.requestedUrl, snapshotPath: sourceSnapshot.savedPath },
        },
        appAlert: {
            source: 'water_provider',
            startDate: '2026-11-25T08:00:00.000Z',
            endDate: '2026-11-25T11:00:00.000Z',
            message: 'Interruption on Marszałkowska',
            location: 'Warszawa, Marszałkowska',
            addressIndex: 0,
            isLocal: true,
            is_stale: false,
            is_offline: false,
        },
        evidence: [sourceSnapshot],
    }, {
        providerId: 'bad_provider', providerName: 'Bad Provider', status: 'FAIL', stage: 'time-comparison',
        reason: 'end expected 12:00, got 13:00', sample: null, appAlert: null, evidence: [],
    }, {
        providerId: 'unrecognized_provider', providerName: 'Unrecognized Provider', status: 'UNRECOGNIZED', stage: 'source-extraction',
        reason: 'The notice format could not be interpreted.', sample: null, appAlert: null, evidence: [],
    }, {
        providerId: 'empty_provider', providerName: 'Empty Provider', status: 'SKIPPED', stage: 'sample-selection',
        reason: 'Official list currently reports no outages', sample: null, appAlert: null, evidence: [],
    }, {
        providerId: 'private_provider', providerName: 'Private Provider', status: 'EXCLUDED', stage: 'provider-eligibility',
        reason: 'Requires a full address.', sample: null, appAlert: null, evidence: [],
    }],
};

describe('human-readable validation report', () => {
    it('renders run/source times, both messages, metadata, outcomes, and reconciled summary counts', () => {
        const markdown = renderMarkdownReport(run);

        expect(markdown).toContain('run-001');
        expect(markdown).toContain('2026-11-25T09:00:00+01:00');
        expect(markdown).toContain('2026-11-25T09:04:00+01:00');
        expect(markdown).toContain('abc1234');
        expect(markdown).toContain('2026-11-25T08:00:00.000Z');
        expect(markdown).toContain('25.11.2026 09:00');
        expect(markdown).toContain('Planned work<br>near Marszałkowska &#124; phase 1');
        expect(markdown).toContain('Interruption on Marszałkowska');
        expect(markdown).toContain('https://utility.example/outages');
        expect(markdown).toContain('sources/water_provider/001-source.html');
        expect(markdown).toContain('PASS: 1');
        expect(markdown).toContain('FAIL: 1');
        expect(markdown).toContain('UNRECOGNIZED: 1');
        expect(markdown).toContain('SKIPPED: 1');
        expect(markdown).toContain('EXCLUDED: 1');
        expect(markdown).toContain('INCOMPLETE');
    });

    it('shows source and app messages as separate values without requiring equality', () => {
        const markdown = renderMarkdownReport(run);
        expect(markdown).toContain('Provider message');
        expect(markdown).toContain('Awaria message');
        expect(markdown).toContain('provider-scoped locality');
        expect(run.results[0].sample.sourceMessage).not.toBe(run.results[0].appAlert.message);
    });
});
