import { describe, expect, it } from 'vitest';
import { readCurrentSample } from './eco_sa.mjs';
import { makeRssContext } from './heating-test-helpers.mjs';

describe('eco_sa source reader', () => {
    it('extracts a current RSS outage with a title locality and explicit interval', async () => {
        const result = await readCurrentSample(makeRssContext('eco_sa'));
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Białystok', street: 'Testowej' });
        expect(result.sample.sourceStartRaw).toBe('28.11.2099 08:00');
        expect(result.sample.sourceEndRaw).toBe('28.11.2099 13:00');
    });
});
