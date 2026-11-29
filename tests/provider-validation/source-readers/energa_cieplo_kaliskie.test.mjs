import { describe, expect, it } from 'vitest';
import { readCurrentSample } from './energa_cieplo_kaliskie.mjs';
import { makeHtmlContext } from './heating-test-helpers.mjs';

describe('energa_cieplo_kaliskie source reader', () => {
    it('extracts a current notice from the public news list', async () => {
        const result = await readCurrentSample(makeHtmlContext('energa_cieplo_kaliskie'));
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Kalisz', street: 'Testowej' });
    });
});
