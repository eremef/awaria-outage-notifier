import { describe, expect, it } from 'vitest';
import { readCurrentSample } from './kpec_bydgoszcz.mjs';
import { makeContext, makeHtmlContext } from './heating-test-helpers.mjs';

describe('kpec_bydgoszcz source reader', () => {
    it('extracts a current notice from the public disruption list', async () => {
        const result = await readCurrentSample(makeHtmlContext('kpec_bydgoszcz'));
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Bydgoszcz', street: 'Testowej' });
    });

    it('extracts the affected street from the disruption card body', async () => {
        const html = `<main><div class="card"><div class="card-body">
            <p class="overline">2026-11-20 13:00:00</p>
            <h5>Prace w kotłowni ul. Okólna 5</h5>
            <div class="mb-n3">
                <p>W związku z pracami w kotłowni przy ul. Okólnej 5 dnia 28.11.2099 od godz. 8:00 do 18:00 energii cieplnej pozbawieni zostaną odbiorcy:</p>
                <p>ul. Okólna 1</p><p>ul. Spółdzielcza 2, 4, 6, 7, 8, 9.</p>
            </div>
        </div></div></main>`;
        const context = makeContext('kpec_bydgoszcz', 'https://example.test/kpec', html);

        const result = await readCurrentSample(context);

        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({
            locality: 'Bydgoszcz',
            street: 'Okólna',
            sourceStartRaw: '28.11.2099 8:00',
            sourceEndRaw: '28.11.2099 18:00',
        });
    });
});
