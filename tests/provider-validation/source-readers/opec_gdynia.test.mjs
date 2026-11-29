import { describe, expect, it } from 'vitest';
import { readCurrentSample } from './opec_gdynia.mjs';
import { makeWordPressContext } from './heating-test-helpers.mjs';

describe('opec_gdynia source reader', () => {
    it('extracts a current notice and locality from the public WordPress list', async () => {
        const context = makeWordPressContext('opec_gdynia');
        context.fetchSource = async (url) => {
            const snapshot = { providerId: 'opec_gdynia', requestedUrl: url, retrievedAt: '2026-11-25T12:00:00Z', httpStatus: 200, contentType: 'application/json', savedPath: null, sha256: null };
            const posts = [{ id: 42, title: { rendered: 'Awaria ciepła' }, content: { rendered: '<p>W Gdyni w dniu 28.11.2099 r. od godz. 08:00 do godz. 13:00 przerwa przy ul. Testowej 7.</p>' }, link: 'https://example.test/42' }];
            return { snapshot, ok: true, text: JSON.stringify(posts), json: () => posts };
        };
        const result = await readCurrentSample(context);
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Gdynia', street: 'Testowej' });
    });
});
