import { describe, expect, it, vi } from 'vitest';
import { readCurrentSample } from './gpec.mjs';
import { makeHtmlContext } from './heating-test-helpers.mjs';

describe('gpec source reader', () => {
    it('uses the browser-rendered public outage page', async () => {
        const context = makeHtmlContext('gpec');
        context.renderPage = vi.fn(async (url) => ({
            html: '<main><article><h2>Awaria ciepła</h2><p>W dniu 28.11.2099 r. od godz. 08:00 do godz. 13:00 ul. Testowej 7, Gdańsk.</p></article></main>',
            url,
            status: 200,
            retrievedAt: '2026-11-25T12:00:00.000Z',
        }));
        const result = await readCurrentSample(context);
        expect(context.renderPage).toHaveBeenCalledOnce();
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Gdańsk', street: 'Testowej' });
    });
});
