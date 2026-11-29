import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "rpwik_tychy",
        "locality": "Tychy",
        "format": "html"
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

