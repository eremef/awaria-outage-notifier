import { JSDOM } from 'jsdom';
import { extractPdfText } from '../lib/pdf-text.mjs';
import { plainText, readHtmlContentSample } from './heating-common.mjs';

const NOTICE_LINK_WORDS = /(?:awari|przerw|wyłączen|komunikat|harmonogram)/iu;
const UNRELATED_LINK_WORDS = /(?:taryf|cennik|decyz|konkurs|regulamin)/iu;

function linkContext(anchor) {
    const container = anchor.closest('article, li, .item-page, .item, .post, .news-item, .blog-item, .card')
        ?? anchor.parentElement;
    return plainText(container?.textContent ?? anchor.textContent ?? '');
}

function isNoticeLink(anchor, url, { noticePage = false } = {}) {
    const context = `${anchor.textContent ?? ''} ${url.pathname} ${linkContext(anchor)}`;
    if (UNRELATED_LINK_WORDS.test(context)) return false;
    return noticePage || NOTICE_LINK_WORDS.test(context);
}

export async function readCurrentSample(context) {
    const { providerId, sourceUrl } = context.definition;
    let listing;
    try {
        listing = await context.fetchSource(sourceUrl);
    } catch (error) {
        return { kind: 'unreadable', reason: `${providerId}: ${error.message}` };
    }
    if (!listing.ok) return { kind: 'unreadable', reason: `${providerId}: source HTTP ${listing.snapshot.httpStatus}` };

    const direct = readHtmlContentSample(listing.text, listing.snapshot, context, { defaultLocality: 'Kielce' });
    if (direct.kind === 'sample') return direct;

    const document = new JSDOM(listing.text, { url: listing.snapshot.requestedUrl }).window.document;
    const articleUrls = [];
    const pdfRefs = [];
    const seen = new Set([sourceUrl]);
    for (const anchor of document.querySelectorAll('a[href]')) {
        const href = anchor.getAttribute('href');
        if (!href) continue;
        let url;
        try {
            url = new URL(href, listing.snapshot.requestedUrl);
        } catch {
            continue;
        }
        if (url.origin !== new URL(sourceUrl).origin || seen.has(url.href)) continue;
        seen.add(url.href);
        if (/\.pdf(?:$|\?)/iu.test(url.href)) {
            if (isNoticeLink(anchor, url)) {
                pdfRefs.push({ url: url.href, surroundingText: linkContext(anchor), noticeUrl: url.href });
            }
        } else if (isNoticeLink(anchor, url)) {
            articleUrls.push(url.href);
        }
    }

    let hasUnreadableSchedule = direct.kind === 'unreadable';
    for (const url of articleUrls.slice(0, 16)) {
        let response;
        try {
            response = await context.fetchSource(url);
        } catch {
            continue;
        }
        if (!response.ok) continue;
        const result = readHtmlContentSample(response.text, response.snapshot, context, { defaultLocality: 'Kielce' });
        if (result.kind === 'sample') return result;
        if (result.kind === 'unreadable') hasUnreadableSchedule = true;

        const article = new JSDOM(response.text, { url: response.snapshot.requestedUrl }).window.document;
        for (const anchor of article.querySelectorAll('a[href]')) {
            const href = anchor.getAttribute('href');
            if (!href || !/\.pdf(?:$|\?)/iu.test(href)) continue;
            const pdfUrl = new URL(href, response.snapshot.requestedUrl);
            if (pdfUrl.origin !== new URL(sourceUrl).origin || !isNoticeLink(anchor, pdfUrl, { noticePage: true })) continue;
            pdfRefs.push({
                url: pdfUrl.href,
                surroundingText: linkContext(anchor),
                noticeUrl: url,
            });
        }
    }

    const seenPdfs = new Set();
    for (const pdfRef of pdfRefs) {
        if (seenPdfs.has(pdfRef.url)) continue;
        seenPdfs.add(pdfRef.url);
        let pdfResponse;
        try {
            pdfResponse = await context.fetchSource(pdfRef.url);
        } catch {
            hasUnreadableSchedule = true;
            continue;
        }
        if (!pdfResponse.ok || !pdfResponse.snapshot.contentType?.toLowerCase().includes('pdf')) {
            hasUnreadableSchedule = true;
            continue;
        }

        try {
            const pdfText = await extractPdfText(pdfResponse.bytes, {
                runDirectory: context.runDirectory,
                providerId,
                sourcePath: pdfResponse.snapshot.savedPath,
            });
            const combinedText = `${plainText(pdfRef.surroundingText)} ${pdfText}`;
            const pdfSample = readHtmlContentSample(combinedText, pdfResponse.snapshot, context, { defaultLocality: 'Kielce' });
            if (pdfSample.kind === 'sample') {
                pdfSample.sample.noticeKey = pdfRef.noticeUrl;
                pdfSample.sample.sourceEvidence.url = pdfResponse.snapshot.requestedUrl;
                pdfSample.sample.sourceEvidence.noticeUrl = pdfRef.noticeUrl;
                return pdfSample;
            }
            if (pdfSample.kind === 'unreadable') hasUnreadableSchedule = true;
        } catch (error) {
            hasUnreadableSchedule = true;
        }
    }

    return hasUnreadableSchedule
        ? { kind: 'unreadable', reason: 'MPEC Kielce notice content or linked PDF could not be interpreted.' }
        : { kind: 'no-sample', reason: 'No current Kielce notice with explicit start/end times and an affected street was found.' };
}
