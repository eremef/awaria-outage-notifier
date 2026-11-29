import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "gdanskie_wodociagi",
        "locality": "Gdańsk",
        "format": "html"
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

