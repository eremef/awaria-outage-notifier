import { describe, expect, it, vi } from 'vitest';
import { readCurrentSample } from './stoen.mjs';

const sourceUrl = 'https://awaria.stoen.pl/public/planned';

function contextFor(outages) {
    return {
        definition: { providerId: 'stoen', sourceUrl, timeZone: 'Europe/Warsaw' },
        fetchSource: vi.fn(async (url, init) => ({
            ok: true,
            text: JSON.stringify(outages),
            json: () => outages,
            snapshot: {
                providerId: 'stoen',
                requestedUrl: url,
                retrievedAt: '2026-11-25T08:00:00.000Z',
                httpStatus: 200,
                contentType: 'application/json',
                savedPath: 'sources/stoen/001-fixture.json',
                sha256: 'd'.repeat(64),
            },
            init,
        })),
    };
}

describe('stoen source reader', () => {
    it('reads the unfiltered public list and uses explicit locality and street fields', async () => {
        const context = contextFor([{
            id: 37,
            outageStart: '2026-12-01 08:00:00',
            outageEnd: '2026-12-01 11:00:00',
            comment: 'Modernizacja sieci 0.4kV',
            addresses: [{ cityName: 'Warszawa', streetName: 'ul. Grzybowska', houseNumbers: '1, 2, 10' }],
        }]);
        const result = await readCurrentSample(context);

        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({
            noticeKey: 'stoen:37',
            locality: 'Warszawa',
            street: 'ul. Grzybowska',
            sourceMessage: 'Modernizacja sieci 0.4kV',
            sourceStart: '2026-12-01T07:00:00.000Z',
            sourceEnd: '2026-12-01T10:00:00.000Z',
            sourceEvidence: { url: 'https://awaria.stoen.pl/public/api/planned-outage/search/compressed-report', snapshotPath: 'sources/stoen/001-fixture.json' },
        });
        expect(context.fetchSource.mock.calls[0][1]).toMatchObject({ method: 'POST' });
        expect(JSON.parse(context.fetchSource.mock.calls[0][1].body)).toMatchObject({
            area: null,
            outageStart: null,
            outageEnd: null,
            page: { limit: 9999, offset: 0 },
        });
    });

    it('uses the Warsaw service area when the public response only supplies a street', async () => {
        const result = await readCurrentSample(contextFor([{
            id: 38,
            outageStart: '2026-12-01 08:00:00',
            outageEnd: '2026-12-01 11:00:00',
            addresses: [{ streetName: 'ul. Grzybowska', houseNumbers: '1, 2, 10' }],
        }]));

        expect(result).toMatchObject({
            kind: 'sample',
            sample: { locality: 'Warszawa', localityIsProviderScoped: true, street: 'ul. Grzybowska' },
        });
    });

    it('reports an unexpected response shape as unreadable', async () => {
        const result = await readCurrentSample(contextFor({ items: [] }));
        expect(result.kind).toBe('unreadable');
    });
});
