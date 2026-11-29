import { readHtmlList } from './heating-common.mjs';

export function readCurrentSample(context) {
    return readHtmlList(context, { defaultLocality: 'Kalisz', maxArticlePages: 12 });
}
