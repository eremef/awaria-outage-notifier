import { expect, it } from 'vitest';
import { addWaterReaderFixtureTest } from './water-test-fixtures.mjs';
import { readCurrentSample, readerConfig } from './bytomskie_wodociagi.mjs';
import { readWaterSample } from './water-common.mjs';

it(`${readerConfig.providerId} source adapter fixture`,
    async () => addWaterReaderFixtureTest(expect, readerConfig, readCurrentSample),
);

it('keeps separate WordPress outage cards separate when selecting a complete sample', async () => {
    const sourceUrl = 'https://water.example/wp-json/wp/v2/pages/2';
    const rendered = `<div class="daily_report"><div class="reportElement">
        <p class="day">27.11.2026</p><p class="time">Przerwa w dostawie wody w godz. 15:00 -</p>
        <p class="where">Brak wody w budynkach: ul. Wojciechowskiego 2A-E</p></div>
        <div class="reportElement"><p class="day">30.11.2026 i 1.12.2026</p>
        <p class="time">Planowana przerwa w dostawie wody w godz. 8:00 - 16:00</p>
        <p class="where">Brak wody w budynkach: ul. Powstańców Warszawskich 30</p></div></div>`;
    const payload = { content: { rendered } };
    const result = await readWaterSample({
        definition: { providerId: readerConfig.providerId, sourceUrl, timeZone: 'Europe/Warsaw' },
        async fetchSource(url) {
            const body = JSON.stringify(payload);
            return {
                ok: true,
                text: body,
                json: () => payload,
                snapshot: {
                    providerId: readerConfig.providerId,
                    requestedUrl: url,
                    retrievedAt: '2026-11-27T12:00:00.000Z',
                    httpStatus: 200,
                    contentType: 'application/json',
                    savedPath: null,
                    sha256: null,
                },
            };
        },
    }, readerConfig);

    expect(result).toMatchObject({
        kind: 'sample',
        sample: {
            locality: 'Bytom',
            street: 'Powstańców Warszawskich',
            sourceStartRaw: '30.11.2026 8:00',
            sourceEndRaw: '30.11.2026 16:00',
        },
    });
    expect(result.sample.sourceMessage).not.toContain('Wojciechowskiego');
});

