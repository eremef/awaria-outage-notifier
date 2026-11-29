import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "epwik_elblag",
        "locality": "Elbląg",
        "format": "json"
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

