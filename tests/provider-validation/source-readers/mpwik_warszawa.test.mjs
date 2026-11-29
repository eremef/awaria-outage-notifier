import { expect, it } from 'vitest';
import { readCurrentSample, readerConfig } from './mpwik_warszawa.mjs';

it('selects a current Warsaw outage row and skips a neighboring town section', async () => {
    const plannedUrl = 'https://mpwik.example/view/planowane';
    const html = `<main>
        <div class="dzielnica"><h3>Pruszków PRUSZKÓW</h3><table class="awarie">
            <tr><td>3 Maja</td><td>2099-11-27 08:00</td><td>2099-11-27 12:00</td><td>3 Maja 12</td></tr>
        </table></div>
        <div class="dzielnica"><h3>Warszawa BEMOWO</h3><table class="awarie">
            <tr><td>Stanisława Ligonia<a href="javascript:;">pokaż na mapie</a></td><td>2099-11-27 08:00</td><td>2099-11-27 13:00</td><td>wyłączone posesje Stanisława Ligonia 16</td></tr>
        </table></div></main>`;
    const calls = [];
    const context = {
        definition: { providerId: readerConfig.providerId, sourceUrl: plannedUrl, timeZone: 'Europe/Warsaw' },
        async fetchSource(url) {
            calls.push(url);
            return {
                ok: true,
                text: html,
                snapshot: {
                    providerId: readerConfig.providerId,
                    requestedUrl: url,
                    retrievedAt: '2026-11-26T12:00:00.000Z',
                    httpStatus: 200,
                    contentType: 'text/html',
                    savedPath: null,
                    sha256: null,
                },
            };
        },
    };

    const result = await readCurrentSample(context);

    expect(result.kind).toBe('sample');
    expect(result.sample).toMatchObject({
        locality: 'Warszawa',
        localityIsProviderScoped: true,
        street: 'Stanisława Ligonia',
        sourceStartRaw: '2099-11-27 08:00',
        sourceEndRaw: '2099-11-27 13:00',
        sourceEvidence: { url: plannedUrl },
    });
    expect(calls).toEqual([plannedUrl]);
});

