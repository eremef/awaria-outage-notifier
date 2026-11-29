import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "wm_radom",
        "locality": "Radom",
        "format": "html"
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

