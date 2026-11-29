import { readHtmlList } from './heating-common.mjs';

export function readCurrentSample(context) {
    return readHtmlList(context, { defaultLocality: 'Radom', maxArticlePages: 12 });
}
