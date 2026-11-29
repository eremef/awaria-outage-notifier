import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "pwik_rybnik",
        "locality": "Rybnik",
        "format": "html",
        "additionalSources": [
            {
                "url": "https://www.pwik-rybnik.pl/aktualne-awarie-i-usterki/planowane-przerwy-w-dostawie-wody",
                "format": "html"
            }
        ],
        "followLinks": true,
        "maxDetailPages": 4
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

