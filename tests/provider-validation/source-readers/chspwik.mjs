import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "chspwik",
        "locality": "Chorzów",
        "format": "html"
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

