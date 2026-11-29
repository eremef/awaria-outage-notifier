import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "mpwik_lublin",
        "locality": "Lublin",
        "format": "html"
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

