import { describe, expect, it } from 'vitest';
import { readCurrentSample } from './fortum.mjs';
import { makeFortumContext } from './heating-test-helpers.mjs';

describe('fortum source reader', () => {
    it('searches the public city list sequentially and extracts a city-level outage', async () => {
        const context = makeFortumContext();
        const result = await readCurrentSample(context);
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Wrocław', street: 'Testowej' });
        expect(context.snapshots).toHaveLength(2);
    });
});
