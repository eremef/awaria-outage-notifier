import { normalizeDateTime } from '../lib/time.mjs';

function nextSourceDate() {
    const value = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    return `${String(value.getUTCDate()).padStart(2, '0')}.${String(value.getUTCMonth() + 1).padStart(2, '0')}.${value.getUTCFullYear()}`;
}

function fixtureFor(format, locality, sourceUrl) {
    const date = nextSourceDate();
    const startRaw = `${date} 08:00`;
    const endRaw = `${date} 14:00`;
    const message = `Przerwa w dostawie wody w ${locality}, ul. Testowa. W dniu ${date} od godz. 08:00 do godz. 14:00.`;

    if (format === 'json') {
        const data = {
            items: [{
                id: 'fixture-water-notice',
                title: 'Przerwa w dostawie wody',
                description: message,
                locality,
                street: 'Testowa',
                start_date: startRaw,
                end_date: endRaw,
                link: sourceUrl,
            }],
        };
        return { text: JSON.stringify(data), json: () => data, contentType: 'application/json' };
    }

    if (format === 'rss' || format === 'xml') {
        const text = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><item><title>Przerwa w dostawie wody</title><description><![CDATA[${message}]]></description><start_date>${startRaw}</start_date><end_date>${endRaw}</end_date><link>${sourceUrl}</link></item></channel></rss>`;
        return { text, json: () => { throw new Error('not JSON'); }, contentType: 'application/rss+xml' };
    }

    const text = `<!doctype html><html lang="pl"><body><main><article><h2>Przerwa w dostawie wody</h2><p>${message}</p><a href="${sourceUrl}">Szczegóły</a></article></main></body></html>`;
    return { text, json: () => { throw new Error('not JSON'); }, contentType: 'text/html; charset=utf-8' };
}

export async function addWaterReaderFixtureTest(expect, readerConfig, readCurrentSample) {
    const sourceUrl = `https://official.example/${readerConfig.providerId}`;
    const fixture = fixtureFor(readerConfig.format ?? 'html', readerConfig.locality, sourceUrl);
    const requests = [];
    const context = {
        definition: {
            providerId: readerConfig.providerId,
            sourceUrl,
            timeZone: 'Europe/Warsaw',
        },
        snapshots: [],
        async fetchSource(url, init = {}) {
            requests.push({ url, init });
            return {
                snapshot: {
                    providerId: readerConfig.providerId,
                    requestedUrl: url,
                    retrievedAt: new Date().toISOString(),
                    httpStatus: 200,
                    contentType: fixture.contentType,
                    savedPath: `sources/${readerConfig.providerId}/fixture.html`,
                    sha256: 'a'.repeat(64),
                },
                ok: true,
                text: fixture.text,
                json: fixture.json,
            };
        },
    };

    const result = await readCurrentSample(context);
    expect(result.kind).toBe('sample');
    expect(result.sample.noticeKey).toBeTruthy();
    expect(result.sample.locality).toBe(readerConfig.locality);
    expect(result.sample.street).toBe('Testowa');
    expect(result.sample.sourceMessage).toContain('Przerwa w dostawie wody');
    expect(result.sample.sourceStartRaw).toContain('08:00');
    expect(result.sample.sourceEndRaw).toContain('14:00');
    expect(result.sample.sourceStart).toBe(normalizeDateTime(result.sample.sourceStartRaw, { timeZone: 'Europe/Warsaw' }).instant);
    expect(result.sample.sourceEnd).toBe(normalizeDateTime(result.sample.sourceEndRaw, { timeZone: 'Europe/Warsaw' }).instant);
    expect(result.sample.sourceEvidence.url).toBe(sourceUrl);
    expect(result.sample.sourceEvidence.snapshotPath).toBe(`sources/${readerConfig.providerId}/fixture.html`);
    expect(requests[0].url).toBe(sourceUrl);
}
