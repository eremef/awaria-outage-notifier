import { describe, expect, it } from 'vitest';
import { readCurrentSample } from './mpec_olsztyn.mjs';
import { makeHtmlContext } from './heating-test-helpers.mjs';

describe('mpec_olsztyn source reader', () => {
    it('extracts an outage from the public outage archive', async () => {
        const result = await readCurrentSample(makeHtmlContext('mpec_olsztyn'));
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Olsztyn', street: 'Testowej' });
    });
});
