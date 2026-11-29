import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "mpwik_rzeszow",
        "locality": "Rzeszów",
        "format": "rss",
        "followLinks": true,
        "maxDetailPages": 4
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

