import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "pwik_gliwice",
        "locality": "Gliwice",
        "format": "html",
        "additionalSources": [
            {
                "url": "https://pwik.gliwice.pl/wp-json/wp/v2/pages?slug=przerwy-w-dostawie-wody",
                "format": "json"
            }
        ],
        "followLinks": true,
        "maxDetailPages": 4
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

