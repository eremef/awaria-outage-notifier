import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "lpwik_legnica",
        "locality": "Legnica",
        "format": "html",
        "followLinks": true,
        "maxDetailPages": 4
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

