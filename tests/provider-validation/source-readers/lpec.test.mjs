import { describe, expect, it } from 'vitest';
import { readCurrentSample } from './lpec.mjs';
import { makeWordPressContext } from './heating-test-helpers.mjs';

describe('lpec source reader', () => {
    it('extracts a current notice from the public JSON list', async () => {
        const result = await readCurrentSample(makeWordPressContext('lpec'));
        expect(result.kind).toBe('sample');
        expect(result.sample).toMatchObject({ locality: 'Lublin', street: 'Testowej' });
    });
});
