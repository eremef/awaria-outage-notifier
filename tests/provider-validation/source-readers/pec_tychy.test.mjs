import { describe, expect, it } from 'vitest';
import { readCurrentSample } from './pec_tychy.mjs';
import { makeHtmlContext } from './heating-test-helpers.mjs';

describe('pec_tychy source reader', () => {
    it('extracts a current notice from the public article list', async () => {
        const result = await readCurrentSample(makeHtmlContext('pec_tychy'));
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Tychy', street: 'Testowej' });
    });
});
