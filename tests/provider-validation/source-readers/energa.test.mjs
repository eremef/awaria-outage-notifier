import { describe, expect, it, vi } from 'vitest';
import { readCurrentSample } from './energa.mjs';

const pageUrl = 'https://energa-operator.pl/uslugi/awarie-i-wylaczenia/wylaczenia-planowane';
const listUrl = 'https://energa-operator.pl/api/shutdowns/current.json';
const html = `<html><body><div data-shutdowns="/api/shutdowns/current.json"></div></body></html>`;

function sourceResponse(providerId, url, body, contentType) {
    return {
        ok: true,
        text: typeof body === 'string' ? body : JSON.stringify(body),
        json: () => (typeof body === 'string' ? JSON.parse(body) : body),
        snapshot: {
            providerId,
            requestedUrl: url,
            retrievedAt: '2026-11-25T08:00:00.000Z',
            httpStatus: 200,
            contentType,
            savedPath: `sources/energa/${url.endsWith('.json') ? '002' : '001'}-fixture.${url.endsWith('.json') ? 'json' : 'html'}`,
            sha256: 'b'.repeat(64),
        },
    };
}

function contextFor(shutdowns) {
    return {
        definition: { providerId: 'energa', sourceUrl: pageUrl, timeZone: 'Europe/Warsaw' },
        fetchSource: vi.fn(async (url) => url === pageUrl
            ? sourceResponse('energa', url, html, 'text/html')
            : sourceResponse('energa', url, { document: { payload: { shutdowns } } }, 'application/json')),
    };
}

describe('energa source reader', () => {
    it('discovers the JSON list from the official page and extracts a current street notice', async () => {
        const context = contextFor([{
            startDate: '2026-12-01 08:00',
            endDate: '2026-12-01 10:30',
            message: 'Tuliszków ulica Długa 1',
            areas: ['Tuliszków obszar wiejski w gminie miejsko-wiejskiej'],
        }]);
        const result = await readCurrentSample(context);

        expect(result.kind).toBe('sample');
        expect(context.fetchSource).toHaveBeenCalledTimes(2);
        expect(context.fetchSource.mock.calls[1][0]).toBe(listUrl);
        expect(result.sample).toMatchObject({
            locality: 'Tuliszków',
            street: 'Długa',
            sourceMessage: 'Tuliszków ulica Długa 1',
            sourceStartRaw: '2026-12-01 08:00',
            sourceEndRaw: '2026-12-01 10:30',
            sourceStart: '2026-12-01T07:00:00.000Z',
            sourceEnd: '2026-12-01T09:30:00.000Z',
            sourceEvidence: { url: listUrl, snapshotPath: 'sources/energa/002-fixture.json' },
        });
    });

    it('reports a valid empty list as no-sample', async () => {
        const result = await readCurrentSample(contextFor([]));
        expect(result).toEqual({ kind: 'no-sample', reason: 'Energa has no current planned outages in its public list.' });
    });

    it('trims an address-range phrase after the street name', async () => {
        const result = await readCurrentSample(contextFor([{
            startDate: '2026-12-01 08:00',
            endDate: '2026-12-01 10:30',
            message: "Malbork ulica gen. de Gaulle'a od 41 do 45, 48, 50, Nowa Wieś 49.",
        }]));

        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Malbork', street: "gen. de Gaulle'a" });
    });

    it('recognizes the plural street marker and chooses the first street after its locality', async () => {
        const result = await readCurrentSample(contextFor([{
            startDate: '2099-12-01T08:00:00Z',
            endDate: '2099-12-01T10:30:00Z',
            message: 'Rychtal ulice Brzozowa 1, 2, 5, Irysowa 1, 3, Nowe Osiedle 15.',
            areas: ['Rychtal miasto w gminie miejsko-wiejskiej'],
        }]));

        expect(result).toMatchObject({
            kind: 'sample',
            sample: { locality: 'Rychtal', street: 'Brzozowa' },
        });
    });

    it('reports a changed page without the list URL as unreadable', async () => {
        const context = contextFor([]);
        context.fetchSource = vi.fn(async () => sourceResponse('energa', pageUrl, '<html><body>Unexpected page</body></html>', 'text/html'));
        const result = await readCurrentSample(context);
        expect(result.kind).toBe('unreadable');
        expect(result.reason).toContain('no longer exposes its shutdown-list URL');
    });
});
