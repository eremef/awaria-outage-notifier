import { describe, expect, it } from 'vitest';
import { runAfterRosterPreflight, runProviderRoster, selectMatchingAlert } from './run.mjs';

const sample = {
    noticeKey: 'fixture-notice-1',
    locality: 'Warszawa',
    street: 'Marszałkowska',
    sourceMessage: 'Planned outage on Marszałkowska from 09:00 to 12:00.',
    sourceStartRaw: '2026-11-25 09:00',
    sourceEndRaw: '2026-11-25 12:00',
    sourceStart: '2026-11-25T08:00:00.000Z',
    sourceEnd: '2026-11-25T11:00:00.000Z',
    sourceEvidence: { url: 'https://utility.example/outages', missingCopyReason: 'Fixture has no source body.' },
};

const providers = [
    { providerId: 'eligible_provider', eligibility: 'public-list', timeZone: 'Europe/Warsaw', sourceUrl: 'https://utility.example/outages' },
    { providerId: 'empty_provider', eligibility: 'public-list', timeZone: 'Europe/Warsaw', sourceUrl: 'https://empty.example/outages' },
    { providerId: 'excluded_provider', eligibility: 'excluded', exclusionReason: 'Requires a full address.' },
];

const catalogById = new Map(providers.map((provider) => [provider.providerId, {
    id: provider.providerId,
    labels: { frontend: { name: { en: provider.providerId } } },
}]));

describe('full-roster provider orchestration', () => {
    it('prefers an alert with the exact source interval when several alerts share a street', () => {
        const wrongDate = {
            source: 'eligible_provider',
            message: 'Planned outage on Marszałkowska from 09:00 to 12:00',
            location: 'Warszawa, Marszałkowska',
            startDate: '2026-11-26T09:00:00',
            endDate: '2026-11-26T12:00:00',
            addressIndex: 0,
            isLocal: true,
        };
        const matchingDate = {
            ...wrongDate,
            message: 'Marszałkowska interruption',
            startDate: '2026-11-25T09:00:00',
            endDate: '2026-11-25T12:00:00',
        };

        expect(selectMatchingAlert([wrongDate, matchingDate], 'eligible_provider', sample))
            .toMatchObject({ kind: 'matched', alert: matchingDate });
    });

    it('emits one result per provider and validates a qualifying sample through an isolated app bridge', async () => {
        const appCalls = [];
        const bridge = {
            async resolveAddress() {
                return { ok: true, address: { cityName: 'Warszawa', streetName: 'ul. Marszałkowska' } };
            },
            async saveProviderSettings(providerId) {
                appCalls.push(['save', providerId]);
            },
            async fetchProvider(providerId) {
                appCalls.push(['fetch', providerId]);
                return {
                    alerts: [{
                        source: providerId,
                        startDate: sample.sourceStart,
                        endDate: sample.sourceEnd,
                        message: 'Planned outage on Marszałkowska from 09:00 to 12:00.',
                        location: 'Warszawa, Marszałkowska',
                        addressIndex: 0,
                        isLocal: true,
                    }],
                    is_stale: false,
                    is_offline: false,
                };
            },
        };

        const { results, completed } = await runProviderRoster({
            providers,
            catalogById,
            bridge,
            readerContextFactory: async () => ({ snapshots: [] }),
            readSample: async (definition) => definition.providerId === 'eligible_provider'
                ? { kind: 'sample', sample, snapshots: [] }
                : { kind: 'no-sample', reason: 'Official list currently reports no outages', snapshots: [] },
            now: () => new Date('2026-11-25T08:00:00.000Z'),
        });

        expect(results.map((result) => result.providerId)).toEqual(providers.map((provider) => provider.providerId));
        expect(completed).toBe(true);
        expect(results.map((result) => result.status)).toEqual(['PASS', 'SKIPPED', 'EXCLUDED']);
        expect(results[0].appAlert.message).toContain('Marszałkowska');
        expect(results[0].appAlert.startDate).toBe(sample.sourceStart);
        expect(appCalls).toEqual([['save', 'eligible_provider'], ['fetch', 'eligible_provider']]);
    });

    it('does not make provider requests if roster preflight fails', async () => {
        let providerRequests = 0;
        await expect(runAfterRosterPreflight(
            async () => { throw new Error('manifest/runtime roster mismatch'); },
            async () => { providerRequests += 1; },
        )).rejects.toThrow(/roster mismatch/i);
        expect(providerRequests).toBe(0);
    });

    it('fails providers not reached after interruption and keeps the run incomplete', async () => {
        let stopChecks = 0;
        const { results, completed } = await runProviderRoster({
            providers,
            catalogById,
            bridge: {},
            readerContextFactory: async () => ({ snapshots: [] }),
            readSample: async () => ({ kind: 'no-sample', reason: 'Official list currently reports no outages', snapshots: [] }),
            shouldStop: () => ++stopChecks > 1,
        });

        expect(completed).toBe(false);
        expect(results.map((result) => result.status)).toEqual(['SKIPPED', 'FAIL', 'EXCLUDED']);
        expect(results[1]).toMatchObject({ stage: 'orchestration', reason: 'Run interrupted before this provider could be validated.' });
    });

    it('fails when the source changes to another qualifying notice before the app result can be matched', async () => {
        let sourceReads = 0;
        const changedSample = { ...sample, noticeKey: 'notice-2' };
        const { results } = await runProviderRoster({
            providers: [providers[0]],
            catalogById,
            bridge: {
                async resolveAddress() { return { ok: true, address: { cityName: 'Warszawa', streetName: 'ul. Marszałkowska' } }; },
                async saveProviderSettings() {},
                async fetchProvider() { return { alerts: [], is_stale: false, is_offline: false }; },
            },
            readerContextFactory: async () => ({ snapshots: [] }),
            readSample: async () => ({
                kind: 'sample',
                sample: sourceReads++ === 0 ? sample : changedSample,
                snapshots: [],
            }),
            now: () => new Date('2026-11-25T08:00:00.000Z'),
        });

        expect(results[0]).toMatchObject({ status: 'FAIL', stage: 'match' });
        expect(results[0].reason).toContain('changed');
        expect(sourceReads).toBe(2);
    });

    it('continues to later providers after a source-reader failure', async () => {
        const fixtureProviders = providers.slice(0, 2);
        const { results, completed } = await runProviderRoster({
            providers: fixtureProviders,
            catalogById,
            bridge: {},
            readerContextFactory: async () => ({ snapshots: [] }),
            readSample: async (definition) => {
                if (definition.providerId === 'eligible_provider') throw new Error('unexpected non-empty source format');
                return { kind: 'no-sample', reason: 'Official list currently reports no outages', snapshots: [] };
            },
        });

        expect(completed).toBe(true);
        expect(results.map((result) => result.status)).toEqual(['UNRECOGNIZED', 'SKIPPED']);
        expect(results[1].providerId).toBe('empty_provider');
    });
});
