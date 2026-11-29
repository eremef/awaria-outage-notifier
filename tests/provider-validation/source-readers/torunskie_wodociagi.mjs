import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "torunskie_wodociagi",
        "locality": "Toruń",
        "format": "html"
    };

export async function readCurrentSample(context) {
    const result = await readWaterSample(context, readerConfig);
    if (result.kind === 'sample' && result.sample.street.replace(/\./gu, '') === 'Kon'
        && /\bKon\.\s*3\s+Maja\b/iu.test(result.sample.sourceMessage)) {
        result.sample.street = 'Konstytucji 3 Maja';
        result.sample.streetAliases = ['Kon. 3 Maja'];
    }
    return result;
}

