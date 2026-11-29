import { describe, expect, it } from 'vitest';
import { loadProviderManifest, validateProviderManifest } from './lib/manifest.mjs';

const eligible = (providerId, overrides = {}) => ({
    providerId,
    eligibility: 'public-list',
    sourceUrl: `https://utility.example/${providerId}/outages`,
    sourceReader: `./source-readers/${providerId}.mjs`,
    timeZone: 'Europe/Warsaw',
    ...overrides,
});

describe('provider validation manifest', () => {
    it('covers the real catalog roster exactly once', async () => {
        const loaded = await loadProviderManifest();
        const catalogIds = loaded.catalogById.keys();

        expect(loaded.providers.map((entry) => entry.providerId)).toEqual([...catalogIds]);
        expect(new Set(loaded.providers.map((entry) => entry.providerId)).size).toBe(loaded.providers.length);
    });

    it('accepts exact roster coverage with public-list and excluded entries', () => {
        const manifest = {
            schemaVersion: 1,
            providers: [
                eligible('public_provider'),
                {
                    providerId: 'address_api',
                    eligibility: 'excluded',
                    exclusionReason: 'Requires a caller-supplied full address.',
                },
            ],
        };

        const definitions = validateProviderManifest(manifest, ['public_provider', 'address_api']);

        expect(definitions).toHaveLength(2);
        expect(definitions.find((entry) => entry.providerId === 'public_provider').sourceUrl)
            .toContain('/outages');
    });

    it('rejects a duplicate provider ID', () => {
        const manifest = {
            schemaVersion: 1,
            providers: [eligible('public_provider'), eligible('public_provider')],
        };

        expect(() => validateProviderManifest(manifest, ['public_provider']))
            .toThrow(/duplicate/i);
    });

    it('rejects missing or unknown roster IDs', () => {
        expect(() => validateProviderManifest({
            schemaVersion: 1,
            providers: [eligible('known_provider')],
        }, ['known_provider', 'missing_provider'])).toThrow(/missing_provider/i);

        expect(() => validateProviderManifest({
            schemaVersion: 1,
            providers: [eligible('known_provider'), eligible('unknown_provider')],
        }, ['known_provider'])).toThrow(/unknown_provider/i);
    });

    it('requires source details for public lists and a reason for exclusions', () => {
        expect(() => validateProviderManifest({
            schemaVersion: 1,
            providers: [eligible('public_provider', { sourceUrl: '' })],
        }, ['public_provider'])).toThrow(/sourceUrl/i);

        expect(() => validateProviderManifest({
            schemaVersion: 1,
            providers: [{ providerId: 'excluded_provider', eligibility: 'excluded' }],
        }, ['excluded_provider'])).toThrow(/exclusionReason/i);
    });

    it('requires excluded providers to have no public reader or source URL', () => {
        expect(() => validateProviderManifest({
            schemaVersion: 1,
            providers: [{
                providerId: 'excluded_provider',
                eligibility: 'excluded',
                exclusionReason: 'No public outage list.',
                sourceUrl: 'https://utility.example/private',
            }],
        }, ['excluded_provider'])).toThrow(/excluded/i);
    });
});
