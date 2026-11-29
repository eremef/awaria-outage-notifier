import { describe, expect, it } from 'vitest';
import { readCurrentSample } from './epec_elblag.mjs';
import { makeHtmlContext } from './heating-test-helpers.mjs';

describe('epec_elblag source reader', () => {
    it('extracts a current notice from the public communications archive', async () => {
        const result = await readCurrentSample(makeHtmlContext('epec_elblag'));
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Elbląg', street: 'Testowej' });
    });
});
