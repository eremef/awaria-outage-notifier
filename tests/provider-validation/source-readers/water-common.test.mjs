import { describe, expect, it, vi } from 'vitest';
import { extractIntervalFromText, extractStreet, readWaterSample } from './water-common.mjs';

describe('water outage interval extraction', () => {
    it('parses a Polish month-name date and explicit time range', () => {
        expect(extractIntervalFromText(
            'Przewidywana przerwa w dostawie wody – ul. Dąbrowskiego w dniu 30 listopada 2026 r. w godz. od 8:30 do godz. 13:00',
        )).toEqual({
            startRaw: '30 listopada 2026 8:30',
            endRaw: '30 listopada 2026 13:00',
        });
    });

    it('pairs a labeled start time with an explicitly dated end time in a notice record', () => {
        expect(extractIntervalFromText(
            'Awarie 2026-11-26: Gdańsk, Bieszczadzka 2-31 Karkonoska 3 Godzina od: 08:00:00 Beczkowóz: Bieszczadzka 19 Treść: Prace naprawcze powinny zakończyć się do: 2026-11-26 15:00',
        )).toEqual({
            startRaw: '2026-11-26 08:00:00',
            endRaw: '2026-11-26 15:00',
        });
    });

    it('keeps a page-date interval when an update and contact details precede the time range', () => {
        expect(extractIntervalFromText(
            'Informacja na dzień 18.11.2026 r. 18 listopada 2026 AKTUALIZACJA! godz. 15;15 Informujemy, iż awaria wodociągowa na ul. Poznańskiej została usunięta. W przypadku problemów z jakością wody prosimy o kontakt z dyspozytorem PWiK pod bezpłatnym numerem 994 lub (32) 34 24 200. UWAGA! Przerwa w dostawie wody W związku z usuwaniem awarii na sieci wodociągowej od godz. 13:00 do godz.16:00 nastąpi przerwa w dostawie wody dla odbiorców przy : - ul. Poznańskiej - ul. Na Piaski 99',
        )).toEqual({ startRaw: '18 listopada 2026 13:00', endRaw: '18 listopada 2026 16:00' });
    });

    it('normalizes a date split by whitespace and accepts a longer interval label', () => {
        expect(extractIntervalFromText(
            'Termin: 2026-11- 27 Orientacyjny czas wystąpienia zakłóceń: godz. 07.00 – 15.00',
        )).toEqual({
            startRaw: '2026-11-27 07.00',
            endRaw: '2026-11-27 15.00',
        });
    });

    it('does not borrow a publication year for an outage date that omits its year', () => {
        expect(extractIntervalFromText(
            'Komunikat z dnia 25.11.2026. W dniach 26.11 i 27.11 w godzinach 8:30-19:00 będą prowadzone prace przy sieci.',
        )).toBeNull();
    });
});

