import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "wodociagi_bialostockie",
        "locality": "Białystok",
        "format": "rss",
        "followLinks": true,
        "maxDetailPages": 4
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

