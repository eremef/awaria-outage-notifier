import { readHtmlList, readRenderedHtmlList } from './heating-common.mjs';

export async function readCurrentSample(context) {
    const options = {
        defaultLocality: 'Toruń',
        maxArticlePages: 16,
        unreadablePagePatterns: [/działanie zostało odrzucone/i, /wspieranych przez producenta/i],
    };
    const direct = await readHtmlList(context, options);
    if (direct.kind === 'unreadable' && /access challenge/i.test(direct.reason ?? '') && typeof context.renderPage === 'function') {
        return readRenderedHtmlList(context, options);
    }
    return direct;
}
