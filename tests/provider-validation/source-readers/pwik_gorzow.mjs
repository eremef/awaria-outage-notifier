import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "pwik_gorzow",
        "locality": "Gorzów Wielkopolski",
        "format": "html"
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

