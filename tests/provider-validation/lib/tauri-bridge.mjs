import path from 'node:path';

function normalizedName(value) {
    return String(value ?? '')
        .toLocaleLowerCase('pl-PL')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/^(?:ulica|ulicy|ulicę|ul\.?|aleja|alei|al\.?|plac|pl\.?|osiedle|os\.?|rondo)\s*/i, '')
        .replace(/[^\p{L}\p{N}]/gu, '');
}

function streetCandidates(value) {
    const cleaned = String(value ?? '')
        .replace(/[.!?]\s*(?:informujemy|zapewniamy|przepraszamy|za\s+utrudn\w*|przewidywan\w*|w\s+związku\b)[\s\S]*$/iu, '')
        .replace(/\s+(?:informujemy|zapewniamy|przepraszamy|za\s+utrudn\w*|przewidywan\w*)\b[\s\S]*$/iu, '')
        .trim();
    const parts = cleaned.split(/\s+(?:i|oraz)\s+/iu).map((part) => part.trim()).filter(Boolean);
    const candidates = [];
    for (const part of parts) {
        const normalized = part
            .replace(/^(?:ulica|ulicy|ulicę|ul\.?|aleja|alei|al\.?|plac|pl\.?|osiedle|os\.?|rondo)\s*/iu, '')
            .replace(/[.!?;,]+$/u, '')
            .trim();
        if (!normalized) continue;
        const house = normalized.match(/^(.*\p{L})\s+(\d+[a-z]?(?:\s*[-/]\s*\d+[a-z]?)?)$/iu);
        const streetName = (house?.[1] ?? normalized).trim();
        const houseNo = house?.[2]?.replace(/\s+/gu, '') ?? '';
        const variants = [streetName];
        const inflections = [
            [/skiej$/iu, 'ska'],
            [/dzkiej$/iu, 'dzka'],
            [/ckiej$/iu, 'cka'],
            [/owej$/iu, 'owa'],
            [/nej$/iu, 'na'],
            [/kiej$/iu, 'ka'],
        ];
        for (const [suffix, replacement] of inflections) {
            if (suffix.test(streetName)) variants.push(streetName.replace(suffix, replacement));
        }
        for (const variant of variants) {
            if (!candidates.some((candidate) => normalizedName(candidate.streetName) === normalizedName(variant))) {
                candidates.push({ streetName: variant, houseNo });
            }
        }
    }
    return candidates.slice(0, 12);
}

function comparePath(actual, expected) {
    const actualPath = path.resolve(actual).replace(/[\\/]+$/, '');
    const expectedPath = path.resolve(expected).replace(/[\\/]+$/, '');
    return process.platform === 'win32'
        ? actualPath.toLocaleLowerCase('en-US') === expectedPath.toLocaleLowerCase('en-US')
        : actualPath === expectedPath;
}

function exactCityCandidates(cities, locality) {
    const needle = normalizedName(locality);
    return cities.filter((city) => normalizedName(city.city) === needle);
}

function exactCityMatch(cities, locality, localityIsProviderScoped = false) {
    const exact = exactCityCandidates(cities, locality);
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) {
        if (localityIsProviderScoped) {
            const primaryCities = exact.filter((city) => normalizedName(city.locality_type) === 'miasto');
            if (primaryCities.length === 1) return primaryCities[0];
        }
        return null;
    }
    return cities.length === 1 ? cities[0] : null;
}

function exactStreetMatch(streets, sourceStreet) {
    const needle = normalizedName(sourceStreet);
    const exact = streets.filter((street) => {
        const compound = [street.street_name_2, street.street_name_1].filter(Boolean).join(' ');
        return [street.full_street_name, street.street_name_1, compound]
            .some((candidate) => normalizedName(candidate) === needle);
    });
    return exact.length === 1 ? exact[0] : null;
}

export class TauriAppBridge {
    constructor({ page, expectedAppDataRoot }) {
        if (!page || typeof page.evaluate !== 'function') throw new TypeError('page must be a Playwright page');
        if (typeof expectedAppDataRoot !== 'string' || !path.isAbsolute(expectedAppDataRoot)) {
            throw new TypeError('expectedAppDataRoot must be an absolute path');
        }
        this.page = page;
        this.expectedAppDataRoot = path.resolve(expectedAppDataRoot);
    }

    async invoke(command, args = {}) {
        return this.page.evaluate(async ({ commandName, commandArgs }) => {
            const invoke = window.__TAURI__?.core?.invoke;
            if (typeof invoke !== 'function') throw new Error('Tauri core.invoke is not available in the desktop WebView');
            return invoke(commandName, commandArgs);
        }, { commandName: command, commandArgs: args });
    }

    async appDataDir() {
        return this.page.evaluate(async () => {
            const appDataDir = window.__TAURI__?.path?.appDataDir;
            if (typeof appDataDir !== 'function') throw new Error('Tauri path.appDataDir is not available in the desktop WebView');
            return appDataDir();
        });
    }

    async assertIsolatedAppData() {
        const actual = await this.appDataDir();
        if (typeof actual !== 'string' || !comparePath(actual, this.expectedAppDataRoot)) {
            throw new Error(`Tauri appDataDir ${actual} is outside the isolated run directory ${this.expectedAppDataRoot}`);
        }
        return actual;
    }

