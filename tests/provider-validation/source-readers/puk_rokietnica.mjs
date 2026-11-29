import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "puk_rokietnica",
        "locality": "Rokietnica",
        "format": "html",
        "followLinks": true,
        "maxDetailPages": 4
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

