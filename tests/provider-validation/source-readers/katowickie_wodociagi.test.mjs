import { expect, it } from 'vitest';
import { addWaterReaderFixtureTest } from './water-test-fixtures.mjs';
import { readCurrentSample, readerConfig } from './katowickie_wodociagi.mjs';
import { normalizeDateTime } from '../lib/time.mjs';

it(`${readerConfig.providerId} source adapter fixture`,
    async () => addWaterReaderFixtureTest(expect, readerConfig, readCurrentSample),
);

it('follows an RSS outage notice to its HTML detail page and reads the explicit interval', async () => {
    const sourceUrl = 'https://wodociagi.katowice.pl/rss_woda';
    const detailUrl = 'https://wodociagi.katowice.pl/notices/wroblewskiego';
    const detailHtml = '<article><h1>Przerwa w dostawie wody</h1><p>Termin: 2099-11-27 Orientacyjny czas wystąpienia zakłóceń: godz. 07.00 – 15.00</p><p>Katowice – ul. Wróblewskiego 22</p></article>';
    const snapshots = [];
    const context = {
        definition: { providerId: readerConfig.providerId, sourceUrl, timeZone: 'Europe/Warsaw' },
        snapshots,
        async fetchSource(url) {
            const isFeed = url === sourceUrl;
            const text = isFeed
                ? `<?xml version="1.0"?><rss><channel><item><title>Przerwa w dostawie wody</title><description>Termin: 2099-11-27</description><link>${detailUrl}</link></item></channel></rss>`
                : detailHtml;
            const snapshot = {
                providerId: readerConfig.providerId,
                requestedUrl: url,
                retrievedAt: '2026-11-26T12:00:00.000Z',
                httpStatus: 200,
                contentType: isFeed ? 'application/rss+xml' : 'text/html',
                savedPath: null,
                sha256: null,
            };
            snapshots.push(snapshot);
            return { ok: true, text, snapshot };
        },
    };

    const result = await readCurrentSample(context);

    expect(result.kind).toBe('sample');
    expect(result.sample).toMatchObject({ locality: 'Katowice', street: 'Wróblewskiego' });
    expect(normalizeDateTime(result.sample.sourceStartRaw, { timeZone: 'Europe/Warsaw' }).instant)
        .toBe(normalizeDateTime('2099-11-27 07:00', { timeZone: 'Europe/Warsaw' }).instant);
    expect(normalizeDateTime(result.sample.sourceEndRaw, { timeZone: 'Europe/Warsaw' }).instant)
        .toBe(normalizeDateTime('2099-11-27 15:00', { timeZone: 'Europe/Warsaw' }).instant);
});

