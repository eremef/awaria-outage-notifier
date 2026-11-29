import { describe, expect, it } from 'vitest';
import { readCurrentSample } from './sec.mjs';
import { makeHtmlContext } from './heating-test-helpers.mjs';

describe('sec source reader', () => {
    it('extracts an outage from the public SEC list', async () => {
        const result = await readCurrentSample(makeHtmlContext('sec'));
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Szczecin', street: 'Testowej' });
    });
});
