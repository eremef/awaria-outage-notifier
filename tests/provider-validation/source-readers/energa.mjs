import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';
import { normalizeDateTime } from '../lib/time.mjs';

const STREET_MARKER = /\b(?:ul(?:ica|ice|icy|icę)?\.?|aleja|al\.?|plac|pl\.?|os(?:iedle)?\.?)\s+/iu;

function clean(value) {
    return String(value ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim();
}

function makeEvidence(url, snapshot) {
    const actualUrl = snapshot?.requestedUrl ?? url;
    if (snapshot?.savedPath) return { url: actualUrl, snapshotPath: snapshot.savedPath };
    return {
        url: actualUrl,
        missingCopyReason: snapshot?.captureError ?? 'The response copy was not saved by the source reader.',
    };
}

function locationFromShutdown(shutdown) {
    const message = clean(shutdown.message);
    const areas = Array.isArray(shutdown.areas) ? shutdown.areas.map(clean).filter(Boolean) : [];
    const streetMarker = message.match(STREET_MARKER);
    if (!streetMarker) return { locality: '', street: '' };

    const prefix = clean(message.slice(0, streetMarker.index))
        .replace(/^(?:komunikat|wyłączenie|przerwa|planowane wyłączenie|awaria)\s*[:\-]?\s*/iu, '')
        .replace(/[,:;\s]+$/u, '');
    let locality = prefix;
    if (!locality) {
        const area = areas.find(Boolean) ?? '';
        locality = clean(area.split(/\b(?:obszar|gmina|powiat|województwo)\b/iu)[0]);
    }

    let street = clean(message.slice(streetMarker.index + streetMarker[0].length));
    street = street.split(/[;,]/u)[0].split(/\s+\bod\b[\s\S]*$/iu)[0].replace(/[.\s]+$/u, '');
    const numericStreet = street.match(/^(\d+\s+[\p{L}\p{M}'’\-]+(?:\s+[\p{L}\p{M}'’\-]+)?)\s+\d+[A-Za-z]?\b/u);
    if (numericStreet) street = numericStreet[1];
    else {
        const houseNumber = street.search(/\s+\d+[A-Za-z]?(?:\s*[-/]\s*\d+)?\b/u);
        if (houseNumber >= 0) street = street.slice(0, houseNumber);
    }

    return { locality: clean(locality), street: clean(street) };
}

function noticeKey(shutdown, index) {
    const digest = createHash('sha256').update(JSON.stringify(shutdown)).digest('hex').slice(0, 16);
    return `energa:${index}:${digest}`;
}

export async function readCurrentSample(context) {
    const pageUrl = context.definition.sourceUrl;
    let page;
    try {
        page = await context.fetchSource(pageUrl, { headers: { accept: 'text/html' } });
    } catch (error) {
        return { kind: 'unreadable', reason: `Energa page fetch failed: ${error.message}` };
    }
    if (!page.ok) {
        return { kind: 'unreadable', reason: `Energa page returned HTTP ${page.snapshot?.httpStatus ?? 'error'}.` };
    }

    const document = new JSDOM(page.text).window.document;
    const suffix = document.querySelector('[data-shutdowns]')?.getAttribute('data-shutdowns')
        ?? page.text.match(/data-shutdowns="([^"]+)"/i)?.[1];
    if (!suffix) return { kind: 'unreadable', reason: 'Energa page no longer exposes its shutdown-list URL.' };

    const jsonUrl = new URL(suffix, pageUrl).toString();
    let response;
    try {
        response = await context.fetchSource(jsonUrl, { headers: { accept: 'application/json', referer: pageUrl } });
    } catch (error) {
        return { kind: 'unreadable', reason: `Energa shutdown-list fetch failed: ${error.message}` };
    }
    if (!response.ok) {
        return { kind: 'unreadable', reason: `Energa shutdown list returned HTTP ${response.snapshot?.httpStatus ?? 'error'}.` };
    }

    let payload;
    try {
        payload = response.json();
    } catch (error) {
        return { kind: 'unreadable', reason: `Energa shutdown list is not valid JSON: ${error.message}` };
    }
    const shutdowns = payload?.document?.payload?.shutdowns;
    if (!Array.isArray(shutdowns)) {
        return { kind: 'unreadable', reason: 'Energa response does not contain document.payload.shutdowns.' };
    }
    if (shutdowns.length === 0) {
        return { kind: 'no-sample', reason: 'Energa has no current planned outages in its public list.' };
    }

    let normalizationError = null;
    for (const [index, shutdown] of shutdowns.entries()) {
        const message = clean(shutdown?.message);
        const { locality, street } = locationFromShutdown(shutdown ?? {});
        if (!locality || !street || !shutdown?.startDate || !shutdown?.endDate) continue;

        let start;
        let end;
        try {
            start = normalizeDateTime(shutdown.startDate, { timeZone: context.definition.timeZone });
            end = normalizeDateTime(shutdown.endDate, { timeZone: context.definition.timeZone });
        } catch (error) {
            normalizationError = error;
            continue;
        }
        if (end.epochMs <= Date.now()) continue;

        return {
            kind: 'sample',
            sample: {
                noticeKey: noticeKey(shutdown, index),
                locality,
                street,
                sourceMessage: message,
                sourceStartRaw: shutdown.startDate,
                sourceEndRaw: shutdown.endDate,
                sourceStart: start.instant,
                sourceEnd: end.instant,
                sourceEvidence: makeEvidence(jsonUrl, response.snapshot),
            },
        };
    }

    if (normalizationError) {
        return { kind: 'unreadable', reason: `Energa notice has an unsupported explicit interval: ${normalizationError.message}` };
    }
    return { kind: 'no-sample', reason: 'Energa notices do not include a current complete locality, street, and explicit interval.' };
}
