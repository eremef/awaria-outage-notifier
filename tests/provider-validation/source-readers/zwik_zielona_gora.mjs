import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "zwik_zielona_gora",
        "locality": "Zielona Góra",
        "format": "json"
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

