import { describe, expect, it } from 'vitest';
import { readCurrentSample } from './radpec_radom.mjs';
import { makeHtmlContext } from './heating-test-helpers.mjs';

describe('radpec_radom source reader', () => {
    it('extracts a current notice from the public outage page', async () => {
        const result = await readCurrentSample(makeHtmlContext('radpec_radom'));
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Radom', street: 'Testowej' });
    });
});
