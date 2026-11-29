import { describe, expect, it } from 'vitest';
import { readCurrentSample } from './enea_cieplo.mjs';
import { makeHtmlContext } from './heating-test-helpers.mjs';

describe('enea_cieplo source reader', () => {
    it('extracts an outage from the public bulletin', async () => {
        const result = await readCurrentSample(makeHtmlContext('enea_cieplo'));
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Białystok', street: 'Testowej' });
        expect(result.sample.sourceEnd).toBe('2099-11-28T12:00:00.000Z');
    });
});
