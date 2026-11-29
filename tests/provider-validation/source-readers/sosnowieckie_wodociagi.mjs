import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "sosnowieckie_wodociagi",
        "locality": "Sosnowiec",
        "format": "html"
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

