import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readCurrentSample } from './mpec_kielce.mjs';
import { makeHtmlContext } from './heating-test-helpers.mjs';

vi.mock('../lib/pdf-text.mjs', () => ({
    extractPdfText: vi.fn(async () => 'W dniu 28.11.2099 r. od godz. 08:00 do godz. 13:00 przerwa przy ul. Testowej 7.'),
}));
import { extractPdfText } from '../lib/pdf-text.mjs';

describe('mpec_kielce source reader', () => {
    beforeEach(() => vi.clearAllMocks());

    it('extracts a current notice from the public news list', async () => {
        const result = await readCurrentSample(makeHtmlContext('mpec_kielce'));
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Kielce', street: 'Testowej' });
    });

    it('extracts an outage interval and street from a linked PDF schedule', async () => {
        const context = makeHtmlContext('mpec_kielce', 'https://www.mpec.kielce.pl/aktualnosci');
        context.runDirectory = 'F:/apps/awaria/test-results/provider-validation/fixture-mpec-kielce';
        context.fetchSource = async (url) => {
            const isListing = url.endsWith('/aktualnosci');
            const isPdf = url.endsWith('.pdf');
            const body = isListing
                ? '<main><article><h2>Planowana przerwa w dostawie ciepła</h2><a href="/komunikaty/przerwa">więcej</a></article></main>'
                : isPdf
                    ? '%PDF-1.4 fixture bytes'
                    : '<article><h1>Planowana przerwa w dostawie ciepła</h1><p>Harmonogram oraz zakres prac znajdują się w załączniku.</p><a href="/storage/plan.pdf">Pobierz PDF</a></article>';
            const snapshot = {
                providerId: 'mpec_kielce',
                requestedUrl: url,
                retrievedAt: '2026-11-25T12:00:00.000Z',
                httpStatus: 200,
                contentType: isPdf ? 'application/pdf' : 'text/html',
                savedPath: isPdf ? 'sources/mpec_kielce/schedule.pdf' : 'sources/mpec_kielce/page.html',
                sha256: 'a'.repeat(64),
            };
            context.snapshots.push(snapshot);
            return { snapshot, ok: true, text: body, bytes: Buffer.from(body) };
        };

        const result = await readCurrentSample(context);
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({
            locality: 'Kielce',
            street: 'Testowej',
            sourceStartRaw: '28.11.2099 08:00',
            sourceEndRaw: '28.11.2099 13:00',
            sourceEvidence: {
                url: 'https://www.mpec.kielce.pl/storage/plan.pdf',
                snapshotPath: 'sources/mpec_kielce/schedule.pdf',
                noticeUrl: 'https://www.mpec.kielce.pl/komunikaty/przerwa',
            },
        });
        expect(result.sample.sourceStart).toBe('2099-11-28T07:00:00.000Z');
        expect(result.sample.sourceEnd).toBe('2099-11-28T12:00:00.000Z');
        expect(extractPdfText).toHaveBeenCalledWith(expect.any(Buffer), {
            runDirectory: 'F:/apps/awaria/test-results/provider-validation/fixture-mpec-kielce',
            providerId: 'mpec_kielce',
            sourcePath: 'sources/mpec_kielce/schedule.pdf',
        });
    });

    it('does not treat tariff and contest PDFs as outage schedules', async () => {
        const sourceUrl = 'https://www.mpec.kielce.pl/aktualnosci';
        const context = makeHtmlContext('mpec_kielce', sourceUrl);
        const requestedUrls = [];
        context.fetchSource = async (url) => {
            requestedUrls.push(url);
            const html = `<main><h1>Aktualności</h1>
                <a href="/storage/taryfa.pdf">Taryfa dla ciepła</a>
                <a href="/storage/regulamin-konkursu.pdf">Regulamin konkursu</a>
            </main>`;
            const snapshot = {
                providerId: 'mpec_kielce',
                requestedUrl: url,
                retrievedAt: '2026-11-25T12:00:00.000Z',
                httpStatus: 200,
                contentType: 'text/html',
                savedPath: 'sources/mpec_kielce/list.html',
                sha256: 'c'.repeat(64),
            };
            context.snapshots.push(snapshot);
            return { snapshot, ok: true, text: html };
        };

        const result = await readCurrentSample(context);

        expect(result.kind).toBe('no-sample');
        expect(requestedUrls).toEqual([sourceUrl]);
        expect(extractPdfText).not.toHaveBeenCalled();
    });
});
