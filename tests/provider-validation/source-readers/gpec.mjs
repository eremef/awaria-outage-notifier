import { readRenderedHtmlList } from './heating-common.mjs';

export function readCurrentSample(context) {
    return readRenderedHtmlList(context, {
        defaultLocality: 'Gdańsk',
        knownLocalities: ['Gdańsk', 'Sopot', 'Pruszcz Gdański', 'Kolbudy', 'Pelplin'],
    });
}
