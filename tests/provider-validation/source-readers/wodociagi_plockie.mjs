import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "wodociagi_plockie",
        "locality": "Płock",
        "format": "html",
        "additionalSources": [
            {
                "url": "https://wodociagi.pl/category/awarie-powazne/",
                "format": "html"
            }
        ]
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

