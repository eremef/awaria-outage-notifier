import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "wmk",
        "locality": "Kraków",
        "format": "html"
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

