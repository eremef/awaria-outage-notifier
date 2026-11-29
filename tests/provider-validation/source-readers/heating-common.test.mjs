import { describe, expect, it, vi } from 'vitest';
import { plainText, readHtmlContentSample, readHtmlList } from './heating-common.mjs';
import { makeHtmlContext } from './heating-test-helpers.mjs';

describe('heating HTML list reader', () => {
    it('ignores script metadata and keeps visible block text separated', () => {
        expect(plainText('<script>date="2026-11-25 12:00"</script><p>ul. Okólna 1</p><p>ul. Spółdzielcza 2</p>'))
            .toBe('ul. Okólna 1 ul. Spółdzielcza 2');
    });

    it('treats notices with an approximate end time as no qualifying sample', () => {
        const html = '<article><h2>Przerwa w dostawie ciepła</h2><p>W dniu 28.11.2099 r. od godz. 08:00 do godzin popołudniowych przy ul. Testowej 7.</p></article>';
        const result = readHtmlContentSample(html, {
            requestedUrl: 'https://example.test/outages',
            retrievedAt: '2026-11-25T12:00:00.000Z',
            sha256: 'a'.repeat(64),
        }, { definition: { providerId: 'fixture', timeZone: 'Europe/Warsaw' } });

        expect(result.kind).toBe('no-sample');
    });

    it('treats notices ending in the late evening as lacking an explicit end time', () => {
        const html = '<article><h2>Przerwa w dostawie ciepła</h2><p>W dniu 02.12.2026 r. od godz. 6.00 do późnych godzin wieczornych przy ul. Pileckiego 6.</p></article>';
        const result = readHtmlContentSample(html, {
            requestedUrl: 'https://example.test/outages',
            retrievedAt: '2026-11-26T12:00:00.000Z',
            sha256: 'c'.repeat(64),
        }, { definition: { providerId: 'fixture', timeZone: 'Europe/Warsaw' } });

        expect(result.kind).toBe('no-sample');
    });

    it('treats an unsupported schedule date before today as historical', () => {
        const html = '<article><h2>Awaria ciepła</h2><p>W dniu 01.01.2020 od godz. 8 rano do godz. 13:00 przy ul. Testowej 7.</p></article>';
        const result = readHtmlContentSample(html, {
            requestedUrl: 'https://example.test/outages',
            retrievedAt: '2026-11-25T12:00:00.000Z',
            sha256: 'b'.repeat(64),
        }, { definition: { providerId: 'fixture', timeZone: 'Europe/Warsaw' } });

        expect(result.kind).toBe('no-sample');
    });

    it('does not fail an already expired notice because its old end time uses 24:00', () => {
        const html = '<article><h2>Awaria ciepła</h2><p>W dniu 08.10.2020 r. od godz. 7:00 do godz. 24:00 przy ul. Testowej 7.</p></article>';
        const result = readHtmlContentSample(html, {
            requestedUrl: 'https://example.test/outages',
            retrievedAt: '2026-11-25T12:00:00.000Z',
            sha256: 'd'.repeat(64),
        }, { definition: { providerId: 'fixture', timeZone: 'Europe/Warsaw' } });

        expect(result.kind).toBe('no-sample');
    });

    it('honors an explicit empty outage notice before following unrelated schedule links', async () => {
        const sourceUrl = 'https://example.test/remonty-i-awarie';
        const html = `<!doctype html><main>
            <h1>Remonty i awarie</h1>
            <p>WPEC W LEGNICY S.A. NIE PROWADZI OBECNIE ŻADNYCH PRAC ZWIĄZANYCH Z ZATRZYMANIEM DOSTAWY CIEPŁA.</p>
            <a href="/strefa-klienta/taryfa-dla-ciepla">Taryfa dla ciepła</a>
        </main>`;
        const unrelatedSchedule = `<!doctype html><article>
            <p>Komunikat taryfowy 28.11.2099 r. od godz. 08:00 do godz. 13:00. ${'Informacja. '.repeat(30)}</p>
        </article>`;
        const context = makeHtmlContext('wpec_legnica', sourceUrl);
        const fetchFromFixture = context.fetchSource.bind(context);
        context.fetchSource = vi.fn(async (url, options) => {
            if (url === sourceUrl) {
                const response = await fetchFromFixture(url, options);
                return { ...response, text: html };
            }
            const response = await fetchFromFixture(url, options);
            return { ...response, text: unrelatedSchedule };
        });

        const result = await readHtmlList(context, { defaultLocality: 'Legnica' });

        expect(result.kind).toBe('no-sample');
        expect(context.fetchSource).toHaveBeenCalledTimes(1);
    });

    it('does not crawl archive pagination or an outage-reporting form as notice pages', async () => {
        const sourceUrl = 'https://example.test/komunikaty';
        const html = `<main><h1>Komunikaty</h1>
            <a href="/kategorie/komunikaty/page/2/">2</a>
            <a href="/zglos-awarie/">Zgłoś awarię</a>
        </main>`;
        const context = makeHtmlContext('fixture-provider', sourceUrl);
        const fetchFromFixture = context.fetchSource.bind(context);
        context.fetchSource = vi.fn(async (url, options) => {
            const response = await fetchFromFixture(url, options);
            return { ...response, text: html };
        });

        const result = await readHtmlList(context, { defaultLocality: 'Elbląg' });

        expect(result.kind).toBe('no-sample');
        expect(context.fetchSource).toHaveBeenCalledTimes(1);
    });

    it('does not combine navigation dates with office hours into a false outage sample', async () => {
        const sourceUrl = 'https://example.test/przerwy-w-dostawie-ciepla';
        const html = `<nav><ul><li><a href="/przerwy-w-dostawie-ciepla">Przerwy w dostawie ciepła</a></li></ul></nav>
            <main><p>BOK czynny pn–pt: od 8:00 do 16:00</p><time datetime="2026-11-26">2026-11-26</time></main>`;
        const context = makeHtmlContext('fixture-sec', sourceUrl);
        const fetchFromFixture = context.fetchSource.bind(context);
        context.fetchSource = async (url, options) => {
            const response = await fetchFromFixture(url, options);
            return { ...response, text: html };
        };

        const result = await readHtmlList(context, { defaultLocality: 'Szczecin' });

        expect(result.kind).toBe('no-sample');
    });
});
