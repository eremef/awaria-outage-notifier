import { expect, it } from 'vitest';
import { addWaterReaderFixtureTest } from './water-test-fixtures.mjs';
import { readCurrentSample, readerConfig } from './pwik_olsztyn.mjs';

it(`${readerConfig.providerId} source adapter fixture`,
    async () => addWaterReaderFixtureTest(expect, readerConfig, readCurrentSample),
);

it('treats the captured "Brak awarii" RSS item as an empty outage list', async () => {
    const sourceUrl = 'https://pwik.olsztyn.pl/mapa-awarii/awarie/feed/';
    const noOutageFeed = `<?xml version="1.0" encoding="UTF-8"?>
        <rss version="2.0"><channel>
            <title>Awarie</title>
            <item>
                <title>Brak awarii.</title>
                <link>https://pwik.olsztyn.pl/mapa-awarii/awarie/brak-awarii-2/</link>
                <category><![CDATA[Awarie]]></category>
            </item>
        </channel></rss>`;
    const emptyPlannedFeed = `<?xml version="1.0"?><rss version="2.0"><channel>
        <title>Planowane przerwy w dostawie</title>
        <lastBuildDate>Wed, 25 Nov 2026 12:19:46 +0000</lastBuildDate>
    </channel></rss>`;
    const requestedUrls = [];
    const context = {
        definition: {
            providerId: readerConfig.providerId,
            sourceUrl,
            timeZone: 'Europe/Warsaw',
        },
        async fetchSource(url) {
            requestedUrls.push(url);
            const text = url === sourceUrl ? noOutageFeed : emptyPlannedFeed;
            return {
                ok: true,
                text,
                snapshot: {
                    providerId: readerConfig.providerId,
                    requestedUrl: url,
                    retrievedAt: new Date().toISOString(),
                    httpStatus: 200,
                    contentType: 'application/rss+xml',
                    savedPath: `sources/${readerConfig.providerId}/no-outages.xml`,
                    sha256: 'b'.repeat(64),
                },
            };
        },
    };

    const result = await readCurrentSample(context);

    expect(result.kind).toBe('no-sample');
    expect(requestedUrls).toEqual([sourceUrl, readerConfig.additionalSources[0].url]);
});