describe('water outage street extraction', () => {
    it('trims a provider message tail after a numbered street address', () => {
        expect(extractStreet({ street: 'Chylońska 54A. Zapewniamy za utrudnienia.' }, ''))
            .toBe('Chylońska 54A');
    });

    it('trims narrative text after a structured street name', () => {
        expect(extractStreet({ street: 'Siemiradzkiego Informujemy o przerwie.' }, ''))
            .toBe('Siemiradzkiego');
        expect(extractStreet({ street: 'Grzegórzeckiej. Przewidywany czas przywrócenia dostawy wody godzina 19:00.' }, ''))
            .toBe('Grzegórzeckiej');
    });

    it('stops a title street name before the date phrase', () => {
        expect(extractStreet(null, 'Przerwa w dostawie wody – ul. Dąbrowskiego w dniu 30 listopada 2099 r.'))
            .toBe('Dąbrowskiego');
    });

    it('stops a street at the location preposition instead of including another street name', () => {
        expect(extractStreet(null, 'Przerwa w dostawie wody na ulicy Stalowej pomiędzy ulicami Starokrakowską a Odlewniczą.'))
            .toBe('Stalowej');
        expect(extractStreet(null, 'Poznań ul. Pułaskiego (od ul. Cichej do ul. Nowowiejskiego)'))
            .toBe('Pułaskiego');
    });

    it('recognizes full Polish street prefix forms before the shorter ul prefix', () => {
        expect(extractStreet(null, 'Awaria w ulicy Zaogrodzie. Przepraszamy za utrudnienia.'))
            .toBe('Zaogrodzie');
    });

    it('preserves Polish abbreviations and genitive street forms for TERYT matching', () => {
        expect(extractStreet(null, 'Przerwa przy ul. Św. Mikołaja 5 do godz. 14:00.'))
            .toBe('Św. Mikołaja');
        expect(extractStreet({ street: 'Świętojańskiej' }, ''))
            .toBe('Świętojańskiej');
    });

    it('selects one street from a notice listing multiple affected streets', () => {
        expect(extractStreet(null, 'Przerwa przy ul. Niegolewskiego i Siemiradzkiego.'))
            .toBe('Niegolewskiego');
    });

    it('extracts the first address following a configured city in structured city lists', () => {
        expect(extractStreet(null, '2026-11-26: Gdańsk, Bieszczadzka 2-31 Karkonoska 3', 'Gdańsk'))
            .toBe('Bieszczadzka');
    });

    it('does not treat navigation and empty table headers as an outage notice', async () => {
        const sourceUrl = 'https://aquanet.example/awarie';
        const html = `<nav><a href="/awarie">Awaria i przerwy w dostawie</a></nav>
            <main><table><tr><th>Data wystąpienia</th><th>Adres incydentu</th><th>Typ incydentu</th></tr></table>
            <p>Wyszukaj adres. Pokaż na mapie.</p></main>`;
        const context = {
            definition: { providerId: 'aquanet', sourceUrl, timeZone: 'Europe/Warsaw' },
            async fetchSource(url) {
                return {
                    ok: true,
                    text: html,
                    snapshot: {
                        providerId: 'aquanet',
                        requestedUrl: url,
                        retrievedAt: '2026-11-26T12:00:00.000Z',
                        httpStatus: 200,
                        contentType: 'text/html',
                        savedPath: 'sources/aquanet/empty-table.html',
                        sha256: 'e'.repeat(64),
                    },
                };
            },
        };

        const result = await readWaterSample(context, {
            providerId: 'aquanet',
            locality: 'Poznań',
            format: 'html',
        });

        expect(result).toMatchObject({ kind: 'no-sample', reason: 'Official list currently reports no outages' });
    });

    it('reads notice rows inside a results section separately from its map and search controls', async () => {
        const sourceUrl = 'https://aquanet.example/awarie';
        const html = `<section class="section-wip-and-accidents">
            <nav>Pokaż na mapie Szukaj Wyszukaj adres</nav>
            <table><tr><th>Data wystąpienia</th><th>Adres incydentu</th><th>Typ incydentu</th></tr></table>
            <a class="item-accident" href="/notices/1">Data wystąpienia od 29.11.2099 07:00 do 17:00 Adres incydentu Koziegłowy, Czerwonak Typ incydentu Prace na sieci</a>
            <a class="item-accident" href="/notices/2">Data wystąpienia od 28.11.2099 07:30 do 13:00 Adres incydentu Suchy Las ul. Obornicka Typ incydentu Planowe wyłączenie wody</a>
        </section>`;
        const context = {
            definition: { providerId: 'aquanet', sourceUrl, timeZone: 'Europe/Warsaw' },
            async fetchSource(url) {
                return {
                    ok: true,
                    text: html,
                    snapshot: {
                        providerId: 'aquanet',
                        requestedUrl: url,
                        retrievedAt: '2026-11-26T12:00:00.000Z',
                        httpStatus: 200,
                        contentType: 'text/html',
                        savedPath: 'sources/aquanet/list.html',
                        sha256: 'f'.repeat(64),
                    },
                };
            },
        };

        const result = await readWaterSample(context, {
            providerId: 'aquanet',
            locality: 'Poznań',
            format: 'html',
        });

        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Suchy Las', street: 'Obornicka' });
    });

    it('keeps a full notice body when a short link to the same notice appears first', async () => {
        const sourceUrl = 'https://aquanet.example/awarie';
        const html = `<main><a href="/notice/1">Przerwa w dostawie wody 27.11.2099</a>
            <article><a href="/notice/1">Szczegóły</a><p>Przerwa w dostawie wody w Poznaniu, przy ul. Ogrodowej. W dniu 27.11.2099 od godz. 08:00 do godz. 14:00.</p></article></main>`;
        const context = {
            definition: { providerId: 'aquanet', sourceUrl, timeZone: 'Europe/Warsaw' },
            async fetchSource(url) {
                return {
                    ok: true,
                    text: html,
                    snapshot: {
                        providerId: 'aquanet', requestedUrl: url, retrievedAt: '2026-11-26T12:00:00.000Z',
                        httpStatus: 200, contentType: 'text/html', savedPath: null, sha256: null,
                    },
                };
            },
        };

        const result = await readWaterSample(context, { providerId: 'aquanet', locality: 'Poznań', format: 'html' });

        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({
            street: 'Ogrodowej', sourceStartRaw: '27.11.2099 08:00', sourceEndRaw: '27.11.2099 14:00',
        });
    });

    it('does not follow cennik or laboratory navigation links from an outage page', async () => {
        const sourceUrl = 'https://utility.example/aktualne-awarie-i-usterki/awarie';
        const detailUrl = 'https://utility.example/aktualne-awarie-i-usterki/awaria-1';
        const requests = [];
        const listing = `<nav><a href="/aktualne-awarie-i-usterki/cennik-stawki-oplat-za-wode">Cennik i stawki opłat</a>
            <a href="/aktualne-awarie-i-usterki/laboratorium">Laboratorium</a></nav>
            <article><a href="/aktualne-awarie-i-usterki/awaria-1">Awaria wodociągowa w Rybniku, ul. Testowa</a></article>`;
        const detail = '<article>Awaria wodociągowa w Rybniku przy ul. Testowa. W dniu 27.11.2099 od godz. 08:00 do godz. 14:00.</article>';
        const context = {
            definition: { providerId: 'pwik_rybnik', sourceUrl, timeZone: 'Europe/Warsaw' },
            async fetchSource(url) {
                requests.push(url);
                const text = url === sourceUrl ? listing : detail;
                return {
                    ok: true,
                    text,
                    snapshot: {
                        providerId: 'pwik_rybnik', requestedUrl: url, retrievedAt: '2026-11-26T12:00:00.000Z',
                        httpStatus: 200, contentType: 'text/html', savedPath: null, sha256: null,
                    },
                };
            },
        };

        const result = await readWaterSample(context, {
            providerId: 'pwik_rybnik', locality: 'Rybnik', format: 'html', followLinks: true,
        });

        expect(result.kind).toBe('sample');
        expect(requests).toEqual([sourceUrl, detailUrl]);
    });

    it('uses an outage page title as context for an incomplete body date', async () => {
        const sourceUrl = 'https://water.example/notice';
        const html = `<html><head><title>Przerwa w dostawie wody przy ul. Dąbrowskiego w dniu 30 listopada 2099 r. w godz. od 8:30 do godz. 13:00</title></head>
            <body><article><div class="fusion-content-tb-1"><p>Szacunkowa data rozpoczęcia przerwy: 30 listopada od godz. 8:00</p>
            <p>Szacunkowa data zakończenia przerwy: 30 listopada do godz. 13:00</p><p>ul. Dąbrowskiego</p><a href="/formularze/">Formularze</a></div></article></body></html>`;
        const context = {
            definition: { providerId: 'test_water', sourceUrl, timeZone: 'Europe/Warsaw' },
            async fetchSource(url) {
                return {
                    ok: true,
                    text: html,
                    snapshot: {
                        providerId: 'test_water', requestedUrl: url, retrievedAt: '2026-11-26T12:00:00.000Z',
                        httpStatus: 200, contentType: 'text/html', savedPath: null, sha256: null,
                    },
                };
            },
        };

        const result = await readWaterSample(context, {
            providerId: 'test_water', locality: 'Dąbrowa Górnicza', localityIsProviderScoped: true, format: 'html',
            recordSelector: '.fusion-content-tb-1', useRequestedUrlForRecords: true,
        });

        expect(result.kind).toBe('sample');
        expect(result.sample.sourceStartRaw).toBe('30 listopada 2099 8:30');
        expect(result.sample.sourceEndRaw).toBe('30 listopada 2099 13:00');
        expect(result.sample.sourceMessage).toContain('30 listopada 2099');
        expect(result.sample.localityIsProviderScoped).toBe(true);
        expect(result.sample.sourceEvidence.url).toBe(sourceUrl);
    });

    it('reports an unreachable public source as unreadable', async () => {
        const result = await readWaterSample({
            definition: {
                providerId: 'aquanet',
                sourceUrl: 'https://aquanet.example/awarie',
                timeZone: 'Europe/Warsaw',
            },
            async fetchSource() {
                throw new Error('network unreachable');
            },
        }, {
            providerId: 'aquanet',
            locality: 'Poznań',
            format: 'html',
        });

        expect(result).toMatchObject({ kind: 'unreadable' });
        expect(result.reason).toContain('Official source unavailable');
    });

    it('uses the configured browser fallback when a public page cannot be fetched directly', async () => {
        const sourceUrl = 'https://water.example/notice';
        const html = '<article>Przerwa w dostawie wody w Poznaniu przy ul. Ogrodowej. 27.11.2099 od godz. 08:00 do godz. 14:00.</article>';
        const renderPage = vi.fn(async (url) => ({
            url, requestedUrl: url, status: 200, contentType: 'text/html', html,
        }));
        const result = await readWaterSample({
            definition: { providerId: 'aquanet', sourceUrl, timeZone: 'Europe/Warsaw' },
            async fetchSource() { throw new Error('TLS handshake failed'); },
            renderPage,
        }, { providerId: 'aquanet', locality: 'Poznań', format: 'html', renderFallback: true });

        expect(result.kind).toBe('sample');
        expect(result.sample.street).toBe('Ogrodowej');
        expect(renderPage).toHaveBeenCalledWith(sourceUrl, {});
    });

    it('fails a schedule-like notice whose explicit times the reader cannot parse', async () => {
        const sourceUrl = 'https://aquanet.example/awarie';
        const html = '<article>Przerwa w dostawie wody 26.11.2026 w przedziale 08:00 i 14:00 przy ul. Ogrodowej.</article>';
        const result = await readWaterSample({
            definition: { providerId: 'aquanet', sourceUrl, timeZone: 'Europe/Warsaw' },
            async fetchSource(url) {
                return {
                    ok: true,
                    text: html,
                    snapshot: {
                        providerId: 'aquanet', requestedUrl: url, retrievedAt: '2026-11-26T12:00:00.000Z',
                        httpStatus: 200, contentType: 'text/html', savedPath: null, sha256: null,
                    },
                };
            },
        }, { providerId: 'aquanet', locality: 'Poznań', format: 'html' });

        expect(result).toMatchObject({ kind: 'unreadable' });
        expect(result.reason).toContain('date/time format');
    });

    it('reports a current outage without an explicit interval as an unqualified sample', async () => {
        const sourceUrl = 'https://aquanet.example/awarie';
        const html = '<article>Awaria na ul. Ogrodowej. Prace trwają.</article>';
        const result = await readWaterSample({
            definition: { providerId: 'aquanet', sourceUrl, timeZone: 'Europe/Warsaw' },
            async fetchSource(url) {
                return {
                    ok: true,
                    text: html,
                    snapshot: {
                        providerId: 'aquanet', requestedUrl: url, retrievedAt: '2026-11-26T12:00:00.000Z',
                        httpStatus: 200, contentType: 'text/html', savedPath: null, sha256: null,
                    },
                };
            },
        }, { providerId: 'aquanet', locality: 'Poznań', format: 'html' });

        expect(result).toMatchObject({ kind: 'no-sample' });
        expect(result.reason).toContain('did not provide an explicit start/end interval');
    });

    it('does not infer an endpoint when a current notice has a genuinely vague end time', async () => {
        const sourceUrl = 'https://aquanet.example/awarie';
        const html = '<article>Przerwa w dostawie wody w Poznaniu, ul. Ogrodowa. 27.11.2099 od godz. 08:00 do godzin popołudniowych.</article>';
        const result = await readWaterSample({
            definition: { providerId: 'aquanet', sourceUrl, timeZone: 'Europe/Warsaw' },
            async fetchSource(url) {
                return {
                    ok: true,
                    text: html,
                    snapshot: {
                        providerId: 'aquanet', requestedUrl: url, retrievedAt: '2026-11-26T12:00:00.000Z',
                        httpStatus: 200, contentType: 'text/html', savedPath: null, sha256: null,
                    },
                };
            },
        }, { providerId: 'aquanet', locality: 'Poznań', format: 'html' });

        expect(result).toMatchObject({ kind: 'no-sample' });
        expect(result.reason).toContain('did not provide an explicit start/end interval');
    });
});
