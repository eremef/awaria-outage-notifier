import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "aquanet",
        "locality": "Poznań",
        "format": "html",
        "followLinks": true,
        "maxDetailPages": 4
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

