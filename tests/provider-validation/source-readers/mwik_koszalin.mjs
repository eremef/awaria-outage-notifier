import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "mwik_koszalin",
        "locality": "Koszalin",
        "format": "html"
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

