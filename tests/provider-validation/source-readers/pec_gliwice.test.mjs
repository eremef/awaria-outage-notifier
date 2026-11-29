import { describe, expect, it } from 'vitest';
import { readCurrentSample } from './pec_gliwice.mjs';
import { makeRssContext } from './heating-test-helpers.mjs';

describe('pec_gliwice source reader', () => {
    it('extracts a current outage from its official RSS list', async () => {
        const result = await readCurrentSample(makeRssContext('pec_gliwice'));
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Gliwice', street: 'Testowej' });
    });
});
