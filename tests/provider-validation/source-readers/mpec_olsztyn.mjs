import { readHtmlList } from './heating-common.mjs';

export function readCurrentSample(context) {
    return readHtmlList(context, { defaultLocality: 'Olsztyn', maxArticlePages: 16 });
}
