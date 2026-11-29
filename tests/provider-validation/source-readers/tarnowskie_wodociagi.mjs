import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "tarnowskie_wodociagi",
        "locality": "Tarnów",
        "format": "html",
        "renderFallback": true,
        "followLinks": true,
        "maxDetailPages": 4
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

