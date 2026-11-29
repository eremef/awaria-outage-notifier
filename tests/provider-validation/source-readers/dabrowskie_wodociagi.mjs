import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "dabrowskie_wodociagi",
        "locality": "Dąbrowa Górnicza",
        "localityIsProviderScoped": true,
        "format": "rss",
        "detailRecordSelector": ".fusion-content-tb-1",
        "detailUseRequestedUrlForRecords": true,
        "additionalSources": [
            {
                "url": "https://dabrowskie-wodociagi.pl/category/komunikaty/",
                "format": "html"
            }
        ],
        "followLinks": true,
        "maxDetailPages": 4
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

