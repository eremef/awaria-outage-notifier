const VALID_HTML = `<!doctype html><html><body><main><article>
<h2>Przerwa w dostawie ciepła</h2>
<p>W dniu 28.11.2099 r. od godz. 08:00 do godz. 13:00 nastąpi przerwa w dostawie ciepła przy ul. Testowej 7.</p>
</article></main></body></html>`;

const VALID_RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>Komunikaty</title><item>
<title>Awaria ciepła - Białystok</title><description><![CDATA[W dniu 28.11.2099 r. od godz. 08:00 do godz. 13:00 nastąpi przerwa w dostawie ciepła przy ul. Testowej 7.]]></description><link>https://example.test/notices/1</link>
</item></channel></rss>`;

const VALID_WORDPRESS = [{
    id: 1,
    title: { rendered: 'Przerwa w dostawie ciepła' },
    content: { rendered: '<p>W dniu 28.11.2099 r. od godz. 08:00 do godz. 13:00 nastąpi przerwa w dostawie ciepła przy ul. Testowej 7.</p>' },
    link: 'https://example.test/notices/1',
}];

export function makeHtmlContext(providerId, url = `https://example.test/${providerId}`) {
    return makeContext(providerId, url, VALID_HTML);
}

export function makeRssContext(providerId, url = `https://example.test/${providerId}.xml`) {
    return makeContext(providerId, url, VALID_RSS);
}

export function makeWordPressContext(providerId, url = `https://example.test/${providerId}.json`) {
    return makeContext(providerId, url, JSON.stringify(VALID_WORDPRESS));
}

export function makeContext(providerId, sourceUrl, body, overrides = {}) {
    const snapshot = {
        providerId,
        requestedUrl: sourceUrl,
        retrievedAt: '2026-11-25T12:00:00.000Z',
        httpStatus: 200,
        contentType: sourceUrl.endsWith('.json') ? 'application/json' : sourceUrl.endsWith('.xml') ? 'application/rss+xml' : 'text/html; charset=utf-8',
        savedPath: `sources/${providerId}/capture.html`,
        sha256: 'fixture-hash',
    };
    return {
        definition: { providerId, sourceUrl, timeZone: 'Europe/Warsaw' },
        snapshots: [snapshot],
        async fetchSource(url) {
            const text = typeof body === 'function' ? await body(url) : body;
            return {
                snapshot: { ...snapshot, requestedUrl: url },
                ok: true,
                text,
                json: () => JSON.parse(text),
            };
        },
        async renderPage(url) {
            const html = typeof body === 'function' ? await body(url) : body;
            return { html, url, status: 200, retrievedAt: snapshot.retrievedAt, snapshot };
        },
        ...overrides,
    };
}

export function makeFortumContext(providerId = 'fortum') {
    const cities = [
        { cityGuid: 'test-city', cityName: 'Wrocław', regionId: 1 },
    ];
    const point = {
        switchOffId: 'fortum-1',
        startDate: '2099-11-28T08:00:00',
        endDate: '2099-11-28T13:00:00',
        message: 'Wrocław, przerwa w dostawie ciepła przy ul. Testowej 7.',
    };
    const snapshots = [];
    return {
        definition: {
            providerId,
            sourceUrl: 'https://formularz.fortum.pl/api/v1/switchoffs',
            timeZone: 'Europe/Warsaw',
        },
        snapshots,
        async fetchSource(url) {
            const snapshot = {
                providerId,
                requestedUrl: url,
                retrievedAt: '2026-11-25T12:00:00.000Z',
                httpStatus: 200,
                contentType: 'application/json',
                savedPath: 'sources/fortum/capture.json',
                sha256: 'fixture-hash',
            };
            snapshots.push(snapshot);
            const body = url.endsWith('/teryt/cities') ? cities : { points: [point] };
            return { snapshot, ok: true, text: JSON.stringify(body), json: () => body };
        },
    };
}
