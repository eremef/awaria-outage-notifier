import { readHtmlList } from './heating-common.mjs';

export function readCurrentSample(context) {
    return readHtmlList(context, {
        defaultLocality: 'Legnica',
        knownLocalities: ['Legnica', 'Lubin', 'Głogów', 'Złotoryja', 'Chojnów', 'Chocianów', 'Ścinawa'],
        maxArticlePages: 16,
    });
}
