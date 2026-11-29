import { describe, expect, it } from 'vitest';
import { readCurrentSample } from './wpec_legnica.mjs';
import { makeContext } from './heating-test-helpers.mjs';

describe('wpec_legnica source reader', () => {
    it('extracts a current notice from the public repairs and outages page', async () => {
        const html = `<main>
            <article><h3>Awaria sieci ciepłowniczej w Głogowie</h3><p>W dniu 28.11.2099 r. od godz. 08:00 do godz. 13:00 przy ul. Testowej 7.</p></article>
            <article><h3>Awaria sieci ciepłowniczej w Lubinie</h3><p>W dniu 29.11.2099 r. od godz. 09:00 do godz. 12:00 przy ul. Druga 4.</p></article>
        </main>`;
        const result = await readCurrentSample(makeContext('wpec_legnica', 'https://example.test/wpec_legnica', html));
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Głogów', street: 'Testowej' });
    });
});
