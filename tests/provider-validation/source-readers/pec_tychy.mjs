import { readHtmlList } from './heating-common.mjs';

export function readCurrentSample(context) {
    return readHtmlList(context, {
        defaultLocality: 'Tychy',
        knownLocalities: ['Tychy', 'Łaziska Górne'],
        maxArticlePages: 16,
    });
}
