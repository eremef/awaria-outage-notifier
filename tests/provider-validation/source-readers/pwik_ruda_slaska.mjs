import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "pwik_ruda_slaska",
        "locality": "Ruda Śląska",
        "format": "html",
        "additionalSources": [
            {
                "url": "https://pwik.com.pl/aktualnosci/awarie-i-wylaczenia/wylaczenia",
                "format": "html"
            }
        ],
        "followLinks": true,
        "maxDetailPages": 4
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

