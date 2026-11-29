import { describe, expect, it, vi } from 'vitest';
import { readCurrentSample } from './pge.mjs';

const sourceUrl = 'https://power-outage.gkpge.pl/api/power-outage';

function contextFor(outages) {
    return {
        definition: { providerId: 'pge', sourceUrl, timeZone: 'Europe/Warsaw' },
        fetchSource: vi.fn(async (url) => ({
            ok: true,
            text: JSON.stringify(outages),
            json: () => outages,
            snapshot: {
                providerId: 'pge',
                requestedUrl: url,
                retrievedAt: '2026-11-25T08:00:00.000Z',
                httpStatus: 200,
                contentType: 'application/json',
                savedPath: 'sources/pge/001-fixture.json',
                sha256: 'c'.repeat(64),
            },
        })),
    };
}

const outage = {
    id: 4201,
    startAt: '2026-12-01 08:00:00',
    stopAt: '2026-12-01 10:30:00',
    description: 'Planned maintenance',
    regionName: 'Rejon Radom',
    revoked: false,
    addresses: [{
        teryt: { cityName: 'Radom', streetName: 'ul. Polna' },
        numbers: '1-8',
    }],
};

describe('pge source reader', () => {
    it('requests the public date window and extracts a current notice from the global list', async () => {
        const context = contextFor([outage]);
        const result = await readCurrentSample(context);

        expect(result.kind).toBe('sample');
        const [requestedUrl, init] = context.fetchSource.mock.calls[0];
        expect(requestedUrl).toContain(sourceUrl);
        expect(requestedUrl).toContain('startAtTo=');
        expect(requestedUrl).toContain('stopAtFrom=');
        expect(init.headers.accept).toBe('application/json');
        expect(result.sample).toMatchObject({
            noticeKey: 'pge:4201',
            locality: 'Radom',
            street: 'ul. Polna',
            sourceMessage: 'Planned maintenance',
            sourceStartRaw: '2026-12-01 08:00:00',
            sourceEndRaw: '2026-12-01 10:30:00',
            sourceStart: '2026-12-01T07:00:00.000Z',
            sourceEnd: '2026-12-01T09:30:00.000Z',
            sourceEvidence: { url: requestedUrl, snapshotPath: 'sources/pge/001-fixture.json' },
        });
    });

    it('ignores revoked notices and reports no-sample when no active interval remains', async () => {
        const context = contextFor([{ ...outage, revoked: true }]);
        const result = await readCurrentSample(context);
        expect(result.kind).toBe('no-sample');
    });

    it('reports an unexpected non-list response as unreadable', async () => {
        const context = contextFor(outage);
        const result = await readCurrentSample(context);
        expect(result.kind).toBe('unreadable');
    });
});
