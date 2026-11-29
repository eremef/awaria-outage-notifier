import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "mwik_bydgoszcz",
        "locality": "Bydgoszcz",
        "format": "json"
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

