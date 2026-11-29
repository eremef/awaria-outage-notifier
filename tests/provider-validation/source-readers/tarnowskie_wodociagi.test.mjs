import { expect, it } from 'vitest';
import { addWaterReaderFixtureTest } from './water-test-fixtures.mjs';
import { readCurrentSample, readerConfig } from './tarnowskie_wodociagi.mjs';

it(`${readerConfig.providerId} source adapter fixture`,
    async () => addWaterReaderFixtureTest(expect, readerConfig, readCurrentSample),
);

it('uses the road name instead of a cross street in a parenthetical location', async () => {
    const sourceUrl = 'https://water.example/awarie';
    const html = `<article>Awaria 27-11-2099 20:37 Lokalizacja: Miejscowość Tarnów, kolejowa
        Data przerwy: od 27-11-2099 20:37 do 28-11-2099 18:00
        Opis: Z powodu prac na sieci wodociągowej w godz. 7-17 zostanie wstrzymany dopływ wody ul. Kolejowa (od ul. Letniej do Czerwonej). Przepraszamy.</article>`;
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
        locality: 'Tarnów',
        street: 'Kolejowa',
    });
});

