import { expect, it } from 'vitest';
import { addWaterReaderFixtureTest } from './water-test-fixtures.mjs';
import { readCurrentSample, readerConfig } from './torunskie_wodociagi.mjs';

it(`${readerConfig.providerId} source adapter fixture`,
    async () => addWaterReaderFixtureTest(expect, readerConfig, readCurrentSample),
);

it('maps the source abbreviation to the full TERYT street while retaining the app-message alias', async () => {
    const sourceUrl = 'https://wodociagi.torun.com.pl/awarie';
    const html = '<article>Przerwa w dostawie wody w Toruniu przy ul. Kon. 3 Maja. W dniu 27.11.2099 od godz. 08:00 do godz. 14:00.</article>';
    const context = {
        definition: { providerId: readerConfig.providerId, sourceUrl, timeZone: 'Europe/Warsaw' },
        async fetchSource(url) {
            return {
                ok: true,
                text: html,
                snapshot: {
                    providerId: readerConfig.providerId, requestedUrl: url, retrievedAt: '2026-11-26T12:00:00.000Z',
                    httpStatus: 200, contentType: 'text/html', savedPath: null, sha256: null,
                },
            };
        },
    };

    const result = await readCurrentSample(context);

    expect(result.kind).toBe('sample');
    expect(result.sample).toMatchObject({
        locality: 'Toruń',
        street: 'Konstytucji 3 Maja',
        streetAliases: ['Kon. 3 Maja'],
    });
});

