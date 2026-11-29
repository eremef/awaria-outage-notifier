import { describe, expect, it, vi } from 'vitest';
import { readCurrentSample } from './mec_koszalin.mjs';
import { makeHtmlContext, makeContext } from './heating-test-helpers.mjs';

describe('mec_koszalin source reader', () => {
    it('extracts an outage from the public interruptions page', async () => {
        const result = await readCurrentSample(makeHtmlContext('mec_koszalin'));
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Koszalin', street: 'Testowej' });
    });

    it('treats an already ended notice as no current sample', async () => {
        const body = '<main><article><h2>Przerwa w dostawie ciepła</h2><p>W dniu 01.01.2026 r. od godz. 08:00 do godz. 13:00 ul. Testowej 7.</p></article></main>';
        const result = await readCurrentSample(makeContext('mec_koszalin', 'https://example.test/mec_koszalin', body));
        expect(result.kind).toBe('no-sample');
    });

    it('does not guess when an official notice gives two different outage dates', async () => {
        const body = `<main><article><h2>Przerwa w dostawie centralnego ogrzewania</h2>
            <p>W dniu 26.11.2099 r. Wykonawca przystąpi do robót. W związku z powyższym w dniu 26.09.2099 r., od godziny 08:00 do godziny 13:00 nastąpi przerwa przy ul. Wańkowicza 23.</p>
        </article></main>`;
        const context = makeHtmlContext('mec_koszalin', 'https://example.test/mec_koszalin');
        context.fetchSource = vi.fn(async (url) => ({
            ok: true,
            text: body,
            snapshot: {
                providerId: 'mec_koszalin',
                requestedUrl: url,
                retrievedAt: '2026-11-25T12:00:00.000Z',
                httpStatus: 200,
                contentType: 'text/html',
                savedPath: 'sources/mec_koszalin/capture.html',
                sha256: 'd'.repeat(64),
            },
        }));

        const result = await readCurrentSample(context);

        expect(result.kind).toBe('unreadable');
        expect(result.reason).toContain('conflicting outage dates 26.11.2099 and 26.09.2099');
        expect(context.fetchSource).toHaveBeenCalledOnce();
    });

    it('skips conflicting date variants only when both explicit outage windows have already ended', async () => {
        const body = `<main><article><h2>Przerwa w dostawie centralnego ogrzewania</h2>
            <p>W dniu 01.01.2020 r. Wykonawca przystąpi do robót. W związku z powyższym w dniu 01.09.2020 r., od godziny 08:00 do godziny 13:00 nastąpi przerwa przy ul. Wańkowicza 23.</p>
        </article></main>`;
        const context = makeHtmlContext('mec_koszalin', 'https://example.test/mec_koszalin');
        context.fetchSource = vi.fn(async (url) => ({
            ok: true,
            text: body,
            snapshot: {
                providerId: 'mec_koszalin',
                requestedUrl: url,
                retrievedAt: '2026-11-25T12:00:00.000Z',
                httpStatus: 200,
                contentType: 'text/html',
                savedPath: 'sources/mec_koszalin/capture.html',
                sha256: 'e'.repeat(64),
            },
        }));

        const result = await readCurrentSample(context);

        expect(result).toMatchObject({ kind: 'no-sample' });
        expect(result.reason).toContain('no qualifying current notice remains');
    });
});
