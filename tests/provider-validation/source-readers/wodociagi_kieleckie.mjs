import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "wodociagi_kieleckie",
        "locality": "Kielce",
        "format": "rss",
        "followLinks": true,
        "maxDetailPages": 4
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