    async resolveAddress(sample) {
        await this.assertIsolatedAppData();
        const locality = String(sample?.locality ?? '').trim();
        const sourceStreet = String(sample?.street ?? '').trim();
        if (!locality || !sourceStreet) {
            return { ok: false, stage: 'address-resolution', reason: 'The notice has no locality or street.' };
        }

        let cities;
        try {
            cities = await this.invoke('teryt_lookup_city', { cityName: locality });
        } catch (error) {
            return { ok: false, stage: 'address-resolution', reason: `TERYT city lookup failed: ${error.message}` };
        }
        if (!Array.isArray(cities)) {
            return { ok: false, stage: 'address-resolution', reason: 'TERYT city lookup returned an invalid response.' };
        }
        let city = exactCityMatch(cities, locality, sample.localityIsProviderScoped === true);
        let street = null;
        let houseNo = '';

        const streetNames = streetCandidates(sourceStreet);
        const lookupExactStreet = async (candidate) => {
            for (const streetName of streetNames) {
                const searchNames = /[^\u0000-\u007f]/u.test(streetName.streetName)
                    ? [...new Set([
                        streetName.streetName,
                        `${streetName.streetName.charAt(0).toLocaleUpperCase('pl-PL')}${streetName.streetName.slice(1)}`,
                        streetName.streetName.toLocaleLowerCase('pl-PL'),
                    ])]
                    : [streetName.streetName];
                for (const searchName of searchNames) {
                    let candidateStreets;
                    try {
                        candidateStreets = await this.invoke('teryt_lookup_street', {
                            cityId: Number(candidate.city_id),
                            streetName: searchName,
                        });
                    } catch (error) {
                        throw new Error(`TERYT street lookup failed: ${error.message}`);
                    }
                    if (!Array.isArray(candidateStreets)) {
                        throw new Error('TERYT street lookup returned an invalid response.');
                    }
                    const match = exactStreetMatch(candidateStreets, streetName.streetName);
                    if (match) {
                        return {
                            city: candidate,
                            street: match,
                            houseNo: streetName.houseNo,
                        };
                    }
                }
            }
            return null;
        };

        if (city && Number.isInteger(Number(city.city_id))) {
            try {
                const match = await lookupExactStreet(city);
                street = match?.street ?? null;
                houseNo = match?.houseNo ?? '';
            } catch (error) {
                return { ok: false, stage: 'address-resolution', reason: error.message };
            }
        } else {
            const exactCandidates = exactCityCandidates(cities, locality);
            const candidates = exactCandidates.length
                ? exactCandidates
                : cities.length === 1 ? cities : [];

            // City names such as Bydgoszcz and Boguchwała also occur in other
            // Polish localities. When the source supplies a street, use the
            // combination of city and exact TERYT street to disambiguate. A
            // large national collision such as Kamionka stays unresolved.
            if (!candidates.length || candidates.length > 8) {
                return { ok: false, stage: 'address-resolution', reason: `No unique TERYT locality matches ${locality}.` };
            }

            const matches = [];
            try {
                for (const candidate of candidates) {
                    const match = await lookupExactStreet(candidate);
                    if (match) matches.push(match);
                }
            } catch (error) {
                return { ok: false, stage: 'address-resolution', reason: error.message };
            }
            if (matches.length !== 1) {
                return { ok: false, stage: 'address-resolution', reason: `No unique TERYT locality matches ${locality}.` };
            }
            ({ city, street } = matches[0]);
            houseNo = matches[0].houseNo;
        }

        if (!city || !Number.isInteger(Number(city.city_id))) {
            return { ok: false, stage: 'address-resolution', reason: `No unique TERYT locality matches ${locality}.` };
        }
        if (!street || !Number.isInteger(Number(street.street_id))) {
            return { ok: false, stage: 'address-resolution', reason: `No unique TERYT street matches ${locality}, ${sourceStreet}.` };
        }

        const address = {
            name: `${city.city}, ${street.full_street_name}${houseNo ? ` ${houseNo}` : ''}`,
            cityName: city.city,
            voivodeship: city.voivodeship ?? '',
            district: city.district ?? '',
            commune: city.commune ?? '',
            streetName: street.full_street_name,
            streetName1: street.street_name_1,
            streetName2: street.street_name_2 ?? null,
            houseNo,
            cityId: Number(city.city_id),
            streetId: Number(street.street_id),
            isActive: true,
        };
        return {
            ok: true,
            address,
            streetAliases: [...new Set([
                street.full_street_name,
                street.street_name_1,
                [street.street_name_2, street.street_name_1].filter(Boolean).join(' '),
            ].filter(Boolean))],
        };
    }

    async saveProviderSettings(providerId, address) {
        await this.assertIsolatedAppData();
        const settings = {
            addresses: [address],
            primaryAddressIndex: 0,
            theme: null,
            language: 'en',
            fontSize: null,
            enabledSources: [providerId],
            notificationPreferences: {},
            upcomingNotificationEnabled: false,
            upcomingNotificationHours: 24,
            showOtherOutages: true,
            filterByHouseNo: false,
        };
        await this.invoke('save_settings', { settings });
        return settings;
    }

    async fetchProvider(providerId) {
        await this.assertIsolatedAppData();
        const response = await this.invoke('fetch_all_alerts', {
            sources: [providerId],
            cachedOnly: false,
        });
        if (!response || !Array.isArray(response.alerts)
            || typeof response.is_stale !== 'boolean'
            || typeof response.is_offline !== 'boolean') {
            throw new Error(`Awaria returned an invalid fetch_all_alerts response for ${providerId}`);
        }
        return response;
    }
}
