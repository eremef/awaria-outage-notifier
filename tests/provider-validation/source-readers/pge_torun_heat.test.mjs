import { describe, expect, it } from 'vitest';
import { readCurrentSample } from './pge_torun_heat.mjs';
import { makeHtmlContext } from './heating-test-helpers.mjs';

describe('pge_torun_heat source reader', () => {
    it('extracts a current notice from the public modernizations page', async () => {
        const result = await readCurrentSample(makeHtmlContext('pge_torun_heat'));
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Toruń', street: 'Testowej' });
    });

    it('does not report an anti-bot page as a valid empty outage list', async () => {
        const context = makeHtmlContext('pge_torun_heat');
        context.fetchSource = async (url) => {
            const snapshot = {
                providerId: 'pge_torun_heat',
                requestedUrl: url,
                retrievedAt: '2026-11-25T12:00:00.000Z',
                httpStatus: 200,
                contentType: 'text/html',
                savedPath: 'sources/pge_torun_heat/challenge.html',
                sha256: 'fixture-hash',
            };
            context.snapshots.push(snapshot);
            return {
                snapshot,
                ok: true,
                text: '<p>To działanie zostało odrzucone. Należy uzywac wersji przeglądarki wspieranej przez producenta.</p>',
            };
        };
        context.renderPage = async (url) => ({
            html: '<p>To działanie zostało odrzucone. Należy uzywac wersji przeglądarki wspieranej przez producenta.</p>',
            url,
            status: 200,
            retrievedAt: '2026-11-25T12:00:00.000Z',
        });
        const result = await readCurrentSample(context);
        expect(result.kind).toBe('unreadable');
        expect(result.reason).toContain('access challenge');
    });

    it('falls back to browser rendering when the direct response is challenged', async () => {
        const context = makeHtmlContext('pge_torun_heat');
        context.fetchSource = async (url) => ({
            snapshot: { providerId: 'pge_torun_heat', requestedUrl: url, retrievedAt: '2026-11-25T12:00:00.000Z', httpStatus: 200, contentType: 'text/html', savedPath: null, sha256: null },
            ok: true,
            text: '<p>To działanie zostało odrzucone.</p>',
        });
        context.renderPage = async (url) => ({
            html: '<main><article><h2>Przerwa w dostawie ciepła</h2><p>W dniu 28.11.2099 r. od godz. 08:00 do godz. 13:00 ul. Testowej 7.</p></article></main>',
            url,
            status: 200,
            retrievedAt: '2026-11-25T12:00:00.000Z',
        });
        const result = await readCurrentSample(context);
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Toruń', street: 'Testowej' });
    });
});
