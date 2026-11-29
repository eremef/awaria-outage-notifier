import { describe, expect, it, vi } from 'vitest';
import { readCurrentSample } from './enea.mjs';

const baseUrl = 'https://wylaczenia.operator.enea.pl/';

function contextFor(fetchSource) {
    return {
        definition: { providerId: 'enea', sourceUrl: baseUrl, timeZone: 'Europe/Warsaw' },
        fetchSource: vi.fn(fetchSource),
    };
}

function response(url, text, snapshotIndex = 1) {
    return {
        ok: true,
        text,
        snapshot: {
            providerId: 'enea',
            requestedUrl: url,
            retrievedAt: '2026-11-25T08:00:00.000Z',
            httpStatus: 200,
            contentType: 'text/html; charset=utf-8',
            savedPath: `sources/enea/${String(snapshotIndex).padStart(3, '0')}-fixture.html`,
            sha256: 'a'.repeat(64),
        },
    };
}

const qualifyingPlanned = `
<h1>Planowane wyłączenia</h1>
<h2>Wyłączenia w Rejonie Dystrybucji Poznań</h2>
<div class="unpl block info">
  <h4 class="title_">Obszar Poznań Grunwald <span>dzisiaj</span></h4>
  <p class="bold subtext">1 grudnia 2026 r. w godz. 08:00 - 11:00
    <!-- 2026-12-01, w godz. 2026-12-01 08:00 - 2026-12-01 11:00 -->
  </p>
  <p class="description">Poznań: ul. Witalisa 43, 45, ul. Złotej Kaczki.</p>
</div>`;

describe('enea source reader', () => {
    it('extracts the first qualifying public notice and its evidence', async () => {
        const context = contextFor(async (url) => response(url, qualifyingPlanned));
        const result = await readCurrentSample(context);

        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({
            locality: 'Poznań',
            street: 'Witalisa',
            sourceMessage: 'Poznań: ul. Witalisa 43, 45, ul. Złotej Kaczki.',
            sourceStartRaw: '1 grudnia 2026 r. 08:00',
            sourceEndRaw: '1 grudnia 2026 r. 11:00',
            sourceStart: '2026-12-01T07:00:00.000Z',
            sourceEnd: '2026-12-01T10:00:00.000Z',
            sourceEvidence: {
                url: 'https://wylaczenia.operator.enea.pl/index.php?rejon=1',
                snapshotPath: 'sources/enea/001-fixture.html',
            },
        });
        expect(context.fetchSource).toHaveBeenCalledTimes(1);
    });

    it('selects one street from an unprefixed locality street list', async () => {
        const notice = qualifyingPlanned.replace(
            'Poznań: ul. Witalisa 43, 45, ul. Złotej Kaczki.',
            'Zielona Góra: ul. Przylep-Berlińska, Przylep-Praska, Przylep-Światowa.',
        );
        const result = await readCurrentSample(contextFor(async (url) => response(url, notice)));

        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Zielona Góra', street: 'Przylep-Berlińska' });
    });

    it('skips a valid empty page and continues to the next list', async () => {
        const empty = '<h1>Planowane wyłączenia</h1><h2>Brak planowanych wyłączeń</h2>';
        const failure = qualifyingPlanned.replace('Planowane wyłączenia', 'Awarie').replace('Wyłączenia w Rejonie Dystrybucji', 'Awarie w Rejonie Dystrybucji');
        let snapshotIndex = 0;
        const context = contextFor(async (url) => response(url, url.includes('page=awarie') ? failure : empty, ++snapshotIndex));
        const result = await readCurrentSample(context);

        expect(result.kind).toBe('sample');
        expect(result.sample.sourceMessage).toContain('Poznań: ul. Witalisa');
        expect(context.fetchSource).toHaveBeenCalledTimes(2);
    });

    it('returns no-sample when all valid regional pages are empty', async () => {
        const planned = '<h1>Planowane wyłączenia</h1><h2>Brak planowanych wyłączeń</h2>';
        const failure = '<h1>Awarie</h1><h2>Brak awarii</h2>';
        const context = contextFor(async (url) => response(url, url.includes('page=awarie') ? failure : planned));
        const result = await readCurrentSample(context);

        expect(result.kind).toBe('no-sample');
        expect(context.fetchSource).toHaveBeenCalledTimes(64);
    });

    it('reports an unrecognized non-empty page as unreadable', async () => {
        const context = contextFor(async (url) => response(url, '<h1>403 Forbidden</h1>'));
        const result = await readCurrentSample(context);

        expect(result.kind).toBe('unreadable');
        expect(result.reason).toContain('Unable to interpret');
    });
});
