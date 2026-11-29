import { describe, expect, it } from 'vitest';
import { readCurrentSample } from './therma_bielsko.mjs';
import { makeHtmlContext } from './heating-test-helpers.mjs';

describe('therma_bielsko source reader', () => {
    it('extracts a current notice from the public interruption page', async () => {
        const result = await readCurrentSample(makeHtmlContext('therma_bielsko'));
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Bielsko-Biała', street: 'Testowej' });
    });
});
