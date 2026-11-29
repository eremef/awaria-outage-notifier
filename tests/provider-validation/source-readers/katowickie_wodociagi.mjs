import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "katowickie_wodociagi",
        "locality": "Katowice",
        "format": "rss",
        "detailFormat": "html",
        "followLinks": true,
        "maxDetailPages": 4
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

