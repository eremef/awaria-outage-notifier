import { describe, expect, it } from 'vitest';
import { readCurrentSample } from './mpec_rzeszow.mjs';
import { makeContext } from './heating-test-helpers.mjs';

function dateInWarsaw(daysFromToday) {
    const date = new Date(Date.now() + daysFromToday * 24 * 60 * 60 * 1000);
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Warsaw',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    }).formatToParts(date).map((part) => [part.type, part.value]));
    return `${parts.day}.${parts.month}.${parts.year}`;
}

describe('mpec_rzeszow source reader', () => {
    it('extracts a current outage from RSS', async () => {
        const xml = `<?xml version="1.0"?><rss version="2.0"><channel><item>
            <title>Przerwa w dostawie ciepła - Boguchwała</title>
            <description><![CDATA[W dniu 28.11.2099 r. od godz. 08:00 do godz. 13:00 w Boguchwale przy ul. Testowej 7.]]></description>
            <link>https://example.test/mpec_rzeszow/1</link>
        </item></channel></rss>`;
        const result = await readCurrentSample(makeContext('mpec_rzeszow', 'https://example.test/mpec_rzeszow.xml', xml));
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Boguchwała', street: 'Testowej' });
    });

    it('continues from an ended schedule to a later notice whose minutes are superscripted in RSS', async () => {
        const xml = `<?xml version="1.0"?><rss version="2.0"><channel><item>
            <title>Przerwa w dostawie ciepła - Rzeszów</title>
            <description><![CDATA[<div>
                <p>w dniu <strong>${dateInWarsaw(-2)} r. </strong><strong>od godz. 9<sup>00</sup> do godz. 14<sup>00</sup></strong> w budynku przy ul. Husarskiej 2.</p>
                <p>w dniu <strong>${dateInWarsaw(1)} r. </strong><strong>od godz. 9<sup>00</sup> do godz. 14<sup>00</sup></strong> w budynku przy ul. Konopnickiej 1.</p>
            </div>]]></description>
            <link>https://example.test/mpec_rzeszow/current</link>
        </item></channel></rss>`;
        const result = await readCurrentSample(makeContext('mpec_rzeszow', 'https://example.test/mpec_rzeszow.xml', xml));

        expect(result.kind).toBe('sample');
        expect(result.sample.street).toBe('Konopnickiej');
        expect(result.sample.sourceStartRaw).toBe(`${dateInWarsaw(1)} 9:00`);
        expect(result.sample.sourceEndRaw).toBe(`${dateInWarsaw(1)} 14:00`);
    });
});
