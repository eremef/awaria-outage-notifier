import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "pwik_czestochowa",
        "locality": "Częstochowa",
        "format": "html"
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

