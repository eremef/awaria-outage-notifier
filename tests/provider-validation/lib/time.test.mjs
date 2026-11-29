import { describe, expect, it } from 'vitest';
import { compareDateTime, normalizeDateTime } from './time.mjs';

describe('provider time normalization', () => {
    it('normalizes explicit offsets to a stable UTC instant', () => {
        expect(normalizeDateTime('2026-11-25T09:00:00+01:00', { timeZone: 'Europe/Warsaw' }))
            .toMatchObject({ instant: '2026-11-25T08:00:00.000Z', precision: 'second' });
    });

    it('normalizes ISO and Polish local date/time forms in the declared zone', () => {
        expect(normalizeDateTime('2026-11-25 09:00', { timeZone: 'Europe/Warsaw' }))
            .toMatchObject({ instant: '2026-11-25T08:00:00.000Z', precision: 'minute' });
        expect(normalizeDateTime('2026-11-25 09.00', { timeZone: 'Europe/Warsaw' }))
            .toMatchObject({ instant: '2026-11-25T08:00:00.000Z', precision: 'minute' });
        expect(normalizeDateTime('25.11.2026 r. 09:00', { timeZone: 'Europe/Warsaw' }))
            .toMatchObject({ instant: '2026-11-25T08:00:00.000Z', precision: 'minute' });
        expect(normalizeDateTime('25 listopada 2026 09:00', { timeZone: 'Europe/Warsaw' }))
            .toMatchObject({ instant: '2026-11-25T08:00:00.000Z', precision: 'minute' });
    });

    it('compares at the source display precision', () => {
        expect(compareDateTime('2026-11-25T09:00', '2026-11-25T09:00:47', {
            timeZone: 'Europe/Warsaw',
            precision: 'minute',
        })).toMatchObject({ matches: true, precision: 'minute' });
        expect(compareDateTime('2026-11-25T09:00:00', '2026-11-25T09:00:01', {
            timeZone: 'Europe/Warsaw',
            precision: 'second',
        })).toMatchObject({ matches: false, precision: 'second' });
    });

    it('rejects missing time/year and daylight-saving local times that are ambiguous or nonexistent', () => {
        expect(() => normalizeDateTime('25.11.2026', { timeZone: 'Europe/Warsaw' })).toThrow(/time/i);
        expect(() => normalizeDateTime('25.11 09:00', { timeZone: 'Europe/Warsaw' })).toThrow(/year/i);
        expect(() => normalizeDateTime('2026-10-25 02:30', { timeZone: 'Europe/Warsaw' })).toThrow(/ambiguous/i);
        expect(() => normalizeDateTime('2026-03-29 02:30', { timeZone: 'Europe/Warsaw' })).toThrow(/does not exist/i);
    });
});
