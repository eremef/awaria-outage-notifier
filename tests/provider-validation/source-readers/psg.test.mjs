import { describe, expect, it, vi } from 'vitest';
import { readCurrentSample } from './psg.mjs';

const sourceUrl = 'https://www.psgaz.pl/przerwy-w-dostawie-gazu';

function page(state, html) {
    return {
        url: sourceUrl,
        html,
        status: 200,
        retrievedAt: '2026-11-25T08:00:00.000Z',
        snapshot: {
            providerId: 'psg',
            requestedUrl: sourceUrl,
            retrievedAt: '2026-11-25T08:00:00.000Z',
            httpStatus: 200,
            contentType: 'text/html; charset=utf-8',
            savedPath: `sources/psg/${state}-fixture.html`,
            sha256: state === 'active' ? 'e'.repeat(64) : 'f'.repeat(64),
        },
    };
}

function row({ city = 'Poznań', area, start, end, reason = 'Prace serwisowe', type = 'planowana', status = 'aktywna' }) {
    return `<table><tr><td>Wielkopolskie</td><td>${city}</td><td>${area}</td><td>${start}</td><td>${end}</td><td>${reason}</td><td>${type}</td><td>${status}</td></tr></table>`;
}

function contextFor({ activeHtml, plannedHtml }) {
    return {
        definition: { providerId: 'psg', sourceUrl, timeZone: 'Europe/Warsaw' },
        renderPage: vi.fn(async (_url, options) => page(options.state, options.state === 'active' ? activeHtml : plannedHtml)),
    };
}

describe('psg source reader', () => {
    it('renders active and planned states and extracts a current public notice', async () => {
        const context = contextFor({
            activeHtml: '<div>Brak trwających przerw</div>',
            plannedHtml: row({
                area: 'ul. Bratumiły 1, 2, ul. Bożymira 3',
                start: '01.12.2026 godz. 10:00',
                end: '01.12.2026 godz. 14:00',
            }),
        });
        const result = await readCurrentSample(context);

        expect(context.renderPage.mock.calls.map((call) => call[1].state)).toEqual(['active', 'planned']);
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({
            locality: 'Poznań',
            street: 'Bratumiły',
            sourceStartRaw: '01.12.2026 10:00',
            sourceEndRaw: '01.12.2026 14:00',
            sourceStart: '2026-12-01T09:00:00.000Z',
            sourceEnd: '2026-12-01T13:00:00.000Z',
            sourceEvidence: { url: sourceUrl, snapshotPath: 'sources/psg/planned-fixture.html' },
        });
        expect(result.sample.sourceMessage).toContain('Poznań');
        expect(result.sample.sourceMessage).toContain('Prace serwisowe');
    });

    it('skips ended or date-only notices and reports no-sample if no complete current interval exists', async () => {
        const context = contextFor({
            activeHtml: row({ area: 'ul. Krótka 1', start: '25.11.2026', end: 'termin zostanie podany wkrótce', status: 'zakończona' }),
            plannedHtml: '<div>Brak planowanych przerw</div>',
        });
        const result = await readCurrentSample(context);
        expect(result.kind).toBe('no-sample');
    });

    it('chooses one real street from a multi-street locality row', async () => {
        const context = contextFor({
            activeHtml: '<div>Brak trwających przerw</div>',
            plannedHtml: row({
                city: 'Białystok',
                area: 'ul. Bacieczki, Elektronowa, Ikara, Heweliusza',
                start: '28.11.2099 godz. 08:00',
                end: '28.11.2099 godz. 13:00',
            }),
        });

        const result = await readCurrentSample(context);

        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Białystok', street: 'Bacieczki' });
    });

    it('preserves house-number groups while selecting the first street from a row', async () => {
        const context = contextFor({
            activeHtml: '<div>Brak trwających przerw</div>',
            plannedHtml: row({
                city: 'Białystok',
                area: 'ul. Bacieczki 1, 2, 3, ul. Elektronowa 4',
                start: '28.11.2099 godz. 08:00',
                end: '28.11.2099 godz. 13:00',
            }),
        });

        const result = await readCurrentSample(context);

        expect(result.kind).toBe('sample');
        expect(result.sample.street).toBe('Bacieczki');
    });

    it('reports changed non-empty table markup as unreadable', async () => {
        const context = contextFor({ activeHtml: '<div>Unexpected page</div>', plannedHtml: '<div>Unexpected page</div>' });
        const result = await readCurrentSample(context);
        expect(result.kind).toBe('unreadable');
    });
});
