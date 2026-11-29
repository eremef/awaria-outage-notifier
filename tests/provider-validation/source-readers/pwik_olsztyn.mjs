import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "pwik_olsztyn",
        "locality": "Olsztyn",
        "format": "rss",
        "additionalSources": [
            {
                "url": "https://pwik.olsztyn.pl/mapa-awarii/planowane-przerwy-w-dostawie/feed/",
                "format": "rss"
            }
        ],
        "followLinks": true,
        "maxDetailPages": 4
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

