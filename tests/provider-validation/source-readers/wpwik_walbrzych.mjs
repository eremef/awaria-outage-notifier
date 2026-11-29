import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "wpwik_walbrzych",
        "locality": "Wałbrzych",
        "format": "html"
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

