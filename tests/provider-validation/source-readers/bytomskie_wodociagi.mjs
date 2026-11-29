import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "bytomskie_wodociagi",
        "locality": "Bytom",
        "localityIsProviderScoped": true,
        "format": "json",
        "jsonContentSelector": ".reportElement",
        "jsonContentDateSelector": ".day",
        "jsonContentTimeSelector": ".time"
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

