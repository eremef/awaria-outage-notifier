import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "zabrzanskie_wodociagi",
        "locality": "Zabrze",
        "format": "xml",
        "followLinks": true,
        "maxDetailPages": 4
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

