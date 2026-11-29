import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "aqua_bielsko",
        "locality": "Bielsko-Biała",
        "format": "json"
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

