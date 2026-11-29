import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "zwik_lodz",
        "locality": "Łódź",
        "format": "html"
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

