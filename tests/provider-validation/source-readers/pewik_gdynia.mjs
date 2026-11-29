import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "pewik_gdynia",
        "locality": "Gdynia",
        "format": "html",
        "additionalSources": [
            {
                "url": "https://app.bluealert.pl/pewikgdynia/articles/external/2/",
                "format": "html"
            }
        ],
        "followLinks": true,
        "maxDetailPages": 4
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

