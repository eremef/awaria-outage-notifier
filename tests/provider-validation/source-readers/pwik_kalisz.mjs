import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "pwik_kalisz",
        "locality": "Kalisz",
        "format": "html",
        "renderFallback": true,
        "followLinks": true
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

