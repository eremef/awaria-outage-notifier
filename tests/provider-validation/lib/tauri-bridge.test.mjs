import { describe, expect, it } from 'vitest';
import { TauriAppBridge } from './tauri-bridge.mjs';

const APP_DATA = 'C:\\provider-validation\\run-1\\app-data';

function makePage() {
    const calls = [];
    const page = {
        async evaluate(_callback, payload) {
            if (!payload) return APP_DATA;
            calls.push(payload);
            switch (payload.commandName) {
                case 'teryt_lookup_city':
                    return [{ city: 'Warszawa', city_id: 918123, voivodeship: 'mazowieckie', district: 'Warszawa', commune: 'Warszawa', locality_type: 'miasto' }];
                case 'teryt_lookup_street':
                    return [{ full_street_name: 'ul. Marszałkowska', city_id: 918123, street_id: 123, street_name_1: 'Marszałkowska', street_name_2: null }];
                case 'save_settings':
                    return null;
                case 'fetch_all_alerts':
                    return { alerts: [], is_stale: false, is_offline: false };
                default:
                    throw new Error(`unexpected command ${payload.commandName}`);
            }
        },
    };
    return { page, calls };
}

describe('isolated Tauri app bridge', () => {
    it('checks the actual Tauri app-data path before saving settings', async () => {
        const { page } = makePage();
        const bridge = new TauriAppBridge({ page, expectedAppDataRoot: APP_DATA });

        await expect(bridge.assertIsolatedAppData()).resolves.toBe(APP_DATA);
        const unsafe = new TauriAppBridge({ page, expectedAppDataRoot: 'C:\\Awaria' });
        await expect(unsafe.assertIsolatedAppData()).rejects.toThrow(/outside the isolated run directory/i);
    });

    it('resolves the sample address and saves one source in the temporary profile', async () => {
        const { page, calls } = makePage();
        const bridge = new TauriAppBridge({ page, expectedAppDataRoot: APP_DATA });
        const resolved = await bridge.resolveAddress({ locality: 'Warszawa', street: 'ul. Marszałkowska' });

        expect(resolved.ok).toBe(true);
        expect(resolved.address).toMatchObject({
            cityName: 'Warszawa', cityId: 918123, streetId: 123,
            streetName: 'ul. Marszałkowska', streetName1: 'Marszałkowska',
            houseNo: '', isActive: true,
        });

        const saved = await bridge.saveProviderSettings('mpwik_warszawa', resolved.address);
        expect(saved.enabledSources).toEqual(['mpwik_warszawa']);
        expect(saved.addresses).toHaveLength(1);
        const saveCall = calls.find((call) => call.commandName === 'save_settings');
        expect(saveCall.commandArgs.settings.enabledSources).toEqual(['mpwik_warszawa']);
        expect(saveCall.commandArgs.settings.addresses[0].houseNo).toBe('');
    });

    it('does not create a substitute address when locality or street cannot be resolved', async () => {
        const { page } = makePage();
        page.evaluate = async (_callback, payload) => {
            if (!payload) return APP_DATA;
            if (payload.command === 'teryt_lookup_city') return [];
            throw new Error(`unexpected command ${payload.command}`);
        };
        const bridge = new TauriAppBridge({ page, expectedAppDataRoot: APP_DATA });

        await expect(bridge.resolveAddress({ locality: 'Unknown town', street: 'Unknown street' }))
            .resolves.toMatchObject({ ok: false, stage: 'address-resolution' });
    });

    it('uses provider scope or an exact street to disambiguate duplicate TERYT city names', async () => {
        const { page, calls } = makePage();
        page.evaluate = async (_callback, payload) => {
            if (!payload) return APP_DATA;
            calls.push(payload);
            if (payload.commandName === 'teryt_lookup_city') {
                if (payload.commandArgs.cityName === 'Bydgoszcz') {
                    return [
                        { city: 'Bydgoszcz', city_id: 746627, locality_type: 'osada', district: 'bytowski', commune: 'Lipnica' },
                        { city: 'Bydgoszcz', city_id: 928363, locality_type: 'miasto', district: 'Bydgoszcz', commune: 'Bydgoszcz' },
                    ];
                }
                return [
                    { city: 'Kamionka', city_id: 382480, locality_type: 'miasto', district: 'lubartowski', commune: 'Kamionka' },
                    { city: 'Kamionka', city_id: 572802, locality_type: 'wieś', district: 'gostyniński', commune: 'Pacyna' },
                ];
            }
            if (payload.commandName === 'teryt_lookup_street') {
                return [{
                    full_street_name: 'ul. Okólna', city_id: payload.commandArgs.cityId,
                    street_id: 456, street_name_1: 'Okólna', street_name_2: null,
                }];
            }
            throw new Error(`unexpected command ${payload.commandName}`);
        };
        const bridge = new TauriAppBridge({ page, expectedAppDataRoot: APP_DATA });

        const scoped = await bridge.resolveAddress({
            locality: 'Bydgoszcz',
            street: 'Okólna',
            localityIsProviderScoped: true,
        });
        expect(scoped).toMatchObject({ ok: true, address: { cityId: 928363, streetId: 456 } });

        const national = await bridge.resolveAddress({ locality: 'Kamionka', street: 'Okólna' });
        expect(national).toMatchObject({ ok: false, stage: 'address-resolution' });
        expect(national.reason).toContain('No unique TERYT locality');
    });

    it('uses the sample street to select one locality when the city name is duplicated', async () => {
        const { page, calls } = makePage();
        page.evaluate = async (_callback, payload) => {
            if (!payload) return APP_DATA;
            calls.push(payload);
            if (payload.commandName === 'teryt_lookup_city') {
                return [
                    { city: 'Zielona Góra', city_id: 140669, locality_type: 'osada leśna', district: 'częstochowski', commune: 'Olsztyn' },
                    { city: 'Zielona Góra', city_id: 988313, locality_type: 'miasto', district: 'Zielona Góra', commune: 'Zielona Góra' },
                ];
            }
            if (payload.commandName === 'teryt_lookup_street') {
                if (payload.commandArgs.cityId === 140669) return [];
                return [{
                    full_street_name: 'ul. Miodowa', city_id: 988313,
                    street_id: 789, street_name_1: 'Miodowa', street_name_2: null,
                }];
            }
            throw new Error(`unexpected command ${payload.commandName}`);
        };
        const bridge = new TauriAppBridge({ page, expectedAppDataRoot: APP_DATA });

        const result = await bridge.resolveAddress({ locality: 'Zielona Góra', street: 'Miodowa' });

        expect(result).toMatchObject({ ok: true, address: { cityId: 988313, streetId: 789 } });
        expect(calls.filter((call) => call.commandName === 'teryt_lookup_street')).toHaveLength(2);
    });

    it('leaves large national locality collisions unresolved instead of guessing', async () => {
        const { page, calls } = makePage();
        page.evaluate = async (_callback, payload) => {
            if (!payload) return APP_DATA;
            calls.push(payload);
            if (payload.commandName === 'teryt_lookup_city') {
                return Array.from({ length: 9 }, (_, index) => ({
                    city: 'Kamionka', city_id: 1000 + index,
                    locality_type: index === 0 ? 'miasto' : 'wieś',
                }));
            }
            throw new Error(`street lookup should not be attempted for broad collision: ${payload.commandName}`);
        };
        const bridge = new TauriAppBridge({ page, expectedAppDataRoot: APP_DATA });

        const result = await bridge.resolveAddress({ locality: 'Kamionka', street: 'Leśna' });

        expect(result).toMatchObject({ ok: false, stage: 'address-resolution' });
        expect(result.reason).toContain('No unique TERYT locality');
        expect(calls.map((call) => call.commandName)).toEqual(['teryt_lookup_city']);
    });

    it('normalizes source street tails, house numbers, genitive forms, and street alternatives', async () => {
        const { page } = makePage();
        page.evaluate = async (_callback, payload) => {
            if (!payload) return APP_DATA;
            if (payload.commandName === 'teryt_lookup_city') {
                return [{ city: payload.commandArgs.cityName, city_id: 928363, locality_type: 'miasto' }];
            }
            if (payload.commandName === 'teryt_lookup_street') {
                const byQuery = {
                    Chylońska: { full_street_name: 'ul. Chylońska', street_name_1: 'Chylońska', street_id: 201 },
                    Świętojańska: { full_street_name: 'ul. Świętojańska', street_name_1: 'Świętojańska', street_id: 202 },
                    'św. rocha': { full_street_name: 'ul. św. Rocha', street_name_1: 'Rocha', street_name_2: 'św.', street_id: 204 },
                    'Św. Antoniego': { full_street_name: 'ul. Św. Antoniego', street_name_1: 'Antoniego', street_name_2: 'Św.', street_id: 205 },
                    Siemiradzkiego: { full_street_name: 'ul. Siemiradzkiego', street_name_1: 'Siemiradzkiego', street_id: 203 },
                };
                const match = byQuery[payload.commandArgs.streetName];
                return match ? [{ ...match, city_id: payload.commandArgs.cityId, street_name_2: match.street_name_2 ?? null }] : [];
            }
            throw new Error(`unexpected command ${payload.commandName}`);
        };
        const bridge = new TauriAppBridge({ page, expectedAppDataRoot: APP_DATA });

        const numbered = await bridge.resolveAddress({
            locality: 'Gdynia', street: 'Chylońska 54A. Zapewniamy za utrudnienia.',
        });
        expect(numbered).toMatchObject({
            ok: true,
            address: { streetName1: 'Chylońska', houseNo: '54A' },
        });

        const genitive = await bridge.resolveAddress({ locality: 'Białystok', street: 'Świętojańskiej' });
        expect(genitive).toMatchObject({ ok: true, address: { streetName1: 'Świętojańska' } });

        const unicodeCase = await bridge.resolveAddress({ locality: 'Rzeszów', street: 'Św. Rocha' });
        expect(unicodeCase).toMatchObject({ ok: true, address: { streetName1: 'Rocha', streetName2: 'św.' } });

        const lowercaseUnicodeStreet = await bridge.resolveAddress({ locality: 'Dąbrowa Górnicza', street: 'św. Antoniego' });
        expect(lowercaseUnicodeStreet).toMatchObject({ ok: true, address: { streetName1: 'Antoniego', streetName2: 'Św.' } });

        const alternatives = await bridge.resolveAddress({
            locality: 'Wałbrzych', street: 'Niegolewskiego i Siemiradzkiego',
        });
        expect(alternatives).toMatchObject({ ok: true, address: { streetName1: 'Siemiradzkiego' } });
    });

    it('requests a fresh alert response for exactly the selected provider', async () => {
        const { page, calls } = makePage();
        const bridge = new TauriAppBridge({ page, expectedAppDataRoot: APP_DATA });

        await expect(bridge.fetchProvider('mpwik_warszawa')).resolves.toMatchObject({
            alerts: [], is_stale: false, is_offline: false,
        });
        expect(calls.at(-1)).toMatchObject({
            commandName: 'fetch_all_alerts',
            commandArgs: { sources: ['mpwik_warszawa'], cachedOnly: false },
        });
    });
});
