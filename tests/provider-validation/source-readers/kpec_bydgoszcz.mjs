import { readHtmlList } from './heating-common.mjs';

export function readCurrentSample(context) {
    return readHtmlList(context, {
        defaultLocality: 'Bydgoszcz',
        extraCandidateSelectors: ['div.mb-n3'],
    });
}
