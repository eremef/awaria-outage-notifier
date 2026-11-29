import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "wik_opole",
        "locality": "Opole",
        "format": "json"
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

